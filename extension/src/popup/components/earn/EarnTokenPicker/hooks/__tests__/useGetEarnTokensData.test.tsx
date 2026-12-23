import React from "react";
import { act, renderHook, waitFor } from "@testing-library/react";
import BigNumber from "bignumber.js";
import { Asset } from "stellar-sdk";

import { BLEND_FIXED_POOL_IDS } from "@shared/constants/blend";
import { NETWORKS, TESTNET_NETWORK_DETAILS } from "@shared/constants/stellar";
import { RequestState } from "constants/request";
import { AppDataType } from "helpers/hooks/useGetAppData";
import { getTestStore, Wrapper } from "popup/__testHelpers__";
import { reducer as cacheReducer } from "popup/ducks/cache";
import { readEarnCatalog } from "popup/components/earn/helpers/earnCatalog";
import {
  ResolvedEarnTokens,
  useGetEarnTokensData,
} from "popup/components/earn/EarnTokenPicker/hooks/useGetEarnTokensData";

const mockFetchAppData = vi.hoisted(() => vi.fn());
const mockFetchBalances = vi.hoisted(() => vi.fn());
const mockGetBlendEarnOptions = vi.hoisted(() => vi.fn());
const mockGetBlendPools = vi.hoisted(() => vi.fn());
const mockResolveEarnAssetIcons = vi.hoisted(() => vi.fn());

vi.mock("helpers/hooks/useGetAppData", async () => ({
  ...(await vi.importActual<typeof import("helpers/hooks/useGetAppData")>(
    "helpers/hooks/useGetAppData",
  )),
  useGetAppData: () => ({ fetchData: mockFetchAppData }),
}));

const mockUseGetBalancesOptions = vi.hoisted(() => vi.fn());
vi.mock("helpers/hooks/useGetBalances", async () => ({
  ...(await vi.importActual<typeof import("helpers/hooks/useGetBalances")>(
    "helpers/hooks/useGetBalances",
  )),
  useGetBalances: (options: unknown) => {
    mockUseGetBalancesOptions(options);
    return { fetchData: mockFetchBalances };
  },
}));

const mockFetchTokenPrices = vi.hoisted(() => vi.fn());
vi.mock("helpers/hooks/useGetTokenPrices", async () => ({
  ...(await vi.importActual<typeof import("helpers/hooks/useGetTokenPrices")>(
    "helpers/hooks/useGetTokenPrices",
  )),
  useGetTokenPrices: () => ({ fetchData: mockFetchTokenPrices }),
}));

vi.mock("@shared/api/helpers/blend", () => ({
  getBlendEarnOptions: (...args: unknown[]) => mockGetBlendEarnOptions(...args),
  getBlendPools: (...args: unknown[]) => mockGetBlendPools(...args),
}));

vi.mock("popup/components/earn/helpers/earnAssetIcons", async () => ({
  ...(await vi.importActual<
    typeof import("popup/components/earn/helpers/earnAssetIcons")
  >("popup/components/earn/helpers/earnAssetIcons")),
  resolveEarnAssetIcons: (...args: unknown[]) =>
    mockResolveEarnAssetIcons(...args),
}));

const PASSPHRASE = TESTNET_NETWORK_DETAILS.networkPassphrase;
const POOL_ID = BLEND_FIXED_POOL_IDS[NETWORKS.TESTNET]!;
const USDC_ISSUER = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";
const USDC_CANONICAL = `USDC:${USDC_ISSUER}`;
const XLM_SAC = Asset.native().contractId(PASSPHRASE);
const USDC_SAC = new Asset("USDC", USDC_ISSUER).contractId(PASSPHRASE);
const USDC_ICON = "https://example.com/usdc.png";

const offer = {
  id: POOL_ID,
  name: "Fixed",
  supplyApy: 0.1,
  emissionsSupplyApr: 0,
};
const earnOptions = [
  { assetId: XLM_SAC, symbol: null, name: null, decimals: 7, pools: [offer] },
  {
    assetId: USDC_SAC,
    symbol: "USDC",
    name: USDC_CANONICAL,
    decimals: 7,
    pools: [offer],
  },
];
const pools = [{ id: POOL_ID, name: "Fixed", reserves: [] }];

