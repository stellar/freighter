import React from "react";
import { Provider } from "react-redux";
import { renderHook, act, waitFor } from "@testing-library/react";

import { MAINNET_NETWORK_DETAILS } from "@shared/constants/stellar";
import { APPLICATION_STATE } from "@shared/constants/applicationState";
import { AccountPositions } from "@shared/api/types/blend";
import { BLEND_FIXED_POOL_IDS } from "@shared/constants/blend";
import { NETWORKS } from "@shared/constants/stellar";
import {
  AwaitedDeposit,
  initialState as earnInitialState,
} from "popup/ducks/earn";
import { AWAITED_DEPOSIT_POLL_MS } from "popup/components/earn/helpers/awaitedDeposit";
import { AppDataType } from "helpers/hooks/useGetAppData";
import { AccountBalances } from "helpers/hooks/useGetBalances";

import {
  makeDummyStore,
  TEST_PUBLIC_KEY,
  TEST_REMOTE_CONFIG,
} from "popup/__testHelpers__";

import * as GetAppDataHooks from "helpers/hooks/useGetAppData";
import * as GetBalancesHooks from "helpers/hooks/useGetBalances";
import * as GetCollectiblesHooks from "helpers/hooks/useGetCollectibles";
import * as GetPositionsHooks from "helpers/hooks/useGetPositions";
import * as GetTokenPricesHooks from "helpers/hooks/useGetTokenPrices";
import * as BlendHelpers from "@shared/api/helpers/blend";
import * as ApiInternal from "@shared/api/internal";

import { useGetAccountData } from "../useGetAccountData";

// The first (unscanned) balances read Home shows immediately; distinguished
// from the scanned read below by `icons`, a field neither read nor written
// anywhere else in this flow -- a plain, unambiguous marker of "which read
// survived to the end", standing in for what a real Blockaid flag does on
// `balances[].blockaidData`.
const UNSCANNED_BALANCES = {
  balances: [],
  isFunded: true,
  subentryCount: 1,
} as AccountBalances;

const SCANNED_BALANCES = {
  balances: [],
  isFunded: true,
  subentryCount: 1,
  icons: { scanned: "marker" },
} as AccountBalances;

// A later refresh's read, told apart from both the same way.
const REFRESHED_BALANCES = {
  balances: [],
  isFunded: true,
  subentryCount: 1,
  icons: { refreshed: "marker" },
} as AccountBalances;

const ZERO_POSITIONS: AccountPositions = {
  address: TEST_PUBLIC_KEY,
  totalValueUsd: null,
  netApy: null,
  positions: [],
  backstop: [],
};

jest.spyOn(GetAppDataHooks, "useGetAppData").mockReturnValue({
  state: {} as any,
  fetchData: () =>
    Promise.resolve({
      type: AppDataType.RESOLVED,
      account: {
        publicKey: TEST_PUBLIC_KEY,
        applicationState: APPLICATION_STATE.MNEMONIC_PHRASE_CONFIRMED,
      },
      settings: {
        networkDetails: MAINNET_NETWORK_DETAILS,
        allowList: {},
      },
    }) as any,
} as any);

// The 5th positional arg (`shouldSkipScan`) is exactly what separates Home's
// first, quick balances read from the later Blockaid-scanned one -- see
// `useGetAccountData.tsx`'s two `fetchBalances` call sites.
const fetchBalancesByScan = (
  _publicKey: string,
  _isMainnetNetwork: boolean,
  _networkDetails: unknown,
  _useCache?: boolean,
  shouldSkipScan?: boolean,
) => Promise.resolve(shouldSkipScan ? UNSCANNED_BALANCES : SCANNED_BALANCES);
const mockFetchBalances = jest.fn(fetchBalancesByScan);
jest.spyOn(GetBalancesHooks, "useGetBalances").mockReturnValue({
  state: {} as any,
  fetchData: mockFetchBalances,
} as any);

