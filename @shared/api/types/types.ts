import BigNumber from "bignumber.js";
import { AssetType as SdkAssetType, Horizon } from "stellar-sdk";
import Blockaid from "@blockaid/client";

import {
  SERVICE_TYPES,
  EXTERNAL_SERVICE_TYPES,
} from "../../constants/services";
import { APPLICATION_STATE } from "../../constants/applicationState";
import { WalletType } from "../../constants/hardwareWallet";
import { NetworkDetails } from "../../constants/stellar";
import {
  AssetsLists,
  AssetsListItem,
} from "../../constants/soroban/asset-list";
import { AutoLockTimeoutMinutes } from "../../constants/autoLock";
import { ThemePreference } from "../../constants/theme";

export enum ActionStatus {
  IDLE = "IDLE",
  PENDING = "PENDING",
  SUCCESS = "SUCCESS",
  ERROR = "ERROR",
}

export interface UserInfo {
  publicKey: string;
}

export type MigratableAccount = Account;

export type IssuerKey = string; // {assetCode}:{issuer/contract ID} issuer pub key for classic, contract ID for tokens
export type CollectibleKey = string; // {collectionAddress}:{tokenId}
export type AssetVisibility = "visible" | "hidden";

// stellar.expert top-tokens ("trending") entry for the swap Popular list. Lives
// in @shared because both the popup and the background — which persists it to
// chrome.storage.local — reference the shape.
export interface TrendingAsset {
  code: string;
  issuer: string;
  contract?: string;
  domain: string | null;
  icon?: string;
  volume7d: number;
  /** Soroban contract tokens only. */
  decimals?: number;
}

export interface AllowList {
  [networkName: string]: {
    [publicKey: string]: string[];
  };
}
export interface Response {
  error: string;
  apiError: FreighterApiError;
  messagedId: number;
  applicationState: APPLICATION_STATE;
  publicKey: string;
  privateKey: string;
  hasPrivateKey: boolean;
  mnemonicPhrase: string;
  isCorrectPhrase: boolean;
  confirmedPassword: boolean;
  password: string;
  mnemonicPhraseToConfirm: string;
  recoverMnemonic: string;
  transaction: {
    sign: (sourceKeys: {}) => void;
  };
  transactionXDR: string;
  signerAddress: string;
  signedTransaction: string;
  signedPayload: string | Buffer;
  signedBlob: string | null;
  signedAuthEntry: string | null;
  source: string;
  type: SERVICE_TYPES;
  url: string;
  isDataSharingAllowed: boolean;
  isTestnet: boolean;
  isMemoValidationEnabled: boolean;
  isSafetyValidationEnabled: boolean;
  isValidatingSafeAssetsEnabled: boolean;
  isExperimentalModeEnabled: boolean;
  isHashSigningEnabled: boolean;
  isSorobanPublicEnabled: boolean;
  isRpcHealthy: boolean;
  userNotification: UserNotification;
  assetsLists: AssetsLists;
  assetsList: AssetsListItem;
  isDeleteAssetsList: boolean;
  settingsState: SettingsState;
  experimentalFeaturesState: SettingsState;
  networkDetails: NetworkDetails;
  sorobanRpcUrl: string;
  networksList: NetworkDetails[];
  allAccounts: Account[];
  migratedAccounts: MigratedAccount[];
  accountName: string;
  assetCode: string;
  assetCanonical: string;
  icons: {};
  iconUrl: string;
  network: string;
  networkIndex: number;
  networkName: string;
  recentAddresses: string[];
  lastUsedAccount: string;
  hardwareWalletType: WalletType;
  bipPath: string;
  memoRequiredAccounts: MemoRequiredAccount[];
  assetDomain: string;
  contractId: string;
  tokenId: string;
  tokenIdList: string[];
  isConnected: boolean;
  isAllowed: boolean;
  userInfo: UserInfo;
  domain: string;
  allowList: AllowList;
  migratableAccounts: MigratableAccount[];
  balancesToMigrate: BalanceToMigrate[];
  isMergeSelected: boolean;
  recommendedFee: string;
  isNonSSLEnabled: boolean;
  isHideDustEnabled: boolean;
  isOpenSidebarByDefault: boolean;
  activePublicKey: string;
  isAccountMismatch: boolean;
  assetVisibility: {
    issuer: IssuerKey;
    visibility: AssetVisibility;
  };
  hiddenAssets: Record<IssuerKey, AssetVisibility>;
  collectibleVisibility: {
    collectible: CollectibleKey;
    visibility: AssetVisibility;
  };
  hiddenCollectibles: Record<CollectibleKey, AssetVisibility>;
  isOverwritingAccount: boolean;
  isDismissed: boolean;
  themePreference: ThemePreference;
  collectiblesList: CollectibleContract[];
  overriddenBlockaidResponse: string | null;
  recentProtocols: RecentProtocolEntry[];
  hasSeenDiscoverWelcome: boolean;
  hasSeenEarnIntro: boolean;
  shouldShowRebrandAnnouncement: boolean;
  shouldShowEthenaLaunchPromo: boolean;
  cachedSwapTopTokens: { tokens: TrendingAsset[]; updatedAt: number } | null;
}

