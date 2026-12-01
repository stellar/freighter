export const ALLOWLIST_ID = "allowlist";
export const KEY_ID = "keyId";
export const KEY_ID_LIST = "keyIdList";
export const APPLICATION_ID = "applicationState";
export const DATA_SHARING_ID = "dataSharingStatus";
export const KEY_DERIVATION_NUMBER_ID = "keyDerivationNumber";
export const ACCOUNT_NAME_LIST_ID = "accountNameList";
export const CACHED_MEMO_REQUIRED_ACCOUNTS_ID = "cachedMemoRequiredAccountsId";
export const CACHED_ASSET_ICONS_ID = "cachedAssetIconsId";
export const CACHED_ASSET_DOMAINS_ID = "cachedAssetDomainsId";
export const CACHED_SWAP_TOP_TOKENS_ID = "cachedSwapTopTokensId";
export const IS_VALIDATING_MEMO_ID = "isValidatingMemo";
export const IS_EXPERIMENTAL_MODE_ID = "isExperimentalMode";
export const RECENT_ADDRESSES = "recentAddresses";
export const LAST_USED_ACCOUNT = "lastUsedAccount";
export const NETWORK_ID = "network";
export const NETWORKS_LIST_ID = "networksList";
export const METRICS_DATA = "metricsData";
export const TOKEN_ID_LIST = "tokenIdList";
export const STORAGE_VERSION = "storageVersion";
// Retired. Kept for the old migrations that wrote it and the one that removes it.
export const HAS_ACCOUNT_SUBSCRIPTION = "hasAccountSubscription";
export const ASSETS_LISTS_ID = "assetsLists";
export const IS_HASH_SIGNING_ENABLED_ID = "isHashSigningEnabled";
export const IS_NON_SSL_ENABLED_ID = "isNonSSLEnabled";
export const IS_BLOCKAID_ANNOUNCED_ID = "isBlockaidAnnounced";
export const IS_HIDE_DUST_ENABLED_ID = "isHideDustEnabled";
// Legacy wallet-wide list, only read to migrate to HIDDEN_ASSET_LIST
export const HIDDEN_ASSETS = "hiddenAssets";
export const HIDDEN_ASSET_LIST = "hiddenAssetList";
// Legacy wallet-wide map, only read to migrate to HIDDEN_COLLECTIBLE_LIST
export const HIDDEN_COLLECTIBLES = "hiddenCollectibles";
export const HIDDEN_COLLECTIBLE_LIST = "hiddenCollectibleList";
export const TEMPORARY_STORE_ID = "temporaryStore";
export const TEMPORARY_STORE_MNEMONICS_ID = "temporaryStoreMnemonics";
export const SECRET_SOURCES_ID = "secretSources";
export const PINNED_SOURCE_ID = "pinnedSourceId";
export const DERIVATION_INDICES_ID = "derivationIndices";
export const ACCOUNT_PROVENANCE_ID = "accountProvenance";
export const PENDING_ATTRIBUTION_ID = "pendingAttribution";
export const LINK_STATUS_ID = "sourceLinkStatus";
export const CANONICAL_USER_ID = "canonicalUserId";
export const USDT0_LAUNCH_BANNER_DISMISSED = "usdt0LaunchBannerDismissed";
export const TEMPORARY_STORE_EXTRA_ID = "temporaryStoreExtra";
export const ETHENA_LAUNCH_BANNER_DISMISSED = "ethenaLaunchBannerDismissed";
export const OVERRIDDEN_BLOCKAID_RESPONSE_ID = "overriddenBlockaidResponse";
export const COLLECTIBLES_ID = "collectibles";
export const IS_OPEN_SIDEBAR_BY_DEFAULT_ID = "isOpenSidebarByDefault";
export const METRICS_USER_ID = "metrics_user_id";
export const RECENT_PROTOCOLS = "recentProtocols";
export const HAS_SEEN_DISCOVER_WELCOME = "hasSeenDiscoverWelcome";
export const HAS_SEEN_EARN_INTRO = "hasSeenEarnIntro";
export const REBRAND_ANNOUNCEMENT_STATUS_ID = "rebrandAnnouncementStatus";
export const ETHENA_LAUNCH_PROMO_STATUS_ID = "ethenaLaunchPromoStatus";
export const AUTO_LOCK_TIMEOUT_MINUTES_ID = "autoLockTimeoutMinutes";
export const THEME_PREFERENCE_ID = "themePreference";
// Funding records of the account.funded event and funded_account_count
export const ACCOUNT_FUNDING_RECORDS_ID = "accountFundingRecords";
// Time (ms) of the last successful app-open refresh of funded_account_count
export const FUNDED_ACCOUNTS_REFRESHED_AT_ID = "fundedAccountsRefreshedAt";
// Time (ms) until which a running app-open refresh holds the lease
export const FUNDED_ACCOUNTS_REFRESH_LEASE_ID = "fundedAccountsRefreshLease";
