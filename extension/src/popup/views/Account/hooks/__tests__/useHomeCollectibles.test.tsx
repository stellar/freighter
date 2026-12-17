import React from "react";
import { Provider } from "react-redux";
import { act, renderHook } from "@testing-library/react";

import {
  MAINNET_NETWORK_DETAILS,
  NETWORKS,
  NetworkDetails,
} from "@shared/constants/stellar";
import { CUSTOM_NETWORK } from "@shared/helpers/stellar";
import * as GetCollectiblesHooks from "helpers/hooks/useGetCollectibles";
import { HOME_POLL_INTERVAL_MS } from "popup/constants/home";
import { reducer as cacheReducer } from "popup/ducks/cache";
import { makeDummyStore, TEST_PUBLIC_KEY } from "popup/__testHelpers__";

import { useHomeCollectibles } from "../useHomeCollectibles";

const OTHER_PUBLIC_KEY =
  "GCKUVXILBNYS4FDNWCGCYSJBY2PBQ4KAW2M5CODRVJPUFM62IJFH67J2";

const CUSTOM_NETWORK_DETAILS: NetworkDetails = {
  network: CUSTOM_NETWORK,
  networkName: "Custom",
  networkUrl: "https://horizon.custom.example",
  networkPassphrase: "Custom passphrase",
};

const COLLECTION = {
  collection: {
    address: "CCOLLECTION",
    name: "Cats",
    symbol: "CAT",
    collectibles: [{ tokenId: "1", isUserStored: true }],
  },
} as any;
const COLLECTIONS = [COLLECTION];

const mockFetchCollectibles = jest.fn();
jest.spyOn(GetCollectiblesHooks, "useGetCollectibles").mockReturnValue({
  state: {} as any,
  fetchData: mockFetchCollectibles,
} as any);

const FAILED = { collections: [], error: new Error("down") };

