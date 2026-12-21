import React from "react";
import { Provider } from "react-redux";
import { renderHook, act, waitFor } from "@testing-library/react";

import { MAINNET_NETWORK_DETAILS } from "@shared/constants/stellar";
import { APPLICATION_STATE } from "@shared/constants/applicationState";
import { AccountPositions } from "@shared/api/types/blend";
import { BLEND_FIXED_POOL_IDS } from "@shared/constants/blend";
import { NETWORKS } from "@shared/constants/stellar";
import {
  AwaitedPositionChange,
  initialState as earnInitialState,
} from "popup/ducks/earn";
import { AWAITED_POSITION_CHANGE_POLL_MS } from "popup/components/earn/helpers/awaitedPositionChange";
import { getCachedEarnCatalog } from "popup/components/earn/helpers/earnCatalog";
import { reducer as cacheReducer } from "popup/ducks/cache";
import { AppDataType } from "helpers/hooks/useGetAppData";
import { AccountBalances } from "helpers/hooks/useGetBalances";
import { DEFAULT_CACHE_STALE_MS } from "helpers/request";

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
import * as GetHistoryHooks from "helpers/hooks/useGetHistory";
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

// Zero positions (not an error) by default: the Positions tab's empty state.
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

// History, re-read with positions when a token's position screen opens: its
// cache is what the screen's Activity reads.
const fetchNoHistory = () => Promise.resolve([] as any);
const mockFetchHistory = jest.fn(fetchNoHistory);
jest.spyOn(GetHistoryHooks, "useGetHistory").mockReturnValue({
  state: {} as any,
  fetchData: mockFetchHistory,
} as any);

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

const AWAITED: AwaitedPositionChange = {
  kind: "deposit",
  publicKey: TEST_PUBLIC_KEY,
  network: MAINNET_NETWORK_DETAILS.network,
  poolId: POOL_ID,
  assetId: "CUSDC",
  // 100 held before, 50 deposited: shows once the reserve holds 125+.
  minTokens: "125",
  expiresAt: Number.MAX_SAFE_INTEGER,
};

const storeAwaiting = (awaitedPositionChange: AwaitedPositionChange) =>
  makeDummyStore({
    remoteConfig: { ...TEST_REMOTE_CONFIG, positions_enabled: true },
    earn: { ...earnInitialState, awaitedPositionChange },
  });

const storeWrapper =
  (store: ReturnType<typeof makeDummyStore>) =>
  ({ children }: { children: React.ReactNode }) => (
    <Provider store={store}>{children}</Provider>
  );

const renderWithStore = (store: ReturnType<typeof makeDummyStore>) =>
  renderHook(
    () => useGetAccountData({ showHidden: false, includeIcons: false }),
    { wrapper: storeWrapper(store) },
  );

/** A promise the test settles when it chooses. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((onResolve, onReject) => {
    resolve = onResolve;
    reject = onReject;
  });
  return { promise, resolve, reject };
}

/** The tokens the data on screen holds in its first pool's first row. */
const totalTokens = (result: {
  current: ReturnType<typeof useGetAccountData>;
}) =>
  (result.current.state.data as any)?.positions?.positions[0]?.blend?.supply[0]
    ?.totalTokens;

/** The same read with its pools' detail missing: what they hold is unknown. */
const withoutDetail = (read: AccountPositions): AccountPositions => ({
  ...read,
  positions: read.positions.map((pool) => ({ ...pool, blend: undefined })),
});

/** History read once, as a token's screen reads it: fresh, asked to throw. */
const expectHistoryReadOnce = () => {
  expect(mockFetchHistory).toHaveBeenCalledTimes(1);
  expect(mockFetchHistory).toHaveBeenCalledWith(
    TEST_PUBLIC_KEY,
    MAINNET_NETWORK_DETAILS,
    false,
    { throwOnFailure: true },
  );
};

