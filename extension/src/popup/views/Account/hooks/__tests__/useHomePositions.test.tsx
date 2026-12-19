import React from "react";
import { Provider } from "react-redux";
import { act, renderHook } from "@testing-library/react";
import { captureException } from "@sentry/browser";

import {
  MAINNET_NETWORK_DETAILS,
  NETWORKS,
  NetworkDetails,
  TESTNET_NETWORK_DETAILS,
} from "@shared/constants/stellar";
import { HorizonOperation } from "@shared/api/types";
import { AccountPositions } from "@shared/api/types/blend";
import { BLEND_FIXED_POOL_IDS } from "@shared/constants/blend";
import * as ApiInternal from "@shared/api/internal";
import { DEFAULT_CACHE_STALE_MS } from "helpers/request";
import * as GetHistoryHooks from "helpers/hooks/useGetHistory";
import * as GetPositionsHooks from "helpers/hooks/useGetPositions";
import { AWAITED_POSITION_CHANGE_POLL_MS } from "popup/components/earn/helpers/awaitedPositionChange";
import { HOME_POLL_INTERVAL_MS } from "popup/constants/home";
import { reducer as cacheReducer } from "popup/ducks/cache";
import {
  AwaitedPositionChange,
  initialState as earnInitialState,
  saveAwaitedPositionChange,
} from "popup/ducks/earn";
import {
  makeDummyStore,
  mockBalances,
  TEST_PUBLIC_KEY,
  TEST_REMOTE_CONFIG,
} from "popup/__testHelpers__";

import { useHomeBalances } from "../useHomeBalances";
import { HomePositions, useHomePositions } from "../useHomePositions";

jest.mock("@sentry/browser", () => ({
  ...jest.requireActual("@sentry/browser"),
  captureException: jest.fn(),
}));

const OTHER_PUBLIC_KEY =
  "GCKUVXILBNYS4FDNWCGCYSJBY2PBQ4KAW2M5CODRVJPUFM62IJFH67J2";

const ZERO_POSITIONS: AccountPositions = {
  address: TEST_PUBLIC_KEY,
  totalValueUsd: null,
  netApy: null,
  positions: [],
  backstop: [],
};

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

/** The same read with its pools' detail missing: what they hold is unknown. */
const withoutDetail = (read: AccountPositions): AccountPositions => ({
  ...read,
  positions: read.positions.map((pool) => ({ ...pool, blend: undefined })),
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

const makeStore = ({
  cachedPositions,
  cachedAt = Date.now(),
  awaitedPositionChange = null,
}: {
  cachedPositions?: AccountPositions;
  cachedAt?: number;
  awaitedPositionChange?: AwaitedPositionChange | null;
} = {}) =>
  makeDummyStore({
    remoteConfig: { ...TEST_REMOTE_CONFIG, positions_enabled: true },
    cache: {
      ...cacheReducer(undefined, { type: "init" }),
      ...(cachedPositions
        ? {
            positionsData: {
              [NETWORKS.PUBLIC]: {
                [TEST_PUBLIC_KEY]: { ...cachedPositions, updatedAt: cachedAt },
              },
            },
          }
        : {}),
    },
    earn: { ...earnInitialState, awaitedPositionChange },
  });

type Store = ReturnType<typeof makeStore>;

const storeAwaiting = (awaitedPositionChange: AwaitedPositionChange) =>
  makeStore({ awaitedPositionChange });

/** A store whose cache holds this account's positions, saved at `updatedAt`. */
const storeWithCachedPositions = (
  positions: AccountPositions,
  updatedAt = Date.now(),
) => makeStore({ cachedPositions: positions, cachedAt: updatedAt });

interface Params {
  publicKey: string | null;
  networkDetails: NetworkDetails | null;
  useCache: boolean;
  isOnline: boolean;
  isOffered: boolean;
  refreshBalances: () => Promise<void>;
}

/** Home's balances re-read, which a position change waits for. */
const mockRefreshBalances = jest.fn();

const PARAMS: Params = {
  publicKey: TEST_PUBLIC_KEY,
  networkDetails: MAINNET_NETWORK_DETAILS,
  useCache: true,
  isOnline: true,
  isOffered: true,
  refreshBalances: mockRefreshBalances,
};

const storeWrapper =
  (store: Store) =>
  ({ children }: { children: React.ReactNode }) => (
    <Provider store={store}>{children}</Provider>
  );

const renderSection = (store: Store, overrides: Partial<Params> = {}) => {
  const renders: HomePositions[] = [];
  const hook = renderHook(
    (props: Params) => {
      const section = useHomePositions(props);
      renders.push(section);
      return section;
    },
    {
      initialProps: { ...PARAMS, ...overrides },
      wrapper: storeWrapper(store),
    },
  );
  return { ...hook, renders };
};

/** Lets the reads in flight settle, moving the clock by `ms`. */
const advance = async (ms = 0) => {
  await act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });
};

