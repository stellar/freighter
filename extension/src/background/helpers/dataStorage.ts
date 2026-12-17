import semver from "semver";

import {
  APPLICATION_ID,
  HAS_ACCOUNT_SUBSCRIPTION,
  NETWORK_ID,
  NETWORKS_LIST_ID,
  STORAGE_VERSION,
  TOKEN_ID_LIST,
  ASSETS_LISTS_ID,
  IS_HASH_SIGNING_ENABLED_ID,
  IS_NON_SSL_ENABLED_ID,
  IS_BLOCKAID_ANNOUNCED_ID,
  IS_HIDE_DUST_ENABLED_ID,
  ALLOWLIST_ID,
  LAST_USED_ACCOUNT,
  KEY_ID_LIST,
  REBRAND_ANNOUNCEMENT_STATUS_ID,
  ETHENA_LAUNCH_PROMO_STATUS_ID,
  CACHED_ASSET_ICONS_ID,
} from "constants/localStorageTypes";
import { REBRAND_ANNOUNCEMENT_STATUS } from "constants/rebrandAnnouncement";
import { ETHENA_LAUNCH_PROMO_STATUS } from "constants/ethenaLaunchPromo";
import {
  DEFAULT_NETWORKS,
  NetworkDetails,
  NETWORKS,
  NETWORK_NAMES,
  MAINNET_NETWORK_DETAILS,
  TESTNET_NETWORK_DETAILS,
  FUTURENET_NETWORK_DETAILS,
  SOROBAN_RPC_URLS,
} from "@shared/constants/stellar";
import {
  AssetsListItem,
  AssetsListKey,
  AssetsLists,
  DEFAULT_ASSETS_LISTS,
} from "@shared/constants/soroban/asset-list";
import {
  dataStorageAccess,
  browserLocalStorage,
  DataStorageAccess,
} from "./dataStorageAccess";
import { boundAssetIconMap } from "./assetIconCache";

// Session Storage Feature Flag - turn on when storage.session is supported
export const SESSION_STORAGE_ENABLED = true;

export const normalizeMigratedData = async () => {
  const localStore = dataStorageAccess(browserLocalStorage);
  const localStorageEntries = Object.entries(
    await browserLocalStorage.get(null),
  );

  const applicationState = await localStore.getItem(APPLICATION_ID);
  const isLocalStoreSetup = !!applicationState?.length;

  if (isLocalStoreSetup) {
    return;
  }

  for (let i = 0; i < localStorageEntries.length; i++) {
    const [key, value] = localStorageEntries[i];
    try {
      if (typeof value === "string") {
        const parsedValue = JSON.parse(value);

        await localStore.setItem(key, parsedValue);
      }
    } catch (e) {
      // do not transform v
    }
  }
};

// This migration adds a friendbotUrl to testnet and futurenet network details
export const migrateFriendBotUrlNetworkDetails = async () => {
  const localStore = dataStorageAccess(browserLocalStorage);

  const networksList: NetworkDetails[] =
    (await localStore.getItem(NETWORKS_LIST_ID)) || DEFAULT_NETWORKS;

  const migratedNetworkList = networksList.map((network) => {
    if (network.network === NETWORKS.TESTNET) {
      return TESTNET_NETWORK_DETAILS;
    }

    if (network.network === FUTURENET_NETWORK_DETAILS.network) {
      return FUTURENET_NETWORK_DETAILS;
    }

    return network;
  });

  await localStore.setItem(NETWORKS_LIST_ID, migratedNetworkList);
};

export const migrateSorobanRpcUrlNetworkDetails = async () => {
  const localStore = dataStorageAccess(browserLocalStorage);

  const networksList: NetworkDetails[] =
    (await localStore.getItem(NETWORKS_LIST_ID)) || DEFAULT_NETWORKS;

  const migratedNetworkList = networksList.map((network) => {
    if (network.network === NETWORKS.FUTURENET) {
      return {
        ...FUTURENET_NETWORK_DETAILS,
        sorobanRpcUrl: SOROBAN_RPC_URLS[NETWORKS.FUTURENET],
      };
    }

    return network;
  });

  await localStore.setItem(NETWORKS_LIST_ID, migratedNetworkList);
};

