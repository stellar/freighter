import { Transaction } from "stellar-sdk";
import browser from "webextension-polyfill";

import { WalletType } from "@shared/constants/hardwareWallet";
import { SERVICE_TYPES } from "@shared/constants/services";
import { NetworkDetails } from "@shared/constants/stellar";
import {
  AssetVisibility,
  BalanceToMigrate,
  IssuerKey,
  CollectibleKey,
  TrendingAsset,
} from "./types";
import { AssetsListItem } from "@shared/constants/soroban/asset-list";
import { AutoLockTimeoutMinutes } from "@shared/constants/autoLock";
import { ThemePreference } from "@shared/constants/theme";

export interface TokenToAdd {
  domain: string;
  tab?: browser.Tabs.Tab;
  url: string;
  contractId: string;
  networkPassphrase?: string;
  uuid: string;
}

export interface MessageToSign {
  apiVersion?: string;
  domain: string;
  tab?: browser.Tabs.Tab;
  message: string;
  url: string;
  accountToSign?: string;
  networkPassphrase?: string;
  uuid: string;
}

export interface EntryToSign {
  domain: string;
  tab?: browser.Tabs.Tab;
  entry: string; // xdr.SorobanAuthorizationEntry
  url: string;
  accountToSign?: string;
  networkPassphrase?: string;
  uuid: string;
}

export type RequestAccessResponse = string;
export type SignAuthEntryResponse = Buffer | null;
export type SignTransactionResponse = string;
export type SignBlobResponse = Buffer | null;
export type AddTokenResponse = boolean;
export type SetAllowedStatusResponse = string;
export type SignedHwPayloadResponse = string | Buffer<ArrayBufferLike>;
export type RejectAccessResponse = undefined;
export type RejectTransactionResponse = undefined;

export interface ResponseQueueItem<T> {
  response: (message: T, messageAddress?: string) => void;
  uuid: string;
  createdAt: number;
}

export type ResponseQueue<T> = ResponseQueueItem<T>[];

export interface TokenQueueItem {
  token: TokenToAdd;
  uuid: string;
  createdAt: number;
}

export type TokenQueue = TokenQueueItem[];

export interface TransactionQueueItem {
  transaction: Transaction;
  uuid: string;
  createdAt: number;
}

export type TransactionQueue = TransactionQueueItem[];

export interface BlobQueueItem {
  blob: MessageToSign;
  uuid: string;
  createdAt: number;
}

export type BlobQueue = BlobQueueItem[];

export interface AuthEntryQueueItem {
  authEntry: EntryToSign;
  uuid: string;
  createdAt: number;
}

export type EntryQueue = AuthEntryQueueItem[];

export interface BaseMessage {
  activePublicKey: string;
}

export interface KeyPair {
  publicKey: string;
  privateKey: string;
}

export interface FundAccountMessage extends BaseMessage {
  type: SERVICE_TYPES.FUND_ACCOUNT;
  publicKey: string;
}

export interface CreateAccountMessage extends BaseMessage {
  type: SERVICE_TYPES.CREATE_ACCOUNT;
  password: string;
  isOverwritingAccount: boolean;
}

export interface AddAccountMessage extends BaseMessage {
  type: SERVICE_TYPES.ADD_ACCOUNT;
  password: string;
  /**
   * The phrase source to derive the new account from. Absent, the active
   * account's phrase is used, else the pinned source, else the first held.
   */
  sourceId?: string;
  /** The new account's name. Absent or blank, the next default name. */
  accountName?: string;
}

/**
 * Generates a phrase for a new source and holds it in the session until
 * `ADD_RECOVERY_PHRASE_SOURCE` stores it. Nothing is persisted. Answers with
 * the phrase and a `pendingPhraseId` for that generation.
 */
export interface GenerateRecoveryPhraseMessage extends BaseMessage {
  type: SERVICE_TYPES.GENERATE_RECOVERY_PHRASE;
}

/**
 * Stores the phrase from `GENERATE_RECOVERY_PHRASE` as a new phrase source and
 * derives its first account. The phrase is never sent back by the popup.
 */