export interface MemoRequiredAccount {
  address: string;
  name: string;
  domain: string | null;
  tags: string[];
}

export interface ExternalRequestBase {
  accountToSign?: string;
  address?: string;
  networkPassphrase?: string;
  type: EXTERNAL_SERVICE_TYPES;
}

export interface ExternalRequestToken extends ExternalRequestBase {
  contractId: string;
}

export interface ExternalRequestTx extends ExternalRequestBase {
  transactionXdr: string;
  network?: string;
}

export interface ExternalRequestBlob extends ExternalRequestBase {
  apiVersion: string;
  blob: string;
}

export interface ExternalRequestAuthEntry extends ExternalRequestBase {
  apiVersion: string;
  entryXdr: string;
}

export type ExternalRequest =
  | ExternalRequestToken
  | ExternalRequestTx
  | ExternalRequestBlob
  | ExternalRequestAuthEntry;

export interface Account {
  /**
   * The keystore id exactly as it appears in `keyIdList`: a raw KeyManager id
   * for a hot account, `hw:<G...>` for a hardware account. Stable and unique;
   * every lookup resolves by it, never by list position.
   */
  id: string;
  /**
   * The `SecretSource` this account is rooted in: the phrase it was derived
   * from, or its own secret key for a standalone import. Hardware accounts
   * carry none.
   */
  sourceId?: string;
  publicKey: string;
  name: string;
  imported: boolean;
  hardwareWalletType?: WalletType;
}

export enum AccountType {
  HW = "HW",
  IMPORTED = "IMPORTED",
  FREIGHTER = "FREIGHTER",
}

/**
 * Where an account comes from, persisted in plain local storage per keystore
 * id (see `background/helpers/account-provenance.ts`). `sourceId` is the
 * phrase's source id for a derived account and the key's own source id for a
 * secret-key import; a hardware account has none.
 */
export interface AccountProvenance {
  type: AccountType;
  sourceId?: string;
}

export type AccountProvenanceMap = Record<string, AccountProvenance>;

/**
 * A secret the wallet holds that roots accounts: one seed phrase, or one
 * standalone imported secret key. Hardware accounts have no secret and are
 * never a source. See wallet-eng-monorepo
 * design-docs/unified-user-model/v2.md "Enumerating a wallet's
 * identities".
 */
export enum SecretSourceType {
  PHRASE = "phrase",
  SECRET_KEY = "secret_key",
}

