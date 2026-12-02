import { RECENT_ADDRESSES } from "constants/localStorageTypes";
import { AddRecentAddressMessage } from "@shared/api/types/message-request";
import { addRecentAddress } from "../addRecentAddress";
import { loadRecentAddresses } from "../loadRecentAddresses";

const makeLocalStore = (recentAddresses?: string[]) => {
  const store: Record<string, unknown> = {};
  if (recentAddresses) {
    store[RECENT_ADDRESSES] = recentAddresses;
  }
  return {
    getItem: jest.fn(async (key: string) => store[key]),
    setItem: jest.fn(async (key: string, value: unknown) => {
      store[key] = value;
    }),
    remove: jest.fn(),
    clear: jest.fn(),
    read: () => store,
  } as any;
};

const request = (address: string) => ({ address }) as AddRecentAddressMessage;

describe("recent addresses", () => {
  it("starts a list when none is stored", async () => {
    const localStore = makeLocalStore();

    const result = await addRecentAddress({
      request: request("A"),
      localStore,
    });

    expect(result).toEqual({ recentAddresses: ["A"] });
    expect(localStore.read()[RECENT_ADDRESSES]).toEqual(["A"]);
  });

  it("loads the newest address first", async () => {
    const localStore = makeLocalStore(["A", "B", "C"]);

    const result = await loadRecentAddresses({ localStore });

    expect(result).toEqual({ recentAddresses: ["C", "B", "A"] });
  });

  it("loads an empty list when none is stored", async () => {
    const localStore = makeLocalStore();

    const result = await loadRecentAddresses({ localStore });

    expect(result).toEqual({ recentAddresses: [] });
  });

  it("returns the newest address first after adding", async () => {
    const localStore = makeLocalStore(["A", "B"]);

    const result = await addRecentAddress({
      request: request("C"),
      localStore,
    });

    expect(result).toEqual({ recentAddresses: ["C", "B", "A"] });
    expect(localStore.read()[RECENT_ADDRESSES]).toEqual(["A", "B", "C"]);
  });

  it("treats a re-used address as the newest instead of duplicating it", async () => {
    const localStore = makeLocalStore(["A", "B", "C"]);

    await addRecentAddress({ request: request("A"), localStore });
    const result = await loadRecentAddresses({ localStore });

    expect(result).toEqual({ recentAddresses: ["A", "C", "B"] });
    expect(localStore.read()[RECENT_ADDRESSES]).toEqual(["B", "C", "A"]);
  });
});