// This migration migrates the storage for custom tokens IDs to be keyed by network
export const migrateTokenIdList = async () => {
  const localStore = dataStorageAccess(browserLocalStorage);
  const tokenIdsByKey = await localStore.getItem(TOKEN_ID_LIST);
  const storageVersion = (await localStore.getItem(STORAGE_VERSION)) as string;

  if (shouldRunMigration({ storageVersion, migrationVersion: "1.0.0" })) {
    if (Array.isArray(tokenIdsByKey)) {
      const newTokenList = {
        [NETWORKS.FUTURENET]: tokenIdsByKey,
      };
      await localStore.setItem(TOKEN_ID_LIST, newTokenList);
    }

    await migrateDataStorageVersion("1.0.0");
  }
};

export const migrateTestnetSorobanRpcUrlNetworkDetails = async () => {
  const localStore = dataStorageAccess(browserLocalStorage);
  const storageVersion = (await localStore.getItem(STORAGE_VERSION)) as string;

  if (shouldRunMigration({ storageVersion, migrationVersion: "2.0.0" })) {
    try {
      const networksList: NetworkDetails[] =
        (await localStore.getItem(NETWORKS_LIST_ID)) || DEFAULT_NETWORKS;

      const migratedNetworkList = networksList.map((network) => {
        if (network.network === NETWORKS.TESTNET) {
          return {
            ...TESTNET_NETWORK_DETAILS,
            sorobanRpcUrl: SOROBAN_RPC_URLS[NETWORKS.TESTNET],
          };
        }

        return network;
      });

      const currentNetwork = await localStore.getItem(NETWORK_ID);

      if (currentNetwork && currentNetwork.network === NETWORKS.TESTNET) {
        await localStore.setItem(NETWORK_ID, TESTNET_NETWORK_DETAILS);
      }

      await localStore.setItem(NETWORKS_LIST_ID, migratedNetworkList);
    } catch (error) {
      await localStore.setItem(NETWORKS_LIST_ID, DEFAULT_NETWORKS);
    }
    await migrateDataStorageVersion("2.0.0");
  }
};

export const migrateToAccountSubscriptions = async () => {
  const localStore = dataStorageAccess(browserLocalStorage);
  const storageVersion = (await localStore.getItem(STORAGE_VERSION)) as string;

  // we only want to run this once per user
  if (shouldRunMigration({ storageVersion, migrationVersion: "3.0.0" })) {
    // once account is unlocked, setup Mercury account subscription if !HAS_ACCOUNT_SUBSCRIPTION
    await localStore.setItem(HAS_ACCOUNT_SUBSCRIPTION, {});
  }
};

export const migrateMainnetSorobanRpcUrlNetworkDetails = async () => {
  const localStore = dataStorageAccess(browserLocalStorage);
  const storageVersion = (await localStore.getItem(STORAGE_VERSION)) as string;

  if (shouldRunMigration({ storageVersion, migrationVersion: "4.0.0" })) {
    try {
      const networksList: NetworkDetails[] =
        (await localStore.getItem(NETWORKS_LIST_ID)) || DEFAULT_NETWORKS;

      const migratedNetworkList = networksList.map((network) => {
        if (network.network === NETWORKS.PUBLIC) {
          return {
            ...MAINNET_NETWORK_DETAILS,
            sorobanRpcUrl: SOROBAN_RPC_URLS[NETWORKS.PUBLIC],
          };
        }

        return network;
      });

      const currentNetwork = await localStore.getItem(NETWORK_ID);

      if (currentNetwork && currentNetwork.network === NETWORKS.PUBLIC) {
        await localStore.setItem(NETWORK_ID, MAINNET_NETWORK_DETAILS);
      }

      await localStore.setItem(NETWORKS_LIST_ID, migratedNetworkList);
    } catch (error) {
      await localStore.setItem(NETWORKS_LIST_ID, DEFAULT_NETWORKS);
    }
    await migrateDataStorageVersion("4.0.0");
  }
};

export const migrateSorobanRpcUrlNetwork = async () => {
  const localStore = dataStorageAccess(browserLocalStorage);
  const storageVersion = (await localStore.getItem(STORAGE_VERSION)) as string;

  if (shouldRunMigration({ storageVersion, migrationVersion: "4.0.1" })) {
    // an edge case exists in `migrateSorobanRpcUrlNetworkDetails` where we may have updated the `networksList` in storage,
    // but not the `network`, which is the current active network,
    // If a user has Futurenet selected by default, they will not have sorobanRpcUrl set

    const migratedNetwork: NetworkDetails =
      await localStore.getItem(NETWORK_ID);
    if (
      migratedNetwork &&
      migratedNetwork.network === NETWORKS.FUTURENET &&
      !migratedNetwork.sorobanRpcUrl
    ) {
      await localStore.setItem(NETWORK_ID, FUTURENET_NETWORK_DETAILS);
    }
    await migrateDataStorageVersion("4.0.1");
  }
};

