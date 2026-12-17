import React from "react";
import { Provider } from "react-redux";
import { renderHook, act, waitFor } from "@testing-library/react";
import { captureException } from "@sentry/browser";

import {
  MAINNET_NETWORK_DETAILS,
  NETWORKS,
  TESTNET_NETWORK_DETAILS,
} from "@shared/constants/stellar";
import { BLEND_FIXED_POOL_IDS } from "@shared/constants/blend";
import * as BlendHelpers from "@shared/api/helpers/blend";
import { getCachedEarnCatalog } from "popup/components/earn/helpers/earnCatalog";
import { reducer as cacheReducer } from "popup/ducks/cache";
import { makeDummyStore, TEST_REMOTE_CONFIG } from "popup/__testHelpers__";

import { useEarnCatalog } from "../useEarnCatalog";

jest.mock("@sentry/browser", () => ({
  ...jest.requireActual("@sentry/browser"),
  captureException: jest.fn(),
}));

const getPoolsSpy = jest.spyOn(BlendHelpers, "getBlendPools");
const getEarnOptionsSpy = jest.spyOn(BlendHelpers, "getBlendEarnOptions");

const POOL_ID = BLEND_FIXED_POOL_IDS[NETWORKS.PUBLIC]!;
const POOLS = [{ id: POOL_ID, name: "Fixed", reserves: [] }] as any;
const OPTIONS = [{ assetId: "CUSDC", symbol: "USDC", pools: [] }] as any;
const NEW_POOLS = [{ id: POOL_ID, name: "Fixed v2", reserves: [] }] as any;
const NEW_OPTIONS = [{ assetId: "CXLM", symbol: null, pools: [] }] as any;

const storeWrapper =
  (store: ReturnType<typeof makeDummyStore>) =>
  ({ children }: { children: React.ReactNode }) => (
    <Provider store={store}>{children}</Provider>
  );

const positionsStore = () =>
  makeDummyStore({
    remoteConfig: { ...TEST_REMOTE_CONFIG, positions_enabled: true },
  });

const positionsOffStore = () =>
  makeDummyStore({ remoteConfig: TEST_REMOTE_CONFIG });

const depositStore = (cache?: object) =>
  makeDummyStore({
    remoteConfig: { ...TEST_REMOTE_CONFIG, earn_deposit: true },
    ...(cache
      ? { cache: { ...cacheReducer(undefined, { type: "init" }), ...cache } }
      : {}),
  });

const renderCatalog = (
  store: ReturnType<typeof makeDummyStore>,
  initialProps: {
    networkDetails: typeof MAINNET_NETWORK_DETAILS | null;
    isOnline: boolean;
  } = { networkDetails: MAINNET_NETWORK_DETAILS, isOnline: true },
) =>
  renderHook((props) => useEarnCatalog(props), {
    wrapper: storeWrapper(store),
    initialProps,
  });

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