export interface AddRecoveryPhraseSourceMessage extends BaseMessage {
  type: SERVICE_TYPES.ADD_RECOVERY_PHRASE_SOURCE;
  password: string;
  accountName?: string;
  /**
   * The id `GENERATE_RECOVERY_PHRASE` returned. Rejected if a later
   * generation, from any window, has replaced the held phrase.
   */
  pendingPhraseId: string;
}

/**
 * Drops the phrase `GENERATE_RECOVERY_PHRASE` is holding, when the window that
 * showed it backs out or closes. Only the named generation is dropped: a newer
 * one from another window is left alone.
 */
export interface ClearPendingRecoveryPhraseMessage extends BaseMessage {
  type: SERVICE_TYPES.CLEAR_PENDING_RECOVERY_PHRASE;
  pendingPhraseId: string;
}

/**
 * Adds a recovery phrase the user typed as a new phrase source, with its
 * index 0 and every funded index up to the discovery depth. Nothing already
 * in the wallet changes.
 */
export interface DiscoverPhraseAccountsMessage extends BaseMessage {
  type: SERVICE_TYPES.DISCOVER_PHRASE_ACCOUNTS;
  mnemonicPhrase: string;
}

export interface ImportRecoveryPhraseMessage extends BaseMessage {
  type: SERVICE_TYPES.IMPORT_RECOVERY_PHRASE;
  password: string;
  mnemonicPhrase: string;
  /** From DISCOVER_PHRASE_ACCOUNTS. */
  fundedIndices: number[];
}

export interface ImportAccountMessage extends BaseMessage {
  type: SERVICE_TYPES.IMPORT_ACCOUNT;
  password: string;
  privateKey: string;
}

export interface ImportHardWareWalletMessage extends BaseMessage {
  type: SERVICE_TYPES.IMPORT_HARDWARE_WALLET;
  hardwareWalletType: WalletType;
  publicKey: string;
  bipPath: string;
}

/**
 * Names one account. UI actions send `id`: two accounts can share a public
 * key (a hot account and a Ledger on the same seed), so only the id tells
 * them apart. Flows that only know an address, such as a dApp's
 * `accountToSign`, send `publicKey` and get the first match.
 */
export type AccountRef = { id: string } | { publicKey: string };

export interface MakeAccountActiveMessage extends BaseMessage {
  type: SERVICE_TYPES.MAKE_ACCOUNT_ACTIVE;
  id?: string;
  publicKey?: string;
}

export interface UpdateAccountNameMessage extends BaseMessage {
  type: SERVICE_TYPES.UPDATE_ACCOUNT_NAME;
  accountName: string;
  id: string;
}

export interface AddCustomNetworkMessage extends BaseMessage {
  type: SERVICE_TYPES.ADD_CUSTOM_NETWORK;
  networkDetails: NetworkDetails;
}

export interface RemoveCustomNetworkMessage extends BaseMessage {
  type: SERVICE_TYPES.REMOVE_CUSTOM_NETWORK;
  networkName: string;
}

export interface EditCustomNetworkMessage extends BaseMessage {
  type: SERVICE_TYPES.EDIT_CUSTOM_NETWORK;
  networkDetails: NetworkDetails;
  networkIndex: number;
}

export interface ChangeNetworkMessage extends BaseMessage {
  type: SERVICE_TYPES.CHANGE_NETWORK;
  networkName: string;
}

export interface LoadAccountMessage extends BaseMessage {
  type: SERVICE_TYPES.LOAD_ACCOUNT;
}

export interface GetMnemonicPhraseMessage extends BaseMessage {
  type: SERVICE_TYPES.GET_MNEMONIC_PHRASE;
  password: string;
}

export interface ConfirmMnemonicPhraseMessage extends BaseMessage {
  type: SERVICE_TYPES.CONFIRM_MNEMONIC_PHRASE;
  mnemonicPhraseToConfirm: string;
}

export interface ConfirmMigratedMnemonicPhraseMessage extends BaseMessage {
  type: SERVICE_TYPES.CONFIRM_MIGRATED_MNEMONIC_PHRASE;
  mnemonicPhraseToConfirm: string;
}

export interface RecoverAccountMessage extends BaseMessage {
  type: SERVICE_TYPES.RECOVER_ACCOUNT;
  isOverwritingAccount: boolean;
  password: string;
  recoverMnemonic: string;
}