/** The tokens the section holds in its first pool's first row. */
const totalTokens = (section: HomePositions) =>
  section.positions?.positions[0]?.blend?.supply[0]?.totalTokens;

const mockFetchPositions = jest.fn();
const mockFetchHistory = jest.fn();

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

describe("useHomePositions", () => {
  let useGetPositionsSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.useFakeTimers();
    // Zero positions (not an error) by default: the Positions tab's empty
    // state.
    mockFetchPositions.mockImplementation(() =>
      Promise.resolve(ZERO_POSITIONS),
    );
    useGetPositionsSpy = jest
      .spyOn(GetPositionsHooks, "useGetPositions")
      .mockReturnValue({ state: {} as any, fetchData: mockFetchPositions });
    // History, re-read with positions when a token's position screen opens:
    // its cache is what the screen's Activity reads.
    mockFetchHistory.mockImplementation(() => Promise.resolve([]));
    jest
      .spyOn(GetHistoryHooks, "useGetHistory")
      .mockReturnValue({ state: {} as any, fetchData: mockFetchHistory });
    mockRefreshBalances.mockImplementation(() => Promise.resolve());
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
    mockFetchPositions.mockReset();
    mockFetchHistory.mockReset();
    mockRefreshBalances.mockReset();
  });

  // Home reads positions fresh on every open. A copy cached in the last 3
  // minutes shows at once, so the tab has no spinner, and the fresh read
  // replaces it.
  describe("on load", () => {
    it("shows the cached positions at once, then the fresh read", async () => {
      const fresh = deferred<AccountPositions>();
      mockFetchPositions.mockReturnValueOnce(fresh.promise);
      const { result, renders } = renderSection(
        storeWithCachedPositions(holding("1000000000")),
      );

      expect(result.current.status).toBe("loaded");
      expect(totalTokens(result.current)).toBe("1000000000");
      expect(useGetPositionsSpy).toHaveBeenCalledWith({ useCache: false });
      expect(mockFetchPositions).toHaveBeenCalledWith(
        expect.objectContaining({ useCache: false }),
      );

      await act(async () => {
        fresh.resolve(holding("1500000000"));
      });
      await advance();

      expect(totalTokens(result.current)).toBe("1500000000");
      // Never the spinner: every render already had positions.
      expect(renders.every((render) => render.status === "loaded")).toBe(true);
    });

    // As a failed poll does: a failed read leaves the copy on screen rather
    // than swapping it for the error.
    it("keeps the cached positions when the fresh read fails", async () => {
      mockFetchPositions.mockRejectedValueOnce(new Error("offline"));
      const { result } = renderSection(
        storeWithCachedPositions(holding("1000000000")),
      );

      await advance();

      expect(result.current.status).toBe("loaded");
      expect(totalTokens(result.current)).toBe("1000000000");
    });

    it("shows the error when nothing is cached and the read fails", async () => {
      mockFetchPositions.mockRejectedValueOnce(new Error("offline"));
      const { result } = renderSection(makeStore());

      await advance();

      expect(result.current.status).toBe("error");
      expect(result.current.positions).toBeNull();
    });

    it.each([
      [
        "the cached copy is over 3 minutes old",
        () => Date.now() - DEFAULT_CACHE_STALE_MS - 1,
        true,
      ],
      ["an account switch forces fresh reads", () => Date.now(), false],
    ])(
      "waits for the fresh read when %s",
      async (_label, getUpdatedAt, useCache) => {
        const fresh = deferred<AccountPositions>();
        mockFetchPositions.mockReturnValueOnce(fresh.promise);
        const { result } = renderSection(
          storeWithCachedPositions(holding("1000000000"), getUpdatedAt()),
          { useCache },
        );

        await advance();
        expect(result.current.status).toBe("loading");
        expect(result.current.positions).toBeNull();

        await act(async () => {
          fresh.resolve(holding("1500000000"));
        });
        await advance();

        expect(result.current.status).toBe("loaded");
        expect(totalTokens(result.current)).toBe("1500000000");
      },
    );
  });

  describe("polling", () => {
    it("polls on its own every 15 s", async () => {
      mockFetchPositions
        .mockResolvedValueOnce(holding("1000000000"))
        .mockResolvedValueOnce(holding("1500000000"))
        .mockResolvedValueOnce(holding("2000000000"));
      const { result } = renderSection(makeStore());
      await advance();
      expect(mockFetchPositions).toHaveBeenCalledTimes(1);

      await advance(HOME_POLL_INTERVAL_MS);
      expect(mockFetchPositions).toHaveBeenCalledTimes(2);
      expect(totalTokens(result.current)).toBe("1500000000");

      await advance(HOME_POLL_INTERVAL_MS);
      expect(mockFetchPositions).toHaveBeenCalledTimes(3);
      expect(totalTokens(result.current)).toBe("2000000000");
      expect(mockFetchPositions).toHaveBeenLastCalledWith(
        expect.objectContaining({ useCache: false }),
      );
    });

    it("lands positions without waiting for the balances read", async () => {
      const balancesRead = deferred<never>();
      jest
        .spyOn(ApiInternal, "getAccountBalances")
        .mockReturnValue(balancesRead.promise);
      jest.spyOn(ApiInternal, "getTokenPrices").mockResolvedValue({} as never);
      jest
        .spyOn(ApiInternal, "getHiddenAssets")
        .mockResolvedValue({ hiddenAssets: {}, error: "" });
      mockFetchPositions.mockResolvedValue(holding("1000000000"));
      const { result } = renderHook(
        () => ({
          balances: useHomeBalances(PARAMS),
          positions: useHomePositions(PARAMS),
        }),
        { wrapper: storeWrapper(makeStore()) },
      );

      await advance();

      expect(result.current.balances.status).toBe("loading");
      expect(result.current.positions.status).toBe("loaded");
      expect(totalTokens(result.current.positions)).toBe("1000000000");
    });

    it("keeps the positions on screen when a poll fails", async () => {
      mockFetchPositions
        .mockResolvedValueOnce(holding("1000000000"))
        .mockRejectedValueOnce(new Error("offline"));
      const { result, renders } = renderSection(makeStore());
      await advance();

      await advance(HOME_POLL_INTERVAL_MS);

      expect(mockFetchPositions).toHaveBeenCalledTimes(2);
      expect(result.current.status).toBe("loaded");
      expect(totalTokens(result.current)).toBe("1000000000");
      expect(renders.some((render) => render.status === "error")).toBe(false);
    });

    it("shows the error only when nothing was ever loaded, and clears it on the next good read", async () => {
      mockFetchPositions
        .mockRejectedValueOnce(new Error("offline"))
        .mockRejectedValueOnce(new Error("offline"))
        .mockResolvedValueOnce(holding("1000000000"));
      const { result } = renderSection(makeStore());
      await advance();
      expect(result.current.status).toBe("error");

      await advance(HOME_POLL_INTERVAL_MS);
      expect(result.current.status).toBe("error");
      expect(result.current.positions).toBeNull();

      await advance(HOME_POLL_INTERVAL_MS);
      expect(result.current.status).toBe("loaded");
      expect(totalTokens(result.current)).toBe("1000000000");
    });

    it("drops a read for another account", async () => {
      const accountALoad = deferred<AccountPositions>();
      const accountARefresh = deferred<AccountPositions>();
      const accountB = deferred<AccountPositions>();
      mockFetchPositions
        .mockReturnValueOnce(accountALoad.promise)
        .mockReturnValueOnce(accountARefresh.promise)
        .mockReturnValueOnce(accountB.promise);
      const { result, rerender } = renderSection(makeStore());
      await advance();
      // A position screen of A's asks for a re-read too.
      act(() => {
        result.current.refreshPositionData();
      });

      rerender({ ...PARAMS, publicKey: OTHER_PUBLIC_KEY });
      await advance();

      // A's read lands while B's still runs.
      await act(async () => {
        accountALoad.resolve(holding("1000000000"));
      });
      await advance();
      expect(result.current.status).toBe("loading");
      expect(result.current.positions).toBeNull();

      await act(async () => {
        accountB.resolve(holding("9990000000"));
      });
      await advance();
      expect(result.current.status).toBe("loaded");
      expect(totalTokens(result.current)).toBe("9990000000");

      // And another lands after B's.
      await act(async () => {
        accountARefresh.resolve(holding("1000000000"));
      });
      await advance();
      expect(result.current.status).toBe("loaded");
      expect(totalTokens(result.current)).toBe("9990000000");
    });

    // A read for an account no longer on screen must not reset which read is
    // newest for the account that is.
    it("keeps the newer read when a read for another account lands between them", async () => {
      const accountBLoad = deferred<AccountPositions>();
      const accountALoad = deferred<AccountPositions>();
      mockFetchPositions
        .mockReturnValueOnce(accountBLoad.promise)
        .mockReturnValueOnce(accountALoad.promise)
        .mockResolvedValueOnce(holding("1500000000"));
      const { result, rerender } = renderSection(makeStore(), {
        publicKey: OTHER_PUBLIC_KEY,
      });
      await advance();
      rerender(PARAMS);
      await advance();
      await act(async () => {
        await result.current.refreshPositionData();
      });
      expect(totalTokens(result.current)).toBe("1500000000");

      await act(async () => {
        accountBLoad.resolve(holding("9990000000"));
      });
      await act(async () => {
        accountALoad.resolve(holding("1000000000"));
      });
      await advance();

      expect(totalTokens(result.current)).toBe("1500000000");
    });

    it("starts again from its first state when positions are offered again", async () => {
      mockFetchPositions
        .mockResolvedValueOnce(holding("1000000000"))
        .mockReturnValueOnce(new Promise(() => {}));
      const { result, rerender, renders } = renderSection(makeStore());
      await advance();
      expect(totalTokens(result.current)).toBe("1000000000");

      rerender({ ...PARAMS, isOffered: false });
      await advance();
      const firstRender = renders.length;
      rerender(PARAMS);
      await advance();

      expect(renders.slice(firstRender)).toEqual(
        expect.not.arrayContaining([
          expect.objectContaining({ status: "loaded" }),
        ]),
      );
      expect(result.current.status).toBe("loading");
      expect(result.current.positions).toBeNull();
    });

    it("doesn't read while positions aren't offered, and loads when they turn on", async () => {
      mockFetchPositions.mockResolvedValue(holding("1000000000"));
      const store = storeAwaiting(AWAITED);
      const { result, rerender } = renderSection(store, { isOffered: false });
      await advance();
      await advance(HOME_POLL_INTERVAL_MS);

      expect(mockFetchPositions).not.toHaveBeenCalled();
      expect(result.current.status).toBe("idle");
      expect(result.current.isUpdating).toBe(false);

      rerender({ ...PARAMS, isOffered: true });
      await advance();

      expect(result.current.status).toBe("loaded");
      expect(totalTokens(result.current)).toBe("1000000000");
      expect(result.current.isUpdating).toBe(true);
    });
  });

  describe("isUpdating", () => {
    it("isUpdating only while the awaited change is this account's", async () => {
      // Never shows the deposit, so the wait stays open.
      mockFetchPositions.mockResolvedValue(holding("1000000000"));
      const store = storeAwaiting(AWAITED);
      const { result, rerender } = renderSection(store);
      await advance();
      expect(result.current.isUpdating).toBe(true);

      rerender({ ...PARAMS, publicKey: OTHER_PUBLIC_KEY });
      await advance();
      expect(result.current.isUpdating).toBe(false);

      rerender({ ...PARAMS, networkDetails: TESTNET_NETWORK_DETAILS });
      await advance();
      expect(result.current.isUpdating).toBe(false);

      rerender(PARAMS);
      await advance();
      expect(result.current.isUpdating).toBe(true);

      act(() => {
        store.dispatch(saveAwaitedPositionChange(null));
      });
      expect(result.current.isUpdating).toBe(false);
    });
  });

  // A token's position screen asks for this as it opens, so its figures and
  // Activity are current.
  describe("refreshPositionData", () => {
    it("re-reads positions and History", async () => {
      mockFetchPositions
        .mockResolvedValueOnce(holding("1000000000"))
        .mockResolvedValueOnce(holding("1500000000"));
      const { result } = renderSection(makeStore());
      await advance();

      await act(async () => {
        await result.current.refreshPositionData();
      });

      expect(totalTokens(result.current)).toBe("1500000000");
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
      const { result } = renderSection(makeStore());
      await advance();

      let outcome: unknown = "unsettled";
      await act(async () => {
        outcome = await result.current.refreshPositionData();
      });

      expect(outcome).toBeUndefined();
      expect(totalTokens(result.current)).toBe("1000000000");
      expect(result.current.status).toBe("loaded");
    });

    it("reads only History while positions aren't offered", async () => {
      const { result } = renderSection(makeStore(), { isOffered: false });
      await advance();

      await act(async () => {
        await result.current.refreshPositionData();
      });

      expect(mockFetchPositions).not.toHaveBeenCalled();
      expectHistoryReadOnce();
      expect(result.current.status).toBe("idle");
    });

    // Both write positions, and the load's read started first: it must not
    // put back the older figures when it lands last.
    it("keeps its read when the load's older read lands after it", async () => {
      const loadRead = deferred<AccountPositions>();
      mockFetchPositions
        .mockReturnValueOnce(loadRead.promise)
        .mockResolvedValueOnce(holding("1500000000"));
      const { result } = renderSection(makeStore());
      await advance();

      await act(async () => {
        await result.current.refreshPositionData();
      });
      await act(async () => {
        loadRead.resolve(holding("1000000000"));
      });
      await advance();

      expect(totalTokens(result.current)).toBe("1500000000");
    });
  });

  describe("after a deposit", () => {
    // Home's load can read the positions before the indexer has the deposit;
    // it catches up a few seconds later.
    it("re-reads Positions until the deposit shows, then stops", async () => {
      mockFetchPositions
        .mockResolvedValueOnce(holding("1000000000")) // load: 100
        .mockResolvedValueOnce(holding("1000000000")) // not indexed yet
        .mockResolvedValueOnce(holding("1500000000")); // 150: it shows
      const store = storeAwaiting(AWAITED);
      const { result } = renderSection(store);

      await advance();
      expect(mockFetchPositions).toHaveBeenCalledTimes(2);

      await advance(AWAITED_POSITION_CHANGE_POLL_MS);

      expect(store.getState().earn.awaitedPositionChange).toBeNull();
      expect(totalTokens(result.current)).toBe("1500000000");
      // Every read after the load bypasses the cache.
      expect(mockFetchPositions).toHaveBeenLastCalledWith(
        expect.objectContaining({ useCache: false }),
      );

      await advance(AWAITED_POSITION_CHANGE_POLL_MS * 3);
      expect(mockFetchPositions).toHaveBeenCalledTimes(3);
    });

    // Past its wait, a deposit still gets one more read after the load's,
    // which may have run before it was indexed; the 15 s poll takes over
    // after that.
    it("reads once more and stops when the wait has expired", async () => {
      mockFetchPositions.mockResolvedValue(holding("1000000000"));
      const store = storeAwaiting({ ...AWAITED, expiresAt: 0 });
      renderSection(store);

      await advance();

      expect(store.getState().earn.awaitedPositionChange).toBeNull();
      expect(mockFetchPositions).toHaveBeenCalledTimes(2);
    });

    it("leaves another account's deposit alone", async () => {
      const store = storeAwaiting({ ...AWAITED, publicKey: "GOTHER" });
      renderSection(store);

      await advance();

      expect(mockFetchPositions).toHaveBeenCalledTimes(1);
      expect(store.getState().earn.awaitedPositionChange).not.toBeNull();
    });

    // A cached copy puts the section on screen at once, so the wait starts
    // while the load's own read still runs. That read started first: when it
    // lands last it must not put back the positions from before the deposit
    // was indexed.
    it("keeps the deposit shown when the load's slower writes land", async () => {
      const loadRead = deferred<AccountPositions>();
      mockFetchPositions
        .mockReturnValueOnce(loadRead.promise) // load: 100, not indexed yet
        .mockResolvedValueOnce(holding("1500000000")); // indexed: 150
      const store = makeStore({
        cachedPositions: holding("1000000000"),
        awaitedPositionChange: AWAITED,
      });
      const { result } = renderSection(store);

      await advance();
      expect(store.getState().earn.awaitedPositionChange).toBeNull();
      expect(totalTokens(result.current)).toBe("1500000000");

      await act(async () => {
        loadRead.resolve(holding("1000000000"));
      });
      await advance();

      expect(result.current.status).toBe("loaded");
      expect(totalTokens(result.current)).toBe("1500000000");
    });

    // A token's Activity is built from History, which has the deposit's
    // record by the time Positions show it.
    it("re-reads History once when the deposit shows", async () => {
      mockFetchPositions
        .mockResolvedValueOnce(holding("1000000000")) // load: 100
        .mockResolvedValueOnce(holding("1500000000")); // 150: it shows
      const store = storeAwaiting(AWAITED);
      renderSection(store);

      await advance();
      expect(store.getState().earn.awaitedPositionChange).toBeNull();
      await advance(AWAITED_POSITION_CHANGE_POLL_MS * 3);

      expectHistoryReadOnce();
    });

    // The deposit took the tokens out of the account too, and nothing else
    // reads the balances again when the deposit was closed while it was
    // processing: until they are, the total would add the new position to
    // the old balances, and show it as complete.
    it("stays updating until Home's balances are read again, then ends the wait", async () => {
      const balancesRead = deferred<void>();
      mockRefreshBalances.mockReturnValueOnce(balancesRead.promise);
      mockFetchPositions
        .mockResolvedValueOnce(holding("1000000000")) // load: 100
        .mockResolvedValueOnce(holding("1500000000")); // 150: it shows
      const store = storeAwaiting(AWAITED);
      const { result } = renderSection(store);

      await advance();
      expect(totalTokens(result.current)).toBe("1500000000");
      expect(mockRefreshBalances).toHaveBeenCalledTimes(1);
      expect(result.current.isUpdating).toBe(true);
      expect(store.getState().earn.awaitedPositionChange).toEqual(AWAITED);

      await act(async () => {
        balancesRead.resolve();
      });
      await advance();

      expect(result.current.isUpdating).toBe(false);
      expect(store.getState().earn.awaitedPositionChange).toBeNull();
      expect(mockRefreshBalances).toHaveBeenCalledTimes(1);
      expectHistoryReadOnce();
    });

    // Wired as Home wires them: the balances re-read is a poll round's,
    // with the Blockaid scan skipped, and History is read once, by the
    // follow-up, though the balances changed.
    it("re-reads Home's balances unscanned before the wait ends", async () => {
      const MOVED = { ...mockBalances, balances: {} } as never;
      const followUpRead = deferred<never>();
      const balancesSpy = jest
        .spyOn(ApiInternal, "getAccountBalances")
        .mockResolvedValueOnce(mockBalances as never) // load
        .mockResolvedValueOnce(mockBalances as never) // load's scan
        .mockReturnValueOnce(followUpRead.promise);
      jest.spyOn(ApiInternal, "getTokenPrices").mockResolvedValue({} as never);
      jest
        .spyOn(ApiInternal, "getHiddenAssets")
        .mockResolvedValue({ hiddenAssets: {}, error: "" });
      // Only the load's read is quick: the follow-up's waits for the
      // balances.
      const positionsAfterLoad = deferred<AccountPositions>();
      mockFetchPositions
        .mockResolvedValueOnce(holding("1000000000")) // load: 100
        .mockReturnValueOnce(positionsAfterLoad.promise); // 150: it shows
      const store = storeAwaiting(AWAITED);
      const { result } = renderHook(
        () => {
          const balances = useHomeBalances(PARAMS);
          const positions = useHomePositions({
            ...PARAMS,
            refreshBalances: balances.refreshForPositionChange,
          });
          return { balances, positions };
        },
        { wrapper: storeWrapper(store) },
      );
      await advance();
      expect(balancesSpy).toHaveBeenCalledTimes(2);

      await act(async () => {
        positionsAfterLoad.resolve(holding("1500000000"));
      });
      await advance();

      expect(balancesSpy).toHaveBeenCalledTimes(3);
      // `shouldSkipScan`
      expect(balancesSpy.mock.calls[2][3]).toBe(true);
      expect(result.current.positions.isUpdating).toBe(true);

      await act(async () => {
        followUpRead.resolve(MOVED);
      });
      await advance();

      expect(result.current.balances.balances?.balances).toEqual([]);
      expect(result.current.positions.isUpdating).toBe(false);
      expect(store.getState().earn.awaitedPositionChange).toBeNull();
      expectHistoryReadOnce();
    });

    it("leaves the balances alone while the deposit doesn't show", async () => {
      mockFetchPositions.mockResolvedValue(holding("1000000000"));
      const store = storeAwaiting(AWAITED);
      renderSection(store);
      await advance();

      await advance(AWAITED_POSITION_CHANGE_POLL_MS);
      await advance(AWAITED_POSITION_CHANGE_POLL_MS);

      expect(mockFetchPositions).toHaveBeenCalledTimes(4);
      expect(mockRefreshBalances).not.toHaveBeenCalled();
    });

    // The other account's total isn't updating, and its balances read lands
    // nowhere. The wait stays for the account it belongs to, and starts
    // over when it is back on screen.
    it("keeps the wait when the account changes while the balances read runs", async () => {
      const balancesRead = deferred<void>();
      mockRefreshBalances.mockReturnValueOnce(balancesRead.promise);
      mockFetchPositions
        .mockResolvedValueOnce(holding("1000000000")) // load: 100
        .mockResolvedValueOnce(holding("1500000000")); // 150: it shows
      const store = storeAwaiting(AWAITED);
      const { result, rerender } = renderSection(store);
      await advance();
      expect(mockRefreshBalances).toHaveBeenCalledTimes(1);

      rerender({ ...PARAMS, publicKey: OTHER_PUBLIC_KEY });
      await advance();
      expect(result.current.isUpdating).toBe(false);

      await act(async () => {
        balancesRead.resolve();
      });
      await advance();

      expect(store.getState().earn.awaitedPositionChange).toEqual(AWAITED);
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
    const loadHome = async (store: Store) => {
      const rendered = renderSection(store);
      await advance();
      expect(mockFetchPositions).toHaveBeenCalledTimes(2);
      return rendered;
    };

    // Every check below stays short of the 15 s poll, which reads on its own.
    it("re-reads Positions every 3 s until the withdrawal shows, then stops", async () => {
      mockFetchPositions
        .mockResolvedValueOnce(holding("5000000000")) // load: 500
        .mockResolvedValueOnce(holding("5000000000")) // not indexed yet
        .mockResolvedValueOnce(holding("5000000000")) // still not
        .mockResolvedValueOnce(holding("2000000000")); // 200: it shows
      const store = storeAwaiting(WITHDRAWAL);
      const { result } = await loadHome(store);

      await advance(AWAITED_POSITION_CHANGE_POLL_MS);
      expect(mockFetchPositions).toHaveBeenCalledTimes(3);
      expect(store.getState().earn.awaitedPositionChange).toEqual(WITHDRAWAL);

      await advance(AWAITED_POSITION_CHANGE_POLL_MS);
      expect(store.getState().earn.awaitedPositionChange).toBeNull();
      expect(mockFetchPositions).toHaveBeenCalledTimes(4);
      expect(totalTokens(result.current)).toBe("2000000000");

      await advance(AWAITED_POSITION_CHANGE_POLL_MS * 2);
      expect(mockFetchPositions).toHaveBeenCalledTimes(4);
    });

    // So the token's Activity shows the withdrawal's record.
    it("re-reads History once when the withdrawal shows", async () => {
      mockFetchPositions
        .mockResolvedValueOnce(holding("5000000000")) // load: 500
        .mockResolvedValueOnce(holding("5000000000")) // not indexed yet
        .mockResolvedValueOnce(ZERO_POSITIONS); // all out: the pool is gone
      const store = storeAwaiting(WITHDRAWAL);
      await loadHome(store);

      await advance(AWAITED_POSITION_CHANGE_POLL_MS);
      expect(store.getState().earn.awaitedPositionChange).toBeNull();
      await advance(AWAITED_POSITION_CHANGE_POLL_MS * 3);

      expectHistoryReadOnce();
    });

    // The withdrawn tokens are back in the account: the total waits for the
    // balances that hold them.
    it("stays updating until Home's balances are read again", async () => {
      const balancesRead = deferred<void>();
      mockRefreshBalances.mockReturnValueOnce(balancesRead.promise);
      mockFetchPositions
        .mockResolvedValueOnce(holding("5000000000")) // load: 500
        .mockResolvedValueOnce(holding("2000000000")); // 200: it shows
      const store = storeAwaiting(WITHDRAWAL);
      const { result } = await loadHome(store);

      expect(totalTokens(result.current)).toBe("2000000000");
      expect(mockRefreshBalances).toHaveBeenCalledTimes(1);
      expect(result.current.isUpdating).toBe(true);

      await act(async () => {
        balancesRead.resolve();
      });
      await advance();

      expect(result.current.isUpdating).toBe(false);
      expect(store.getState().earn.awaitedPositionChange).toBeNull();
    });

    it("stops when the wait expires, and leaves History alone", async () => {
      mockFetchPositions.mockResolvedValue(holding("5000000000"));
      const store = storeAwaiting({
        ...WITHDRAWAL,
        expiresAt: Date.now() + AWAITED_POSITION_CHANGE_POLL_MS * 2,
      });
      await loadHome(store);

      await advance(AWAITED_POSITION_CHANGE_POLL_MS * 2);
      expect(store.getState().earn.awaitedPositionChange).toBeNull();
      expect(mockFetchPositions).toHaveBeenCalledTimes(4);

      await advance(AWAITED_POSITION_CHANGE_POLL_MS * 2);
      expect(mockFetchPositions).toHaveBeenCalledTimes(4);
      expect(mockFetchHistory).not.toHaveBeenCalled();
      expect(mockRefreshBalances).not.toHaveBeenCalled();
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
      mockFetchPositions.mockResolvedValueOnce(holding("5000000000")); // load
      answerFirstPoll();
      // The next read shows it.
      mockFetchPositions.mockResolvedValueOnce(holding("2000000000"));
      const store = storeAwaiting(WITHDRAWAL);
      await loadHome(store);

      // Just short of the next read, with the first one dealt with.
      await advance(AWAITED_POSITION_CHANGE_POLL_MS - 1);
      expect(store.getState().earn.awaitedPositionChange).toEqual(WITHDRAWAL);
      expect(mockFetchHistory).not.toHaveBeenCalled();

      await advance(1);
      expect(store.getState().earn.awaitedPositionChange).toBeNull();
      expect(mockFetchPositions).toHaveBeenCalledTimes(3);
      expectHistoryReadOnce();
    });
  });
});

