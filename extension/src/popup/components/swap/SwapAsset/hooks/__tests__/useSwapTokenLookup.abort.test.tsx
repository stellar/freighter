import type { Mock } from "vitest";
import React from "react";
import { Provider } from "react-redux";
import { renderHook, act, waitFor } from "@testing-library/react";

// The hook reads the App store singleton directly for the token-list / popular
// caches; stub it with empty (but well-shaped) cache slices.
vi.mock("popup/App", () => ({
  store: {
    getState: () => ({
      cache: { tokenLists: [], popularTokens: {}, icons: {} },
    }),
  },
}));
// No verified lists cached -> the hook fetches them; return empty so it proceeds
// straight to the search request.
vi.mock("@shared/api/helpers/token-list", () => ({
  getCombinedAssetListData: vi.fn().mockResolvedValue([]),
}));
vi.mock("popup/helpers/searchAsset", () => ({
  searchAsset: vi.fn().mockResolvedValue({ _embedded: { records: [] } }),
}));
vi.mock("popup/helpers/assetList", () => ({
  splitVerifiedAssetCurrency: vi.fn(),
}));
vi.mock("popup/helpers/trendingAssets", async () => ({
  ...(await vi.importActual<typeof import("popup/helpers/trendingAssets")>(
    "popup/helpers/trendingAssets",
  )),
  fetchTrendingAssets: vi.fn().mockResolvedValue([]),
}));
// The disk cache lives in the background; nothing is persisted.
vi.mock("popup/helpers/swapPopularTokensCache", () => ({
  getPersistedPopularTokens: vi.fn().mockResolvedValue(null),
  setPersistedPopularTokens: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@sentry/browser", async () => ({
  ...(await vi.importActual<typeof import("@sentry/browser")>(
    "@sentry/browser",
  )),
  captureException: vi.fn(),
}));
// The real read goes to the background, which tests don't run. Nothing is
// hidden unless a test says otherwise.
const mockReadHiddenAssets = vi.hoisted(() => vi.fn().mockResolvedValue({}));
vi.mock("popup/helpers/useHiddenAssets", () => ({
  readHiddenAssets: (...args: unknown[]) => mockReadHiddenAssets(...args),
}));

import { captureException } from "@sentry/browser";
import { splitVerifiedAssetCurrency } from "popup/helpers/assetList";
import { searchAsset } from "popup/helpers/searchAsset";
import { fetchTrendingAssets } from "popup/helpers/trendingAssets";
import { makeDummyStore } from "popup/__testHelpers__";
import {
  useSwapTokenLookup,
  resetSwapIdleCacheForTests,
} from "../useSwapTokenLookup";

const TESTNET = {
  // TESTNET supports discovery but has Blockaid disabled, so the search path
  // runs without the bulk scan — isolating the first FETCH_DATA_SUCCESS guard.
  network: "TESTNET",
  networkPassphrase: "Test SDF Network ; September 2015",
  networkUrl: "https://horizon-testnet.stellar.org",
} as any;

const deferred = () => {
  let resolve: (value: unknown) => void = () => {};
  const promise = new Promise((r) => {
    resolve = r;
  });
  return { promise, resolve };
};

