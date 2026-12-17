import React from "react";
import { Provider } from "react-redux";
import { renderHook, act } from "@testing-library/react";
import {
  getSettledRowValue,
  resetSettledRowValuesForTests,
  useGetWalletsData,
} from "../useGetWalletsData";
import {
  makeDummyStore,
  mockBalances,
  TEST_CANONICAL,
  TEST_PUBLIC_KEY,
  mockAccounts,
} from "popup/__testHelpers__";
import { reducer as remoteConfigReducer } from "popup/ducks/remoteConfig";

// Flags settled, as in a running popup once `fetchFeatureFlags` has resolved.
const SETTLED_REMOTE_CONFIG = {
  ...remoteConfigReducer(undefined, { type: "@@init" }),
  isInitialized: true,
};
import { RequestState } from "constants/request";
import * as ApiInternal from "@shared/api/internal";
import * as Blend from "@shared/api/helpers/blend";
import { TEST_REMOTE_CONFIG } from "popup/__testHelpers__";
import { saveAccount } from "popup/ducks/accountServices";
import { AssetVisibility } from "@shared/api/types";
import {
  MAINNET_NETWORK_DETAILS,
  TESTNET_NETWORK_DETAILS,
} from "@shared/constants/stellar";
import { AppDataType } from "helpers/hooks/useGetAppData";
import { APPLICATION_STATE } from "@shared/constants/applicationState";

jest.mock("@shared/api/helpers/blend", () => ({
  ...jest.requireActual("@shared/api/helpers/blend"),
  getBlendPositionsBatch: jest.fn(),
}));

jest.mock("@shared/api/internal", () => ({
  ...jest.requireActual("@shared/api/internal"),
  getAccountBalances: jest.fn(),
  getAssetIcons: jest.fn().mockResolvedValue({}),
  getHiddenAssets: jest.fn().mockResolvedValue({ hiddenAssets: [] }),
  getAssetDomains: jest.fn().mockResolvedValue({
    GCK3D3V2XNLLKRFGFFFDEJXA4O2J4X36HET2FE446AV3M4U7DPHO3PEM: "example2.com",
  }),
  getTokenPrices: jest.fn().mockResolvedValue({
    native: {
      currentPrice: "1",
      percentagePriceChange24h: ".5",
    },
    "USDC:GCK3D3V2XNLLKRFGFFFDEJXA4O2J4X36HET2FE446AV3M4U7DPHO3PEM": {
      currentPrice: "2",
      percentagePriceChange24h: ".25",
    },
  }),
}));

