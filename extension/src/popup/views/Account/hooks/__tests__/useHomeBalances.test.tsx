import React from "react";
import BigNumber from "bignumber.js";
import { Provider } from "react-redux";
import { act, renderHook } from "@testing-library/react";

import {
  MAINNET_NETWORK_DETAILS,
  NetworkDetails,
  TESTNET_NETWORK_DETAILS,
} from "@shared/constants/stellar";
import { ApiTokenPrices } from "@shared/api/types";
import { AssetType } from "@shared/api/types/account-balance";
import { AccountBalancesInterface } from "@shared/api/types/backend-api";
import { defaultBlockaidScanAssetResult } from "@shared/helpers/stellar";
import * as ApiInternal from "@shared/api/internal";
import {
  reducer as cacheReducer,
  saveBalancesForAccount,
  saveTokenPrices,
} from "popup/ducks/cache";
import { fetchFeatureFlags } from "popup/ducks/remoteConfig";
import { getBalanceCanonicalKey } from "popup/helpers/balance";
import {
  HOME_POLL_INTERVAL_MS,
  HOME_REQUEST_TIMEOUT_MS,
} from "popup/constants/home";
import {
  makeDummyStore,
  mockBalances,
  TEST_CANONICAL,
  TEST_PUBLIC_KEY,
  TEST_REMOTE_CONFIG,
  TEST_USDC_CANONICAL,
} from "popup/__testHelpers__";

import {
  getBalancesSignature,
  HomeBalances,
  useHomeBalances,
} from "../useHomeBalances";

jest.mock("@sentry/browser", () => ({
  ...jest.requireActual("@sentry/browser"),
  captureException: jest.fn(),
}));

const OTHER_PUBLIC_KEY =
  "GCKUVXILBNYS4FDNWCGCYSJBY2PBQ4KAW2M5CODRVJPUFM62IJFH67J2";

/** What a scanned read returns: USDC is flagged as spam. */
const SCANNED = mockBalances as unknown as AccountBalancesInterface;
const USDC_VERDICT = (SCANNED.balances as any)[TEST_USDC_CANONICAL]
  .blockaidData;

const mapBalances = (
  balances: AccountBalancesInterface,
  change: (balance: any) => any,
): AccountBalancesInterface => ({
  ...balances,
  balances: Object.fromEntries(
    Object.entries(balances.balances ?? {}).map(([key, balance]) => [
      key,
      change(balance),
    ]),
  ) as AccountBalancesInterface["balances"],
});

/** What a read that skipped the scan returns: no verdicts. */
const UNSCANNED = mapBalances(SCANNED, (balance) => ({
  ...balance,
  blockaidData: defaultBlockaidScanAssetResult,
}));

/** The same tokens, with a different XLM total. */
const withXlmTotal = (balances: AccountBalancesInterface, total: string) =>
  mapBalances(balances, (balance) =>
    balance.token.code === "XLM"
      ? { ...balance, total: new BigNumber(total) }
      : balance,
  );

/** A verdict no other read brings. */
const MALICIOUS_VERDICT = { ...USDC_VERDICT, result_type: "Malicious" };

/** The same tokens, with USDC's verdict set to `blockaidData`. */
const withUsdcVerdict = (
  balances: AccountBalancesInterface,
  blockaidData: object,
) =>
  mapBalances(balances, (balance) =>
    balance.token.code === "USDC" && "issuer" in balance.token
      ? { ...balance, blockaidData }
      : balance,
  );

const PRICES: ApiTokenPrices = {
  native: { currentPrice: "0.5", percentagePriceChange24h: "1" },
  [TEST_CANONICAL]: { currentPrice: "2", percentagePriceChange24h: "0" },
  [TEST_USDC_CANONICAL]: { currentPrice: "1", percentagePriceChange24h: "0" },
};
const NEWER_PRICES: ApiTokenPrices = {
  native: { currentPrice: "0.6", percentagePriceChange24h: "2" },
  [TEST_CANONICAL]: { currentPrice: "2", percentagePriceChange24h: "0" },
  [TEST_USDC_CANONICAL]: { currentPrice: "1", percentagePriceChange24h: "0" },
};

const deferred = <T,>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
};

const makeStore = ({
  remoteConfig = TEST_REMOTE_CONFIG,
  cache = {},
}: { remoteConfig?: object; cache?: object } = {}) =>
  makeDummyStore({
    remoteConfig,
    cache: { ...cacheReducer(undefined, { type: "init" }), ...cache },
  });

type Store = ReturnType<typeof makeStore>;

const cachedBalancesFor = (
  network: NetworkDetails,
  publicKey: string,
  balances: AccountBalancesInterface,
) => ({
  balanceData: {
    [network.network]: { [publicKey]: { ...balances, updatedAt: Date.now() } },
  },
});

interface Params {
  publicKey: string | null;
  networkDetails: NetworkDetails | null;
  useCache: boolean;
  isOnline: boolean;
}

