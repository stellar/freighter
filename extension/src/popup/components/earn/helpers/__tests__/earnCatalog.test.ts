import * as BlendHelpers from "@shared/api/helpers/blend";
import {
  BlendCatalogPool,
  BlendEarnAssetOption,
} from "@shared/api/types/blend";
import {
  MAINNET_NETWORK_DETAILS,
  TESTNET_NETWORK_DETAILS,
} from "@shared/constants/stellar";
import { makeDummyStore } from "popup/__testHelpers__";
import { clearAll } from "popup/ducks/cache";
import {
  getCachedEarnCatalog,
  getCachedEarnPools,
  readEarnOptions,
  readEarnPools,
} from "popup/components/earn/helpers/earnCatalog";

const POOLS = [{ id: "CPOOL", name: "Fixed" }] as BlendCatalogPool[];
const OTHER_POOLS = [{ id: "CPOOL", name: "Fixed v2" }] as BlendCatalogPool[];
const OPTIONS = [
  { assetId: "CUSDC", symbol: "USDC", pools: [] },
] as unknown as BlendEarnAssetOption[];

const getPoolsSpy = jest.spyOn(BlendHelpers, "getBlendPools");
const getOptionsSpy = jest.spyOn(BlendHelpers, "getBlendEarnOptions");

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

const newStore = () => makeDummyStore({});

describe("earnCatalog", () => {
  afterEach(() => {
    jest.resetAllMocks();
  });

  it("saves what it reads to the session cache", async () => {
    getPoolsSpy.mockResolvedValue(POOLS);
    const store = newStore();

    await readEarnPools({ store, networkDetails: TESTNET_NETWORK_DETAILS });

    expect(
      getCachedEarnPools(store.getState(), TESTNET_NETWORK_DETAILS),
    ).toEqual(POOLS);
  });

  it("shares a read already in flight", async () => {
    const request = deferred<BlendCatalogPool[]>();
    getPoolsSpy.mockReturnValue(request.promise);
    const store = newStore();

    const first = readEarnPools({
      store,
      networkDetails: TESTNET_NETWORK_DETAILS,
    });
    const second = readEarnPools({
      store,
      networkDetails: TESTNET_NETWORK_DETAILS,
    });
    request.resolve(POOLS);

    expect(await first).toEqual(POOLS);
    expect(await second).toEqual(POOLS);
    expect(getPoolsSpy).toHaveBeenCalledTimes(1);
  });

  it("reads again once the earlier read has settled", async () => {
    getPoolsSpy.mockResolvedValueOnce(POOLS).mockResolvedValueOnce(OTHER_POOLS);
    const store = newStore();

    await readEarnPools({ store, networkDetails: TESTNET_NETWORK_DETAILS });
    await readEarnPools({ store, networkDetails: TESTNET_NETWORK_DETAILS });

    expect(getPoolsSpy).toHaveBeenCalledTimes(2);
    expect(
      getCachedEarnPools(store.getState(), TESTNET_NETWORK_DETAILS),
    ).toEqual(OTHER_POOLS);
  });

  it("keeps the cached copy when a read fails", async () => {
    getPoolsSpy
      .mockResolvedValueOnce(POOLS)
      .mockRejectedValueOnce(new Error("offline"));
    const store = newStore();
    await readEarnPools({ store, networkDetails: TESTNET_NETWORK_DETAILS });

    await expect(
      readEarnPools({ store, networkDetails: TESTNET_NETWORK_DETAILS }),
    ).rejects.toThrow("offline");

    expect(
      getCachedEarnPools(store.getState(), TESTNET_NETWORK_DETAILS),
    ).toEqual(POOLS);
  });

  // A read that lands after a network switch belongs to the network it was
  // asked for, never to the one now selected.
  it("keeps each network's catalog apart", async () => {
    getPoolsSpy.mockResolvedValue(POOLS);
    const store = newStore();

    await readEarnPools({ store, networkDetails: TESTNET_NETWORK_DETAILS });

    expect(
      getCachedEarnPools(store.getState(), MAINNET_NETWORK_DETAILS),
    ).toBeNull();
  });

  it("has no catalog until both lists are cached", async () => {
    getPoolsSpy.mockResolvedValue(POOLS);
    getOptionsSpy.mockResolvedValue(OPTIONS);
    const store = newStore();

    await readEarnPools({ store, networkDetails: TESTNET_NETWORK_DETAILS });
    expect(
      getCachedEarnCatalog(store.getState(), TESTNET_NETWORK_DETAILS),
    ).toBeNull();

    await readEarnOptions({ store, networkDetails: TESTNET_NETWORK_DETAILS });
    expect(
      getCachedEarnCatalog(store.getState(), TESTNET_NETWORK_DETAILS),
    ).toEqual({ pools: POOLS, earnOptions: OPTIONS });
  });

  it("is cleared with the rest of the session cache", async () => {
    getPoolsSpy.mockResolvedValue(POOLS);
    getOptionsSpy.mockResolvedValue(OPTIONS);
    const store = newStore();
    await readEarnPools({ store, networkDetails: TESTNET_NETWORK_DETAILS });
    await readEarnOptions({ store, networkDetails: TESTNET_NETWORK_DETAILS });

    store.dispatch(clearAll());

    expect(
      getCachedEarnCatalog(store.getState(), TESTNET_NETWORK_DETAILS),
    ).toBeNull();
  });
});