const xlmBalance = {
  token: { type: "native", code: "XLM" },
  total: new BigNumber("100"),
};
const usdcBalance = {
  token: {
    type: "credit_alphanum4",
    code: "USDC",
    issuer: { key: USDC_ISSUER },
  },
  total: new BigNumber("5"),
};
const balancesOf = (...balances: object[]) => ({
  balances,
  isFunded: true,
  subentryCount: 0,
  icons: {},
});

const appData = {
  type: AppDataType.RESOLVED,
  account: { publicKey: "G123" },
  settings: { networkDetails: TESTNET_NETWORK_DETAILS },
};

const deferred = <T,>() => {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

const renderData = (cache: object = {}) =>
  renderHook(() => useGetEarnTokensData(), {
    wrapper: ({ children }: { children: React.ReactNode }) => (
      <Wrapper
        routes={["/earn"]}
        state={{
          settings: {
            networkDetails: TESTNET_NETWORK_DETAILS,
            assetsLists: {},
          },
          // Token lists already in the session, as Home leaves them.
          cache: {
            ...cacheReducer(undefined, { type: "init" }),
            icons: {},
            tokenLists: [{ assets: [] }],
            ...cache,
          },
        }}
      >
        {children}
      </Wrapper>
    ),
  });

const resolvedData = (result: { current: { state: { data: unknown } } }) =>
  result.current.state.data as ResolvedEarnTokens;

describe("useGetEarnTokensData", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockFetchAppData.mockResolvedValue(appData);
    mockFetchBalances.mockResolvedValue(balancesOf(xlmBalance));
    mockGetBlendEarnOptions.mockResolvedValue(earnOptions);
    mockGetBlendPools.mockResolvedValue(pools);
    mockResolveEarnAssetIcons.mockResolvedValue({
      [USDC_CANONICAL]: USDC_ICON,
    });
    mockFetchTokenPrices.mockResolvedValue({
      type: AppDataType.RESOLVED,
      tokenPrices: {},
    });
  });

  describe("order", () => {
    const EURC_ISSUER =
      "GB3Q6QDZYTHWT7E5PVS3W7FUT5GVAFC5KSZFFLPU25GO7VTC3NM2ZTVO";
    const BAR_ISSUER =
      "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";
    const EURC_SAC = new Asset("EURC", EURC_ISSUER).contractId(PASSPHRASE);
    const BAR_SAC = new Asset("BAR", BAR_ISSUER).contractId(PASSPHRASE);
    const FOO_SAC = new Asset("FOO", BAR_ISSUER).contractId(PASSPHRASE);
    const creditOption = (assetId: string, code: string, issuer: string) => ({
      assetId,
      symbol: code,
      name: `${code}:${issuer}`,
      decimals: 7,
      pools: [offer],
    });
    const creditBalance = (code: string, issuer: string, total: string) => ({
      token: { type: "credit_alphanum4", code, issuer: { key: issuer } },
      total: new BigNumber(total),
    });

    beforeEach(() => {
      // The catalog's order: XLM, USDC, EURC, BAR, FOO.
      mockGetBlendEarnOptions.mockResolvedValue([
        ...earnOptions,
        creditOption(EURC_SAC, "EURC", EURC_ISSUER),
        creditOption(BAR_SAC, "BAR", BAR_ISSUER),
        creditOption(FOO_SAC, "FOO", BAR_ISSUER),
      ]);
      mockFetchBalances.mockResolvedValue(
        balancesOf(
          { ...xlmBalance, total: new BigNumber("100") },
          { ...usdcBalance, total: new BigNumber("50") },
          creditBalance("EURC", EURC_ISSUER, "30"),
          creditBalance("BAR", BAR_ISSUER, "200"),
        ),
      );
    });

    it("lists the held tokens by USD value, then the unpriced ones by amount", async () => {
      mockFetchTokenPrices.mockResolvedValue({
        type: AppDataType.RESOLVED,
        tokenPrices: {
          native: { currentPrice: "0.1" },
          [USDC_CANONICAL]: { currentPrice: "1" },
          [`EURC:${EURC_ISSUER}`]: null,
        },
      });
      const { result } = renderData();

      await act(() => result.current.fetchData(true));

      // $50 USDC, $10 XLM, then 200 BAR and 30 EURC, which have no price.
      expect(resolvedData(result).held.map((row) => row.code)).toEqual([
        "USDC",
        "XLM",
        "BAR",
        "EURC",
      ]);
    });

    // The prices only order the list, so it never waits on them: on
    // testnet the session's copy is fetched again every few minutes, and on
    // mainnet a hidden token sends a request on every open.
    it("lists the wallet's tokens before their prices land, then orders them by value", async () => {
      const prices = deferred<object>();
      mockFetchTokenPrices.mockReturnValue(prices.promise);
      const { result } = renderData();

      act(() => {
        result.current.fetchData(true);
      });

      await waitFor(() =>
        expect(result.current.state.state).toBe(RequestState.SUCCESS),
      );
      expect(resolvedData(result).held.map((row) => row.code)).toEqual([
        "BAR",
        "XLM",
        "USDC",
        "EURC",
      ]);

      await act(async () =>
        prices.resolve({
          type: AppDataType.RESOLVED,
          tokenPrices: {
            native: { currentPrice: "0.1" },
            [USDC_CANONICAL]: { currentPrice: "1" },
          },
        }),
      );

      expect(resolvedData(result).held.map((row) => row.code)).toEqual([
        "USDC",
        "XLM",
        "BAR",
        "EURC",
      ]);
    });

    it("orders the wallet's tokens by the prices the session holds while fresh ones load", async () => {
      mockFetchTokenPrices.mockReturnValue(deferred().promise);
      const { result } = renderData({
        tokenPrices: {
          [PASSPHRASE]: {
            G123: {
              native: { currentPrice: "0.1" },
              [USDC_CANONICAL]: { currentPrice: "1" },
              // Older than the cache's 3 minutes: it still orders the list.
              updatedAt: 0,
            },
          },
        },
      });

      act(() => {
        result.current.fetchData(true);
      });

      await waitFor(() =>
        expect(result.current.state.state).toBe(RequestState.SUCCESS),
      );
      expect(resolvedData(result).held.map((row) => row.code)).toEqual([
        "USDC",
        "XLM",
        "BAR",
        "EURC",
      ]);
    });

    it("prices the wallet's tokens from the prices Home already loaded", async () => {
      const { result } = renderData();

      await act(() => result.current.fetchData(true));

      expect(mockFetchTokenPrices).toHaveBeenCalledWith(
        expect.objectContaining({
          publicKey: "G123",
          networkDetails: TESTNET_NETWORK_DETAILS,
          useCache: true,
        }),
      );
    });

    it("lists the held tokens by amount when no price is available", async () => {
      mockFetchTokenPrices.mockResolvedValue({
        type: AppDataType.RESOLVED,
        tokenPrices: null,
      });
      const { result } = renderData();

      await act(() => result.current.fetchData(true));

      expect(resolvedData(result).held.map((row) => row.code)).toEqual([
        "BAR",
        "XLM",
        "USDC",
        "EURC",
      ]);
    });

    it("keeps the catalog's order for the tokens the account doesn't hold", async () => {
      mockFetchBalances.mockResolvedValue(balancesOf(xlmBalance));
      mockFetchTokenPrices.mockResolvedValue({
        type: AppDataType.RESOLVED,
        tokenPrices: {
          [`FOO:${BAR_ISSUER}`]: { currentPrice: "100" },
          [USDC_CANONICAL]: { currentPrice: "1" },
        },
      });
      const { result } = renderData();

      await act(() => result.current.fetchData(true));

      expect(resolvedData(result).supported.map((row) => row.code)).toEqual([
        "USDC",
        "EURC",
        "BAR",
        "FOO",
      ]);
    });
  });

  it("reads the account, settings and balances Home already loaded", async () => {
    const { result } = renderData();

    await act(() => result.current.fetchData(true));

    expect(mockFetchAppData).toHaveBeenCalledWith(true);
    expect(mockFetchBalances).toHaveBeenCalledWith(
      "G123",
      false,
      TESTNET_NETWORK_DETAILS,
      true,
    );
  });

  it("fetches the Blend catalog alongside the balances, not after them", async () => {
    const balances = deferred<object>();
    mockFetchBalances.mockReturnValue(balances.promise);
    const { result } = renderData();

    act(() => {
      result.current.fetchData(true);
    });

    await waitFor(() => expect(mockGetBlendEarnOptions).toHaveBeenCalled());
    expect(mockGetBlendPools).toHaveBeenCalled();
    expect(result.current.state.state).toBe(RequestState.LOADING);

    await act(async () => balances.resolve(balancesOf(xlmBalance)));
    expect(result.current.state.state).toBe(RequestState.SUCCESS);
  });

  it("rates each token on supply interest alone, leaving emissions out", async () => {
    mockGetBlendEarnOptions.mockResolvedValue([
      { ...earnOptions[0], pools: [{ ...offer, emissionsSupplyApr: 0.05 }] },
    ]);
    const { result } = renderData();

    await act(() => result.current.fetchData(true));

    expect(resolvedData(result).held).toEqual([
      expect.objectContaining({ code: "XLM", apy: 0.1 }),
    ]);
  });

  it("keeps an unpriced rate unknown, not zero", async () => {
    mockGetBlendEarnOptions.mockResolvedValue([
      { ...earnOptions[0], pools: [{ ...offer, supplyApy: null }] },
    ]);
    const { result } = renderData();

    await act(() => result.current.fetchData(true));

    expect(resolvedData(result).held).toEqual([
      expect.objectContaining({ code: "XLM", apy: null }),
    ]);
  });

  it("lists a token the user has hidden as held, at its balance", async () => {
    mockFetchBalances.mockResolvedValue({
      ...balancesOf(xlmBalance),
      unfilteredBalances: [xlmBalance, usdcBalance],
    });
    const { result } = renderData();

    await act(() => result.current.fetchData(true));

    expect(resolvedData(result).held).toEqual([
      expect.objectContaining({ code: "XLM" }),
      expect.objectContaining({ code: "USDC", total: "5", hasTrustline: true }),
    ]);
    expect(resolvedData(result).supported).toEqual([]);
  });

  it("lists the tokens without waiting for icons, then fills them in", async () => {
    const icons = deferred<Record<string, string | null>>();
    mockResolveEarnAssetIcons.mockReturnValue(icons.promise);
    const { result } = renderData();

    await act(() => result.current.fetchData(true));

    expect(result.current.state.state).toBe(RequestState.SUCCESS);
    expect(resolvedData(result).held.map((row) => row.code)).toEqual(["XLM"]);
    expect(resolvedData(result).supported).toEqual([
      expect.objectContaining({ code: "USDC", iconUrl: undefined }),
    ]);

    await act(async () => icons.resolve({ [USDC_CANONICAL]: USDC_ICON }));

    expect(resolvedData(result).supported[0].iconUrl).toBe(USDC_ICON);
  });

  it("doesn't wait on icons for held tokens either", async () => {
    const icons = deferred<Record<string, string | null>>();
    mockResolveEarnAssetIcons.mockReturnValue(icons.promise);
    mockFetchBalances.mockResolvedValue(balancesOf(xlmBalance, usdcBalance));
    const { result } = renderData();

    await act(() => result.current.fetchData(true));

    // The balances fetch resolves no icons: a held token's icon lookup can
    // take seconds (the issuer's home domain, then its stellar.toml).
    expect(mockUseGetBalancesOptions).toHaveBeenCalledWith(
      expect.objectContaining({ includeIcons: false }),
    );
    expect(result.current.state.state).toBe(RequestState.SUCCESS);
    expect(resolvedData(result).held).toEqual([
      expect.objectContaining({ code: "XLM" }),
      expect.objectContaining({ code: "USDC", iconUrl: undefined }),
    ]);

    await act(async () => icons.resolve({ [USDC_CANONICAL]: USDC_ICON }));

    expect(resolvedData(result).held[1].iconUrl).toBe(USDC_ICON);
  });

  it("shows icons the session has already resolved straight away", async () => {
    const icons = deferred<Record<string, string | null>>();
    mockResolveEarnAssetIcons.mockReturnValue(icons.promise);
    const { result } = renderHook(() => useGetEarnTokensData(), {
      wrapper: ({ children }: { children: React.ReactNode }) => (
        <Wrapper
          routes={["/earn"]}
          state={{
            settings: {
              networkDetails: TESTNET_NETWORK_DETAILS,
              assetsLists: {},
            },
            cache: {
              ...cacheReducer(undefined, { type: "init" }),
              icons: { [USDC_CANONICAL]: USDC_ICON },
              tokenLists: [{ assets: [] }],
            },
          }}
        >
          {children}
        </Wrapper>
      ),
    });

    await act(() => result.current.fetchData(true));

    expect(resolvedData(result).supported[0].iconUrl).toBe(USDC_ICON);
    expect(mockResolveEarnAssetIcons).not.toHaveBeenCalled();
  });

  it("keeps the list on screen while it refreshes", async () => {
    const { result } = renderData();
    await act(() => result.current.fetchData(true));

    const balances = deferred<object>();
    mockFetchBalances.mockReturnValue(balances.promise);
    act(() => {
      result.current.fetchData(false);
    });

    expect(result.current.state.state).toBe(RequestState.SUCCESS);
    expect(resolvedData(result).supported.map((row) => row.code)).toEqual([
      "USDC",
    ]);

    // The swap that triggered the refresh bought USDC.
    await act(async () =>
      balances.resolve(balancesOf(xlmBalance, usdcBalance)),
    );

    expect(mockFetchBalances).toHaveBeenLastCalledWith(
      "G123",
      false,
      TESTNET_NETWORK_DETAILS,
      false,
    );
    expect(resolvedData(result).held.map((row) => row.code)).toEqual([
      "XLM",
      "USDC",
    ]);
  });

  it("keeps the list when a refresh fails", async () => {
    const { result } = renderData();
    await act(() => result.current.fetchData(true));

    mockFetchBalances.mockRejectedValue(new Error("network down"));
    await act(async () => {
      await expect(result.current.fetchData(false)).rejects.toThrow();
    });

    expect(result.current.state.state).toBe(RequestState.SUCCESS);
    expect(resolvedData(result).supported.map((row) => row.code)).toEqual([
      "USDC",
    ]);
  });

  it("shows the error state when the first load fails", async () => {
    mockGetBlendEarnOptions.mockRejectedValue(new Error("backend down"));
    const { result } = renderData();

    await act(async () => {
      await expect(result.current.fetchData(true)).rejects.toThrow();
    });

    expect(result.current.state.state).toBe(RequestState.ERROR);
  });

  it("doesn't let a slow icon lookup put back a list a refresh replaced", async () => {
    const firstIcons = deferred<Record<string, string | null>>();
    mockResolveEarnAssetIcons.mockReturnValueOnce(firstIcons.promise);
    const { result } = renderData();
    await act(() => result.current.fetchData(true));

    // The refresh finds USDC held, so no row needs an icon lookup.
    mockFetchBalances.mockResolvedValue(balancesOf(xlmBalance, usdcBalance));
    await act(() => result.current.fetchData(false));
    expect(resolvedData(result).held.map((row) => row.code)).toEqual([
      "XLM",
      "USDC",
    ]);

    await act(async () => firstIcons.resolve({ [USDC_CANONICAL]: USDC_ICON }));

    expect(resolvedData(result).held.map((row) => row.code)).toEqual([
      "XLM",
      "USDC",
    ]);
    expect(resolvedData(result).supported).toEqual([]);
  });

  // Home reads the catalog into the session cache, so the picker opens with
  // no spinner, then reads it again for the latest rates.
  describe("with the catalog Home read", () => {
    const cachedCatalog = {
      earnPools: { [NETWORKS.TESTNET]: { pools, updatedAt: 0 } },
      earnOptions: {
        [NETWORKS.TESTNET]: { options: earnOptions, updatedAt: 0 },
      },
    };
    const withRate = (supplyApy: number) =>
      earnOptions.map((option) => ({
        ...option,
        pools: [{ ...offer, supplyApy }],
      }));
    const usdcRow = (result: { current: { state: { data: unknown } } }) =>
      resolvedData(result).supported.find((row) => row.code === "USDC")!;

    it("lists it straight away", async () => {
      mockGetBlendEarnOptions.mockReturnValue(deferred().promise);
      const { result } = renderData(cachedCatalog);

      await act(() => result.current.fetchData(true));

      expect(result.current.state.state).toBe(RequestState.SUCCESS);
      expect(usdcRow(result).apy).toBe(0.1);
    });

    it("updates the rates in place once its re-read lands", async () => {
      const reread = deferred<unknown>();
      mockGetBlendEarnOptions.mockReturnValue(reread.promise);
      const { result } = renderData(cachedCatalog);
      await act(() => result.current.fetchData(true));

      await act(async () => reread.resolve(withRate(0.2)));

      expect(result.current.state.state).toBe(RequestState.SUCCESS);
      expect(usdcRow(result).apy).toBe(0.2);
    });

    it("keeps the list when its re-read fails", async () => {
      const reread = deferred<unknown>();
      mockGetBlendEarnOptions.mockReturnValue(reread.promise);
      const { result } = renderData(cachedCatalog);
      await act(() => result.current.fetchData(true));

      await act(async () => reread.reject(new Error("backend down")));

      expect(result.current.state.state).toBe(RequestState.SUCCESS);
      expect(usdcRow(result).apy).toBe(0.1);
    });

    // An icon lookup that started with the cached rows must not put back
    // their older rates when it lands.
    it("fills icons onto the refreshed rows", async () => {
      const firstIcons = deferred<Record<string, string | null>>();
      mockResolveEarnAssetIcons
        .mockReturnValueOnce(firstIcons.promise)
        .mockReturnValueOnce(deferred().promise);
      const reread = deferred<unknown>();
      mockGetBlendEarnOptions.mockReturnValue(reread.promise);
      const { result } = renderData(cachedCatalog);
      await act(() => result.current.fetchData(true));

      await act(async () => reread.resolve(withRate(0.2)));
      await act(async () =>
        firstIcons.resolve({ [USDC_CANONICAL]: USDC_ICON }),
      );

      expect(usdcRow(result).apy).toBe(0.2);
      expect(usdcRow(result).iconUrl).toBe(USDC_ICON);
    });

    // The prices and the re-read land on their own, in either order, and
    // neither may undo the other.
    describe("and the prices landing apart from its re-read", () => {
      const heldCodes = (result: { current: { state: { data: unknown } } }) =>
        resolvedData(result).held.map((row) => row.code);
      const heldUsdc = (result: { current: { state: { data: unknown } } }) =>
        resolvedData(result).held.find((row) => row.code === "USDC")!;
      // 5 USDC at $100 is worth more than 100 XLM at $0.10.
      const pricesLanded = {
        type: AppDataType.RESOLVED,
        tokenPrices: {
          native: { currentPrice: "0.1" },
          [USDC_CANONICAL]: { currentPrice: "100" },
        },
      };

      let prices: ReturnType<typeof deferred<object>>;
      let reread: ReturnType<typeof deferred<unknown>>;
      beforeEach(() => {
        prices = deferred<object>();
        reread = deferred<unknown>();
        mockFetchTokenPrices.mockReturnValue(prices.promise);
        mockGetBlendEarnOptions.mockReturnValue(reread.promise);
        mockFetchBalances.mockResolvedValue(
          balancesOf(xlmBalance, usdcBalance),
        );
      });

      const showList = async () => {
        const rendered = renderData(cachedCatalog);
        act(() => {
          rendered.result.current.fetchData(true);
        });
        await waitFor(() =>
          expect(rendered.result.current.state.state).toBe(
            RequestState.SUCCESS,
          ),
        );
        // By amount until the prices land.
        expect(heldCodes(rendered.result)).toEqual(["XLM", "USDC"]);
        return rendered.result;
      };

      it("keeps the latest rates when the prices land after the re-read", async () => {
        const result = await showList();

        await act(async () => reread.resolve(withRate(0.2)));
        await act(async () => prices.resolve(pricesLanded));

        expect(heldCodes(result)).toEqual(["USDC", "XLM"]);
        expect(heldUsdc(result).apy).toBe(0.2);
      });

      it("keeps the value order when the re-read lands after the prices", async () => {
        const result = await showList();

        await act(async () => prices.resolve(pricesLanded));
        await act(async () => reread.resolve(withRate(0.2)));

        expect(heldCodes(result)).toEqual(["USDC", "XLM"]);
        expect(heldUsdc(result).apy).toBe(0.2);
      });
    });
  });

  // Opened before Home's read landed: one request, not two.
  it("waits on a catalog read already in flight instead of starting another", async () => {
    const homeRead = deferred<unknown>();
    mockGetBlendEarnOptions.mockReturnValue(homeRead.promise);
    const { result } = renderData();
    const homeCatalog = readEarnCatalog({
      store: getTestStore()!,
      networkDetails: TESTNET_NETWORK_DETAILS,
    });

    let load: Promise<unknown> = Promise.resolve();
    act(() => {
      load = result.current.fetchData(true);
    });
    await act(async () => {
      homeRead.resolve(earnOptions);
      await Promise.all([homeCatalog, load]);
    });

    expect(mockGetBlendEarnOptions).toHaveBeenCalledTimes(1);
    expect(mockGetBlendPools).toHaveBeenCalledTimes(1);
    expect(result.current.state.state).toBe(RequestState.SUCCESS);
  });
});