export interface SecretSource {
  /**
   * The source's v2 identity: `deriveAuthKeypair(mnemonic).userId` for a
   * phrase, `deriveSourceIdentity(seed32).sourceId` for a secret key.
   */
  id: string;
  type: SecretSourceType;
  /** Sequential within its type: "Seed Phrase 1", "Secret Key 1", ... */
  label: string;
  /** Epoch milliseconds. */
  createdAt: number;
}

export type SecretSourceMap = Record<string, SecretSource>;

export interface Preferences {
  isDataSharingAllowed: boolean;
  isMemoValidationEnabled: boolean;
  networksList: NetworkDetails[];
  isHideDustEnabled: boolean;
  isOpenSidebarByDefault: boolean;
  autoLockTimeoutMinutes: AutoLockTimeoutMinutes;
  error: string;
}

export interface ExperimentalFeatures {
  isExperimentalModeEnabled: boolean;
  isHashSigningEnabled: boolean;
  isNonSSLEnabled: boolean;
  networkDetails: NetworkDetails;
  networksList: NetworkDetails[];
  experimentalFeaturesState: SettingsState;
}

export enum SettingsState {
  IDLE = "IDLE",
  LOADING = "LOADING",
  ERROR = "ERROR",
  SUCCESS = "SUCCESS",
}

export interface UserNotification {
  enabled: boolean;
  message: string;
}

export interface IndexerSettings {
  settingsState: SettingsState;
  isSorobanPublicEnabled: boolean;
  isRpcHealthy: boolean;
  userNotification: UserNotification;
}

export type SaveSettingsResponse = {
  allowList: AllowList;
  isDataSharingAllowed: boolean;
  isMemoValidationEnabled: boolean;
  networkDetails: NetworkDetails;
  networksList: NetworkDetails[];
  isRpcHealthy: boolean;
  isSorobanPublicEnabled: boolean;
  isNonSSLEnabled: boolean;
  isHideDustEnabled: boolean;
  isOpenSidebarByDefault: boolean;
  autoLockTimeoutMinutes: AutoLockTimeoutMinutes;
};

export type Settings = {
  allowList: AllowList;
  networkDetails: NetworkDetails;
  networksList: NetworkDetails[];
  error: string;
} & Preferences;

export interface AssetIcons {
  [code: string]: string | null;
}

export interface AssetDomains {
  [code: string]: string;
}

export interface SoroswapToken {
  code: string;
  contract: string;
  decimals: number;
  icon: string;
  name: string;
}

export interface NativeToken {
  type: SdkAssetType;
  code: string;
}

export interface Issuer {
  key: string;
  name?: string;
  url?: string;
  hostName?: string;
}

export interface AssetToken {
  type: SdkAssetType;
  code: string;
  issuer: Issuer;
  anchorAsset?: string;
  numAccounts?: BigNumber;
  amount?: BigNumber;
  bidCount?: BigNumber;
  askCount?: BigNumber;
  spread?: BigNumber;
}

export type Token = NativeToken | AssetToken;

export interface Balance {
  token: Token;

  // for non-native tokens, this should be total - sellingLiabilities
  // for native, it should also subtract the minimumBalance
  available: BigNumber;
  total: BigNumber;
  buyingLiabilities: string;
  sellingLiabilities: string;
  liquidityPoolId?: string;
  reserves?: Horizon.HorizonApi.Reserve[];
  contractId?: string;
  blockaidData: BlockAidScanAssetResult;
}

export type BlockAidScanAssetResult = Blockaid.TokenScanResponse;

export type BlockAidScanSiteResult = Blockaid.SiteScanResponse;
export type BlockAidScanTxResult = Blockaid.StellarTransactionScanResponse & {
  request_id: string;
};
export type BlockAidBulkScanAssetResult = Blockaid.TokenBulkScanResponse;
export type BlockaidAssetDiff =
  | Blockaid.StellarTransactionScanResponse.StellarSimulationResult.StellarLegacyAssetDiff
  | Blockaid.StellarTransactionScanResponse.StellarSimulationResult.StellarNativeAssetDiff
  | Blockaid.StellarTransactionScanResponse.StellarSimulationResult.StellarContractAssetDiff;

