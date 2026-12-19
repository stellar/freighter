import React from "react";
import { Provider } from "react-redux";
import { renderHook, act } from "@testing-library/react";
import {
  useGetBalances,
  RequestState,
  AccountBalances,
} from "../hooks/useGetBalances";
import { getAccountBalances, getHiddenAssets } from "@shared/api/internal";
import { makeDummyStore, TEST_PUBLIC_KEY } from "popup/__testHelpers__";
import {
  fetchFeatureFlags,
  reducer as remoteConfigReducer,
} from "popup/ducks/remoteConfig";
import {
  MAINNET_NETWORK_DETAILS,
  TESTNET_NETWORK_DETAILS,
} from "@shared/constants/stellar";
import { getIconUrlFromIssuer } from "@shared/api/helpers/getIconUrlFromIssuer";
import { getCombinedAssetListData } from "@shared/api/helpers/token-list";
import { sortBalances } from "popup/helpers/account";

jest.mock("@shared/api/internal", () => ({
  ...jest.requireActual("@shared/api/internal"),
  getAccountBalances: jest.fn(),
  getHiddenAssets: jest.fn().mockResolvedValue({ hiddenAssets: [] }),
}));
jest.mock("@shared/api/helpers/getIconUrlFromIssuer", () => ({
  ...jest.requireActual("@shared/api/internal"),
  getIconUrlFromIssuer: jest.fn(),
}));
jest.mock("@shared/api/helpers/token-list", () => ({
  getCombinedAssetListData: jest.fn().mockResolvedValue([]),
}));
jest.mock("popup/helpers/account", () => ({
  sortBalances: jest.fn((b: any) => b),
  filterHiddenBalances: (_b: any) => _b,
}));

describe("useGetBalances (cached path)", () => {
  const publicKey = TEST_PUBLIC_KEY;

  const cachedBalanceData = {
    isFunded: true,
    subentryCount: 3,
    error: undefined,
    balances: {
      native: {
        asset_type: "native",
        balance: "123.0000000",
        token: {
          code: "XLM",
          issuer: { key: "GABCDEF" },
        },
      },
    },
  };

  const tokenListData = [{ id: "example-token-list" }];
  const canonicalKey = "XLM:GABCDEF";
  const cachedIcons = {
    [canonicalKey]: "https://cached/icon/url.png",
  };

  const preloadedState = {
    cache: {
      balanceData: {
        [TESTNET_NETWORK_DETAILS.network]: {
          [publicKey]: { ...cachedBalanceData, updatedAt: Date.now() },
        },
      },
      icons: cachedIcons,
      tokenLists: tokenListData,
    },
    settings: {
      assetsLists: [],
    },
  };

  const store = makeDummyStore(preloadedState);
  const Wrapper =
    (store: ReturnType<typeof makeDummyStore>) =>
    ({ children }: { children: React.ReactNode }) => (
      <Provider store={store}>{children}</Provider>
    );

  it("serves balances from the cache and skips the API call", async () => {
    const { result } = renderHook(
      () => useGetBalances({ showHidden: false, includeIcons: false }),
      { wrapper: Wrapper(store) },
    );

    let payload: any;
    await act(async () => {
      payload = await result.current.fetchData(
        publicKey,
        true,
        TESTNET_NETWORK_DETAILS,
        true,
      );
    });

    expect(payload).toMatchObject({
      balances: cachedBalanceData.balances,
      isFunded: cachedBalanceData.isFunded,
      subentryCount: cachedBalanceData.subentryCount,
    });

    expect(getAccountBalances).not.toHaveBeenCalled();
    expect(result.current.state.state).toBe<RequestState>(RequestState.SUCCESS);
  });

  it("serves icons from the cache and skips the API call", async () => {
    const { result } = renderHook(
      () => useGetBalances({ showHidden: false, includeIcons: true }),
      { wrapper: Wrapper(store) },
    );

    let payload: any;
    await act(async () => {
      payload = await result.current.fetchData(
        publicKey,
        true,
        TESTNET_NETWORK_DETAILS,
        true,
      );
    });

    expect(payload.icons[canonicalKey]).toBe(cachedIcons[canonicalKey]);

    expect(getAccountBalances).not.toHaveBeenCalled();
    expect(getIconUrlFromIssuer).not.toHaveBeenCalled();
    expect(result.current.state.state).toBe<RequestState>(RequestState.SUCCESS);
  });

  it("serves token lists from the cache and skips the API calls", async () => {
    const { result } = renderHook(
      () => useGetBalances({ showHidden: false, includeIcons: true }),
      { wrapper: Wrapper(store) },
    );

    await act(async () => {
      await result.current.fetchData(
        publicKey,
        true,
        TESTNET_NETWORK_DETAILS,
        true,
      );
    });

    expect(getCombinedAssetListData).not.toHaveBeenCalled();
    expect(result.current.state.state).toBe<RequestState>(RequestState.SUCCESS);
  });

  it("skips trying to lookup an icon that was previously not found", async () => {
    const preloadedStateWithNullIcon = {
      cache: {
        balanceData: {
          [TESTNET_NETWORK_DETAILS.network]: {
            [publicKey]: { ...cachedBalanceData, updatedAt: Date.now() },
          },
        },
        icons: { "XLM:GABCDEF": null },
        tokenLists: tokenListData,
      },
      settings: {
        assetsLists: [],
      },
    };
    const iconStore = makeDummyStore(preloadedStateWithNullIcon);

    const { result } = renderHook(
      () => useGetBalances({ showHidden: false, includeIcons: true }),
      { wrapper: Wrapper(iconStore) },
    );

    await act(async () => {
      await result.current.fetchData(
        publicKey,
        true,
        TESTNET_NETWORK_DETAILS,
        true,
      );
    });

    expect(getCombinedAssetListData).not.toHaveBeenCalled();
    expect(getIconUrlFromIssuer).not.toHaveBeenCalled();
    expect(result.current.state.state).toBe<RequestState>(RequestState.SUCCESS);
  });
});