describe("useSwapTokenLookup fetchData — abort race (§ batch4 task 7)", () => {
  afterEach(() => {
    vi.clearAllMocks();
    mockReadHiddenAssets.mockResolvedValue({});
    resetSwapIdleCacheForTests();
  });

  it("serves a cached result without the tokens hidden since it was cached", async () => {
    const store = makeDummyStore({ settings: { assetsLists: {} } });
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <Provider store={store}>{children}</Provider>
    );
    const { result } = renderHook(() => useSwapTokenLookup(), { wrapper });
    const args = {
      balances: [],
      publicKey: "GADUMMY",
      networkDetails: TESTNET,
      searchTerm: "cached-usdc",
    };

    // First lookup succeeds and caches USDC under this term
    (splitVerifiedAssetCurrency as Mock).mockResolvedValueOnce({
      verifiedAssets: [{ code: "USDC", issuer: "GUSD", domain: null }],
      unverifiedAssets: [],
    });
    await act(async () => {
      await result.current.fetchData(args);
    });
    expect(
      (result.current.state.data?.sections.verified ?? []).map((r) => r.code),
    ).toEqual(["USDC"]);

    // USDC is hidden, then the discovery request fails, so the hook falls
    // back to the cached result. It must not bring USDC back.
    mockReadHiddenAssets.mockResolvedValue({ "USDC:GUSD": "hidden" });
    (splitVerifiedAssetCurrency as Mock).mockRejectedValueOnce(
      new Error("stellar.expert down"),
    );
    await act(async () => {
      await result.current.fetchData(args);
    });

    expect(result.current.state.data?.sections.verified).toEqual([]);
  });

  it("serves the cached repaint with the caller's own held tokens", async () => {
    const store = makeDummyStore({ settings: { assetsLists: {} } });
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <Provider store={store}>{children}</Provider>
    );
    const { result } = renderHook(() => useSwapTokenLookup(), { wrapper });
    const heldUsdc = {
      token: { code: "USDC", issuer: { key: "GUSD" } },
      total: "100",
    } as any;
    const heldXlm = {
      token: { type: "native", code: "XLM" },
      total: "50",
    } as any;
    const args = {
      publicKey: "GADUMMY",
      networkDetails: TESTNET,
      searchTerm: "",
    };

    (splitVerifiedAssetCurrency as Mock).mockResolvedValueOnce({
      verifiedAssets: [],
      unverifiedAssets: [],
    });
    await act(async () => {
      await result.current.fetchData({ ...args, balances: [heldUsdc] });
    });
    expect(
      result.current.state.data?.sections.yourTokens.map((r) => r.code),
    ).toEqual(["USDC"]);

    // Revalidation never settles, so what is on screen is the cached repaint.
    (splitVerifiedAssetCurrency as Mock).mockReturnValueOnce(
      new Promise(() => {}),
    );
    await act(async () => {
      void result.current.fetchData({ ...args, balances: [heldXlm] });
    });
    expect(
      result.current.state.data?.sections.yourTokens.map((r) => r.code),
    ).toEqual(["XLM"]);
  });

  describe("a Popular token the caller now holds, served from the idle cache", () => {
    const popularUsdc = {
      code: "USDC",
      issuer: "GUSD",
      domain: null,
      icon: null,
    };
    const heldUsdc = {
      token: { code: "USDC", issuer: { key: "GUSD" } },
      total: "100",
    } as any;
    const args = {
      publicKey: "GADUMMY",
      networkDetails: TESTNET,
      searchTerm: "",
    };

    const fillIdleCache = async () => {
      const store = makeDummyStore({ settings: { assetsLists: {} } });
      const wrapper = ({ children }: { children: React.ReactNode }) => (
        <Provider store={store}>{children}</Provider>
      );
      const { result } = renderHook(() => useSwapTokenLookup(), { wrapper });
      (fetchTrendingAssets as Mock).mockResolvedValue([popularUsdc]);
      (splitVerifiedAssetCurrency as Mock).mockResolvedValueOnce({
        verifiedAssets: [{ code: "USDC", issuer: "GUSD", domain: null }],
        unverifiedAssets: [],
      });
      await act(async () => {
        await result.current.fetchData({ ...args, balances: [] });
      });
      expect(
        result.current.state.data?.sections.popular.map((r) => r.code),
      ).toEqual(["USDC"]);
      return result;
    };

    afterEach(() => {
      (fetchTrendingAssets as Mock).mockResolvedValue([]);
    });

    it("leaves Popular on the cached repaint", async () => {
      const result = await fillIdleCache();

      (splitVerifiedAssetCurrency as Mock).mockReturnValueOnce(
        new Promise(() => {}),
      );
      await act(async () => {
        void result.current.fetchData({ ...args, balances: [heldUsdc] });
      });

      expect(
        result.current.state.data?.sections.yourTokens.map((r) => r.code),
      ).toEqual(["USDC"]);
      expect(result.current.state.data?.sections.popular).toEqual([]);
    });

    it("leaves Popular when the refresh fails and the cache is served", async () => {
      const result = await fillIdleCache();

      (splitVerifiedAssetCurrency as Mock).mockRejectedValueOnce(
        new Error("stellar.expert down"),
      );
      await act(async () => {
        await result.current.fetchData({ ...args, balances: [heldUsdc] });
      });

      expect(captureException).toHaveBeenCalled();
      expect(result.current.state.data?.sections.popular).toEqual([]);
    });
  });

  it("serves a cached search repaint with its term-filtered held tokens", async () => {
    const store = makeDummyStore({ settings: { assetsLists: {} } });
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <Provider store={store}>{children}</Provider>
    );
    const { result } = renderHook(() => useSwapTokenLookup(), { wrapper });
    const args = {
      balances: [
        {
          token: { code: "USDC", issuer: { key: "GUSD" } },
          total: "100",
        } as any,
        { token: { type: "native", code: "XLM" }, total: "50" } as any,
      ],
      publicKey: "GADUMMY",
      networkDetails: TESTNET,
      searchTerm: "usd",
    };

    (splitVerifiedAssetCurrency as Mock).mockResolvedValueOnce({
      verifiedAssets: [],
      unverifiedAssets: [],
    });
    await act(async () => {
      await result.current.fetchData(args);
    });
    expect(
      result.current.state.data?.sections.yourTokens.map((r) => r.code),
    ).toEqual(["USDC"]);

    (splitVerifiedAssetCurrency as Mock).mockReturnValueOnce(
      new Promise(() => {}),
    );
    await act(async () => {
      void result.current.fetchData(args);
    });
    expect(
      result.current.state.data?.sections.yourTokens.map((r) => r.code),
    ).toEqual(["USDC"]);
  });

  it("does not commit a superseded search's sections over the current one", async () => {
    const store = makeDummyStore({ settings: { assetsLists: {} } });
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <Provider store={store}>{children}</Provider>
    );
    const { result } = renderHook(() => useSwapTokenLookup(), { wrapper });

    // First split call belongs to the superseded ("stale") lookup, the second
    // to the current ("fresh") one (FIFO: the stale call is invoked first).
    const staleSplit = deferred();
    const freshSplit = deferred();
    (splitVerifiedAssetCurrency as Mock)
      .mockReturnValueOnce(staleSplit.promise)
      .mockReturnValueOnce(freshSplit.promise);

    const baseArgs = {
      balances: [],
      publicKey: "GADUMMY",
      networkDetails: TESTNET,
    };

    // Kick off both lookups; the second aborts the first synchronously.
    let stalePromise: Promise<void>;
    let freshPromise: Promise<void>;
    await act(async () => {
      stalePromise = result.current.fetchData({
        ...baseArgs,
        searchTerm: "stale",
      });
      // Let the stale lookup get past its hidden-assets read and into the
      // search before it is superseded. Aborted earlier, it would exit at
      // that read and never reach the split this test races.
      await waitFor(() => expect(searchAsset).toHaveBeenCalledTimes(1));
      freshPromise = result.current.fetchData({
        ...baseArgs,
        searchTerm: "fresh",
      });
    });

    // The current ("fresh") lookup resolves first and commits its sections.
    await act(async () => {
      freshSplit.resolve({
        verifiedAssets: [{ code: "FRESH", issuer: "GFRESH", domain: null }],
        unverifiedAssets: [],
      });
      await freshPromise;
    });

    expect(
      (result.current.state.data?.sections.verified ?? []).map((r) => r.code),
    ).toContain("FRESH");

    // Now the superseded ("stale") lookup resolves last — its dispatch must be
    // dropped, not painted over the fresh sections (the "Your tokens" flash).
    await act(async () => {
      staleSplit.resolve({
        verifiedAssets: [{ code: "STALE", issuer: "GSTALE", domain: null }],
        unverifiedAssets: [],
      });
      await stalePromise;
    });

    const verifiedCodes = (
      result.current.state.data?.sections.verified ?? []
    ).map((r) => r.code);
    expect(verifiedCodes).toContain("FRESH");
    expect(verifiedCodes).not.toContain("STALE");
  });
});