const renderSection = (store: Store, overrides: Partial<Params> = {}) => {
  const renders: HomeBalances[] = [];
  const hook = renderHook(
    (props: Params) => {
      const section = useHomeBalances(props);
      renders.push(section);
      return section;
    },
    {
      initialProps: {
        publicKey: TEST_PUBLIC_KEY,
        networkDetails: MAINNET_NETWORK_DETAILS,
        useCache: false,
        isOnline: true,
        ...overrides,
      },
      wrapper: ({ children }: { children: React.ReactNode }) => (
        <Provider store={store}>{children}</Provider>
      ),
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

const usdcOf = (section: HomeBalances) =>
  section.balances?.balances.find(
    (balance) =>
      "token" in balance &&
      balance.token.code === "USDC" &&
      "issuer" in balance.token,
  ) as any;

const xlmTotalOf = (section: HomeBalances) =>
  (
    section.balances?.balances.find(
      (balance) => "token" in balance && balance.token.code === "XLM",
    ) as any
  )?.total.toString();

let balancesSpy: jest.SpyInstance;
let pricesSpy: jest.SpyInstance;
let historySpy: jest.SpyInstance;

/** The `shouldSkipScan` argument of every balances read, in order. */
const skipScanArgs = () => balancesSpy.mock.calls.map((call) => call[3]);
const skipScanReadsFor = (publicKey: string) =>
  balancesSpy.mock.calls.filter(
    (call) => call[0] === publicKey && call[3] === true,
  ).length;

describe("useHomeBalances", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    balancesSpy = jest
      .spyOn(ApiInternal, "getAccountBalances")
      .mockImplementation((_publicKey, _network, _isMainnet, shouldSkipScan) =>
        Promise.resolve(shouldSkipScan ? UNSCANNED : SCANNED),
      );
    pricesSpy = jest
      .spyOn(ApiInternal, "getTokenPrices")
      .mockResolvedValue(PRICES);
    historySpy = jest
      .spyOn(ApiInternal, "getAccountHistory")
      .mockResolvedValue([]);
    jest
      .spyOn(ApiInternal, "getHiddenAssets")
      .mockResolvedValue({ hiddenAssets: {}, error: "" });
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it("lands balances and prices in one update", async () => {
    const prices = deferred<ApiTokenPrices>();
    pricesSpy.mockReturnValueOnce(prices.promise);
    const { result, renders } = renderSection(makeStore());

    await advance();
    expect(result.current.balances).toBeNull();

    await act(async () => {
      prices.resolve(PRICES);
    });
    await advance();

    expect(result.current.status).toBe("loaded");
    expect(result.current.tokenPrices).toEqual(PRICES);
    expect(
      renders.filter(
        (render) => render.balances && render.tokenPrices === undefined,
      ),
    ).toEqual([]);
  });

  it("scans once per balances read", async () => {
    const { result, rerender } = renderSection(makeStore());

    await advance();
    expect(skipScanArgs()).toEqual([true, false]);

    await advance(HOME_POLL_INTERVAL_MS);
    expect(skipScanArgs()).toEqual([true, false, false]);

    await advance(HOME_POLL_INTERVAL_MS);
    expect(skipScanArgs()).toEqual([true, false, false, true]);

    await act(async () => {
      await result.current.refresh();
    });
    expect(skipScanArgs()).toEqual([true, false, false, true, false]);

    const params = {
      publicKey: TEST_PUBLIC_KEY,
      networkDetails: MAINNET_NETWORK_DETAILS,
      useCache: false,
    };
    rerender({ ...params, isOnline: false });
    rerender({ ...params, isOnline: true });
    await advance();
    expect(skipScanArgs()).toEqual([true, false, false, true, false, false]);
  });

  it("scans on every other poll round", async () => {
    renderSection(makeStore());
    await advance();

    await advance(4 * HOME_POLL_INTERVAL_MS);

    expect(skipScanArgs().slice(2)).toEqual([false, true, false, true]);
  });

  it("keeps each token's last verdict on an unscanned round", async () => {
    const { result } = renderSection(makeStore());
    await advance();
    await advance(HOME_POLL_INTERVAL_MS);
    expect(usdcOf(result.current).blockaidData).toEqual(USDC_VERDICT);

    await advance(HOME_POLL_INTERVAL_MS);

    expect(skipScanArgs().at(-1)).toBe(true);
    expect(usdcOf(result.current).blockaidData).toEqual(USDC_VERDICT);
    expect(result.current.isScanAppended).toBe(true);
  });

  it("an unscanned round keeps the cached balances' Blockaid verdicts", async () => {
    const store = makeStore();
    renderSection(store);
    await advance();
    await advance(2 * HOME_POLL_INTERVAL_MS);

    expect(skipScanArgs().at(-1)).toBe(true);
    const cached = (store.getState() as any).cache.balanceData[
      MAINNET_NETWORK_DETAILS.network
    ][TEST_PUBLIC_KEY];
    expect(cached.balances[TEST_USDC_CANONICAL].blockaidData).toEqual(
      USDC_VERDICT,
    );
  });

  it("rescans at once when an unscanned round brings a token with no verdict", async () => {
    const NEW_TOKEN_KEY = `NEW:${TEST_USDC_CANONICAL.split(":")[1]}`;
    const withNewToken = (
      balances: AccountBalancesInterface,
      blockaidData: object,
    ) => ({
      ...balances,
      balances: {
        ...balances.balances,
        [NEW_TOKEN_KEY]: {
          ...(balances.balances as any)[TEST_USDC_CANONICAL],
          token: {
            code: "NEW",
            issuer: { key: TEST_USDC_CANONICAL.split(":")[1] },
          },
          blockaidData,
        },
      } as AccountBalancesInterface["balances"],
    });
    const store = makeStore();
    const { result } = renderSection(store);
    await advance();
    await advance(HOME_POLL_INTERVAL_MS);

    balancesSpy.mockImplementation(
      (_publicKey, _network, _isMainnet, shouldSkipScan) =>
        Promise.resolve(
          shouldSkipScan
            ? withNewToken(UNSCANNED, defaultBlockaidScanAssetResult)
            : withNewToken(SCANNED, USDC_VERDICT),
        ),
    );
    await advance(HOME_POLL_INTERVAL_MS);

    expect(skipScanArgs().slice(3)).toEqual([true, false]);
    const newToken = result.current.balances?.balances.find(
      (balance) => "token" in balance && balance.token.code === "NEW",
    ) as any;
    expect(newToken.blockaidData).toEqual(USDC_VERDICT);
    const cached = (store.getState() as any).cache.balanceData[
      MAINNET_NETWORK_DETAILS.network
    ][TEST_PUBLIC_KEY];
    expect(cached.balances[NEW_TOKEN_KEY].blockaidData).toEqual(USDC_VERDICT);

    // That rescan counts as the scanned round.
    await advance(HOME_POLL_INTERVAL_MS);
    expect(skipScanArgs().slice(5)).toEqual([true]);
  });

  it("keeps the next round scanned after a scanned round fails", async () => {
    renderSection(makeStore());
    await advance();

    balancesSpy.mockRejectedValueOnce(new Error("Horizon down"));
    await advance(3 * HOME_POLL_INTERVAL_MS);

    expect(skipScanArgs().slice(2)).toEqual([false, false, true]);
  });

  describe("a poll round's scan that outlasts the timeout", () => {
    const scannedReads = () => skipScanArgs().filter((skip) => !skip).length;
    /** The load's scan answers; every later scanned read waits. */
    const holdPollScans = () => {
      const held: ReturnType<typeof deferred<AccountBalancesInterface>>[] = [];
      let scans = 0;
      balancesSpy.mockImplementation(
        (_publicKey, _network, _isMainnet, shouldSkipScan) => {
          if (shouldSkipScan) {
            return Promise.resolve(UNSCANNED);
          }
          scans += 1;
          if (scans === 1) {
            return Promise.resolve(SCANNED);
          }
          const hold = deferred<AccountBalancesInterface>();
          held.push(hold);
          return hold.promise;
        },
      );
      return held;
    };

    it("starts no second scan while the first is younger than 30 s", async () => {
      const held = holdPollScans();
      const { result } = renderSection(makeStore());
      await advance();
      expect(scannedReads()).toBe(1);

      // The round at 15 s scans and times out at 30 s.
      await advance(HOME_POLL_INTERVAL_MS + HOME_REQUEST_TIMEOUT_MS);
      expect(scannedReads()).toBe(2);
      await advance(5_000);
      await act(async () => {
        await result.current.refresh();
      });

      expect(skipScanArgs().at(-1)).toBe(true);
      expect(held).toHaveLength(1);
      expect(scannedReads()).toBe(2);
    });

    it("starts a new scan once the running one is 30 s old, on every other round", async () => {
      const held = holdPollScans();
      renderSection(makeStore());
      await advance();
      await advance(HOME_POLL_INTERVAL_MS + HOME_REQUEST_TIMEOUT_MS);
      expect(scannedReads()).toBe(2);

      // 45 s: the scan from 15 s is 30 s old.
      await advance(HOME_POLL_INTERVAL_MS);
      expect(scannedReads()).toBe(3);
      // 60 s: that round is still waiting; 75 s: the next scanned round.
      await advance(2 * HOME_POLL_INTERVAL_MS);

      expect(held).toHaveLength(3);
      expect(scannedReads()).toBe(4);
    });

    it("starts a new scan when the load's scan hangs", async () => {
      balancesSpy.mockImplementation(
        (_publicKey, _network, _isMainnet, shouldSkipScan) =>
          shouldSkipScan ? Promise.resolve(UNSCANNED) : new Promise(() => {}),
      );
      renderSection(makeStore());
      await advance();
      expect(scannedReads()).toBe(1);

      await advance(2 * HOME_POLL_INTERVAL_MS);

      expect(scannedReads()).toBe(2);
    });

    it("rescans a new token at once while an old scan still runs", async () => {
      const NEW_TOKEN_KEY = `NEW:${TEST_USDC_CANONICAL.split(":")[1]}`;
      const withNewToken = (balances: AccountBalancesInterface) => ({
        ...balances,
        balances: {
          ...balances.balances,
          [NEW_TOKEN_KEY]: {
            ...(balances.balances as any)[TEST_USDC_CANONICAL],
            token: {
              code: "NEW",
              issuer: { key: TEST_USDC_CANONICAL.split(":")[1] },
            },
          },
        } as AccountBalancesInterface["balances"],
      });
      // The load's scan hangs; every later scan answers.
      const reads = { hasNewToken: false };
      let scans = 0;
      balancesSpy.mockImplementation(
        (_publicKey, _network, _isMainnet, shouldSkipScan) => {
          if (shouldSkipScan) {
            return Promise.resolve(
              reads.hasNewToken ? withNewToken(UNSCANNED) : UNSCANNED,
            );
          }
          scans += 1;
          if (scans === 1) {
            return new Promise(() => {});
          }
          return Promise.resolve(
            reads.hasNewToken ? withNewToken(SCANNED) : SCANNED,
          );
        },
      );
      const store = makeStore();
      const { result } = renderSection(store);
      await advance();
      await advance(2 * HOME_POLL_INTERVAL_MS);
      expect(skipScanArgs()).toEqual([true, false, false]);

      reads.hasNewToken = true;
      await advance(HOME_POLL_INTERVAL_MS);

      expect(skipScanArgs().slice(3)).toEqual([true, false]);
      const newToken = result.current.balances?.balances.find(
        (balance) => "token" in balance && balance.token.code === "NEW",
      ) as any;
      expect(newToken.blockaidData).toEqual(USDC_VERDICT);
      const cached = (store.getState() as any).cache.balanceData[
        MAINNET_NETWORK_DETAILS.network
      ][TEST_PUBLIC_KEY];
      expect(cached.balances[NEW_TOKEN_KEY].blockaidData).toEqual(USDC_VERDICT);
    });

    it("frees the slot when the scan settles, however late", async () => {
      const held = holdPollScans();
      const { result } = renderSection(makeStore());
      await advance();
      await advance(HOME_POLL_INTERVAL_MS + HOME_REQUEST_TIMEOUT_MS);
      expect(scannedReads()).toBe(2);

      await act(async () => {
        held[0].resolve(SCANNED);
      });
      await advance(5_000);
      // Its scan is held too: the refresh isn't awaited.
      await act(async () => {
        result.current.refresh();
      });

      expect(scannedReads()).toBe(3);
    });

    it("leaves a newer scan's verdicts when the old one settles after it", async () => {
      const held = holdPollScans();
      const store = makeStore();
      const { result } = renderSection(store);
      await advance();
      // The scans from 15 s and 45 s both run past their timeouts.
      await advance(HOME_POLL_INTERVAL_MS + HOME_REQUEST_TIMEOUT_MS);
      await advance(2 * HOME_POLL_INTERVAL_MS);
      expect(held).toHaveLength(2);

      await act(async () => {
        held[1].resolve(SCANNED);
      });
      await advance();
      expect(usdcOf(result.current).blockaidData).toEqual(USDC_VERDICT);

      // The older scan finds nothing, and settles last.
      await act(async () => {
        held[0].resolve(UNSCANNED);
      });
      await advance();

      expect(usdcOf(result.current).blockaidData).toEqual(USDC_VERDICT);
      const cached = (store.getState() as any).cache.balanceData[
        MAINNET_NETWORK_DETAILS.network
      ][TEST_PUBLIC_KEY];
      expect(cached.balances[TEST_USDC_CANONICAL].blockaidData).toEqual(
        USDC_VERDICT,
      );

      // Neither left the slot taken.
      await act(async () => {
        result.current.refresh();
      });
      expect(skipScanArgs().at(-1)).toBe(false);
    });
  });

  describe("a scanned round whose scan hangs", () => {
    /**
     * The load's reads answer; every later scan waits, and an unscanned read
     * returns `reads.unscanned`.
     */
    const hangPollScans = () => {
      const reads = { unscanned: UNSCANNED };
      const held: ReturnType<typeof deferred<AccountBalancesInterface>>[] = [];
      let scans = 0;
      balancesSpy.mockImplementation(
        (_publicKey, _network, _isMainnet, shouldSkipScan) => {
          if (shouldSkipScan) {
            return Promise.resolve(reads.unscanned);
          }
          scans += 1;
          if (scans === 1) {
            return Promise.resolve(SCANNED);
          }
          const hold = deferred<AccountBalancesInterface>();
          held.push(hold);
          return hold.promise;
        },
      );
      return { reads, held };
    };

    it("lands fresh unscanned balances with the last verdicts in the same round", async () => {
      const { reads } = hangPollScans();
      const { result } = renderSection(makeStore());
      await advance();
      expect(usdcOf(result.current).blockaidData).toEqual(USDC_VERDICT);

      reads.unscanned = withXlmTotal(UNSCANNED, "123");
      // The round at 15 s scans; its read times out at 30 s.
      await advance(HOME_POLL_INTERVAL_MS + HOME_REQUEST_TIMEOUT_MS);

      expect(skipScanArgs()).toEqual([true, false, false, true]);
      expect(result.current.status).toBe("loaded");
      expect(xlmTotalOf(result.current)).toBe("123");
      expect(usdcOf(result.current).blockaidData).toEqual(USDC_VERDICT);
      // Its balances changed, so History is read again.
      expect(historySpy).toHaveBeenCalledTimes(1);
    });

    it("starts the next scan only once the hung one is 30 s old", async () => {
      const { held } = hangPollScans();
      renderSection(makeStore());
      await advance();
      await advance(HOME_POLL_INTERVAL_MS + HOME_REQUEST_TIMEOUT_MS);
      expect(skipScanArgs()).toEqual([true, false, false, true]);

      // 45 s: the scan from 15 s is 30 s old, and the round still counts as
      // a failed scan, so this one scans.
      await advance(HOME_POLL_INTERVAL_MS - 1);
      expect(held).toHaveLength(1);
      await advance(1);

      expect(skipScanArgs()).toEqual([true, false, false, true, false]);
      expect(held).toHaveLength(2);
    });

    it("merges the hung scan's verdicts onto the fresher balances when it lands late", async () => {
      const { reads, held } = hangPollScans();
      const store = makeStore();
      const { result } = renderSection(store);
      await advance();
      reads.unscanned = withXlmTotal(UNSCANNED, "123");
      await advance(HOME_POLL_INTERVAL_MS + HOME_REQUEST_TIMEOUT_MS);
      expect(xlmTotalOf(result.current)).toBe("123");

      await act(async () => {
        held[0].resolve(
          withUsdcVerdict(withXlmTotal(SCANNED, "100"), MALICIOUS_VERDICT),
        );
      });
      await advance();

      expect(xlmTotalOf(result.current)).toBe("123");
      expect(usdcOf(result.current).blockaidData).toEqual(MALICIOUS_VERDICT);
      expect(result.current.isScanAppended).toBe(true);
      const cached = (store.getState() as any).cache.balanceData[
        MAINNET_NETWORK_DETAILS.network
      ][TEST_PUBLIC_KEY];
      expect(cached.balances.native.total.toString()).toBe("123");
      expect(cached.balances[TEST_USDC_CANONICAL].blockaidData).toEqual(
        MALICIOUS_VERDICT,
      );
    });

    it("doesn't fall back when the scanned read fails for another reason", async () => {
      const { result } = renderSection(makeStore());
      await advance();
      balancesSpy.mockImplementation(
        (_publicKey, _network, _isMainnet, shouldSkipScan) =>
          shouldSkipScan
            ? Promise.resolve(withXlmTotal(UNSCANNED, "123"))
            : Promise.reject(new Error("Horizon down")),
      );

      await advance(HOME_POLL_INTERVAL_MS);

      expect(skipScanArgs()).toEqual([true, false, false]);
      expect(xlmTotalOf(result.current)).not.toBe("123");
    });

    it("shows balances, not the error, when nothing loaded yet", async () => {
      // The load's read fails; the next round scans, and its scan hangs.
      balancesSpy.mockImplementation(
        (_publicKey, _network, _isMainnet, shouldSkipScan) =>
          shouldSkipScan ? Promise.resolve(UNSCANNED) : new Promise(() => {}),
      );
      balancesSpy.mockRejectedValueOnce(new Error("Horizon down"));
      const { result } = renderSection(makeStore());
      await advance();
      expect(result.current.status).toBe("error");

      await advance(HOME_POLL_INTERVAL_MS + HOME_REQUEST_TIMEOUT_MS);

      expect(skipScanArgs()).toEqual([true, false, true]);
      expect(result.current.status).toBe("loaded");
      expect(result.current.balances).not.toBeNull();
      expect(usdcOf(result.current).blockaidData).toEqual(
        defaultBlockaidScanAssetResult,
      );
    });
  });

  describe("a scan that newer unscanned rounds overtook", () => {
    /**
     * The load's and the first poll round's scans find nothing; the next
     * scan (S) is held while unscanned rounds read `unscannedTotal` XLM.
     */
    const holdOvertakenScan = () => {
      const scan = deferred<AccountBalancesInterface>();
      const reads = { unscannedTotal: "50" };
      let scans = 0;
      balancesSpy.mockImplementation(
        (publicKey, _network, _isMainnet, shouldSkipScan) => {
          if (publicKey !== TEST_PUBLIC_KEY) {
            return Promise.resolve(withXlmTotal(UNSCANNED, "999"));
          }
          if (shouldSkipScan) {
            return Promise.resolve(
              withXlmTotal(UNSCANNED, reads.unscannedTotal),
            );
          }
          scans += 1;
          return scans <= 2 ? Promise.resolve(UNSCANNED) : scan.promise;
        },
      );
      return { scan, reads };
    };

    /**
     * A refresh at 20 s starts S, which times out, and the unscanned rounds
     * U1 (30 s) and U2 (45 s) land after it, while S is under 30 s old, as
     * does the refresh's own unscanned read when S times out (35 s).
     */
    const overtake = async (
      reads: { unscannedTotal: string },
      refresh: () => Promise<void>,
    ) => {
      await advance();
      await advance(HOME_POLL_INTERVAL_MS);
      expect(skipScanArgs().at(-1)).toBe(false);
      await advance(5_000);
      await act(async () => {
        refresh();
      });
      expect(skipScanArgs().at(-1)).toBe(false);
      reads.unscannedTotal = "80";
      await advance(10_000);
      reads.unscannedTotal = "90";
      await advance(HOME_POLL_INTERVAL_MS);
      expect(skipScanArgs().slice(4)).toEqual([true, true, true]);
    };

    const cachedEntry = (store: Store, publicKey = TEST_PUBLIC_KEY) =>
      (store.getState() as any).cache.balanceData[
        MAINNET_NETWORK_DETAILS.network
      ]?.[publicKey];

    it("applies its verdicts to the newer balances on Home", async () => {
      const { scan, reads } = holdOvertakenScan();
      const { result } = renderSection(makeStore());
      await overtake(reads, result.current.refresh);
      expect(xlmTotalOf(result.current)).toBe("90");
      expect(usdcOf(result.current).blockaidData).not.toEqual(USDC_VERDICT);

      await act(async () => {
        scan.resolve(withXlmTotal(SCANNED, "70"));
      });
      await advance();

      expect(xlmTotalOf(result.current)).toBe("90");
      expect(usdcOf(result.current).blockaidData).toEqual(USDC_VERDICT);
      expect(
        (result.current.balances?.unfilteredBalances ?? []).find(
          (balance) => getBalanceCanonicalKey(balance) === TEST_USDC_CANONICAL,
        ),
      ).toMatchObject({ blockaidData: USDC_VERDICT });
      expect(result.current.isScanAppended).toBe(true);
    });

    it("applies its verdicts to the newer balances in the cache", async () => {
      const { scan, reads } = holdOvertakenScan();
      const store = makeStore();
      const { result } = renderSection(store);
      await overtake(reads, result.current.refresh);

      await act(async () => {
        scan.resolve(withXlmTotal(SCANNED, "70"));
      });
      await advance();

      const cached = cachedEntry(store);
      expect(cached.balances.native.total.toString()).toBe("90");
      expect(cached.balances[TEST_USDC_CANONICAL].blockaidData).toEqual(
        USDC_VERDICT,
      );
    });

    it("changes nothing after an account switch", async () => {
      const { scan, reads } = holdOvertakenScan();
      const store = makeStore();
      const { result, rerender } = renderSection(store);
      await overtake(reads, result.current.refresh);

      rerender({
        publicKey: OTHER_PUBLIC_KEY,
        networkDetails: MAINNET_NETWORK_DETAILS,
        useCache: false,
        isOnline: true,
      });
      await advance();
      expect(xlmTotalOf(result.current)).toBe("999");
      const otherEntry = cachedEntry(store, OTHER_PUBLIC_KEY);

      await act(async () => {
        scan.resolve(withXlmTotal(SCANNED, "70"));
      });
      await advance();

      expect(xlmTotalOf(result.current)).toBe("999");
      expect(usdcOf(result.current).blockaidData).not.toEqual(USDC_VERDICT);
      expect(cachedEntry(store, OTHER_PUBLIC_KEY)).toBe(otherEntry);
    });

    it("leaves a newer scan's verdicts on Home", async () => {
      // A's first load scan (S) is held; the next one, after A → B → A,
      // finds nothing and lands first.
      const scan = deferred<AccountBalancesInterface>();
      let scansOfA = 0;
      balancesSpy.mockImplementation(
        (publicKey, _network, _isMainnet, shouldSkipScan) => {
          if (publicKey !== TEST_PUBLIC_KEY || shouldSkipScan) {
            return Promise.resolve(UNSCANNED);
          }
          scansOfA += 1;
          return scansOfA === 1 ? scan.promise : Promise.resolve(UNSCANNED);
        },
      );
      const accountParams = (publicKey: string) => ({
        publicKey,
        networkDetails: MAINNET_NETWORK_DETAILS,
        useCache: false,
        isOnline: false,
      });
      const { result, rerender } = renderSection(makeStore(), {
        isOnline: false,
      });
      await advance();
      rerender(accountParams(OTHER_PUBLIC_KEY));
      await advance();
      rerender(accountParams(TEST_PUBLIC_KEY));
      await advance();
      expect(scansOfA).toBe(2);
      expect(result.current.isScanAppended).toBe(true);

      await act(async () => {
        scan.resolve(SCANNED);
      });
      await advance();

      expect(usdcOf(result.current).blockaidData).not.toEqual(USDC_VERDICT);
    });
  });

  it("lands an unscanned round with the cache's verdicts when a scan reached the cache while it waited", async () => {
    // The load's and the first round's scans find nothing; the next one (S)
    // is held, then flags USDC.
    const scan = deferred<AccountBalancesInterface>();
    let scans = 0;
    balancesSpy.mockImplementation(
      (_publicKey, _network, _isMainnet, shouldSkipScan) => {
        if (shouldSkipScan) {
          return Promise.resolve(UNSCANNED);
        }
        scans += 1;
        return scans <= 2 ? Promise.resolve(UNSCANNED) : scan.promise;
      },
    );
    const store = makeStore();
    const { result } = renderSection(store);
    await advance();
    await advance(HOME_POLL_INTERVAL_MS);
    // 17 s: a refresh starts S.
    await advance(2_000);
    await act(async () => {
      result.current.refresh();
    });
    expect(skipScanArgs().at(-1)).toBe(false);

    // 30 s: the unscanned round's balances arrive at once; its prices wait.
    const roundPrices = deferred<ApiTokenPrices>();
    pricesSpy.mockReturnValueOnce(roundPrices.promise);
    await advance(13_000);
    expect(skipScanArgs().at(-1)).toBe(true);

    // S runs past its timeout, then lands, in the cache and on Home.
    await advance(3_000);
    await act(async () => {
      scan.resolve(SCANNED);
    });
    await advance();
    expect(usdcOf(result.current).blockaidData).toEqual(USDC_VERDICT);

    // The round lands as the newer read.
    await act(async () => {
      roundPrices.resolve(PRICES);
    });
    await advance();

    expect(usdcOf(result.current).blockaidData).toEqual(USDC_VERDICT);
    expect(
      (result.current.balances?.unfilteredBalances ?? []).find(
        (balance) => getBalanceCanonicalKey(balance) === TEST_USDC_CANONICAL,
      ),
    ).toMatchObject({ blockaidData: USDC_VERDICT });
    const cached = (store.getState() as any).cache.balanceData[
      MAINNET_NETWORK_DETAILS.network
    ][TEST_PUBLIC_KEY];
    expect(cached.balances[TEST_USDC_CANONICAL].blockaidData).toEqual(
      USDC_VERDICT,
    );
  });

  it("scans on reconnect and on refresh", async () => {
    const { result, rerender } = renderSection(makeStore());
    await advance();
    // The 15 s round scans, so the next poll round would skip the scan.
    await advance(HOME_POLL_INTERVAL_MS);

    const params = {
      publicKey: TEST_PUBLIC_KEY,
      networkDetails: MAINNET_NETWORK_DETAILS,
      useCache: false,
    };
    rerender({ ...params, isOnline: false });
    rerender({ ...params, isOnline: true });
    await advance();
    expect(skipScanArgs().at(-1)).toBe(false);

    await act(async () => {
      await result.current.refresh();
    });
    expect(skipScanArgs().at(-1)).toBe(false);
    expect(skipScanArgs()).toHaveLength(5);
  });

  // A deposit or a withdrawal that Positions now show moved the account's
  // tokens too. Read as a poll round between scans reads, so it starts no
  // extra scan; History is the caller's to read, once.
  it("re-reads unscanned for a position change, leaving History to the caller", async () => {
    const { result } = renderSection(makeStore());
    await advance();
    balancesSpy.mockResolvedValueOnce(withXlmTotal(UNSCANNED, "70"));

    let outcome: unknown = "unsettled";
    await act(async () => {
      outcome = await result.current.refreshForPositionChange();
    });

    expect(outcome).toBeUndefined();
    expect(skipScanArgs()).toEqual([true, false, true]);
    expect(xlmTotalOf(result.current)).toBe("70");
    expect(usdcOf(result.current).blockaidData).toEqual(USDC_VERDICT);
    expect(historySpy).not.toHaveBeenCalled();
  });

  it("settles a position change's re-read when it fails, keeping the balances", async () => {
    const { result } = renderSection(makeStore());
    await advance();
    balancesSpy.mockRejectedValueOnce(new Error("offline"));

    await act(async () => {
      await result.current.refreshForPositionChange();
    });

    expect(result.current.status).toBe("loaded");
    expect(usdcOf(result.current).blockaidData).toEqual(USDC_VERDICT);
  });

  it("keeps the last good prices when a price refresh fails", async () => {
    const { result } = renderSection(makeStore());
    await advance();
    const loadedPrices = result.current.tokenPrices;
    expect(loadedPrices).toEqual(PRICES);

    pricesSpy.mockRejectedValue(new Error("prices down"));
    await advance(HOME_POLL_INTERVAL_MS);

    expect(pricesSpy).toHaveBeenCalledTimes(2);
    expect(result.current.tokenPrices).toBe(loadedPrices);
  });

  it("keeps the cached prices when the first price read fails", async () => {
    const store = makeStore();
    const firstVisit = renderSection(store, { useCache: true });
    await advance();
    firstVisit.unmount();
    // The cache now holds the native price only, so the next load asks for the
    // rest, and that request never answers.
    const cachedPrices = { native: PRICES.native };
    store.dispatch(
      saveTokenPrices({
        publicKey: TEST_PUBLIC_KEY,
        networkDetails: MAINNET_NETWORK_DETAILS,
        tokenPrices: cachedPrices,
      }),
    );
    pricesSpy.mockReturnValue(new Promise(() => {}));
    const { result, renders } = renderSection(store, { useCache: true });
    await advance();
    expect(result.current.tokenPrices).toEqual(cachedPrices);

    await advance(HOME_REQUEST_TIMEOUT_MS);

    expect(result.current.tokenPrices).toEqual(cachedPrices);
    expect(renders.some((render) => render.tokenPrices === null)).toBe(false);
  });

  it("keeps the last good balances when a refresh fails, with no error", async () => {
    const { result } = renderSection(makeStore());
    await advance();
    const loadedBalances = result.current.balances;

    balancesSpy.mockRejectedValue(new Error("Horizon down"));
    await advance(HOME_POLL_INTERVAL_MS);
    await act(async () => {
      await result.current.refresh();
    });

    expect(result.current.status).toBe("loaded");
    expect(result.current.balances).toBe(loadedBalances);
    expect(result.current.tokenPrices).toEqual(PRICES);
  });

  it("reports an error only when nothing loaded, and recovers on the next poll", async () => {
    balancesSpy.mockRejectedValueOnce(new Error("Horizon down"));
    const { result } = renderSection(makeStore());
    await advance();

    expect(result.current.status).toBe("error");
    expect(result.current.balances).toBeNull();

    await advance(HOME_POLL_INTERVAL_MS);

    expect(result.current.status).toBe("loaded");
    expect(result.current.balances).not.toBeNull();
    expect(result.current.tokenPrices).toEqual(PRICES);
  });

  it("polls every 15 s after a failed first load", async () => {
    balancesSpy.mockRejectedValue(new Error("Horizon down"));
    renderSection(makeStore());
    await advance();
    expect(balancesSpy).toHaveBeenCalledTimes(1);

    await advance(HOME_POLL_INTERVAL_MS - 1);
    expect(balancesSpy).toHaveBeenCalledTimes(1);
    await advance(1);
    expect(balancesSpy).toHaveBeenCalledTimes(2);
    await advance(HOME_POLL_INTERVAL_MS);
    expect(balancesSpy).toHaveBeenCalledTimes(3);
  });

  it("times out a balances read after 15 s", async () => {
    balancesSpy.mockReturnValue(new Promise(() => {}));
    const { result } = renderSection(makeStore());

    await advance(14_999);
    expect(result.current.status).toBe("loading");

    await advance(1);
    expect(result.current.status).toBe("error");
  });

  it("times out a price read after 15 s as a failed price request", async () => {
    pricesSpy.mockReturnValue(new Promise(() => {}));
    const { result } = renderSection(makeStore());

    await advance(14_999);
    expect(result.current.balances).toBeNull();

    await advance(1);
    expect(result.current.status).toBe("loaded");
    expect(result.current.balances).not.toBeNull();
    expect(result.current.tokenPrices).toBeNull();
  });

  describe("a scanned read that outlasts the 15 s timeout", () => {
    /** The load's unscanned read answers; its scanned one is held back. */
    const holdScannedRead = () => {
      const late = deferred<AccountBalancesInterface>();
      balancesSpy.mockImplementation(
        (_publicKey, _network, _isMainnet, shouldSkipScan) =>
          shouldSkipScan ? Promise.resolve(UNSCANNED) : late.promise,
      );
      return late;
    };
    const params = (overrides: Partial<Params> = {}): Params => ({
      publicKey: TEST_PUBLIC_KEY,
      networkDetails: MAINNET_NETWORK_DETAILS,
      useCache: false,
      isOnline: false,
      ...overrides,
    });

    it("still lands its verdicts when the account is unchanged", async () => {
      const late = holdScannedRead();
      const { result } = renderSection(makeStore(), { isOnline: false });
      await advance(HOME_REQUEST_TIMEOUT_MS);
      expect(result.current.status).toBe("loaded");
      expect(result.current.isScanAppended).toBe(false);
      expect(usdcOf(result.current).blockaidData).not.toEqual(USDC_VERDICT);

      await act(async () => {
        late.resolve(SCANNED);
      });
      await advance();

      expect(result.current.isScanAppended).toBe(true);
      expect(usdcOf(result.current).blockaidData).toEqual(USDC_VERDICT);
    });

    it("is dropped after an account switch", async () => {
      const late = holdScannedRead();
      const { result, rerender } = renderSection(makeStore(), {
        isOnline: false,
      });
      await advance(HOME_REQUEST_TIMEOUT_MS);

      balancesSpy.mockImplementation(() =>
        Promise.resolve(withXlmTotal(UNSCANNED, "999")),
      );
      rerender(params({ publicKey: OTHER_PUBLIC_KEY }));
      await advance();
      expect(xlmTotalOf(result.current)).toBe("999");

      await act(async () => {
        late.resolve(SCANNED);
      });
      await advance();

      expect(xlmTotalOf(result.current)).toBe("999");
      expect(usdcOf(result.current).blockaidData).not.toEqual(USDC_VERDICT);
    });

    it("is dropped when a newer read has landed since", async () => {
      const late = holdScannedRead();
      const { result, rerender } = renderSection(makeStore(), {
        isOnline: false,
      });
      await advance(HOME_REQUEST_TIMEOUT_MS);

      balancesSpy.mockImplementation(() =>
        Promise.resolve(withXlmTotal(SCANNED, "80")),
      );
      await act(async () => {
        await result.current.refresh();
      });
      expect(xlmTotalOf(result.current)).toBe("80");

      await act(async () => {
        late.resolve(withXlmTotal(SCANNED, "70"));
      });
      await advance();

      expect(xlmTotalOf(result.current)).toBe("80");
      rerender(params());
    });

    it("frees the poll guard, so the next round runs", async () => {
      holdScannedRead();
      const { rerender } = renderSection(makeStore(), { isOnline: false });
      await advance(HOME_REQUEST_TIMEOUT_MS);
      const readsBefore = balancesSpy.mock.calls.length;

      rerender(params({ isOnline: true }));
      await advance();

      expect(balancesSpy.mock.calls.length).toBeGreaterThan(readsBefore);
    });

    // The refresh lands an unscanned read when its scan times out, which
    // started later: the late scan brings its verdicts onto those balances.
    it("lands a refresh round's late scanned verdicts too", async () => {
      const { result } = renderSection(makeStore(), { isOnline: false });
      await advance();
      const late = holdScannedRead();

      let isDone = false;
      act(() => {
        result.current.refresh().then(() => {
          isDone = true;
        });
      });
      await advance(HOME_REQUEST_TIMEOUT_MS);
      expect(isDone).toBe(true);

      await act(async () => {
        late.resolve(
          withUsdcVerdict(withXlmTotal(SCANNED, "77"), MALICIOUS_VERDICT),
        );
      });
      await advance();

      expect(xlmTotalOf(result.current)).not.toBe("77");
      expect(usdcOf(result.current).blockaidData).toEqual(MALICIOUS_VERDICT);
    });
  });

  it("starts the timeout once the flags have settled", async () => {
    const store = makeStore({
      remoteConfig: { ...TEST_REMOTE_CONFIG, isInitialized: false },
    });
    balancesSpy.mockImplementation(
      () =>
        new Promise((resolve) => {
          setTimeout(() => resolve(UNSCANNED), 12_000);
        }),
    );
    const { result } = renderSection(store);

    await advance(10_000);
    expect(balancesSpy).not.toHaveBeenCalled();
    await act(async () => {
      store.dispatch({
        type: fetchFeatureFlags.fulfilled.type,
        payload: TEST_REMOTE_CONFIG,
      });
    });

    await advance(12_000);

    expect(result.current.status).toBe("loaded");
    expect(result.current.balances).not.toBeNull();
  });

  it("re-reads History when a poll's balances differ, not when they match, nor on the load's scanned read", async () => {
    balancesSpy
      .mockResolvedValueOnce(withXlmTotal(UNSCANNED, "50"))
      .mockResolvedValueOnce(withXlmTotal(SCANNED, "60"))
      .mockResolvedValueOnce(withXlmTotal(SCANNED, "60"))
      .mockResolvedValueOnce(withXlmTotal(UNSCANNED, "70"));
    const { result } = renderSection(makeStore());

    await advance();
    expect(xlmTotalOf(result.current)).toBe("60");
    expect(historySpy).toHaveBeenCalledTimes(0);

    await advance(HOME_POLL_INTERVAL_MS);
    expect(historySpy).toHaveBeenCalledTimes(0);

    await advance(HOME_POLL_INTERVAL_MS);
    expect(xlmTotalOf(result.current)).toBe("70");
    expect(historySpy).toHaveBeenCalledTimes(1);
    expect(historySpy).toHaveBeenCalledWith(
      TEST_PUBLIC_KEY,
      MAINNET_NETWORK_DETAILS,
      { throwOnFailure: true },
    );
  });

  it("drops a result for another account", async () => {
    const accountA = deferred<AccountBalancesInterface>();
    const accountB = deferred<AccountBalancesInterface>();
    balancesSpy.mockImplementation((publicKey) =>
      publicKey === TEST_PUBLIC_KEY ? accountA.promise : accountB.promise,
    );
    const { result, rerender } = renderSection(makeStore(), {
      networkDetails: TESTNET_NETWORK_DETAILS,
    });
    await advance();

    rerender({
      publicKey: OTHER_PUBLIC_KEY,
      networkDetails: TESTNET_NETWORK_DETAILS,
      useCache: false,
      isOnline: true,
    });
    await advance();

    // A's read lands while B's still runs.
    await act(async () => {
      accountA.resolve(withXlmTotal(SCANNED, "1"));
    });
    await advance();
    expect(result.current.status).toBe("loading");
    expect(result.current.balances).toBeNull();

    await act(async () => {
      accountB.resolve(withXlmTotal(SCANNED, "999"));
    });
    await advance();
    expect(result.current.status).toBe("loaded");
    expect(xlmTotalOf(result.current)).toBe("999");
  });

  it("keeps a refresh's balances when an older poll round lands after them", async () => {
    const { result } = renderSection(makeStore(), {
      networkDetails: TESTNET_NETWORK_DETAILS,
    });
    await advance();
    const olderRound = deferred<AccountBalancesInterface>();
    balancesSpy
      .mockReturnValueOnce(olderRound.promise)
      .mockResolvedValueOnce(withXlmTotal(SCANNED, "80"));

    await advance(HOME_POLL_INTERVAL_MS);
    await act(async () => {
      await result.current.refresh();
    });
    expect(xlmTotalOf(result.current)).toBe("80");

    await act(async () => {
      olderRound.resolve(withXlmTotal(SCANNED, "70"));
    });
    await advance();

    expect(xlmTotalOf(result.current)).toBe("80");
  });

  it("uses the balances cache on open and skips it after an account switch", async () => {
    const store = makeStore({
      cache: {
        balanceData: {
          [TESTNET_NETWORK_DETAILS.network]: {
            [TEST_PUBLIC_KEY]: { ...UNSCANNED, updatedAt: Date.now() },
            [OTHER_PUBLIC_KEY]: { ...UNSCANNED, updatedAt: Date.now() },
          },
        },
      },
    });
    const { rerender } = renderSection(store, {
      networkDetails: TESTNET_NETWORK_DETAILS,
      useCache: true,
    });
    await advance();
    expect(skipScanReadsFor(TEST_PUBLIC_KEY)).toBe(0);

    rerender({
      publicKey: OTHER_PUBLIC_KEY,
      networkDetails: TESTNET_NETWORK_DETAILS,
      useCache: false,
      isOnline: true,
    });
    await advance();

    expect(skipScanReadsFor(OTHER_PUBLIC_KEY)).toBe(1);
  });

  it("shows the cached balances and prices first, then refreshes them in the background", async () => {
    const store = makeStore({
      cache: {
        ...cachedBalancesFor(
          MAINNET_NETWORK_DETAILS,
          TEST_PUBLIC_KEY,
          withXlmTotal(SCANNED, "40"),
        ),
        tokenPrices: {
          [MAINNET_NETWORK_DETAILS.networkPassphrase]: {
            [TEST_PUBLIC_KEY]: { ...PRICES, updatedAt: Date.now() },
          },
        },
      },
    });
    pricesSpy.mockResolvedValue(NEWER_PRICES);
    const refreshed = deferred<AccountBalancesInterface>();
    balancesSpy.mockReturnValue(refreshed.promise);
    const { result, renders } = renderSection(store, { useCache: true });

    await advance();
    expect(result.current.status).toBe("loaded");
    expect(xlmTotalOf(result.current)).toBe("40");
    expect(result.current.tokenPrices).toEqual(PRICES);
    expect(skipScanArgs()).toEqual([false]);

    await act(async () => {
      refreshed.resolve(SCANNED);
    });
    await advance();

    expect(xlmTotalOf(result.current)).toBe("50");
    expect(result.current.tokenPrices).toEqual(NEWER_PRICES);
    expect(renders.some((render) => render.status === "error")).toBe(false);
    // Home reads History on the load's first balances itself.
    expect(historySpy).not.toHaveBeenCalled();
  });

  // Back on Home from another screen: what it showed is still what the cache
  // holds, so it shows that from its first render, with no loading state,
  // while the cached read formats it again.
  it("starts from what it last showed when Home opens again on the same cache", async () => {
    const store = makeStore();
    const firstVisit = renderSection(store, { useCache: true });
    await advance();
    expect(firstVisit.result.current.status).toBe("loaded");
    const shown = firstVisit.result.current;
    firstVisit.unmount();

    // The cached read's hidden-tokens lookup hasn't answered yet.
    jest
      .spyOn(ApiInternal, "getHiddenAssets")
      .mockReturnValue(new Promise(() => {}));
    const { renders } = renderSection(store, { useCache: true });
    await advance();

    expect(renders.length).toBeGreaterThan(0);
    renders.forEach((render) => {
      expect(render.status).toBe("loaded");
      expect(render.balances).toEqual(shown.balances);
      expect(render.tokenPrices).toEqual(PRICES);
    });
  });

  // A send or a deposit reads the balances again and caches them; Home opens
  // on those, not on a loading state.
  it("starts from the cache another screen wrote since it last showed the account", async () => {
    const store = makeStore();
    const firstVisit = renderSection(store, { useCache: true });
    await advance();
    firstVisit.unmount();
    act(() => {
      store.dispatch(
        saveBalancesForAccount({
          publicKey: TEST_PUBLIC_KEY,
          networkDetails: MAINNET_NETWORK_DETAILS,
          balances: withXlmTotal(SCANNED, "60"),
        }),
      );
    });

    jest
      .spyOn(ApiInternal, "getHiddenAssets")
      .mockReturnValue(new Promise(() => {}));
    const { renders } = renderSection(store, { useCache: true });
    await advance();

    renders.forEach((render) => {
      expect(render.status).toBe("loaded");
      expect(xlmTotalOf(render)).toBe("60");
      expect(render.tokenPrices).toEqual(PRICES);
    });
  });

  // Until it has shown the account, it can't tell which cached tokens the
  // user hid.
  it("waits for its read when it hasn't shown the account yet", async () => {
    const store = makeStore({
      cache: cachedBalancesFor(
        MAINNET_NETWORK_DETAILS,
        TEST_PUBLIC_KEY,
        SCANNED,
      ),
    });
    jest
      .spyOn(ApiInternal, "getHiddenAssets")
      .mockReturnValue(new Promise(() => {}));
    const { result } = renderSection(store, { useCache: true });
    await advance();

    expect(result.current.status).toBe("loading");
  });

  it("waits for its read after an account switch, whatever is cached", async () => {
    const store = makeStore();
    const firstVisit = renderSection(store, { useCache: true });
    await advance();
    firstVisit.unmount();

    jest
      .spyOn(ApiInternal, "getHiddenAssets")
      .mockReturnValue(new Promise(() => {}));
    const { result } = renderSection(store, { useCache: false });

    expect(result.current.status).toBe("loading");
    await advance();
    expect(result.current.status).toBe("loading");
  });
});

describe("getBalancesSignature", () => {
  const native = (total: string) =>
    ({
      token: { type: "native", code: "XLM" },
      total: new BigNumber(total),
    }) as unknown as AssetType;
  const usdc = (total: string) =>
    ({
      token: {
        code: "USDC",
        issuer: { key: TEST_USDC_CANONICAL.split(":")[1] },
      },
      total: new BigNumber(total),
    }) as unknown as AssetType;

  it("is the same for the same tokens and totals in any order", () => {
    expect(getBalancesSignature([native("1"), usdc("2")])).toBe(
      getBalancesSignature([usdc("2"), native("1")]),
    );
  });

  it("changes when a total changes", () => {
    expect(getBalancesSignature([native("1"), usdc("2")])).not.toBe(
      getBalancesSignature([native("1"), usdc("3")]),
    );
  });
});