const fetchNoCollectibles = () => Promise.resolve({ collections: [] });
const mockFetchCollectibles = jest.fn(fetchNoCollectibles);
jest.spyOn(GetCollectiblesHooks, "useGetCollectibles").mockReturnValue({
  state: {} as any,
  fetchData: mockFetchCollectibles,
} as any);

// Zero positions (not an error) by default: it is what makes Home fetch the
// earn options, for the empty state's "Earn up to" (see the tests below).
const mockFetchPositions = jest.fn(() => Promise.resolve(ZERO_POSITIONS));
jest.spyOn(GetPositionsHooks, "useGetPositions").mockReturnValue({
  state: {} as any,
  fetchData: mockFetchPositions,
} as any);

const fetchNoPrices = () => Promise.resolve({ tokenPrices: {} }) as any;
const mockFetchTokenPrices = jest.fn(fetchNoPrices);
jest.spyOn(GetTokenPricesHooks, "useGetTokenPrices").mockReturnValue({
  state: {} as any,
  fetchData: mockFetchTokenPrices,
} as any);
const REFRESHED_PRICES = { refreshed: "marker" } as any;

const getPoolsSpy = jest
  .spyOn(BlendHelpers, "getBlendPools")
  .mockResolvedValue([]);
const getEarnOptionsSpy = jest
  .spyOn(BlendHelpers, "getBlendEarnOptions")
  .mockResolvedValue([]);

jest.spyOn(ApiInternal, "loadBackendSettings").mockResolvedValue({
  isSorobanPublicEnabled: true,
  isRpcHealthy: true,
  userNotification: { enabled: false, message: "" },
} as any);

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <Provider
    store={makeDummyStore({
      remoteConfig: { ...TEST_REMOTE_CONFIG, positions_enabled: true },
    })}
  >
    {children}
  </Provider>
);

const wrapperWithPositionsOff = ({
  children,
}: {
  children: React.ReactNode;
}) => (
  <Provider store={makeDummyStore({ remoteConfig: TEST_REMOTE_CONFIG })}>
    {children}
  </Provider>
);

const wrapperWithDepositOnly = ({
  children,
}: {
  children: React.ReactNode;
}) => (
  <Provider
    store={makeDummyStore({
      remoteConfig: { ...TEST_REMOTE_CONFIG, earn_deposit: true },
    })}
  >
    {children}
  </Provider>
);

const POOL_ID = BLEND_FIXED_POOL_IDS[NETWORKS.PUBLIC]!;

/** The account holding `tokens` USDC (7 decimals) in the pool. */
const holding = (tokens: string): AccountPositions => ({
  ...ZERO_POSITIONS,
  positions: [
    {
      protocol: "blend",
      id: POOL_ID,
      name: "Fixed",
      netUsd: null,
      suppliedUsd: null,
      borrowedUsd: null,
      netApy: null,
      blend: {
        supply: [
          {
            assetId: "CUSDC",
            symbol: "USDC",
            name: null,
            decimals: 7,
            suppliedTokens: "0",
            collateralTokens: tokens,
            totalTokens: tokens,
            usdValue: null,
            apy: null,
            emissionsApr: null,
            interestEarned: "0",
            interestEarnedUsd: null,
            claimableBlnd: "0",
            claimableUsd: null,
            priceUsd: null,
          },
        ],
        borrow: [],
      },
    },
  ],
});

const AWAITED: AwaitedDeposit = {
  publicKey: TEST_PUBLIC_KEY,
  network: MAINNET_NETWORK_DETAILS.network,
  poolId: POOL_ID,
  assetId: "CUSDC",
  // 100 held before, 50 deposited: shows once the reserve holds 125+.
  minTokens: "125",
  expiresAt: Number.MAX_SAFE_INTEGER,
};