export interface RecoverAccountFromSecretKeyMessage extends BaseMessage {
  type: SERVICE_TYPES.RECOVER_ACCOUNT_FROM_SECRET_KEY;
  isOverwritingAccount: boolean;
  password: string;
  secretKey: string;
}

export interface ShowBackupPhraseMessage extends BaseMessage {
  type: SERVICE_TYPES.SHOW_BACKUP_PHRASE;
  password: string;
  /**
   * The phrase source to reveal. Without one, the wallet's default phrase
   * (Settings → Security still reveals that one).
   */
  sourceId?: string;
}

export interface RevealSecretKeyMessage extends BaseMessage {
  type: SERVICE_TYPES.REVEAL_SECRET_KEY;
  password: string;
  /** `Account.id` of the account whose secret key to reveal. */
  accountId: string;
}

export interface ConfirmPasswordMessage extends BaseMessage {
  type: SERVICE_TYPES.CONFIRM_PASSWORD;
  password: string;
}

export interface GrantAccessMessage extends BaseMessage {
  type: SERVICE_TYPES.GRANT_ACCESS;
  url: string;
  uuid: string;
}

export interface RejectAccessMessage extends BaseMessage {
  type: SERVICE_TYPES.REJECT_ACCESS;
  uuid: string;
}

export interface HandleSignedHWPayloadMessage extends BaseMessage {
  type: SERVICE_TYPES.HANDLE_SIGNED_HW_PAYLOAD;
  signedPayload: string | Buffer<ArrayBufferLike>;
  // The device-derived address that produced the signature. SEP-53 consumers
  // need it to verify the signature they get back.
  signerAddress?: string;
  uuid: string;
}

export interface AddTokenMessage extends BaseMessage {
  type: SERVICE_TYPES.ADD_TOKEN;
  uuid: string;
  // Set by the popup, which already knows whether this went through the SAC
  // trustline review or the plain SEP-41 path.
  isTrustlineBacked?: boolean;
}

export interface SignTransactionMessage extends BaseMessage {
  type: SERVICE_TYPES.SIGN_TRANSACTION;
  uuid: string;
}

export interface SignBlobMessage extends BaseMessage {
  apiVersion?: string;
  type: SERVICE_TYPES.SIGN_BLOB;
  uuid: string;
}

export interface SignAuthEntryMessage extends BaseMessage {
  type: SERVICE_TYPES.SIGN_AUTH_ENTRY;
  uuid: string;
}

export interface RejectTransactionMessage extends BaseMessage {
  type: SERVICE_TYPES.REJECT_TRANSACTION;
  uuid: string;
}

export interface SignFreighterTransactionMessage extends BaseMessage {
  type: SERVICE_TYPES.SIGN_FREIGHTER_TRANSACTION;
  network: string;
  transactionXDR: string;
}

export interface SignFreighterSorobanTransactionMessage extends BaseMessage {
  type: SERVICE_TYPES.SIGN_FREIGHTER_SOROBAN_TRANSACTION;
  network: string;
  transactionXDR: string;
}

export interface AddRecentAddressMessage extends BaseMessage {
  type: SERVICE_TYPES.ADD_RECENT_ADDRESS;
  address: string;
}

export interface LoadRecentAddressesMessage extends BaseMessage {
  type: SERVICE_TYPES.LOAD_RECENT_ADDRESSES;
}

export interface LoadLastAccountUsedMessage extends BaseMessage {
  type: SERVICE_TYPES.LOAD_LAST_USED_ACCOUNT;
}

export interface SignOutMessage extends BaseMessage {
  type: SERVICE_TYPES.SIGN_OUT;
}

export interface ResetWalletMessage extends BaseMessage {
  type: SERVICE_TYPES.RESET_WALLET;
}

export interface SaveAllowListMessage extends BaseMessage {
  type: SERVICE_TYPES.SAVE_ALLOWLIST;
  networkName: string;
  domain: string;
}

export interface SaveSettingsMessage extends BaseMessage {
  type: SERVICE_TYPES.SAVE_SETTINGS;
  isHideDustEnabled: boolean;
  isMemoValidationEnabled: boolean;
  isDataSharingAllowed: boolean;
  isOpenSidebarByDefault: boolean;
  autoLockTimeoutMinutes: AutoLockTimeoutMinutes;
}