/** A promise the test settles when it chooses. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((onResolve) => {
    resolve = onResolve;
  });
  return { promise, resolve };
}

type Props = {
  publicKey: string | null;
  networkDetails: NetworkDetails | null;
  isOnline: boolean;
};

const renderCollectibles = (
  initialProps: Props = {
    publicKey: TEST_PUBLIC_KEY,
    networkDetails: MAINNET_NETWORK_DETAILS,
    isOnline: true,
  },
  store = makeDummyStore({}),
) =>
  renderHook((props: Props) => useHomeCollectibles(props), {
    wrapper: ({ children }: { children: React.ReactNode }) => (
      <Provider store={store}>{children}</Provider>
    ),
    initialProps,
  });

const tick = (ms: number) =>
  act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });

describe("useHomeCollectibles", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    mockFetchCollectibles.mockReset();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it("loads the collectibles", async () => {
    mockFetchCollectibles.mockResolvedValue({ collections: COLLECTIONS });
    const { result } = renderCollectibles();
    expect(result.current.status).toBe("loading");

    await tick(0);

    expect(result.current).toEqual({
      status: "loaded",
      collections: COLLECTIONS,
    });
  });

  it("starts from the user's cached collectibles, shown as loaded", () => {
    mockFetchCollectibles.mockReturnValue(new Promise(() => undefined));
    const store = makeDummyStore({
      cache: {
        ...cacheReducer(undefined, { type: "init" }),
        collections: {
          [NETWORKS.PUBLIC]: { [TEST_PUBLIC_KEY]: COLLECTIONS },
        },
      },
    });
    const { result } = renderCollectibles(undefined, store);

    expect(result.current.status).toBe("loaded");
    expect(result.current.collections).toEqual(COLLECTIONS);
  });

  it("skips the request on a custom network", async () => {
    const { result } = renderCollectibles({
      publicKey: TEST_PUBLIC_KEY,
      networkDetails: CUSTOM_NETWORK_DETAILS,
      isOnline: true,
    });

    await tick(HOME_POLL_INTERVAL_MS);

    expect(result.current).toEqual({ status: "loaded", collections: [] });
    expect(mockFetchCollectibles).not.toHaveBeenCalled();
  });

  it("goes to error when the request fails with nothing loaded", async () => {
    mockFetchCollectibles.mockResolvedValue(FAILED);
    const { result } = renderCollectibles();

    await tick(0);

    expect(result.current).toEqual({ status: "error", collections: [] });
  });

  it("retries each poll while in error", async () => {
    mockFetchCollectibles.mockResolvedValue(FAILED);
    renderCollectibles();
    await tick(0);
    expect(mockFetchCollectibles).toHaveBeenCalledTimes(1);

    await tick(HOME_POLL_INTERVAL_MS);
    expect(mockFetchCollectibles).toHaveBeenCalledTimes(2);

    await tick(HOME_POLL_INTERVAL_MS);
    expect(mockFetchCollectibles).toHaveBeenCalledTimes(3);
  });

  it("clears the error on a good read", async () => {
    mockFetchCollectibles
      .mockResolvedValueOnce(FAILED)
      .mockResolvedValueOnce({ collections: COLLECTIONS });
    const { result } = renderCollectibles();
    await tick(0);
    expect(result.current.status).toBe("error");

    await tick(HOME_POLL_INTERVAL_MS);

    expect(result.current).toEqual({
      status: "loaded",
      collections: COLLECTIONS,
    });
  });

  it("stops polling once loaded", async () => {
    mockFetchCollectibles
      .mockResolvedValueOnce(FAILED)
      .mockResolvedValue({ collections: COLLECTIONS });
    renderCollectibles();
    await tick(0);
    await tick(HOME_POLL_INTERVAL_MS);
    expect(mockFetchCollectibles).toHaveBeenCalledTimes(2);

    await tick(HOME_POLL_INTERVAL_MS * 3);

    expect(mockFetchCollectibles).toHaveBeenCalledTimes(2);
  });

  it("does not retry while offline, and retries when the connection returns", async () => {
    mockFetchCollectibles.mockResolvedValue(FAILED);
    const { rerender } = renderCollectibles({
      publicKey: TEST_PUBLIC_KEY,
      networkDetails: MAINNET_NETWORK_DETAILS,
      isOnline: false,
    });
    await tick(0);
    await tick(HOME_POLL_INTERVAL_MS * 2);
    expect(mockFetchCollectibles).toHaveBeenCalledTimes(1);

    rerender({
      publicKey: TEST_PUBLIC_KEY,
      networkDetails: MAINNET_NETWORK_DETAILS,
      isOnline: true,
    });
    await tick(0);

    expect(mockFetchCollectibles).toHaveBeenCalledTimes(2);
  });

  it("drops a result for another account", async () => {
    const slow = deferred<any>();
    mockFetchCollectibles
      .mockReturnValueOnce(slow.promise)
      .mockResolvedValueOnce({ collections: [] });
    const { result, rerender } = renderCollectibles();

    rerender({
      publicKey: OTHER_PUBLIC_KEY,
      networkDetails: MAINNET_NETWORK_DETAILS,
      isOnline: true,
    });
    await tick(0);
    expect(result.current).toEqual({ status: "loaded", collections: [] });

    await act(async () => {
      slow.resolve({ collections: COLLECTIONS });
    });

    expect(result.current).toEqual({ status: "loaded", collections: [] });
  });

  // A→B→A: the first visit's read for A fails after the second visit's read
  // for A has loaded.
  it("drops an older read for the same account that lands after a newer one", async () => {
    const firstVisit = deferred<any>();
    mockFetchCollectibles
      .mockReturnValueOnce(firstVisit.promise)
      .mockResolvedValueOnce({ collections: [] })
      .mockResolvedValueOnce({ collections: COLLECTIONS });
    const onA: Props = {
      publicKey: TEST_PUBLIC_KEY,
      networkDetails: MAINNET_NETWORK_DETAILS,
      isOnline: true,
    };
    const { result, rerender } = renderCollectibles(onA);
    rerender({ ...onA, publicKey: OTHER_PUBLIC_KEY });
    await tick(0);
    rerender(onA);
    await tick(0);
    expect(result.current).toEqual({
      status: "loaded",
      collections: COLLECTIONS,
    });

    await act(async () => {
      firstVisit.resolve(FAILED);
    });

    expect(result.current).toEqual({
      status: "loaded",
      collections: COLLECTIONS,
    });
  });

  it("shows nothing without an account", () => {
    const { result } = renderCollectibles({
      publicKey: null,
      networkDetails: MAINNET_NETWORK_DETAILS,
      isOnline: true,
    });

    expect(result.current).toEqual({ status: "idle", collections: [] });
    expect(mockFetchCollectibles).not.toHaveBeenCalled();
  });
});