export const resetAccountSubscriptions = async () => {
  const localStore = dataStorageAccess(browserLocalStorage);
  const storageVersion = (await localStore.getItem(STORAGE_VERSION)) as string;

  if (shouldRunMigration({ storageVersion, migrationVersion: "4.0.2" })) {
    // once account is unlocked, setup Mercury account subscription if !HAS_ACCOUNT_SUBSCRIPTION
    await localStore.setItem(HAS_ACCOUNT_SUBSCRIPTION, {});
    await migrateDataStorageVersion("4.0.2");
  }
};

export const addAssetsLists = async () => {
  const localStore = dataStorageAccess(browserLocalStorage);
  const storageVersion = (await localStore.getItem(STORAGE_VERSION)) as string;

  if (shouldRunMigration({ storageVersion, migrationVersion: "4.1.0" })) {
    // add the base asset lists
    await localStore.setItem(ASSETS_LISTS_ID, DEFAULT_ASSETS_LISTS);
    await migrateDataStorageVersion("4.1.0");
  }
};

export const addIsHashSigningEnabled = async () => {
  const localStore = dataStorageAccess(browserLocalStorage);
  const storageVersion = (await localStore.getItem(STORAGE_VERSION)) as string;

  if (shouldRunMigration({ storageVersion, migrationVersion: "4.1.1" })) {
    // add the base asset lists
    await localStore.setItem(IS_HASH_SIGNING_ENABLED_ID, false);
    await migrateDataStorageVersion("4.1.1");
  }
};

export const addIsNonSSLEnabled = async () => {
  const localStore = dataStorageAccess(browserLocalStorage);
  const storageVersion = (await localStore.getItem(STORAGE_VERSION)) as string;

  if (shouldRunMigration({ storageVersion, migrationVersion: "4.2.0" })) {
    await localStore.setItem(IS_NON_SSL_ENABLED_ID, false);
    await migrateDataStorageVersion("4.2.0");
  }
};

export const removeStellarExpertData = async () => {
  const localStore = dataStorageAccess(browserLocalStorage);
  const storageVersion = (await localStore.getItem(STORAGE_VERSION)) as string;

  if (shouldRunMigration({ storageVersion, migrationVersion: "4.3.0" })) {
    await localStore.remove([
      "cachedBlockedAccountsId",
      "cachedBlockedAccountsId_date",
      "cachedBlockedDomainsId",
      "cachedBlockedDomainsId_date",
    ]);
    await migrateDataStorageVersion("4.3.0");
  }
};

export const addHideDustIsEnabled = async () => {
  const localStore = dataStorageAccess(browserLocalStorage);
  const storageVersion = (await localStore.getItem(STORAGE_VERSION)) as string;

  if (shouldRunMigration({ storageVersion, migrationVersion: "4.4.0" })) {
    await localStore.setItem(IS_HIDE_DUST_ENABLED_ID, true);

    await migrateDataStorageVersion("4.4.0");
  }
};

export const addBlockaidAnnouncedIsEnabled = async () => {
  const localStore = dataStorageAccess(browserLocalStorage);
  const storageVersion = (await localStore.getItem(STORAGE_VERSION)) as string;

  if (shouldRunMigration({ storageVersion, migrationVersion: "4.5.0" })) {
    await localStore.setItem(IS_BLOCKAID_ANNOUNCED_ID, false);

    await migrateDataStorageVersion("4.5.0");
  }
};