describe("useGetWalletsData", () => {
  afterEach(() => {
    jest.clearAllMocks();
    resetSettledRowValuesForTests();
  });

  afterAll(() => {
    jest.resetAllMocks();
  });

  const publicKey = TEST_PUBLIC_KEY;

  const cachedBalanceData = {
    isFunded: true,
    subentryCount: 3,
    error: undefined,
    balances: mockBalances.balances,
  };

  const tokenListData = [{ id: "example-token-list" }];
  const canonicalKey = "XLM:GABCDEF";
  const cachedIcons = {
    [canonicalKey]: "https://cached/icon/url.png",
  };

  const testCanonicalIssuer = TEST_CANONICAL.split(":")[1];
  const preloadedState = {
    auth: {
      publicKey: TEST_PUBLIC_KEY,
      hasPrivateKey: true,
      allAccounts: mockAccounts,
      applicationState: APPLICATION_STATE.MNEMONIC_PHRASE_CONFIRMED,
    },
    cache: {
      balanceData: {
        [TESTNET_NETWORK_DETAILS.network]: { [publicKey]: cachedBalanceData },
      },
      icons: cachedIcons,
      tokenLists: tokenListData,
      homeDomains: {
        [testCanonicalIssuer]: "example.com",
        GCK3D3V2XNLLKRFGFFFDEJXA4O2J4X36HET2FE446AV3M4U7DPHO3PEM: "example.com",
      },
    },
    settings: {
      assetsLists: [],
      networkDetails: TESTNET_NETWORK_DETAILS,
    },
  };

  it("should return wallets data on Testnet", async () => {
    const store = makeDummyStore(preloadedState);
    const Wrapper =
      (store: ReturnType<typeof makeDummyStore>) =>
      ({ children }: { children: React.ReactNode }) => (
        <Provider store={store}>{children}</Provider>
      );

    const { result } = renderHook(() => useGetWalletsData(), {
      wrapper: Wrapper(store),
    });
    await act(async () => {
      await result.current.fetchData();
    });
    expect(result.current.state.state).toBe<RequestState>(RequestState.SUCCESS);
    // Nothing is fetched off Mainnet, but every account still gets a label so
    // the row never has to interpret a missing entry.
    expect(result.current.state.data).toEqual({
      publicKey,
      allAccounts: mockAccounts,
      accountValue: { G1: "$0.00", G2: "$0.00", L1: "$0.00" },
      isFetchingTokenPrices: false,
      type: AppDataType.RESOLVED,
      applicationState: APPLICATION_STATE.MNEMONIC_PHRASE_CONFIRMED,
    });
  });
  it("should return wallets data and token prices on Mainnet", async () => {
    const mainnetPreloadedState = {
      remoteConfig: SETTLED_REMOTE_CONFIG,
      auth: {
        publicKey: "G1",
        hasPrivateKey: true,
        allAccounts: [{ publicKey: "G1" }],
        applicationState: APPLICATION_STATE.MNEMONIC_PHRASE_CONFIRMED,
      },
      cache: {
        balanceData: {
          [MAINNET_NETWORK_DETAILS.network]: {
            ["G1"]: { ...cachedBalanceData, updatedAt: Date.now() },
          },
        },
        icons: cachedIcons,
        tokenLists: tokenListData,
        homeDomains: {
          [testCanonicalIssuer]: "example.com",
          GCK3D3V2XNLLKRFGFFFDEJXA4O2J4X36HET2FE446AV3M4U7DPHO3PEM:
            "example.com",
        },
        tokenPrices: {},
      },
      settings: {
        assetsLists: [],
        networkDetails: MAINNET_NETWORK_DETAILS,
      },
    };
    const store = makeDummyStore(mainnetPreloadedState);
    const Wrapper =
      (store: ReturnType<typeof makeDummyStore>) =>
      ({ children }: { children: React.ReactNode }) => (
        <Provider store={store}>{children}</Provider>
      );

    const { result } = renderHook(() => useGetWalletsData(), {
      wrapper: Wrapper(store),
    });
    await act(async () => {
      await result.current.fetchData(true);
    });
    expect(result.current.state.state).toBe<RequestState>(RequestState.SUCCESS);
    expect(result.current.state.data).toEqual({
      accountValue: {
        G1: "$250.00",
      },
      publicKey: "G1",
      allAccounts: [{ publicKey: "G1" }],
      isFetchingTokenPrices: false,
      type: AppDataType.RESOLVED,
      applicationState: APPLICATION_STATE.MNEMONIC_PHRASE_CONFIRMED,
    });
  });
  it("leaves each account's own hidden assets out of its total on Mainnet", async () => {
    // G1 hid USDC, G2 hid nothing. XLM is never hidden.
    const hiddenAssetsFor = async ({ publicKey }: { publicKey?: string }) => ({
      hiddenAssets: (publicKey === "G1"
        ? {
            "USDC:GCK3D3V2XNLLKRFGFFFDEJXA4O2J4X36HET2FE446AV3M4U7DPHO3PEM":
              "hidden",
            native: "hidden",
          }
        : {}) as Record<string, AssetVisibility>,
      error: "",
    });
    // Once per account, so other tests keep the default
    const getHiddenAssetsSpy = jest
      .spyOn(ApiInternal, "getHiddenAssets")
      .mockImplementationOnce(hiddenAssetsFor)
      .mockImplementationOnce(hiddenAssetsFor);
    const store = makeDummyStore({
      remoteConfig: SETTLED_REMOTE_CONFIG,
      auth: {
        publicKey: "G1",
        hasPrivateKey: true,
        allAccounts: [{ publicKey: "G1" }, { publicKey: "G2" }],
        applicationState: APPLICATION_STATE.MNEMONIC_PHRASE_CONFIRMED,
      },
      cache: {
        balanceData: {
          [MAINNET_NETWORK_DETAILS.network]: {
            G1: { ...cachedBalanceData, updatedAt: Date.now() },
            G2: { ...cachedBalanceData, updatedAt: Date.now() },
          },
        },
        icons: cachedIcons,
        tokenLists: tokenListData,
        homeDomains: {},
        tokenPrices: {},
      },
      settings: {
        assetsLists: [],
        networkDetails: MAINNET_NETWORK_DETAILS,
      },
    });
    const { result } = renderHook(() => useGetWalletsData(), {
      wrapper: ({ children }: { children: React.ReactNode }) => (
        <Provider store={store}>{children}</Provider>
      ),
    });

    await act(async () => {
      await result.current.fetchData(true);
    });

    // G1: XLM only (50 x $1). G2: XLM + USDC (100 x $2).
    expect(
      (result.current.state.data as { accountValue: Record<string, string> })
        .accountValue,
    ).toEqual({ G1: "$50.00", G2: "$250.00" });
    // One read per account
    expect(getHiddenAssetsSpy).toHaveBeenCalledTimes(2);
    ["G1", "G2"].forEach((publicKey) =>
      expect(getHiddenAssetsSpy).toHaveBeenCalledWith({
        activePublicKey: "G1",
        publicKey,
        network: MAINNET_NETWORK_DETAILS.network,
      }),
    );
  });

  it("should return wallets data and token prices on Mainnet in batches", async () => {
    const getTokenPricesSpy = jest.spyOn(ApiInternal, "getTokenPrices");
    const mainnetPreloadedState = {
      remoteConfig: SETTLED_REMOTE_CONFIG,
      auth: {
        publicKey: "G1",
        hasPrivateKey: true,
        allAccounts: [
          { publicKey: "G1" },
          { publicKey: "G2" },
          { publicKey: "G3" },
          { publicKey: "G4" },
          { publicKey: "G5" },
          { publicKey: "G6" },
          { publicKey: "G7" },
        ],
        applicationState: APPLICATION_STATE.MNEMONIC_PHRASE_CONFIRMED,
      },
      cache: {
        balanceData: {
          [MAINNET_NETWORK_DETAILS.network]: {
            ["G1"]: { ...cachedBalanceData, updatedAt: Date.now() },
            ["G2"]: { ...cachedBalanceData, updatedAt: Date.now() },
            ["G3"]: { ...cachedBalanceData, updatedAt: Date.now() },
            ["G4"]: { ...cachedBalanceData, updatedAt: Date.now() },
            ["G5"]: { ...cachedBalanceData, updatedAt: Date.now() },
            ["G6"]: { ...cachedBalanceData, updatedAt: Date.now() },
            ["G7"]: { ...cachedBalanceData, updatedAt: Date.now() },
          },
        },
        icons: cachedIcons,
        tokenLists: tokenListData,
        homeDomains: {
          [testCanonicalIssuer]: "example.com",
          GCK3D3V2XNLLKRFGFFFDEJXA4O2J4X36HET2FE446AV3M4U7DPHO3PEM:
            "example.com",
        },
        tokenPrices: {},
      },
      settings: {
        assetsLists: [],
        networkDetails: MAINNET_NETWORK_DETAILS,
      },
    };
    const store = makeDummyStore(mainnetPreloadedState);
    const Wrapper =
      (store: ReturnType<typeof makeDummyStore>) =>
      ({ children }: { children: React.ReactNode }) => (
        <Provider store={store}>{children}</Provider>
      );

    const { result } = renderHook(() => useGetWalletsData(), {
      wrapper: Wrapper(store),
    });

    await act(async () => {
      await result.current.fetchData(true);
    });
    expect(result.current.state.state).toBe<RequestState>(RequestState.SUCCESS);
    expect(getTokenPricesSpy).toHaveBeenCalledWith(
      [
        "native",
        "DT:CCXVDIGMR6WTXZQX2OEVD6YM6AYCYPXPQ7YYH6OZMRS7U6VD3AVHNGBJ",
        "USDC:GCK3D3V2XNLLKRFGFFFDEJXA4O2J4X36HET2FE446AV3M4U7DPHO3PEM",
      ],
      MAINNET_NETWORK_DETAILS,
    );
    expect(result.current.state.data).toEqual({
      accountValue: {
        G1: "$250.00",
        G2: "$250.00",
        G3: "$250.00",
        G4: "$250.00",
        G5: "$250.00",
        G6: "$250.00",
        G7: "$250.00",
      },
      publicKey: "G1",
      allAccounts: [
        { publicKey: "G1" },
        { publicKey: "G2" },
        { publicKey: "G3" },
        { publicKey: "G4" },
        { publicKey: "G5" },
        { publicKey: "G6" },
        { publicKey: "G7" },
      ],
      isFetchingTokenPrices: false,
      type: AppDataType.RESOLVED,
      applicationState: APPLICATION_STATE.MNEMONIC_PHRASE_CONFIRMED,
    });
  });
});