describe("useEarnCatalog", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    getPoolsSpy.mockReset().mockResolvedValue([]);
    getEarnOptionsSpy.mockReset().mockResolvedValue([]);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it("fetches the Positions tab's pool catalog and earn options", async () => {
    renderCatalog(positionsStore());

    await waitFor(() => expect(getPoolsSpy).toHaveBeenCalledTimes(1));
    expect(getEarnOptionsSpy).toHaveBeenCalledTimes(1);
  });

  // With the tab hidden, Home makes none of its requests.
  it("skips the pool catalog and earn options while positions_enabled is off", async () => {
    const { result } = renderCatalog(positionsOffStore());

    await act(async () => {
      await Promise.resolve();
    });

    expect(getPoolsSpy).not.toHaveBeenCalled();
    expect(getEarnOptionsSpy).not.toHaveBeenCalled();
    expect(result.current.pools).toEqual([]);
  });

  // Home's Earn tile checks the catalog for a frozen pool before opening Earn,
  // so it is read wherever deposits are offered, tab or no tab, and Earn's
  // token picker lists from both lists Home read.
  it("fetches the pool catalog and earn options while only earn_deposit is on", async () => {
    const frozenPool = { id: POOL_ID, status: "FROZEN", reserves: [] };
    getPoolsSpy.mockResolvedValueOnce([frozenPool] as any);
    const { result } = renderCatalog(depositStore());

    await waitFor(() => expect(result.current.pools).toEqual([frozenPool]));
    expect(getPoolsSpy).toHaveBeenCalledTimes(1);
    expect(getEarnOptionsSpy).toHaveBeenCalledTimes(1);
  });

  describe("Earn's catalog", () => {
    // So Earn's token picker can list without a spinner.
    it("saves it to the session cache", async () => {
      getPoolsSpy.mockResolvedValueOnce(POOLS);
      getEarnOptionsSpy.mockResolvedValueOnce(OPTIONS);
      const store = depositStore();
      renderCatalog(store);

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
      const { result } = renderCatalog(store);

      // On the very first render, before any read lands.
      expect(result.current.pools).toEqual(POOLS);
      expect(result.current.earnOptions).toEqual(OPTIONS);
    });

    it("re-reads it every 30 seconds", async () => {
      jest.useFakeTimers();
      getPoolsSpy.mockResolvedValueOnce(POOLS).mockResolvedValueOnce(NEW_POOLS);
      getEarnOptionsSpy
        .mockResolvedValueOnce(OPTIONS)
        .mockResolvedValueOnce(NEW_OPTIONS);
      const store = depositStore();
      const { result } = renderCatalog(store);
      await waitFor(() => expect(result.current.pools).toEqual(POOLS));

      await act(async () => {
        await jest.advanceTimersByTimeAsync(30_000);
      });

      await waitFor(() => expect(result.current.pools).toEqual(NEW_POOLS));
      expect(result.current.earnOptions).toEqual(NEW_OPTIONS);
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
      const { result } = renderCatalog(depositStore());
      await waitFor(() => expect(result.current.earnOptions).toEqual(OPTIONS));

      await act(async () => {
        await jest.advanceTimersByTimeAsync(30_000);
      });

      expect(getPoolsSpy).toHaveBeenCalledTimes(2);
      expect(captureException).toHaveBeenCalledTimes(2);
      expect(result.current.pools).toEqual(POOLS);
      expect(result.current.earnOptions).toEqual(OPTIONS);
    });
  });

  it("lands each list on its own, a failed one keeping its copy", async () => {
    getPoolsSpy.mockRejectedValueOnce(new Error("down"));
    getEarnOptionsSpy.mockResolvedValueOnce(OPTIONS);
    const { result } = renderCatalog(depositStore());

    await waitFor(() => expect(result.current.earnOptions).toEqual(OPTIONS));
    expect(result.current.pools).toEqual([]);
    expect(captureException).toHaveBeenCalledTimes(1);
  });

  it("does not re-read while offline, and reads once when the connection returns", async () => {
    jest.useFakeTimers();
    const { rerender } = renderCatalog(depositStore(), {
      networkDetails: MAINNET_NETWORK_DETAILS,
      isOnline: false,
    });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(0);
    });
    expect(getPoolsSpy).toHaveBeenCalledTimes(1);

    await act(async () => {
      await jest.advanceTimersByTimeAsync(60_000);
    });
    expect(getPoolsSpy).toHaveBeenCalledTimes(1);

    rerender({ networkDetails: MAINNET_NETWORK_DETAILS, isOnline: true });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(0);
    });
    expect(getPoolsSpy).toHaveBeenCalledTimes(2);
  });

  it("drops a read that lands after the network changed", async () => {
    const slow = deferred<any>();
    getPoolsSpy.mockImplementationOnce(() => slow.promise);
    const { result, rerender } = renderCatalog(depositStore());
    await waitFor(() => expect(getPoolsSpy).toHaveBeenCalledTimes(1));

    rerender({ networkDetails: TESTNET_NETWORK_DETAILS, isOnline: true });
    await act(async () => {
      slow.resolve(POOLS);
    });

    expect(result.current.pools).toEqual([]);
  });

  it("shows nothing without a network", () => {
    const { result } = renderCatalog(depositStore(), {
      networkDetails: null,
      isOnline: true,
    });

    expect(result.current).toEqual({ pools: [], earnOptions: null });
    expect(getPoolsSpy).not.toHaveBeenCalled();
  });
});