describe("useSwapTokenLookup fetchData — failure reporting", () => {
  afterEach(() => {
    vi.clearAllMocks();
    resetSwapIdleCacheForTests();
  });

  // The Error itself carries the backend's status and message, such as a 404
  // before the route is deployed or a 503 while StellarExpert is down.
  it.each([
    ["search", "aqua"],
    ["popular", ""],
  ])(
    "reports the %s lookup's own error to Sentry",
    async (lookup, searchTerm) => {
      const failure = new Error(
        'Failed to fetch asset search - 503: {"message":"asset search temporarily unavailable"}',
      );
      const failingCall =
        lookup === "search" ? searchAsset : fetchTrendingAssets;
      (failingCall as Mock).mockRejectedValueOnce(failure);
      const store = makeDummyStore({ settings: { assetsLists: {} } });
      const wrapper = ({ children }: { children: React.ReactNode }) => (
        <Provider store={store}>{children}</Provider>
      );
      const { result } = renderHook(() => useSwapTokenLookup(), { wrapper });

      await act(async () => {
        await result.current.fetchData({
          balances: [],
          publicKey: "GADUMMY",
          networkDetails: TESTNET,
          searchTerm,
        });
      });

      expect(captureException).toHaveBeenCalledWith(failure, {
        tags: { operation: "swapTokenLookup" },
        extra: { network: "TESTNET", lookup },
      });
    },
  );
});