export interface UserActivityMessage extends BaseMessage {
  type: SERVICE_TYPES.USER_ACTIVITY;
}

export interface SaveExperimentalFeaturesMessage extends BaseMessage {
  type: SERVICE_TYPES.SAVE_EXPERIMENTAL_FEATURES;
  isExperimentalModeEnabled: boolean;
  isHashSigningEnabled: boolean;
  isNonSSLEnabled: boolean;
}

export interface LoadSettingsMessage extends BaseMessage {
  type: SERVICE_TYPES.LOAD_SETTINGS;
}

export interface LoadBackendSettingsMessage extends BaseMessage {
  type: SERVICE_TYPES.LOAD_BACKEND_SETTINGS;
}

export interface SaveBlockaidDebugOverrideMessage extends BaseMessage {
  type: SERVICE_TYPES.SAVE_BLOCKAID_DEBUG_OVERRIDE;
  overriddenBlockaidResponse: string | null;
}

export interface GetCachedAssetIconListMessage extends BaseMessage {
  type: SERVICE_TYPES.GET_CACHED_ASSET_ICON_LIST;
}

export interface GetCachedAssetIconMessage extends BaseMessage {
  type: SERVICE_TYPES.GET_CACHED_ASSET_ICON;
  assetCanonical: string;
}

export interface CacheAssetIconMessage extends BaseMessage {
  type: SERVICE_TYPES.CACHE_ASSET_ICON;
  assetCanonical: string;
  iconUrl: string | null;
}

export interface GetCachedSwapTopTokensMessage extends BaseMessage {
  type: SERVICE_TYPES.GET_CACHED_SWAP_TOP_TOKENS;
  network: string;
}

export interface CacheSwapTopTokensMessage extends BaseMessage {
  type: SERVICE_TYPES.CACHE_SWAP_TOP_TOKENS;
  network: string;
  // Pass-through cache: the background stores these as-is and never reads
  // individual token fields.
  tokens: TrendingAsset[];
}

export interface GetCachedDomainMessage extends BaseMessage {
  type: SERVICE_TYPES.GET_CACHED_ASSET_DOMAIN;
  assetCanonical: string;
}

export interface CacheDomainMessage extends BaseMessage {
  type: SERVICE_TYPES.CACHE_ASSET_DOMAIN;
  assetCanonical: string;
  assetDomain: string;
}

export interface GetMemoRequiredAccountsMessage extends BaseMessage {
  type: SERVICE_TYPES.GET_MEMO_REQUIRED_ACCOUNTS;
}

export interface ResetExperimentalDataMessage extends BaseMessage {
  type: SERVICE_TYPES.RESET_EXP_DATA;
}

export interface AddTokenIdMessage extends BaseMessage {
  type: SERVICE_TYPES.ADD_TOKEN_ID;
  tokenId: string;
  network: string;
  publicKey: string;
}

export interface GetTokenIdsMessage extends BaseMessage {
  type: SERVICE_TYPES.GET_TOKEN_IDS;
  network: string;
}

export interface RemoveTokenIdMessage extends BaseMessage {
  type: SERVICE_TYPES.REMOVE_TOKEN_ID;
  contractId: string;
  network: string;
}

export interface GetMigratableAccountsMessage extends BaseMessage {
  type: SERVICE_TYPES.GET_MIGRATABLE_ACCOUNTS;
}

export interface GetMigratedMnemonicPhraseMessage extends BaseMessage {
  type: SERVICE_TYPES.GET_MIGRATED_MNEMONIC_PHRASE;
}

export interface MigrateAccountsMessage extends BaseMessage {
  type: SERVICE_TYPES.MIGRATE_ACCOUNTS;
  balancesToMigrate: BalanceToMigrate[];
  isMergeSelected: boolean;
  recommendedFee: string;
  password: string;
}

export interface AddAssetsListMessage extends BaseMessage {
  type: SERVICE_TYPES.ADD_ASSETS_LIST;
  network: string;
  assetsList: AssetsListItem;
}

export interface ModifyAssetsListMessage extends BaseMessage {
  type: SERVICE_TYPES.MODIFY_ASSETS_LIST;
  network: string;
  assetsList: AssetsListItem;
  isDeleteAssetsList: boolean;
}