export const migrateAllowlistToKeyNetworkSchema = async () => {
  const localStore = dataStorageAccess(browserLocalStorage);
  const storageVersion = (await localStore.getItem(STORAGE_VERSION)) as string;

  if (shouldRunMigration({ storageVersion, migrationVersion: "4.6.0" })) {
    const currentAllowlist = await localStore.getItem(ALLOWLIST_ID);
    const lastUsedAccount = await localStore.getItem(LAST_USED_ACCOUNT);
    let allowlistByKey = {};

    try {
      if (currentAllowlist && lastUsedAccount) {
        const allowlistArr = currentAllowlist.split(",").slice(1);

        allowlistByKey = {
          [NETWORK_NAMES.PUBNET]: {},
          [NETWORK_NAMES.TESTNET]: {
            [lastUsedAccount]: allowlistArr,
          },
          [NETWORK_NAMES.FUTURENET]: {},
        };
      } else {
        allowlistByKey = {
          [NETWORK_NAMES.PUBNET]: {},
          [NETWORK_NAMES.TESTNET]: {},
          [NETWORK_NAMES.FUTURENET]: {},
        };
      }
    } catch (error) {
      allowlistByKey = {
        [NETWORK_NAMES.PUBNET]: {},
        [NETWORK_NAMES.TESTNET]: {},
        [NETWORK_NAMES.FUTURENET]: {},
      };
    }

    await localStore.setItem(ALLOWLIST_ID, allowlistByKey);

    await migrateDataStorageVersion("4.6.0");
  }
};

export const migratePubnetRpcUrl = async () => {
  const localStore = dataStorageAccess(browserLocalStorage);
  const storageVersion = (await localStore.getItem(STORAGE_VERSION)) as string;

  if (shouldRunMigration({ storageVersion, migrationVersion: "5.33.5" })) {
    try {
      const networksList: NetworkDetails[] =
        (await localStore.getItem(NETWORKS_LIST_ID)) || DEFAULT_NETWORKS;

      const migratedNetworkList = networksList.map((network) => {
        if (network.network === NETWORKS.PUBLIC) {
          return {
            ...MAINNET_NETWORK_DETAILS,
            sorobanRpcUrl: SOROBAN_RPC_URLS[NETWORKS.PUBLIC],
          };
        }

        return network;
      });

      const currentNetwork = await localStore.getItem(NETWORK_ID);

      if (currentNetwork && currentNetwork.network === NETWORKS.PUBLIC) {
        await localStore.setItem(NETWORK_ID, {
          ...MAINNET_NETWORK_DETAILS,
          sorobanRpcUrl: SOROBAN_RPC_URLS[NETWORKS.PUBLIC],
        });
      }

      await localStore.setItem(NETWORKS_LIST_ID, migratedNetworkList);
    } catch (error) {
      await localStore.setItem(NETWORKS_LIST_ID, DEFAULT_NETWORKS);
    }
    await migrateDataStorageVersion("5.33.5");
  }
};

/**
 * Decides, once per install, who gets the one-time "Freighter is now Varial"
 * welcome: a wallet that already exists when the Varial build first runs is
 * an upgrade and is marked pending; a fresh install has no keys and is marked
 * seen. Runs on install/update and returns early once a status is recorded.
 */
export const markRebrandAnnouncementEligibility = async () => {
  const localStore = dataStorageAccess(browserLocalStorage);

  if (await localStore.getItem(REBRAND_ANNOUNCEMENT_STATUS_ID)) {
    return;
  }

  const keyIdList = ((await localStore.getItem(KEY_ID_LIST)) || []) as string[];

  await localStore.setItem(
    REBRAND_ANNOUNCEMENT_STATUS_ID,
    keyIdList.length
      ? REBRAND_ANNOUNCEMENT_STATUS.PENDING
      : REBRAND_ANNOUNCEMENT_STATUS.SEEN,
  );
};

/**
 * Same once-per-install decision as the rebrand announcement, for the
 * one-time Ethena launch promo: a wallet that already exists when the launch
 * build first runs is marked pending; a fresh install is marked seen.
 */
export const markEthenaLaunchPromoEligibility = async () => {
  const localStore = dataStorageAccess(browserLocalStorage);

  if (await localStore.getItem(ETHENA_LAUNCH_PROMO_STATUS_ID)) {
    return;
  }

  const keyIdList = ((await localStore.getItem(KEY_ID_LIST)) || []) as string[];

  await localStore.setItem(
    ETHENA_LAUNCH_PROMO_STATUS_ID,
    keyIdList.length
      ? ETHENA_LAUNCH_PROMO_STATUS.PENDING
      : ETHENA_LAUNCH_PROMO_STATUS.SEEN,
  );
};

/**
 * Brings an icon map written before cacheAssetIcon validated and capped its
 * entries under the same bound. Only the write path enforces it, and a wallet
 * whose held assets are all cached never writes.
 */