export interface AssetBalance extends Balance {
  limit: BigNumber;
  token: AssetToken;
  sponsor?: string;
}

export interface NativeBalance extends Balance {
  token: NativeToken;
  minimumBalance: BigNumber;
}

export interface TokenBalance extends AssetBalance {
  name: string;
  symbol: string;
  decimals: number;
  total: BigNumber;
}

export interface SorobanBalance {
  contractId: string;
  total: BigNumber;
  name: string;
  symbol: string;
  decimals: number;
  token?: { code: string; issuer: { key: string } };
}

export type TokenBalances = SorobanBalance[];

export interface AssetBalanceChange {
  asset_type: string;
  asset_code?: string;
  asset_issuer?: string;
  type: string;
  from: string;
  to: string;
  amount: string;
  // Mux id of the destination when it was muxed; `to` holds the base address.
  destination_muxed_id?: string;
}

export type HorizonOperation = Horizon.ServerApi.OperationRecord & {
  asset_balance_changes?: AssetBalanceChange[];
  account: string;
  amount?: string;
  starting_balance?: string;
  asset_code?: string;
  asset_issuer?: string;
  asset_type?: string;
  transaction_attr: Horizon.ServerApi.TransactionRecord & {
    contractId?: string;
    fnName: string;
    args: {
      [key: string]: any;
    };
  };
  to_muxed?: string;
  to?: string;
  from?: string;
};

export interface AccountHistoryInterface {
  operations: Array<HorizonOperation> | [];
}

export interface ErrorMessage {
  errorMessage: string;
  response?: Horizon.HorizonApi.ErrorResponseData.TransactionFailed;
}

export interface BalanceToMigrate {
  publicKey: string;
  name: string;
  minBalance: string;
  xlmBalance: string;
  trustlineBalances: Horizon.HorizonApi.BalanceLine[];
  /** The account's keystore id (`Account.id`). */
  id: string;
}

export type MigratedAccount = BalanceToMigrate & {
  newPublicKey: string;
  isMigrated: boolean;
};

declare global {
  interface Window {
    freighter: boolean;
    freighterApi: { [key: string]: any };
  }
}

export interface FreighterApiError {
  code: number;
  message: string;
  ext?: string[];
}

export interface ApiTokenPrice {
  currentPrice: string;
  percentagePriceChange24h?: string;
}

export interface ApiTokenPrices {
  [key: string]: ApiTokenPrice | null;
}

/** Closed set; values go on the wire and into analytics props verbatim. */
export enum TokenPriceHistoryRange {
  OneHour = "1H",
  OneDay = "1D",
  OneWeek = "1W",
  OneMonth = "1M",
  OneYear = "1Y",
  All = "ALL",
}

export interface ApiTokenPriceHistoryPoint {
  /** Bucket start, unix seconds. Plot at t + resolutionSeconds (bucket end). */
  t: number;
  /** Bucket close price — a string; BigNumber-parse it, never Number(). */
  p: string;
}

export interface ApiTokenPriceHistoryChange {
  /** String number. Display it; never recompute or derive from percent. */
  absolute: string;
  /** String number. Display it; never recompute. */
  percent: string;
}

/**
 * No data is a 200 with `points: []` and `change: null`. `change` may also be
 * null with points present (server coverage guard).
 */
export interface ApiTokenPriceHistory {
  /** Echoes the client's original token key. */
  token: string;
  /** The wire spelling of the closed range enum, echoed from the request. */
  range: `${TokenPriceHistoryRange}`;
  /** Derived by the server from the data, never echoed from the request. */
  resolutionSeconds: number;
  currency: string;
  /** Volume verdict: null means unavailable (upstream degraded), not false. */
  lowVolume: boolean | null;
  change: ApiTokenPriceHistoryChange | null;
  points: ApiTokenPriceHistoryPoint[];
}