/** A store whose cache holds this account's positions, saved at `updatedAt`. */
const storeWithCachedPositions = (
  positions: AccountPositions,
  updatedAt = Date.now(),
) =>
  makeDummyStore({
    remoteConfig: { ...TEST_REMOTE_CONFIG, positions_enabled: true },
    cache: {
      ...cacheReducer(undefined, { type: "init" }),
      positionsData: {
        [NETWORKS.PUBLIC]: { [TEST_PUBLIC_KEY]: { ...positions, updatedAt } },
      },
    },
  });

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
    mockFetchHistory.mockReset();
    mockFetchHistory.mockImplementation(fetchNoHistory);
  });

  // Home reads positions fresh on every open. A copy cached in the last 3
  // minutes shows at once, so the tab has no spinner, and the fresh read
  // replaces it.
  describe("on load", () => {
    it("shows the cached positions at once, then the fresh read", async () => {
      const fresh = deferred<AccountPositions>();
      mockFetchPositions.mockReturnValueOnce(fresh.promise);
      const seen: boolean[] = [];
      const { result } = renderHook(
        () => {
          const hook = useGetAccountData({
            showHidden: false,
            includeIcons: false,
          });
          const data = hook.state.data as any;
          if (data?.type === AppDataType.RESOLVED) {
            seen.push(data.hasLoadedPositions);
          }
          return hook;
        },
        {
          wrapper: storeWrapper(
            storeWithCachedPositions(holding("1000000000")),
          ),
        },
      );

      let load: Promise<unknown> = Promise.resolve();
      act(() => {
        load = result.current.fetchData({ useAppDataCache: false });
      });
      await waitFor(() => expect(totalTokens(result)).toBe("1000000000"));
      expect(mockFetchPositions).toHaveBeenCalledWith(
        expect.objectContaining({ useCache: false }),
      );

      await act(async () => {
        fresh.resolve(holding("1500000000"));
        await load;
      });

      expect(totalTokens(result)).toBe("1500000000");
      // Never the spinner: every render with data already had positions.
      expect(seen.length).toBeGreaterThan(0);
      expect(seen.every(Boolean)).toBe(true);
    });

    // As the 30s refresh does: a failed read leaves the copy on screen rather
    // than swapping it for the error.
    it("keeps the cached positions when the fresh read fails", async () => {
      mockFetchPositions.mockRejectedValueOnce(new Error("offline"));
      const { result } = renderWithStore(
        storeWithCachedPositions(holding("1000000000")),
      );

      await act(async () => {
        await result.current.fetchData({ useAppDataCache: false });
      });

      expect((result.current.state.data as any).hasPositionsError).toBe(false);
      expect(totalTokens(result)).toBe("1000000000");
    });

    it("shows the error when nothing is cached and the read fails", async () => {
      mockFetchPositions.mockRejectedValueOnce(new Error("offline"));
      const { result } = renderHook(
        () => useGetAccountData({ showHidden: false, includeIcons: false }),
        { wrapper },
      );

      await act(async () => {
        await result.current.fetchData({ useAppDataCache: false });
      });

      expect((result.current.state.data as any).hasLoadedPositions).toBe(true);
      expect((result.current.state.data as any).hasPositionsError).toBe(true);
    });

    it.each([
      [
        "the cached copy is over 3 minutes old",
        () => Date.now() - DEFAULT_CACHE_STALE_MS - 1,
        false,
      ],
      ["an account switch forces fresh reads", () => Date.now(), true],
    ])(
      "waits for the fresh read when %s",
      async (_label, getUpdatedAt, shouldForceBalancesRefresh) => {
        const fresh = deferred<AccountPositions>();
        mockFetchPositions.mockReturnValueOnce(fresh.promise);
        const { result } = renderWithStore(
          storeWithCachedPositions(holding("1000000000"), getUpdatedAt()),
        );

        let load: Promise<unknown> = Promise.resolve();
        act(() => {
          load = result.current.fetchData({
            useAppDataCache: false,
            shouldForceBalancesRefresh,
          });
        });
        await waitFor(() =>
          expect((result.current.state.data as any)?.type).toBe(
            AppDataType.RESOLVED,
          ),
        );
        expect((result.current.state.data as any).hasLoadedPositions).toBe(
          false,
        );

        await act(async () => {
          fresh.resolve(holding("1500000000"));
          await load;
        });

        expect(totalTokens(result)).toBe("1500000000");
      },
    );
  });

  // A token's position screen asks for this as it opens, so its figures and
  // Activity are current.
  describe("refreshPositionData", () => {
    it("re-reads positions and History", async () => {
      mockFetchPositions
        .mockResolvedValueOnce(holding("1000000000"))
        .mockResolvedValueOnce(holding("1500000000"));
      const { result } = renderHook(
        () => useGetAccountData({ showHidden: false, includeIcons: false }),
        { wrapper },
      );
      await act(async () => {
        await result.current.fetchData({ useAppDataCache: false });
      });

      await act(async () => {
        await result.current.refreshPositionData();
      });

      expect(totalTokens(result)).toBe("1500000000");
      expect(mockFetchPositions).toHaveBeenLastCalledWith(
        expect.objectContaining({ useCache: false }),
      );
      // Asked to throw: a failed read must reach the catch, not come back as
      // an empty History that replaces the cached one.
      expect(mockFetchHistory).toHaveBeenCalledWith(
        TEST_PUBLIC_KEY,
        MAINNET_NETWORK_DETAILS,
        false,
        { throwOnFailure: true },
      );
    });

    it("leaves what is shown when its reads fail", async () => {
      mockFetchPositions
        .mockResolvedValueOnce(holding("1000000000"))
        .mockRejectedValueOnce(new Error("offline"));
      mockFetchHistory.mockRejectedValueOnce(new Error("offline"));
      const { result } = renderHook(
        () => useGetAccountData({ showHidden: false, includeIcons: false }),
        { wrapper },
      );
      await act(async () => {
        await result.current.fetchData({ useAppDataCache: false });
      });

      let outcome: unknown = "unsettled";
      await act(async () => {
        outcome = await result.current.refreshPositionData();
      });

      expect(outcome).toBeUndefined();
      expect(totalTokens(result)).toBe("1000000000");
      expect((result.current.state.data as any).hasPositionsError).toBe(false);
    });

    // Both write positions, and the load's read started first: it must not
    // put back the older figures when it lands last.
    it("keeps its read when the load's older read lands after it", async () => {
      const loadRead = deferred<AccountPositions>();
      mockFetchPositions
        .mockReturnValueOnce(loadRead.promise)
        .mockResolvedValueOnce(holding("1500000000"));
      const { result } = renderHook(
        () => useGetAccountData({ showHidden: false, includeIcons: false }),
        { wrapper },
      );

      let load: Promise<unknown> = Promise.resolve();
      act(() => {
        load = result.current.fetchData({ useAppDataCache: false });
      });
      await waitFor(() =>
        expect((result.current.state.data as any)?.type).toBe(
          AppDataType.RESOLVED,
        ),
      );
      await act(async () => {
        await result.current.refreshPositionData();
      });
      await act(async () => {
        loadRead.resolve(holding("1000000000"));
        await load;
      });

      expect(totalTokens(result)).toBe("1500000000");
    });
  });

  describe("after a deposit", () => {
    // Home's load can read the positions before the indexer has the deposit;
    // it catches up a few seconds later.
    it("re-reads Positions until the deposit shows, then stops", async () => {
      jest.useFakeTimers();
      mockFetchPositions
        .mockResolvedValueOnce(holding("1000000000")) // load: 100
        .mockResolvedValueOnce(holding("1000000000")) // not indexed yet
        .mockResolvedValueOnce(holding("1500000000")); // 150: it shows
      const store = storeAwaiting(AWAITED);
      const { result } = renderWithStore(store);

      await act(async () => {
        await result.current.fetchData({ useAppDataCache: false });
      });
      await waitFor(() => expect(mockFetchPositions).toHaveBeenCalledTimes(2));

      await act(async () => {
        await jest.advanceTimersByTimeAsync(AWAITED_POSITION_CHANGE_POLL_MS);
      });

      await waitFor(() =>
        expect(store.getState().earn.awaitedPositionChange).toBeNull(),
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
        await jest.advanceTimersByTimeAsync(
          AWAITED_POSITION_CHANGE_POLL_MS * 3,
        );
      });
      expect(mockFetchPositions).toHaveBeenCalledTimes(3);
    });

    // Past its wait, a deposit still gets one more read after the load's,
    // which may have run before it was indexed; the 30s poll takes over
    // after that.
    it("reads once more and stops when the wait has expired", async () => {
      mockFetchPositions.mockResolvedValue(holding("1000000000"));
      const store = storeAwaiting({ ...AWAITED, expiresAt: 0 });
      const { result } = renderWithStore(store);

      await act(async () => {
        await result.current.fetchData({ useAppDataCache: false });
      });

      await waitFor(() =>
        expect(store.getState().earn.awaitedPositionChange).toBeNull(),
      );
      expect(mockFetchPositions).toHaveBeenCalledTimes(2);
    });

    it("leaves another account's deposit alone", async () => {
      const store = storeAwaiting({ ...AWAITED, publicKey: "GOTHER" });
      const { result } = renderWithStore(store);

      await act(async () => {
        await result.current.fetchData({ useAppDataCache: false });
      });

      expect(mockFetchPositions).toHaveBeenCalledTimes(1);
      expect(store.getState().earn.awaitedPositionChange).not.toBeNull();
    });

    // The load goes on writing after its positions land, and its scanned
    // balances take seconds. Their write must not put back the positions
    // the load read before the deposit was indexed once a newer read has
    // shown it.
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
        .mockResolvedValueOnce(holding("1000000000")) // load: 100, not indexed yet
        .mockResolvedValueOnce(holding("1500000000")); // indexed: 150
      const store = storeAwaiting(AWAITED);
      const { result } = renderWithStore(store);
      const heldTokens = () =>
        (result.current.state.data as any).positions.positions[0].blend
          .supply[0].totalTokens;

      let load: Promise<unknown> = Promise.resolve();
      act(() => {
        load = result.current.fetchData({ useAppDataCache: false });
      });
      await waitFor(() =>
        expect(store.getState().earn.awaitedPositionChange).toBeNull(),
      );
      expect(heldTokens()).toBe("1500000000");

      await act(async () => {
        finishScan();
        await load;
      });

      expect((result.current.state.data as any).isScanAppended).toBe(true);
      expect(heldTokens()).toBe("1500000000");
    });

    // A token's Activity is built from History, which has the deposit's
    // record by the time Positions show it.
    it("re-reads History once when the deposit shows", async () => {
      jest.useFakeTimers();
      mockFetchPositions
        .mockResolvedValueOnce(holding("1000000000")) // load: 100
        .mockResolvedValueOnce(holding("1500000000")); // 150: it shows
      const store = storeAwaiting(AWAITED);
      const { result } = renderWithStore(store);

      await act(async () => {
        await result.current.fetchData({ useAppDataCache: false });
      });
      await waitFor(() =>
        expect(store.getState().earn.awaitedPositionChange).toBeNull(),
      );
      await act(async () => {
        await jest.advanceTimersByTimeAsync(
          AWAITED_POSITION_CHANGE_POLL_MS * 3,
        );
      });

      expectHistoryReadOnce();
    });
  });

  describe("after a withdrawal", () => {
    // 500 held, 300 withdrawn: it shows once the row holds 350 or less.
    const WITHDRAWAL: AwaitedPositionChange = {
      kind: "withdraw",
      publicKey: TEST_PUBLIC_KEY,
      network: MAINNET_NETWORK_DETAILS.network,
      poolId: POOL_ID,
      assetId: "CUSDC",
      maxTokens: "350",
      expiresAt: Number.MAX_SAFE_INTEGER,
    };

    /** Home loaded: the load's read and the wait's first read made. */
    const loadHome = async (store: ReturnType<typeof makeDummyStore>) => {
      const rendered = renderWithStore(store);
      await act(async () => {
        await rendered.result.current.fetchData({ useAppDataCache: false });
      });
      await waitFor(() => expect(mockFetchPositions).toHaveBeenCalledTimes(2));
      return rendered;
    };

    const advanceBy = (ms: number) =>
      act(async () => {
        await jest.advanceTimersByTimeAsync(ms);
      });

    it("re-reads Positions every 3 s until the withdrawal shows, then stops", async () => {
      jest.useFakeTimers();
      mockFetchPositions
        .mockResolvedValueOnce(holding("5000000000")) // load: 500
        .mockResolvedValueOnce(holding("5000000000")) // not indexed yet
        .mockResolvedValueOnce(holding("5000000000")) // still not
        .mockResolvedValueOnce(holding("2000000000")); // 200: it shows
      const store = storeAwaiting(WITHDRAWAL);
      const { result } = await loadHome(store);

      await advanceBy(AWAITED_POSITION_CHANGE_POLL_MS);
      expect(mockFetchPositions).toHaveBeenCalledTimes(3);
      expect(store.getState().earn.awaitedPositionChange).toEqual(WITHDRAWAL);

      await advanceBy(AWAITED_POSITION_CHANGE_POLL_MS);
      await waitFor(() =>
        expect(store.getState().earn.awaitedPositionChange).toBeNull(),
      );
      expect(mockFetchPositions).toHaveBeenCalledTimes(4);
      expect(totalTokens(result)).toBe("2000000000");

      await advanceBy(AWAITED_POSITION_CHANGE_POLL_MS * 3);
      expect(mockFetchPositions).toHaveBeenCalledTimes(4);
    });

    // So the token's Activity shows the withdrawal's record.
    it("re-reads History once when the withdrawal shows", async () => {
      jest.useFakeTimers();
      mockFetchPositions
        .mockResolvedValueOnce(holding("5000000000")) // load: 500
        .mockResolvedValueOnce(holding("5000000000")) // not indexed yet
        .mockResolvedValueOnce(ZERO_POSITIONS); // all out: the pool is gone
      const store = storeAwaiting(WITHDRAWAL);
      await loadHome(store);

      await advanceBy(AWAITED_POSITION_CHANGE_POLL_MS);
      await waitFor(() =>
        expect(store.getState().earn.awaitedPositionChange).toBeNull(),
      );
      await advanceBy(AWAITED_POSITION_CHANGE_POLL_MS * 3);

      expectHistoryReadOnce();
    });

    it("stops when the wait expires, and leaves History alone", async () => {
      jest.useFakeTimers();
      mockFetchPositions.mockResolvedValue(holding("5000000000"));
      const store = storeAwaiting({
        ...WITHDRAWAL,
        expiresAt: Date.now() + AWAITED_POSITION_CHANGE_POLL_MS * 2,
      });
      await loadHome(store);

      await advanceBy(AWAITED_POSITION_CHANGE_POLL_MS * 2);
      await waitFor(() =>
        expect(store.getState().earn.awaitedPositionChange).toBeNull(),
      );
      expect(mockFetchPositions).toHaveBeenCalledTimes(4);

      await advanceBy(AWAITED_POSITION_CHANGE_POLL_MS * 3);
      expect(mockFetchPositions).toHaveBeenCalledTimes(4);
      expect(mockFetchHistory).not.toHaveBeenCalled();
    });

    // Neither says anything about the withdrawal, so neither ends the wait.
    it.each([
      [
        "fails",
        () => mockFetchPositions.mockRejectedValueOnce(new Error("offline")),
      ],
      [
        "comes back with no detail for the pool",
        () =>
          mockFetchPositions.mockResolvedValueOnce(
            withoutDetail(holding("5000000000")),
          ),
      ],
    ])("keeps waiting through a read that %s", async (_, answerFirstPoll) => {
      jest.useFakeTimers();
      mockFetchPositions.mockResolvedValueOnce(holding("5000000000")); // load
      answerFirstPoll();
      // The next read shows it.
      mockFetchPositions.mockResolvedValueOnce(holding("2000000000"));
      const store = storeAwaiting(WITHDRAWAL);
      await loadHome(store);

      // Just short of the next read, with the first one dealt with.
      await advanceBy(AWAITED_POSITION_CHANGE_POLL_MS - 1);
      expect(store.getState().earn.awaitedPositionChange).toEqual(WITHDRAWAL);
      expect(mockFetchHistory).not.toHaveBeenCalled();

      await advanceBy(1);
      await waitFor(() =>
        expect(store.getState().earn.awaitedPositionChange).toBeNull(),
      );
      expect(mockFetchPositions).toHaveBeenCalledTimes(3);
      expectHistoryReadOnce();
    });
  });

  // Guards against the earnOptions dispatch undoing the scan: landing after
  // the mainnet scanned-balances block, it spreads `payload`, and the reducer
  // fully replaces state per dispatch (helpers/request.ts), so a scan written
  // anywhere but `payload` would have `balances`/`isScanAppended` revert
  // right after it lands. Affects every mainnet account Home reads them for.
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
    // The empty state's earn options, which wait on nothing but the flags.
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
  // so it is read wherever deposits are offered, tab or no tab, and Earn's
  // token picker lists from both lists Home read.
  it("fetches the pool catalog and earn options while only earn_deposit is on", async () => {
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
    expect(getEarnOptionsSpy).toHaveBeenCalledTimes(1);
    // On Home's data, where the Earn tile reads the pool's status.
    await waitFor(() =>
      expect((result.current.state.data as any).pools).toEqual([frozenPool]),
    );
  });

  describe("Earn's catalog", () => {
    const POOLS = [{ id: POOL_ID, name: "Fixed", reserves: [] }] as any;
    const OPTIONS = [{ assetId: "CUSDC", symbol: "USDC", pools: [] }] as any;
    const NEW_POOLS = [{ id: POOL_ID, name: "Fixed v2", reserves: [] }] as any;
    const NEW_OPTIONS = [{ assetId: "CXLM", symbol: null, pools: [] }] as any;
    const depositStore = (cache?: object) =>
      makeDummyStore({
        remoteConfig: { ...TEST_REMOTE_CONFIG, earn_deposit: true },
        ...(cache
          ? {
              cache: { ...cacheReducer(undefined, { type: "init" }), ...cache },
            }
          : {}),
      });

    // So Earn's token picker can list without a spinner.
    it("saves it to the session cache", async () => {
      getPoolsSpy.mockResolvedValueOnce(POOLS);
      getEarnOptionsSpy.mockResolvedValueOnce(OPTIONS);
      const store = depositStore();
      const { result } = renderWithStore(store);

      await act(async () => {
        await result.current.fetchData({ useAppDataCache: false });
      });

      await waitFor(() =>
        expect(
          getCachedEarnCatalog(store.getState(), MAINNET_NETWORK_DETAILS),
        ).toEqual({ pools: POOLS, earnOptions: OPTIONS }),
      );
    });

    // Back on Home from Earn, a frozen pool's badge and the Earn tile's check
    // don't wait for the load's own read.
    it("starts from the cached copy on load", async () => {
      getPoolsSpy.mockImplementationOnce(() => new Promise(() => undefined));
      getEarnOptionsSpy.mockImplementationOnce(
        () => new Promise(() => undefined),
      );
      const store = depositStore({
        earnPools: {
          [NETWORKS.PUBLIC]: { pools: POOLS, updatedAt: Date.now() },
        },
        earnOptions: {
          [NETWORKS.PUBLIC]: { options: OPTIONS, updatedAt: Date.now() },
        },
      });
      const { result } = renderWithStore(store);

      await act(async () => {
        await result.current.fetchData({ useAppDataCache: false });
      });

      const data = result.current.state.data as any;
      expect(data.pools).toEqual(POOLS);
      expect(data.earnOptions).toEqual(OPTIONS);
    });

    it("re-reads it every 30 seconds", async () => {
      jest.useFakeTimers();
      getPoolsSpy.mockResolvedValueOnce(POOLS).mockResolvedValueOnce(NEW_POOLS);
      getEarnOptionsSpy
        .mockResolvedValueOnce(OPTIONS)
        .mockResolvedValueOnce(NEW_OPTIONS);
      const store = depositStore();
      const { result } = renderWithStore(store);
      const data = () => result.current.state.data as any;
      await act(async () => {
        await result.current.fetchData({ useAppDataCache: false });
      });
      await waitFor(() => expect(data().pools).toEqual(POOLS));

      await act(async () => {
        await jest.advanceTimersByTimeAsync(30_000);
      });

      await waitFor(() => expect(data().pools).toEqual(NEW_POOLS));
      expect(data().earnOptions).toEqual(NEW_OPTIONS);
      expect(
        getCachedEarnCatalog(store.getState(), MAINNET_NETWORK_DETAILS),
      ).toEqual({ pools: NEW_POOLS, earnOptions: NEW_OPTIONS });
    });

    it("keeps it on screen when a 30-second re-read fails", async () => {
      jest.useFakeTimers();
      getPoolsSpy
        .mockResolvedValueOnce(POOLS)
        .mockRejectedValueOnce(new Error("offline"));
      getEarnOptionsSpy
        .mockResolvedValueOnce(OPTIONS)
        .mockRejectedValueOnce(new Error("offline"));
      const store = depositStore();
      const { result } = renderWithStore(store);
      const data = () => result.current.state.data as any;
      await act(async () => {
        await result.current.fetchData({ useAppDataCache: false });
      });
      await waitFor(() => expect(data().earnOptions).toEqual(OPTIONS));

      // Marks the poll's write landing.
      mockFetchBalances.mockImplementationOnce(() =>
        Promise.resolve(REFRESHED_BALANCES),
      );
      await act(async () => {
        await jest.advanceTimersByTimeAsync(30_000);
      });

      await waitFor(() => expect(data().balances).toEqual(REFRESHED_BALANCES));
      expect(getPoolsSpy).toHaveBeenCalledTimes(2);
      expect(data().pools).toEqual(POOLS);
      expect(data().earnOptions).toEqual(OPTIONS);
    });

    // A slow Earn backend doesn't hold up Home's balances.
    it("refreshes the balances every 30 seconds without waiting for its re-read", async () => {
      jest.useFakeTimers();
      getPoolsSpy
        .mockResolvedValueOnce(POOLS)
        .mockImplementationOnce(() => new Promise(() => undefined));
      getEarnOptionsSpy
        .mockResolvedValueOnce(OPTIONS)
        .mockImplementationOnce(() => new Promise(() => undefined));
      const store = depositStore();
      const { result } = renderWithStore(store);
      const data = () => result.current.state.data as any;
      await act(async () => {
        await result.current.fetchData({ useAppDataCache: false });
      });
      await waitFor(() => expect(data().pools).toEqual(POOLS));

      mockFetchBalances.mockImplementationOnce(() =>
        Promise.resolve(REFRESHED_BALANCES),
      );
      await act(async () => {
        await jest.advanceTimersByTimeAsync(30_000);
      });

      await waitFor(() => expect(data().balances).toEqual(REFRESHED_BALANCES));
      expect(data().pools).toEqual(POOLS);
      expect(data().earnOptions).toEqual(OPTIONS);
    });

    it("lands its 30-second re-read onto the refreshed balances", async () => {
      jest.useFakeTimers();
      let finishPools: () => void = () => undefined;
      getPoolsSpy.mockResolvedValueOnce(POOLS).mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finishPools = () => resolve(NEW_POOLS);
          }),
      );
      getEarnOptionsSpy
        .mockResolvedValueOnce(OPTIONS)
        .mockResolvedValueOnce(NEW_OPTIONS);
      const store = depositStore();
      const { result } = renderWithStore(store);
      const data = () => result.current.state.data as any;
      await act(async () => {
        await result.current.fetchData({ useAppDataCache: false });
      });
      await waitFor(() => expect(data().pools).toEqual(POOLS));

      mockFetchBalances.mockImplementationOnce(() =>
        Promise.resolve(REFRESHED_BALANCES),
      );
      await act(async () => {
        await jest.advanceTimersByTimeAsync(30_000);
      });
      await waitFor(() => expect(data().balances).toEqual(REFRESHED_BALANCES));
      await act(async () => {
        finishPools();
      });

      await waitFor(() => expect(data().pools).toEqual(NEW_POOLS));
      expect(data().earnOptions).toEqual(NEW_OPTIONS);
      expect(data().balances).toEqual(REFRESHED_BALANCES);
    });
  });
});