export interface GetIsAccountMismatchMessage extends BaseMessage {
  type: SERVICE_TYPES.GET_IS_ACCOUNT_MISMATCH;
  activePublicKey: string;
}

export interface ChangeAssetVisibilityMessage extends BaseMessage {
  type: SERVICE_TYPES.CHANGE_ASSET_VISIBILITY;
  publicKey: string;
  network: string;
  assetVisibility: {
    issuer: IssuerKey;
    visibility: AssetVisibility;
  };
}

export interface GetHiddenAssetsMessage extends BaseMessage {
  type: SERVICE_TYPES.GET_HIDDEN_ASSETS;
  publicKey: string;
  network: string;
}

export interface GetEthenaLaunchBannerDismissedMessage extends BaseMessage {
  type: SERVICE_TYPES.GET_ETHENA_LAUNCH_BANNER_DISMISSED;
}

export interface DismissEthenaLaunchBannerMessage extends BaseMessage {
  type: SERVICE_TYPES.DISMISS_ETHENA_LAUNCH_BANNER;
}

export interface SaveThemePreferenceMessage extends BaseMessage {
  type: SERVICE_TYPES.SAVE_THEME_PREFERENCE;
  themePreference: ThemePreference;
}

export interface GetRecentProtocolsMessage extends BaseMessage {
  type: SERVICE_TYPES.GET_RECENT_PROTOCOLS;
}

export interface AddRecentProtocolMessage extends BaseMessage {
  type: SERVICE_TYPES.ADD_RECENT_PROTOCOL;
  websiteUrl: string;
}

export interface ClearRecentProtocolsMessage extends BaseMessage {
  type: SERVICE_TYPES.CLEAR_RECENT_PROTOCOLS;
}

export interface GetDiscoverWelcomeSeenMessage extends BaseMessage {
  type: SERVICE_TYPES.GET_DISCOVER_WELCOME_SEEN;
}

export interface DismissDiscoverWelcomeMessage extends BaseMessage {
  type: SERVICE_TYPES.DISMISS_DISCOVER_WELCOME;
}

export interface GetEarnIntroSeenMessage extends BaseMessage {
  type: SERVICE_TYPES.GET_EARN_INTRO_SEEN;
}

export interface DismissEarnIntroMessage extends BaseMessage {
  type: SERVICE_TYPES.DISMISS_EARN_INTRO;
}

export interface ClaimRebrandAnnouncementMessage extends BaseMessage {
  type: SERVICE_TYPES.CLAIM_REBRAND_ANNOUNCEMENT;
}

export interface ClaimEthenaLaunchPromoMessage extends BaseMessage {
  type: SERVICE_TYPES.CLAIM_ETHENA_LAUNCH_PROMO;
}

export interface GetBlockaidDebugOverrideMessage extends BaseMessage {
  type: SERVICE_TYPES.GET_BLOCKAID_DEBUG_OVERRIDE;
}
export interface AddCollectibleMessage extends BaseMessage {
  type: SERVICE_TYPES.ADD_COLLECTIBLE;
  network: string;
  publicKey: string;
  collectibleContractAddress: string;
  collectibleTokenId: string;
}

export interface GetCollectiblesMessage extends BaseMessage {
  type: SERVICE_TYPES.GET_COLLECTIBLES;
  publicKey: string;
  network: string;
}

export interface ChangeCollectibleVisibilityMessage extends BaseMessage {
  type: SERVICE_TYPES.CHANGE_COLLECTIBLE_VISIBILITY;
  publicKey: string;
  network: string;
  collectibleVisibility: {
    collectible: CollectibleKey;
    visibility: AssetVisibility;
  };
}

export interface GetHiddenCollectiblesMessage extends BaseMessage {
  type: SERVICE_TYPES.GET_HIDDEN_COLLECTIBLES;
  publicKey: string;
  network: string;
}

export interface MarkQueueActiveMessage extends BaseMessage {
  type: SERVICE_TYPES.MARK_QUEUE_ACTIVE;
  uuid: string;
  isActive: boolean;
}

export interface OpenSidebarMessage extends BaseMessage {
  type: SERVICE_TYPES.OPEN_SIDEBAR;
  windowId: number;
}