/** Fields may be absent per-asset. */
export interface ApiTokenStats {
  /** Echoes the client's original token key. */
  token: string;
  supplyOnStellar?: string;
  holders?: number;
}

export interface ProtocolEntry {
  /**
   * Rendered via LinkifiedText (popup/basics/LinkifiedText): supports
   * markdown-style `[text](https://...)` links and bare `https://` URLs,
   * which render as clickable links. No other markdown/HTML is parsed.
   */
  description: string;
  iconUrl: string;
  name: string;
  websiteUrl: string;
  tags: string[];
  isBlacklisted: boolean;
  backgroundUrl?: string;
  isTrending: boolean;
}

export interface RecentProtocolEntry {
  websiteUrl: string;
  lastAccessed: number;
}

export type DiscoverData = ProtocolEntry[];

export interface LedgerKeyAccount {
  account_id: string;
  balance: string;
  seq_num: number;
  num_sub_entries: number;
  inflation_dest: string;
  flags: number;
  home_domain: string;
  thresholds: string;
  signers: { key: string; weight: number }[];
  sequence_number: number;
}

export interface LedgerKeyAccounts {
  ledger_key_accounts: {
    [key: string]: LedgerKeyAccount;
  };
}

export interface AccountCollectionTrait {
  name: string;
  value: string;
}

export interface AccountCollectionItem {
  collectionAddress: string;
  collectionName: string;
  tokenId: string;
  name: string;
  image: string;
  description: string;
  externalUrl: string;
  traits: AccountCollectionTrait[];
}

export interface CollectibleResponse {
  owner: string;
  token_id: string;
  token_uri: string;
  metadata: CollectibleMetadata | null;
}

/**
 * Represents a single collectible tracked by the wallet.
 *
 * @property {boolean} [isUserStored] - Indicates how this collectible entered the
 * wallet. Set to `true` when the collectible was explicitly added or pinned by
 * the user (for example, via an "Add collectible" action). Leave undefined or
 * `false` when the collectible is only present because it was discovered or
 * cached from transaction history or external scans.
 */
export interface Collectible {
  isUserStored?: boolean;
  collectionAddress: string;
  collectionName: string;
  owner: string;
  tokenId: string;
  tokenUri: string;
  metadata: CollectibleMetadata | null;
}

/**
 * Represents the JSON NFT metadata of a collectible
 * @see https://github.com/stellar/stellar-protocol/blob/master/ecosystem/sep-0050.md#notes-on-name-symbol-and-token_uri
 *
 * @property {string} name - The name of the collectible
 * @property {string} description - The description of the collectible
 * @property {string} image - The image of the collectible
 * @property {string} external_url - The external URL of the collectible
 * @property {Object[]} attributes - The attributes of the collectible
 */
export type CollectibleMetadataResponse = {
  name?: string;
  description?: string;
  image?: string;
  external_url?: string;
  attributes?: {
    trait_type?: string;
    value?: string | number;
  }[];
};

export type CollectibleMetadata = {
  name?: string;
  description?: string;
  image?: string;
  externalUrl?: string;
  attributes?: {
    traitType?: string;
    value?: string | number;
  }[];
};

export interface CollectionResponse {
  collection?: {
    address: string;
    name: string;
    symbol: string;
    collectibles: CollectibleResponse[];
  };
  error?: {
    collection_address: string;
    error_message: string;
  };
}

export interface Collection {
  collection?: {
    address: string;
    name: string;
    symbol: string;
    collectibles: Collectible[];
  };
  error?: {
    collectionAddress: string;
    errorMessage: string;
  };
}

export interface CollectiblesResponse {
  collections: CollectionResponse[];
}

export interface Collectibles {
  collections: Collection[];
}

export interface CollectibleContract {
  id: string;
  tokenIds: string[];
}
