import { ASSETS_LISTS_ID, STORAGE_VERSION } from "constants/localStorageTypes";
import { DEFAULT_ASSETS_LISTS } from "@shared/constants/soroban/asset-list";
import { addDefaultAssetsLists } from "../dataStorage";

const STELLAR_ASSET_LIST = "https://assets.stellar.org/assetlist.json";
const STELLAR_EXPERT_LIST =
  "https://api.stellar.expert/explorer/public/asset-list/top50";
const SOROSWAP_LIST =
  "https://raw.githubusercontent.com/soroswap/token-list/main/tokenList.json";
const LOBSTR_LIST = "https://lobstr.co/api/v1/sep/assets/curated.json";
const CUSTOM_LIST = "https://example.com/assetlist.json";

// The default Mainnet lists, in their order before this migration.
const OLD_PUBLIC_DEFAULTS = [
  STELLAR_EXPERT_LIST,
  SOROSWAP_LIST,
  LOBSTR_LIST,
].map((url) => ({ url, isEnabled: true }));

const makeLocalStore = (items: Record<string, unknown>) => {
  const data = { ...items };
  return {
    data,
    getItem: jest.fn(async (key: string) => data[key]),
    setItem: jest.fn(async (key: string, value: unknown) => {
      data[key] = value;
    }),
    remove: jest.fn(),
    clear: jest.fn(),
    getAllKeys: jest.fn(),
  };
};

describe("addDefaultAssetsLists", () => {
  it("puts the defaults first in the new order, before custom lists", async () => {
    const localStore = makeLocalStore({
      [STORAGE_VERSION]: "5.53.0",
      [ASSETS_LISTS_ID]: {
        PUBLIC: [
          ...OLD_PUBLIC_DEFAULTS.map((list) => ({
            ...list,
            isEnabled: list.url !== SOROSWAP_LIST,
          })),
          { url: CUSTOM_LIST, isEnabled: true },
        ],
        TESTNET: DEFAULT_ASSETS_LISTS.TESTNET,
      },
    });

    await addDefaultAssetsLists(localStore);

    const stored = localStore.data[
      ASSETS_LISTS_ID
    ] as typeof DEFAULT_ASSETS_LISTS;
    expect(stored.PUBLIC.map(({ url }) => url)).toEqual([
      STELLAR_ASSET_LIST,
      SOROSWAP_LIST,
      STELLAR_EXPERT_LIST,
      LOBSTR_LIST,
      CUSTOM_LIST,
    ]);
    // the user's isEnabled choice is kept
    expect(
      stored.PUBLIC.find(({ url }) => url === SOROSWAP_LIST)?.isEnabled,
    ).toBe(false);
    expect(
      stored.PUBLIC.find(({ url }) => url === STELLAR_ASSET_LIST)?.isEnabled,
    ).toBe(true);
    expect(stored.TESTNET).toEqual(DEFAULT_ASSETS_LISTS.TESTNET);
    expect(localStore.data[STORAGE_VERSION]).toBe("5.55.0");
  });

  it("moves the list into the defaults when the user added it as a custom list", async () => {
    const localStore = makeLocalStore({
      [STORAGE_VERSION]: "5.53.0",
      [ASSETS_LISTS_ID]: {
        PUBLIC: [
          ...OLD_PUBLIC_DEFAULTS,
          { url: CUSTOM_LIST, isEnabled: true },
          { url: STELLAR_ASSET_LIST, isEnabled: false },
        ],
        TESTNET: DEFAULT_ASSETS_LISTS.TESTNET,
      },
    });

    await addDefaultAssetsLists(localStore);

    const stored = localStore.data[
      ASSETS_LISTS_ID
    ] as typeof DEFAULT_ASSETS_LISTS;
    expect(stored.PUBLIC.map(({ url }) => url)).toEqual([
      ...DEFAULT_ASSETS_LISTS.PUBLIC.map(({ url }) => url),
      CUSTOM_LIST,
    ]);
    expect(
      stored.PUBLIC.find(({ url }) => url === STELLAR_ASSET_LIST)?.isEnabled,
    ).toBe(false);
  });

  it("does not write asset lists when none are stored", async () => {
    const localStore = makeLocalStore({ [STORAGE_VERSION]: "5.53.0" });

    await addDefaultAssetsLists(localStore);

    expect(localStore.data[ASSETS_LISTS_ID]).toBeUndefined();
    expect(localStore.data[STORAGE_VERSION]).toBe("5.55.0");
  });

  it("does not run or change the storage version before the 5.53.0 migration is complete", async () => {
    const localStore = makeLocalStore({
      [STORAGE_VERSION]: "5.52.0",
      [ASSETS_LISTS_ID]: { PUBLIC: OLD_PUBLIC_DEFAULTS, TESTNET: [] },
    });

    await addDefaultAssetsLists(localStore);

    expect(localStore.setItem).not.toHaveBeenCalled();
    expect(localStore.data[STORAGE_VERSION]).toBe("5.52.0");
  });

  it("does not run again after the storage version is 5.55.0", async () => {
    const localStore = makeLocalStore({
      [STORAGE_VERSION]: "5.55.0",
      [ASSETS_LISTS_ID]: { PUBLIC: OLD_PUBLIC_DEFAULTS, TESTNET: [] },
    });

    await addDefaultAssetsLists(localStore);

    expect(localStore.setItem).not.toHaveBeenCalled();
  });
});