const storeAwaiting = (awaitedDeposit: AwaitedDeposit) =>
  makeDummyStore({
    remoteConfig: { ...TEST_REMOTE_CONFIG, positions_enabled: true },
    earn: { ...earnInitialState, awaitedDeposit },
  });

const renderAwaiting = (store: ReturnType<typeof storeAwaiting>) =>
  renderHook(
    () => useGetAccountData({ showHidden: false, includeIcons: false }),
    {
      wrapper: ({ children }: { children: React.ReactNode }) => (
        <Provider store={store}>{children}</Provider>
      ),
    },
  );

describe("useGetAccountData", () => {
  afterEach(() => {
    jest.clearAllMocks();
    jest.useRealTimers();
    // Back to the default mocks: an override would leak into later tests.
    mockFetchPositions.mockReset();
    mockFetchPositions.mockImplementation(() =>
      Promise.resolve(ZERO_POSITIONS),
    );
    mockFetchBalances.mockReset();
    mockFetchBalances.mockImplementation(fetchBalancesByScan);
    mockFetchCollectibles.mockReset();
    mockFetchCollectibles.mockImplementation(fetchNoCollectibles);
    mockFetchTokenPrices.mockReset();
    mockFetchTokenPrices.mockImplementation(fetchNoPrices);
  });

  describe("after a deposit", () => {
    // Home's load reads the cached, pre-deposit positions; the indexer
    // catches up a few seconds later.
    it("re-reads Positions until the deposit shows, then stops", async () => {
      jest.useFakeTimers();
      mockFetchPositions
        .mockResolvedValueOnce(holding("1000000000")) // load: 100, cached
        .mockResolvedValueOnce(holding("1000000000")) // not indexed yet
        .mockResolvedValueOnce(holding("1500000000")); // 150: it shows
      const store = storeAwaiting(AWAITED);
      const { result } = renderAwaiting(store);

      await act(async () => {
        await result.current.fetchData({ useAppDataCache: false });
      });
      await waitFor(() => expect(mockFetchPositions).toHaveBeenCalledTimes(2));

      await act(async () => {
        await jest.advanceTimersByTimeAsync(AWAITED_DEPOSIT_POLL_MS);
      });

      await waitFor(() =>
        expect(store.getState().earn.awaitedDeposit).toBeNull(),
      );
      expect(
        (result.current.state.data as any).positions.positions[0].blend
          .supply[0].totalTokens,
      ).toBe("1500000000");
      // Every read after the load bypasses the cache.
      expect(mockFetchPositions).toHaveBeenLastCalledWith(
        expect.objectContaining({ useCache: false }),
      );

      await act(async () => {
        await jest.advanceTimersByTimeAsync(AWAITED_DEPOSIT_POLL_MS * 3);
      });
      expect(mockFetchPositions).toHaveBeenCalledTimes(3);
    });

    // Past its wait, a deposit still gets one fresh read in place of the
    // cached copy; the 30s poll takes over after that.
    it("reads once more and stops when the wait has expired", async () => {
      mockFetchPositions.mockResolvedValue(holding("1000000000"));
      const store = storeAwaiting({ ...AWAITED, expiresAt: 0 });
      const { result } = renderAwaiting(store);

      await act(async () => {
        await result.current.fetchData({ useAppDataCache: false });
      });

      await waitFor(() =>
        expect(store.getState().earn.awaitedDeposit).toBeNull(),
      );
      expect(mockFetchPositions).toHaveBeenCalledTimes(2);
    });

    it("leaves another account's deposit alone", async () => {
      const store = storeAwaiting({ ...AWAITED, publicKey: "GOTHER" });
      const { result } = renderAwaiting(store);

      await act(async () => {
        await result.current.fetchData({ useAppDataCache: false });
      });

      expect(mockFetchPositions).toHaveBeenCalledTimes(1);
      expect(store.getState().earn.awaitedDeposit).not.toBeNull();
    });

    // The load goes on writing after its positions land, and its scanned
    // balances take seconds. Their write must not put back the pre-deposit
    // positions the load read from the cache once a newer read has shown
    // the deposit.
    it("keeps the deposit shown when the load's slower writes land", async () => {
      let finishScan: () => void = () => undefined;
      mockFetchBalances.mockImplementation(
        (
          _publicKey: string,
          _isMainnetNetwork: boolean,
          _networkDetails: unknown,
          _useCache?: boolean,
          shouldSkipScan?: boolean,
        ) =>
          shouldSkipScan
            ? Promise.resolve(UNSCANNED_BALANCES)
            : new Promise((resolve) => {
                finishScan = () => resolve(SCANNED_BALANCES);
              }),
      );
      mockFetchPositions
        .mockResolvedValueOnce(holding("1000000000")) // load: 100, cached
        .mockResolvedValueOnce(holding("1500000000")); // indexed: 150
      const store = storeAwaiting(AWAITED);
      const { result } = renderAwaiting(store);
      const heldTokens = () =>
        (result.current.state.data as any).positions.positions[0].blend
          .supply[0].totalTokens;

      let load: Promise<unknown> = Promise.resolve();
      act(() => {
        load = result.current.fetchData({ useAppDataCache: false });
      });
      await waitFor(() =>
        expect(store.getState().earn.awaitedDeposit).toBeNull(),
      );
      expect(heldTokens()).toBe("1500000000");

      await act(async () => {
        finishScan();
        await load;
      });

      expect((result.current.state.data as any).isScanAppended).toBe(true);
      expect(heldTokens()).toBe("1500000000");
    });
  });

  // Guards against the earnOptions dispatch undoing the scan: landing after
  // the mainnet scanned-balances block, it spreads `payload`, and the reducer
  // fully replaces state per dispatch (helpers/request.ts), so a scan written
  // anywhere but `payload` would have `balances`/`isScanAppended` revert
  // right after it lands. Affects every mainnet account with zero Blend
  // positions (no error, empty list), the accounts Home fetches them for.
  it("keeps the Blockaid-scanned balances when the earn options land after them", async () => {
    let finishEarnOptions: () => void = () => undefined;
    getEarnOptionsSpy.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishEarnOptions = () => resolve([]);
        }),
    );
    const { result } = renderHook(
      () => useGetAccountData({ showHidden: false, includeIcons: false }),
      { wrapper },
    );

    await act(async () => {
      await result.current.fetchData({ useAppDataCache: false });
    });
    await act(async () => {
      finishEarnOptions();
    });

    const resolved = result.current.state.data as any;

    expect(resolved.earnOptions).toEqual([]);
    expect(resolved.isScanAppended).toBe(true);
    expect(resolved.balances).toEqual(SCANNED_BALANCES);
  });

  // The rescan checks every token the account holds, so it takes seconds for
  // an account with tokens; the empty state's "Earn up to" must not wait on
  // it.
  it("lands the earn options without waiting for the Blockaid rescan", async () => {
    let finishScan: () => void = () => undefined;
    mockFetchBalances.mockImplementation(
      (
        _publicKey: string,
        _isMainnetNetwork: boolean,
        _networkDetails: unknown,
        _useCache?: boolean,
        shouldSkipScan?: boolean,
      ) =>
        shouldSkipScan
          ? Promise.resolve(UNSCANNED_BALANCES)
          : new Promise((resolve) => {
              finishScan = () => resolve(SCANNED_BALANCES);
            }),
    );
    const { result } = renderHook(
      () => useGetAccountData({ showHidden: false, includeIcons: false }),
      { wrapper },
    );
    const data = () => result.current.state.data as any;

    let load: Promise<unknown> = Promise.resolve();
    act(() => {
      load = result.current.fetchData({ useAppDataCache: false });
    });

    await waitFor(() => expect(data()?.earnOptions).toEqual([]));
    expect(data().isScanAppended).toBe(false);

    await act(async () => {
      finishScan();
      await load;
    });

    expect(data().earnOptions).toEqual([]);
    expect(data().balances).toEqual(SCANNED_BALANCES);
  });

  // The collectibles request has no time limit, so one that never answers
  // must not keep the Positions tab loading.
  it("lands Positions without waiting for collectibles", async () => {
    let finishCollectibles: () => void = () => undefined;
    mockFetchCollectibles.mockImplementation(
      () =>
        new Promise((resolve) => {
          finishCollectibles = () => resolve({ collections: [] });
        }),
    );
    const { result } = renderHook(
      () => useGetAccountData({ showHidden: false, includeIcons: false }),
      { wrapper },
    );
    const data = () => result.current.state.data as any;

    let load: Promise<unknown> = Promise.resolve();
    act(() => {
      load = result.current.fetchData({ useAppDataCache: false });
    });

    await waitFor(() => expect(data()?.hasLoadedPositions).toBe(true));
    // The empty state's earn options, which wait on positions alone.
    await waitFor(() => expect(data().earnOptions).toEqual([]));
    await waitFor(() => expect(data().isScanAppended).toBe(true));
    expect(data().hasLoadedCollectibles).toBe(false);

    await act(async () => {
      finishCollectibles();
      await load;
    });

    // Collectibles landing last keep what landed before them.
    expect(data().hasLoadedCollectibles).toBe(true);
    expect(data().hasLoadedPositions).toBe(true);
    expect(data().earnOptions).toEqual([]);
    expect(data().balances).toEqual(SCANNED_BALANCES);
  });

  // A refresh writes onto the data on screen when its read lands, not onto the
  // copy it started from, so collectibles landing in between stay shown.
  it("keeps collectibles that land while a balances refresh is in flight", async () => {
    let finishCollectibles: () => void = () => undefined;
    mockFetchCollectibles.mockImplementation(
      () =>
        new Promise((resolve) => {
          finishCollectibles = () => resolve({ collections: [] });
        }),
    );
    const { result } = renderHook(
      () => useGetAccountData({ showHidden: false, includeIcons: false }),
      { wrapper },
    );
    const data = () => result.current.state.data as any;
    await act(async () => {
      await result.current.fetchData({ useAppDataCache: false });
    });

    let finishRefresh: () => void = () => undefined;
    mockFetchBalances.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishRefresh = () => resolve(REFRESHED_BALANCES);
        }),
    );
    let refresh: Promise<void> = Promise.resolve();
    act(() => {
      refresh = result.current.refreshBalances();
    });

    await act(async () => {
      finishCollectibles();
    });
    await waitFor(() => expect(data().hasLoadedCollectibles).toBe(true));

    await act(async () => {
      finishRefresh();
      await refresh;
    });

    expect(data().balances).toEqual(REFRESHED_BALANCES);
    expect(data().hasLoadedCollectibles).toBe(true);
  });

  // Collectibles landing after the load write onto the data on screen, not
  // onto the load's copy, so they keep balances a refresh has read since.
  it("keeps a refresh's balances when collectibles land after it", async () => {
    let finishCollectibles: () => void = () => undefined;
    mockFetchCollectibles.mockImplementation(
      () =>
        new Promise((resolve) => {
          finishCollectibles = () => resolve({ collections: [] });
        }),
    );
    const { result } = renderHook(
      () => useGetAccountData({ showHidden: false, includeIcons: false }),
      { wrapper },
    );
    const data = () => result.current.state.data as any;
    await act(async () => {
      await result.current.fetchData({ useAppDataCache: false });
    });

    mockFetchBalances.mockImplementationOnce(() =>
      Promise.resolve(REFRESHED_BALANCES),
    );
    await act(async () => {
      await result.current.refreshBalances();
    });
    expect(data().balances).toEqual(REFRESHED_BALANCES);

    await act(async () => {
      finishCollectibles();
    });

    await waitFor(() => expect(data().hasLoadedCollectibles).toBe(true));
    expect(data().balances).toEqual(REFRESHED_BALANCES);
  });

  // The 30s refreshes write onto the data on screen when their reads land too.
  it("keeps collectibles that land while the 30s refreshes are in flight", async () => {
    jest.useFakeTimers();
    let finishCollectibles: () => void = () => undefined;
    mockFetchCollectibles.mockImplementation(
      () =>
        new Promise((resolve) => {
          finishCollectibles = () => resolve({ collections: [] });
        }),
    );
    const { result } = renderHook(
      () => useGetAccountData({ showHidden: false, includeIcons: false }),
      { wrapper },
    );
    const data = () => result.current.state.data as any;
    await act(async () => {
      await result.current.fetchData({ useAppDataCache: false });
    });

    let finishPrices: () => void = () => undefined;
    mockFetchTokenPrices.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishPrices = () => resolve({ tokenPrices: REFRESHED_PRICES });
        }),
    );
    let finishBalances: () => void = () => undefined;
    mockFetchBalances.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishBalances = () => resolve(REFRESHED_BALANCES);
        }),
    );
    await act(async () => {
      await jest.advanceTimersByTimeAsync(30_000);
    });

    await act(async () => {
      finishCollectibles();
    });
    await waitFor(() => expect(data().hasLoadedCollectibles).toBe(true));

    await act(async () => {
      finishPrices();
    });
    await waitFor(() => expect(data().tokenPrices).toEqual(REFRESHED_PRICES));
    expect(data().hasLoadedCollectibles).toBe(true);

    await act(async () => {
      finishBalances();
    });
    await waitFor(() => expect(data().balances).toEqual(REFRESHED_BALANCES));
    expect(data().hasLoadedCollectibles).toBe(true);
    expect(data().tokenPrices).toEqual(REFRESHED_PRICES);
  });

  it("fetches the Positions tab's pool catalog and earn options", async () => {
    const { result } = renderHook(
      () => useGetAccountData({ showHidden: false, includeIcons: false }),
      { wrapper },
    );

    await act(async () => {
      await result.current.fetchData({ useAppDataCache: false });
    });

    expect(getPoolsSpy).toHaveBeenCalledTimes(1);
    expect(getEarnOptionsSpy).toHaveBeenCalledTimes(1);
  });

  // With the tab hidden, Home makes none of its requests.
  it("skips the pool catalog and earn options while positions_enabled is off", async () => {
    const { result } = renderHook(
      () => useGetAccountData({ showHidden: false, includeIcons: false }),
      { wrapper: wrapperWithPositionsOff },
    );

    await act(async () => {
      await result.current.fetchData({ useAppDataCache: false });
    });

    expect(getPoolsSpy).not.toHaveBeenCalled();
    expect(getEarnOptionsSpy).not.toHaveBeenCalled();
    expect((result.current.state.data as any).pools).toEqual([]);
  });

  // Home's Earn tile checks the catalog for a frozen pool before opening Earn,
  // so it is read wherever deposits are offered, tab or no tab.
  it("fetches the pool catalog alone while only earn_deposit is on", async () => {
    const frozenPool = { id: POOL_ID, status: "FROZEN", reserves: [] };
    getPoolsSpy.mockResolvedValueOnce([frozenPool] as any);
    const { result } = renderHook(
      () => useGetAccountData({ showHidden: false, includeIcons: false }),
      { wrapper: wrapperWithDepositOnly },
    );

    await act(async () => {
      await result.current.fetchData({ useAppDataCache: false });
    });

    expect(getPoolsSpy).toHaveBeenCalledTimes(1);
    expect(getEarnOptionsSpy).not.toHaveBeenCalled();
    // On Home's data, where the Earn tile reads the pool's status.
    await waitFor(() =>
      expect((result.current.state.data as any).pools).toEqual([frozenPool]),
    );
  });
});