describe("useGetBalances (flag routing)", () => {
  const publicKey = TEST_PUBLIC_KEY;

  const makeFlagStore = (useBalancesV2: boolean) =>
    makeDummyStore({
      cache: { balanceData: {}, icons: {}, tokenLists: [] },
      settings: { assetsLists: [] },
      remoteConfig: {
        isInitialized: true,
        use_balances_v2: useBalancesV2,
        earn_deposit: false,
        positions_enabled: false,
        maintenance_banner: { enabled: false, payload: undefined },
        maintenance_screen: { enabled: false, payload: undefined },
      },
    });

  const Wrapper =
    (store: ReturnType<typeof makeDummyStore>) =>
    ({ children }: { children: React.ReactNode }) => (
      <Provider store={store}>{children}</Provider>
    );

  beforeEach(() => {
    (getAccountBalances as jest.Mock).mockReset();
    (getAccountBalances as jest.Mock).mockResolvedValue({
      isFunded: true,
      subentryCount: 0,
      balances: {},
    });
  });

  it("passes useV2: true to getAccountBalances when the flag is on", async () => {
    const { result } = renderHook(
      () => useGetBalances({ showHidden: false, includeIcons: false }),
      { wrapper: Wrapper(makeFlagStore(true)) },
    );

    await act(async () => {
      await result.current.fetchData(
        publicKey,
        true,
        TESTNET_NETWORK_DETAILS,
        false,
      );
    });

    expect(getAccountBalances).toHaveBeenCalledWith(
      publicKey,
      TESTNET_NETWORK_DETAILS,
      true,
      false,
      true,
    );
  });

  it("passes useV2: false to getAccountBalances when the flag is off", async () => {
    const { result } = renderHook(
      () => useGetBalances({ showHidden: false, includeIcons: false }),
      { wrapper: Wrapper(makeFlagStore(false)) },
    );

    await act(async () => {
      await result.current.fetchData(
        publicKey,
        true,
        TESTNET_NETWORK_DETAILS,
        false,
      );
    });

    expect(getAccountBalances).toHaveBeenCalledWith(
      publicKey,
      TESTNET_NETWORK_DETAILS,
      true,
      false,
      false,
    );
  });

  it("waits for the remote config flags before choosing the balances endpoint", async () => {
    const store = makeDummyStore({
      cache: { balanceData: {}, icons: {}, tokenLists: [] },
      settings: { assetsLists: [] },
      remoteConfig: {
        ...remoteConfigReducer(undefined, { type: "@@init" }),
        isInitialized: false,
      },
    });
    const { result } = renderHook(
      () => useGetBalances({ showHidden: false, includeIcons: false }),
      { wrapper: Wrapper(store) },
    );

    let fetchPromise: Promise<unknown> = Promise.resolve();
    await act(async () => {
      fetchPromise = result.current.fetchData(
        publicKey,
        true,
        TESTNET_NETWORK_DETAILS,
        false,
      );
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(getAccountBalances).not.toHaveBeenCalled();

    await act(async () => {
      store.dispatch({
        type: fetchFeatureFlags.fulfilled.type,
        payload: {
          ...remoteConfigReducer(undefined, { type: "@@init" }),
          isInitialized: true,
          use_balances_v2: true,
        },
      });
      await fetchPromise;
    });

    expect(getAccountBalances).toHaveBeenCalledTimes(1);
    expect(getAccountBalances).toHaveBeenCalledWith(
      publicKey,
      TESTNET_NETWORK_DETAILS,
      true,
      false,
      true,
    );
  });

  it("passes localOnlyTokenIds through to the payload", async () => {
    const localOnlyTokenIds = ["CLOCALTOKENCONTRACTID"];
    (getAccountBalances as jest.Mock).mockResolvedValue({
      isFunded: true,
      subentryCount: 0,
      balances: {},
      localOnlyTokenIds,
    });

    const { result } = renderHook(
      () => useGetBalances({ showHidden: false, includeIcons: false }),
      { wrapper: Wrapper(makeFlagStore(true)) },
    );

    await act(async () => {
      const payload = await result.current.fetchData(
        publicKey,
        true,
        TESTNET_NETWORK_DETAILS,
        false,
      );
      // Manage Assets reads this off the payload to decide whether a custom
      // token may be removed rather than only hidden.
      expect((payload as AccountBalances).localOnlyTokenIds).toEqual(
        localOnlyTokenIds,
      );
    });
  });
});

describe("useGetBalances (an unscanned read)", () => {
  const publicKey = TEST_PUBLIC_KEY;
  const usdcKey =
    "USDC:GCK3D3V2XNLLKRFGFFFDEJXA4O2J4X36HET2FE446AV3M4U7DPHO3PEM";
  const SPAM = {
    address: "USDC-GCK3D3V2XNLLKRFGFFFDEJXA4O2J4X36HET2FE446AV3M4U7DPHO3PEM",
    result_type: "Spam",
    features: [{ feature_id: "METADATA", description: "spam" }],
  };
  const usdc = (blockaidData: object, total = "100") => ({
    token: {
      code: "USDC",
      issuer: {
        key: "GCK3D3V2XNLLKRFGFFFDEJXA4O2J4X36HET2FE446AV3M4U7DPHO3PEM",
      },
    },
    total,
    blockaidData,
  });
  const NO_VERDICT = { address: "", result_type: undefined };

  const makeStore = () =>
    makeDummyStore({
      cache: {
        balanceData: {
          [MAINNET_NETWORK_DETAILS.network]: {
            [publicKey]: {
              isFunded: true,
              subentryCount: 1,
              balances: { [usdcKey]: usdc(SPAM) },
              // Expired: the verdicts still carry over.
              updatedAt: 0,
            },
          },
        },
        icons: {},
        tokenLists: [],
      },
      settings: { assetsLists: [] },
      remoteConfig: {
        isInitialized: true,
        use_balances_v2: false,
        earn_deposit: false,
        positions_enabled: false,
        maintenance_banner: { enabled: false, payload: undefined },
        maintenance_screen: { enabled: false, payload: undefined },
      },
    });

  const read = async (
    store: ReturnType<typeof makeDummyStore>,
    shouldSkipScan: boolean,
  ) => {
    const { result } = renderHook(
      () => useGetBalances({ showHidden: false, includeIcons: false }),
      {
        wrapper: ({ children }: { children: React.ReactNode }) => (
          <Provider store={store}>{children}</Provider>
        ),
      },
    );
    let payload: any;
    await act(async () => {
      payload = await result.current.fetchData(
        publicKey,
        true,
        MAINNET_NETWORK_DETAILS,
        false,
        shouldSkipScan,
      );
    });
    const cached = (store.getState() as any).cache.balanceData[
      MAINNET_NETWORK_DETAILS.network
    ][publicKey];
    return { payload, cached };
  };

  beforeEach(() => {
    (getAccountBalances as jest.Mock).mockReset();
    (getAccountBalances as jest.Mock).mockResolvedValue({
      isFunded: true,
      subentryCount: 1,
      balances: { [usdcKey]: usdc(NO_VERDICT) },
    });
    // The payload's balances are a list, as the real helper makes them.
    (sortBalances as jest.Mock).mockImplementation((b: any) =>
      Object.values(b ?? {}),
    );
  });

  afterEach(() => {
    (sortBalances as jest.Mock).mockImplementation((b: any) => b);
  });

  it("an unscanned round keeps the cached balances' Blockaid verdicts", async () => {
    const { payload, cached } = await read(makeStore(), true);

    expect(cached.balances[usdcKey].blockaidData).toEqual(SPAM);
    expect(payload.balances[0].blockaidData).toEqual(SPAM);
  });

  it("takes a scanned read's verdicts as they come", async () => {
    const { payload, cached } = await read(makeStore(), false);

    expect(cached.balances[usdcKey].blockaidData).toEqual(NO_VERDICT);
    expect(payload.balances[0].blockaidData).toEqual(NO_VERDICT);
  });

  it("leaves a newer scan's verdicts when an older scan lands after it", async () => {
    const store = makeStore();
    let resolveOlder!: (value: unknown) => void;
    (getAccountBalances as jest.Mock)
      .mockReturnValueOnce(
        new Promise((resolve) => {
          resolveOlder = resolve;
        }),
      )
      .mockResolvedValueOnce({
        isFunded: true,
        subentryCount: 1,
        balances: { [usdcKey]: usdc(NO_VERDICT) },
      });
    const { result } = renderHook(
      () => useGetBalances({ showHidden: false, includeIcons: false }),
      {
        wrapper: ({ children }: { children: React.ReactNode }) => (
          <Provider store={store}>{children}</Provider>
        ),
      },
    );

    let older: Promise<unknown>;
    await act(async () => {
      older = result.current.fetchData(
        publicKey,
        true,
        MAINNET_NETWORK_DETAILS,
      );
      await result.current.fetchData(publicKey, true, MAINNET_NETWORK_DETAILS);
    });
    await act(async () => {
      resolveOlder({
        isFunded: true,
        subentryCount: 1,
        balances: { [usdcKey]: usdc(SPAM) },
      });
      await older;
    });

    const cached = (store.getState() as any).cache.balanceData[
      MAINNET_NETWORK_DETAILS.network
    ][publicKey];
    expect(cached.balances[usdcKey].blockaidData).toEqual(NO_VERDICT);
  });

  it("keeps a scan's verdicts that landed while an unscanned read was formatted", async () => {
    const store = makeDummyStore({
      cache: {
        balanceData: {
          [MAINNET_NETWORK_DETAILS.network]: {
            [publicKey]: {
              isFunded: true,
              subentryCount: 1,
              balances: { [usdcKey]: usdc(NO_VERDICT) },
              updatedAt: 0,
            },
          },
        },
        icons: {},
        tokenLists: [],
      },
      settings: { assetsLists: [] },
      remoteConfig: {
        isInitialized: true,
        use_balances_v2: false,
        earn_deposit: false,
        positions_enabled: false,
        maintenance_banner: { enabled: false, payload: undefined },
        maintenance_screen: { enabled: false, payload: undefined },
      },
    });
    let resolveScan!: (value: unknown) => void;
    (getAccountBalances as jest.Mock)
      .mockReturnValueOnce(
        new Promise((resolve) => {
          resolveScan = resolve;
        }),
      )
      .mockResolvedValueOnce({
        isFunded: true,
        subentryCount: 1,
        balances: { [usdcKey]: usdc(NO_VERDICT, "250") },
      });
    // The unscanned read waits here, after it copied the cached verdicts.
    let resolveHidden!: (value: unknown) => void;
    (getHiddenAssets as jest.Mock).mockReturnValueOnce(
      new Promise((resolve) => {
        resolveHidden = resolve;
      }),
    );
    const { result } = renderHook(
      () => useGetBalances({ showHidden: false, includeIcons: false }),
      {
        wrapper: ({ children }: { children: React.ReactNode }) => (
          <Provider store={store}>{children}</Provider>
        ),
      },
    );
    const cached = () =>
      (store.getState() as any).cache.balanceData[
        MAINNET_NETWORK_DETAILS.network
      ][publicKey];

    let scan: Promise<unknown>;
    let unscanned: Promise<unknown>;
    await act(async () => {
      scan = result.current.fetchData(
        publicKey,
        true,
        MAINNET_NETWORK_DETAILS,
        false,
        false,
      );
      unscanned = result.current.fetchData(
        publicKey,
        true,
        MAINNET_NETWORK_DETAILS,
        false,
        true,
      );
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await act(async () => {
      resolveScan({
        isFunded: true,
        subentryCount: 1,
        balances: { [usdcKey]: usdc(SPAM) },
      });
      await scan;
    });
    expect(cached().balances[usdcKey].blockaidData).toEqual(SPAM);

    let payload: any;
    await act(async () => {
      resolveHidden({ hiddenAssets: [] });
      payload = await unscanned;
    });

    expect(cached().balances[usdcKey].total).toBe("250");
    expect(cached().balances[usdcKey].blockaidData).toEqual(SPAM);
    expect(payload.balances[0].total).toBe("250");
    expect(payload.balances[0].blockaidData).toEqual(SPAM);
    expect(payload.unfilteredBalances[0].blockaidData).toEqual(SPAM);
  });
});

describe("useGetBalances (overlapping reads)", () => {
  const publicKey = TEST_PUBLIC_KEY;
  const withXlm = (balance: string) => ({
    isFunded: true,
    subentryCount: 0,
    balances: { native: { token: { code: "XLM", type: "native" }, balance } },
  });

  // An older read (a poll round that started before a send) must not put
  // its balances back over a newer read's in the cache Send and Swap open
  // from.
  it("leaves the cache to the newer read when an older one lands after it", async () => {
    const store = makeDummyStore({
      cache: { balanceData: {}, icons: {}, tokenLists: [] },
      settings: { assetsLists: [] },
      remoteConfig: {
        ...remoteConfigReducer(undefined, { type: "@@init" }),
        isInitialized: true,
      },
    });
    let resolveOlder!: (value: unknown) => void;
    (getAccountBalances as jest.Mock)
      .mockReset()
      .mockReturnValueOnce(
        new Promise((resolve) => {
          resolveOlder = resolve;
        }),
      )
      .mockResolvedValueOnce(withXlm("40"));
    const { result } = renderHook(
      () => useGetBalances({ showHidden: false, includeIcons: false }),
      {
        wrapper: ({ children }: { children: React.ReactNode }) => (
          <Provider store={store}>{children}</Provider>
        ),
      },
    );
    const cachedXlm = () =>
      (store.getState() as any).cache.balanceData[
        TESTNET_NETWORK_DETAILS.network
      ][publicKey].balances.native.balance;

    let older: Promise<unknown>;
    await act(async () => {
      older = result.current.fetchData(
        publicKey,
        false,
        TESTNET_NETWORK_DETAILS,
      );
      await result.current.fetchData(publicKey, false, TESTNET_NETWORK_DETAILS);
    });
    expect(cachedXlm()).toBe("40");

    await act(async () => {
      resolveOlder(withXlm("90"));
      await older;
    });

    expect(cachedXlm()).toBe("40");
  });
});