export const migrateAssetIconCache = async (
  localStore: DataStorageAccess = dataStorageAccess(browserLocalStorage),
) => {
  const storageVersion = (await localStore.getItem(STORAGE_VERSION)) as string;

  if (shouldRunMigration({ storageVersion, migrationVersion: "5.53.0" })) {
    try {
      const stored = (await localStore.getItem(CACHED_ASSET_ICONS_ID)) || {};
      await localStore.setItem(
        CACHED_ASSET_ICONS_ID,
        boundAssetIconMap(stored),
      );
      await migrateDataStorageVersion("5.53.0", localStore);
    } catch (error) {
      // Version not bumped, so the next onInstalled retries it, until a
      // later migration moves STORAGE_VERSION past 5.53.0.
      console.error(error);
    }
  }
};

/**
 * Puts each default asset list at the start of the stored lists, in the
 * order of DEFAULT_ASSETS_LISTS. A wallet installed before a default list was
 * added does not have it. modifyAssetsList treats the first
 * DEFAULT_ASSETS_LISTS[network].length entries as defaults, so the order is
 * important. The migration keeps the isEnabled value of a list that is
 * already stored, and keeps custom lists after the defaults. It does not
 * run until the 5.53.0 migration is complete.
 */
export const addDefaultAssetsLists = async (
  localStore: DataStorageAccess = dataStorageAccess(browserLocalStorage),
) => {
  const storageVersion = (await localStore.getItem(STORAGE_VERSION)) as string;

  // migrateAssetIconCache keeps STORAGE_VERSION below 5.53.0 when it fails,
  // so that it runs again on the next update. Do not move the version past
  // it, or that migration never runs again.
  if (shouldRunMigration({ storageVersion, migrationVersion: "5.53.0" })) {
    return;
  }

  if (shouldRunMigration({ storageVersion, migrationVersion: "5.55.0" })) {
    const storedAssetsLists = (await localStore.getItem(ASSETS_LISTS_ID)) as
      | AssetsLists
      | undefined;

    // When nothing is stored, getAssetsLists writes the defaults on first read.
    if (storedAssetsLists) {
      const migratedAssetsLists = { ...storedAssetsLists };

      (Object.keys(DEFAULT_ASSETS_LISTS) as AssetsListKey[]).forEach(
        (network) => {
          const storedLists: AssetsListItem[] = Array.isArray(
            storedAssetsLists[network],
          )
            ? storedAssetsLists[network]
            : [];
          const defaultLists = DEFAULT_ASSETS_LISTS[network].map(
            (defaultList) =>
              storedLists.find(({ url }) => url === defaultList.url) ?? {
                ...defaultList,
              },
          );
          const customLists = storedLists.filter(
            ({ url }) =>
              !DEFAULT_ASSETS_LISTS[network].some(
                (defaultList) => defaultList.url === url,
              ),
          );

          migratedAssetsLists[network] = [...defaultLists, ...customLists];
        },
      );

      await localStore.setItem(ASSETS_LISTS_ID, migratedAssetsLists);
    }

    await migrateDataStorageVersion("5.55.0", localStore);
  }
};

export const versionedMigration = async () => {
  // sequentially call migrations in order to enforce smooth schema upgrades

  await migrateTokenIdList();
  await migrateTestnetSorobanRpcUrlNetworkDetails();
  await migrateToAccountSubscriptions();
  await migrateMainnetSorobanRpcUrlNetworkDetails();
  await migrateSorobanRpcUrlNetwork();
  await resetAccountSubscriptions();
  await addAssetsLists();
  await addIsHashSigningEnabled();
  await addIsNonSSLEnabled();
  await removeStellarExpertData();
  await migrateAllowlistToKeyNetworkSchema();
  await migratePubnetRpcUrl();
  await migrateAssetIconCache();
  await addDefaultAssetsLists();
};

// Updates storage version
export const migrateDataStorageVersion = async (
  version: string,
  localStore: DataStorageAccess = dataStorageAccess(browserLocalStorage),
) => {
  // This value should be manually updated when a new schema change is made
  await localStore.setItem(STORAGE_VERSION, version);
};

const shouldRunMigration = ({
  storageVersion,
  migrationVersion,
}: {
  storageVersion: string;
  migrationVersion: string;
}) => {
  try {
    if (!storageVersion || semver.lt(storageVersion, migrationVersion)) {
      return true;
    }
    return false;
  } catch (error) {
    return true;
  }
};