// The token screen's History re-read through the real History hook and
// client, with only the network stubbed. The suite above mocks the History
// hook, so it can't see what the client makes of a failed read.
describe("useHomePositions: the token screen's History re-read", () => {
  const operation = (id: string, createdAt: string) =>
    ({ id, created_at: createdAt, type: "payment" }) as HorizonOperation;

  const CACHED = operation("1", "2026-10-01T00:00:00Z");

  const storeWithHistory = () =>
    makeDummyStore({
      remoteConfig: { ...TEST_REMOTE_CONFIG, positions_enabled: true },
      cache: {
        ...cacheReducer(undefined, { type: "init" }),
        historyData: { [NETWORKS.PUBLIC]: { [TEST_PUBLIC_KEY]: [CACHED] } },
      },
    });

  const cachedHistory = (store: Store) =>
    (store.getState() as any).cache.historyData[NETWORKS.PUBLIC][
      TEST_PUBLIC_KEY
    ];

  /** Home loaded, then a token's position screen opened. */
  const openTokenScreen = async (store: Store) => {
    const { result } = renderSection(store);
    await act(async () => {});
    await act(async () => {
      await result.current.refreshPositionData();
    });
  };

  beforeEach(() => {
    jest.spyOn(GetPositionsHooks, "useGetPositions").mockReturnValue({
      state: {} as any,
      fetchData: () => Promise.resolve(ZERO_POSITIONS),
    });
    jest.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    jest.restoreAllMocks();
    (captureException as jest.Mock).mockClear();
  });

  it("keeps the History it has, and reports, when the read fails", async () => {
    const store = storeWithHistory();
    jest
      .spyOn(global, "fetch")
      .mockRejectedValue(new TypeError("Failed to fetch"));

    await openTokenScreen(store);

    expect(cachedHistory(store)).toEqual([CACHED]);
    expect(captureException).toHaveBeenCalledWith(
      expect.stringContaining("Error refreshing History on Account"),
    );
  });

  it("saves the fresh History, newest first, when the read succeeds", async () => {
    const store = storeWithHistory();
    const newer = operation("2", "2026-10-02T00:00:00Z");
    jest.spyOn(global, "fetch").mockResolvedValue({
      ok: true,
      json: () => Promise.resolve([CACHED, newer]),
    } as unknown as Response);

    await openTokenScreen(store);

    expect(cachedHistory(store)).toEqual([newer, CACHED]);
    expect(captureException).not.toHaveBeenCalledWith(
      expect.stringContaining("activity"),
    );
  });
});