export interface RejectSigningRequestMessage extends BaseMessage {
  type: SERVICE_TYPES.REJECT_SIGNING_REQUEST;
  uuid: string;
}

export interface FetchBackendV2Message {
  activePublicKey: string | null;
  type: SERVICE_TYPES.FETCH_BACKEND_V2;
  method: string;
  path: string;
  body?: string;
  /** Aborts the request after this many milliseconds; none when omitted. */
  timeoutMs?: number;
}

export interface GetAnalyticsUserIdMessage extends BaseMessage {
  type: SERVICE_TYPES.GET_ANALYTICS_USER_ID;
}

export type ServiceMessageRequest =
  | FundAccountMessage
  | CreateAccountMessage
  | AddAccountMessage
  | GenerateRecoveryPhraseMessage
  | AddRecoveryPhraseSourceMessage
  | ClearPendingRecoveryPhraseMessage
  | DiscoverPhraseAccountsMessage
  | ImportRecoveryPhraseMessage
  | ImportAccountMessage
  | ImportHardWareWalletMessage
  | MakeAccountActiveMessage
  | UpdateAccountNameMessage
  | AddCustomNetworkMessage
  | RemoveCustomNetworkMessage
  | EditCustomNetworkMessage
  | ChangeNetworkMessage
  | LoadAccountMessage
  | GetMnemonicPhraseMessage
  | ConfirmMnemonicPhraseMessage
  | ConfirmMigratedMnemonicPhraseMessage
  | RecoverAccountMessage
  | RecoverAccountFromSecretKeyMessage
  | ShowBackupPhraseMessage
  | RevealSecretKeyMessage
  | ConfirmPasswordMessage
  | GrantAccessMessage
  | RejectAccessMessage
  | HandleSignedHWPayloadMessage
  | AddTokenMessage
  | SignTransactionMessage
  | SignBlobMessage
  | SignAuthEntryMessage
  | RejectTransactionMessage
  | SignFreighterTransactionMessage
  | SignFreighterSorobanTransactionMessage
  | AddRecentAddressMessage
  | LoadRecentAddressesMessage
  | LoadLastAccountUsedMessage
  | SignOutMessage
  | ResetWalletMessage
  | SaveAllowListMessage
  | SaveSettingsMessage
  | SaveExperimentalFeaturesMessage
  | SaveBlockaidDebugOverrideMessage
  | LoadSettingsMessage
  | LoadBackendSettingsMessage
  | GetCachedAssetIconListMessage
  | GetCachedAssetIconMessage
  | CacheAssetIconMessage
  | GetCachedSwapTopTokensMessage
  | CacheSwapTopTokensMessage
  | GetCachedDomainMessage
  | CacheDomainMessage
  | GetMemoRequiredAccountsMessage
  | ResetExperimentalDataMessage
  | AddTokenIdMessage
  | GetTokenIdsMessage
  | RemoveTokenIdMessage
  | GetMigratableAccountsMessage
  | GetMigratedMnemonicPhraseMessage
  | MigrateAccountsMessage
  | AddAssetsListMessage
  | ModifyAssetsListMessage
  | GetIsAccountMismatchMessage
  | ChangeAssetVisibilityMessage
  | GetHiddenAssetsMessage
  | GetEthenaLaunchBannerDismissedMessage
  | DismissEthenaLaunchBannerMessage
  | SaveThemePreferenceMessage
  | GetRecentProtocolsMessage
  | AddRecentProtocolMessage
  | ClearRecentProtocolsMessage
  | GetDiscoverWelcomeSeenMessage
  | DismissDiscoverWelcomeMessage
  | GetEarnIntroSeenMessage
  | DismissEarnIntroMessage
  | ClaimRebrandAnnouncementMessage
  | ClaimEthenaLaunchPromoMessage
  | GetBlockaidDebugOverrideMessage
  | AddCollectibleMessage
  | GetCollectiblesMessage
  | ChangeCollectibleVisibilityMessage
  | GetHiddenCollectiblesMessage
  | MarkQueueActiveMessage
  | OpenSidebarMessage
  | RejectSigningRequestMessage
  | UserActivityMessage
  | FetchBackendV2Message
  | GetAnalyticsUserIdMessage;