describe("useGetWalletsData with positions", () => {
  const mockedBatch = Blend.getBlendPositionsBatch as jest.Mock;
  const cachedBalances = {
    isFunded: true,
    subentryCount: 3,
    error: undefined,
    balances: mockBalances.balances,
  };
  // The balances are worth $250 (see the Mainnet test above).
  const poolWith = (usd: number) => ({
    protocol: "blend",
    id: "POOL",
    name: "Pool",
    netUsd: usd,
    suppliedUsd: usd,
    borrowedUsd: 0,
    netApy: null,
    blend: { supply: [{ usdValue: usd }], borrow: [] },
  });
  const emptyPositions = (address: string) => ({
    address,
    totalValueUsd: null,
    netApy: null,
    positions: [],
    backstop: [],
  });
  const keysOf = (count: number) =>
    Array.from({ length: count }, (_, index) => `G${index + 1}`);

  const setup = ({
    count,
    isPositionsEnabled = true,
    cached = keysOf(count),
    networkDetails = MAINNET_NETWORK_DETAILS,
  }: {
    count: number;
    isPositionsEnabled?: boolean;
    cached?: string[];
    networkDetails?: typeof MAINNET_NETWORK_DETAILS;
  }) => {
    const keys = keysOf(count);
    const store = makeDummyStore({
      remoteConfig: {
        ...TEST_REMOTE_CONFIG,
        positions_enabled: isPositionsEnabled,
      },
      auth: {
        publicKey: "G1",
        hasPrivateKey: true,
        allAccounts: keys.map((key) => ({ publicKey: key })),
        applicationState: APPLICATION_STATE.MNEMONIC_PHRASE_CONFIRMED,
      },
      cache: {
        balanceData: {
          [networkDetails.network]: Object.fromEntries(
            cached.map((key) => [
              key,
              { ...cachedBalances, updatedAt: Date.now() },
            ]),
          ),
        },
        icons: {},
        tokenLists: [],
        homeDomains: {},
        tokenPrices: {},
      },
      settings: {
        assetsLists: [],
        networkDetails,
      },
    });
    const hook = renderHook(() => useGetWalletsData(), {
      wrapper: ({ children }: { children: React.ReactNode }) => (
        <Provider store={store}>{children}</Provider>
      ),
    });
    return { ...hook, store };
  };

  const accountValueOf = (
    result: ReturnType<typeof setup>["result"],
  ): Record<string, string | null> | undefined =>
    (
      result.current.state.data as {
        accountValue?: Record<string, string | null>;
      } | null
    )?.accountValue;

  beforeEach(() => {
    resetSettledRowValuesForTests();
    // The suite above resets the module mocks when it ends.
    (ApiInternal.getTokenPrices as jest.Mock).mockResolvedValue({
      native: { currentPrice: "1", percentagePriceChange24h: ".5" },
      "USDC:GCK3D3V2XNLLKRFGFFFDEJXA4O2J4X36HET2FE446AV3M4U7DPHO3PEM": {
        currentPrice: "2",
        percentagePriceChange24h: ".25",
      },
    });
    (ApiInternal.getHiddenAssets as jest.Mock).mockResolvedValue({
      hiddenAssets: {},
    });
    mockedBatch.mockReset();
    mockedBatch.mockImplementation(
      async ({ publicKeys }: { publicKeys: string[] }) =>
        Object.fromEntries(publicKeys.map((key) => [key, emptyPositions(key)])),
    );
  });

  it("makes one positions request per batch of 6", async () => {
    const { result } = setup({ count: 13 });

    await act(async () => {
      await result.current.fetchData(true);
    });

    expect(mockedBatch.mock.calls.map(([params]) => params.publicKeys)).toEqual(
      [keysOf(13).slice(0, 6), keysOf(13).slice(6, 12), ["G13"]],
    );
  });

  it("includes positions in each row", async () => {
    mockedBatch.mockImplementation(
      async ({ publicKeys }: { publicKeys: string[] }) =>
        Object.fromEntries(
          publicKeys.map((key) => [
            key,
            key === "G2"
              ? { ...emptyPositions(key), positions: [poolWith(100)] }
              : emptyPositions(key),
          ]),
        ),
    );
    const { result } = setup({ count: 3 });

    await act(async () => {
      await result.current.fetchData(true);
    });

    expect(accountValueOf(result)).toEqual({
      G1: "$250.00",
      G2: "$350.00",
      G3: "$250.00",
    });
  });

  it("a failed positions batch leaves its rows at their tokens figure and the other batches whole", async () => {
    mockedBatch
      .mockRejectedValueOnce(new Error("positions down"))
      .mockImplementationOnce(
        async ({ publicKeys }: { publicKeys: string[] }) =>
          Object.fromEntries(
            publicKeys.map((key) => [
              key,
              { ...emptyPositions(key), positions: [poolWith(100)] },
            ]),
          ),
      );
    const { result } = setup({ count: 7 });

    await act(async () => {
      await result.current.fetchData(true);
    });

    expect(accountValueOf(result)).toEqual({
      G1: "$250.00",
      G2: "$250.00",
      G3: "$250.00",
      G4: "$250.00",
      G5: "$250.00",
      G6: "$250.00",
      G7: "$350.00",
    });
  });

  it("shimmers a batch's rows until its tokens and positions both settle, then shows them in one update", async () => {
    let settle!: (value: Record<string, unknown>) => void;
    const pending = new Promise<Record<string, unknown>>((resolve) => {
      settle = resolve;
    });
    mockedBatch.mockImplementationOnce(() => pending);
    const { result } = setup({ count: 2 });

    let fetching!: Promise<unknown>;
    await act(async () => {
      fetching = result.current.fetchData(true);
      // Let the tokens settle; the positions are still out.
      await new Promise((resolve) => setTimeout(resolve, 50));
    });

    // The rows are known, none has a label, and they are still loading.
    expect(result.current.state.state).toBe<RequestState>(RequestState.SUCCESS);
    expect(accountValueOf(result)).toEqual({});
    expect(
      (result.current.state.data as { isFetchingTokenPrices: boolean })
        .isFetchingTokenPrices,
    ).toBe(true);

    await act(async () => {
      settle({ G1: emptyPositions("G1"), G2: emptyPositions("G2") });
      await fetching;
    });

    expect(accountValueOf(result)).toEqual({ G1: "$250.00", G2: "$250.00" });
  });

  it("shows -- for a row it can't count", async () => {
    // G2 has no cached balances, and the read fails.
    (ApiInternal.getAccountBalances as jest.Mock).mockRejectedValueOnce(
      new Error("balances down"),
    );
    const { result } = setup({ count: 2, cached: ["G1"] });

    await act(async () => {
      await result.current.fetchData(true);
    });

    expect(accountValueOf(result)).toEqual({ G1: "$250.00", G2: "--" });
  });

  it("asks for no positions where they aren't offered", async () => {
    const { result } = setup({ count: 3, isPositionsEnabled: false });

    await act(async () => {
      await result.current.fetchData(true);
    });

    expect(mockedBatch).not.toHaveBeenCalled();
    expect(accountValueOf(result)).toEqual({
      G1: "$250.00",
      G2: "$250.00",
      G3: "$250.00",
    });
  });

  const holdFirstPositionsRead = () => {
    let settle!: (value: Record<string, unknown>) => void;
    const pending = new Promise<Record<string, unknown>>((resolve) => {
      settle = resolve;
    });
    mockedBatch.mockImplementationOnce(() => pending);
    return () =>
      settle({
        G1: { ...emptyPositions("G1"), positions: [poolWith(100)] },
        G2: { ...emptyPositions("G2"), positions: [poolWith(100)] },
      });
  };

  it("an older run's late batches don't overwrite a newer run", async () => {
    const releaseFirst = holdFirstPositionsRead();
    const { result } = setup({ count: 2 });

    let first!: Promise<unknown>;
    await act(async () => {
      first = result.current.fetchData(true);
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    await act(async () => {
      await result.current.fetchData(true);
    });
    expect(accountValueOf(result)).toEqual({ G1: "$250.00", G2: "$250.00" });

    await act(async () => {
      releaseFirst();
      await first;
    });

    // The older run's figures ($350) never land, nor are they kept.
    expect(accountValueOf(result)).toEqual({ G1: "$250.00", G2: "$250.00" });
    expect(result.current.state.state).toBe<RequestState>(RequestState.SUCCESS);
    expect(getSettledRowValue(MAINNET_NETWORK_DETAILS, "G1")).toBe("$250.00");
  });

  const isFetchingOf = (result: ReturnType<typeof setup>["result"]) =>
    (result.current.state.data as { isFetchingTokenPrices: boolean })
      .isFetchingTokenPrices;

  // Opens the sheet once, as an earlier open, and closes it.
  const openAndSettle = async (options: Parameters<typeof setup>[0]) => {
    const { result, unmount } = setup(options);
    await act(async () => {
      await result.current.fetchData(true);
    });
    unmount();
  };

  it("a reopen starts from the last settled values, without shimmer, and updates them as batches land", async () => {
    await openAndSettle({ count: 2 });

    const releaseRead = holdFirstPositionsRead();
    const { result } = setup({ count: 2 });
    let reading!: Promise<unknown>;
    await act(async () => {
      reading = result.current.fetchData(true);
      await new Promise((resolve) => setTimeout(resolve, 50));
    });

    // Still reading, but every row already has its value.
    expect(isFetchingOf(result)).toBe(true);
    expect(accountValueOf(result)).toEqual({ G1: "$250.00", G2: "$250.00" });

    await act(async () => {
      releaseRead();
      await reading;
    });

    // Both now hold a $100 position.
    expect(accountValueOf(result)).toEqual({ G1: "$350.00", G2: "$350.00" });
    expect(getSettledRowValue(MAINNET_NETWORK_DETAILS, "G2")).toBe("$350.00");
  });

  it("a row with no settled value yet shimmers until its batch lands", async () => {
    await openAndSettle({ count: 1 });

    const releaseRead = holdFirstPositionsRead();
    const { result } = setup({ count: 2 });
    let reading!: Promise<unknown>;
    await act(async () => {
      reading = result.current.fetchData(true);
      await new Promise((resolve) => setTimeout(resolve, 50));
    });

    // G2, added since, has no value: its row shimmers.
    expect(isFetchingOf(result)).toBe(true);
    expect(accountValueOf(result)).toEqual({ G1: "$250.00" });

    await act(async () => {
      releaseRead();
      await reading;
    });
    expect(accountValueOf(result)).toEqual({ G1: "$350.00", G2: "$350.00" });
  });

  it("doesn't start a row from a value read on another network", async () => {
    await openAndSettle({ count: 2 });

    // Same passphrase (so priced), another network. Positions aren't offered
    // there, so the read is held at G1's hidden assets instead.
    const otherNetwork = {
      ...MAINNET_NETWORK_DETAILS,
      network: "STANDALONE",
      networkName: "Custom mainnet",
    };
    let releaseRead!: () => void;
    (ApiInternal.getHiddenAssets as jest.Mock).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          releaseRead = () => resolve({ hiddenAssets: {} });
        }),
    );
    const { result } = setup({ count: 2, networkDetails: otherNetwork });
    let reading!: Promise<unknown>;
    await act(async () => {
      reading = result.current.fetchData(true);
      await new Promise((resolve) => setTimeout(resolve, 50));
    });

    expect(isFetchingOf(result)).toBe(true);
    expect(accountValueOf(result)).toEqual({});
    expect(getSettledRowValue(otherNetwork, "G1")).toBeUndefined();
    expect(getSettledRowValue(TESTNET_NETWORK_DETAILS, "G1")).toBeUndefined();

    await act(async () => {
      releaseRead();
      await reading;
    });
    // Each network keeps its own.
    expect(accountValueOf(result)).toEqual({ G1: "$250.00", G2: "$250.00" });
    expect(getSettledRowValue(otherNetwork, "G1")).toBe("$250.00");
    expect(getSettledRowValue(MAINNET_NETWORK_DETAILS, "G1")).toBe("$250.00");
  });

  it("after a switch, the old account's row never shows Home's total", async () => {
    const releaseFirst = holdFirstPositionsRead();
    const { result, store } = setup({ count: 2 });

    let first!: Promise<unknown>;
    await act(async () => {
      first = result.current.fetchData(true);
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    // The switch lands while the first read's batch is still out.
    await act(async () => {
      store.dispatch(
        saveAccount({
          publicKey: "G2",
          hasPrivateKey: true,
          applicationState: APPLICATION_STATE.MNEMONIC_PHRASE_CONFIRMED,
          allAccounts: [{ publicKey: "G1" }, { publicKey: "G2" }],
          bipPath: "",
          tokenIdList: [],
        }),
      );
    });
    await act(async () => {
      await result.current.fetchData(true);
    });
    await act(async () => {
      releaseFirst();
      await first;
    });

    // The sheet reads the active account from the data: it stays the new one.
    expect((result.current.state.data as { publicKey: string }).publicKey).toBe(
      "G2",
    );
  });
});
