import { captureException } from "@sentry/browser";
import {
  Address,
  rpc as SorobanRpc,
  Networks,
  Horizon,
  FeeBumpTransaction,
  StrKey,
  Transaction,
  TransactionBuilder,
  xdr,
  XdrLargeInt,
} from "stellar-sdk";
import BigNumber from "bignumber.js";
import { INDEXER_URL } from "@shared/constants/mercury";
import {
  AutoLockTimeoutMinutes,
  DEFAULT_AUTO_LOCK_TIMEOUT_MINUTES,
} from "@shared/constants/autoLock";
import { ThemePreference } from "@shared/constants/theme";
import {
  AssetListResponse,
  AssetsListItem,
  AssetsLists,
} from "@shared/constants/soroban/asset-list";
import {
  getBalance,
  getDecimals,
  getName,
  getSymbol,
  transfer,
} from "@shared/helpers/soroban/token";
import {
  getCanonicalFromAsset,
  getSdk,
  isCustomNetwork,
  makeDisplayableBalances,
  splitCanonical,
  xlmToStroop,
} from "@shared/helpers/stellar";
import {
  buildSorobanServer,
  getNewTxBuilder,
} from "@shared/helpers/soroban/server";
import {
  getContractSpec as getContractSpecHelper,
  getIsTokenSpec as getIsTokenSpecHelper,
  isContractId,
} from "./helpers/soroban";
import {
  Account,
  SecretSource,
  AllowList,
  BalanceToMigrate,
  MigratableAccount,
  MigratedAccount,
  Settings,
  IndexerSettings,
  SettingsState,
  ExperimentalFeatures,
  IssuerKey,
  AssetVisibility,
  ApiTokenPrices,
  ApiTokenPriceHistory,
  ApiTokenStats,
  TokenPriceHistoryRange,
  HorizonOperation,
  UserNotification,
  CollectibleContract,
  DiscoverData,
  RecentProtocolEntry,
  SaveSettingsResponse,
  TrendingAsset,
} from "./types";
import {
  AccountBalancesInterface,
  BalanceMap,
  Balances,
  V2AccountBalances,
} from "./types/backend-api";
import {
  MAINNET_NETWORK_DETAILS,
  DEFAULT_NETWORKS,
  NetworkDetails,
  NETWORKS,
  PASSPHRASE_TO_PRICE_NETWORK,
} from "../constants/stellar";
import { SERVICE_TYPES } from "../constants/services";
import { AccountRef } from "./types/message-request";
import { isDev } from "../helpers/dev";
import { SorobanRpcNotSupportedError } from "../constants/errors";
import { APPLICATION_STATE } from "../constants/applicationState";
import { WalletType } from "../constants/hardwareWallet";
import { sendMessageToBackground } from "./helpers/extensionMessaging";
import { fetchBackendV2 } from "./helpers/fetchBackendV2";
import { getIconUrlFromIssuer } from "./helpers/getIconUrlFromIssuer";
import { getLedgerKeyAccounts } from "./helpers/getLedgerKeyAccounts";
import { redactErrorBody } from "./helpers/redactErrorBody";
import { stellarSdkServer, submitTx } from "./helpers/stellarSdkServer";
import { findTokenListIcon } from "./helpers/getIconFromTokenList";
import { mapAccountBalancesV2 } from "./helpers/mapAccountBalancesV2";
import { addBlockaidScanResults } from "./helpers/addBlockaidScanResults";
import { injectLocalTokenBalances } from "./helpers/injectLocalTokenBalances";

const TRANSACTIONS_LIMIT = 100;

export const SendTxStatus: {
  [index: string]: SorobanRpc.Api.SendTransactionStatus;
} = {
  Pending: "PENDING",
  Duplicate: "DUPLICATE",
  Retry: "TRY_AGAIN_LATER",
  Error: "ERROR",
};

export const GetTxStatus: {
  [index: string]: SorobanRpc.Api.GetTransactionStatus;
} = {
  Success: SorobanRpc.Api.GetTransactionStatus.SUCCESS,
  NotFound: SorobanRpc.Api.GetTransactionStatus.NOT_FOUND,
  Failed: SorobanRpc.Api.GetTransactionStatus.FAILED,
};

export const DEFAULT_ALLOW_LIST: AllowList = {
  [NETWORKS.PUBLIC]: {},
  [NETWORKS.TESTNET]: {},
  [NETWORKS.FUTURENET]: {},
};

export const createAccount = async ({
  password,
  isOverwritingAccount = false,
}: {
  password: string;
  isOverwritingAccount: boolean;
}): Promise<{
  publicKey: string;
  activeAccountId: string;
  allAccounts: Array<Account>;
  hasPrivateKey: boolean;
}> => {
  let publicKey = "";
  let activeAccountId = "";
  let allAccounts = [] as Array<Account>;
  let hasPrivateKey = false;
  let error = "";

  try {
    ({ allAccounts, publicKey, activeAccountId, hasPrivateKey, error } =
      await sendMessageToBackground({
        activePublicKey: null,
        password,
        isOverwritingAccount,
        type: SERVICE_TYPES.CREATE_ACCOUNT,
      }));
  } catch (e) {
    console.error(e);
  }

  if (error) {
    throw new Error(error);
  }

  return { allAccounts, publicKey, activeAccountId, hasPrivateKey };
};

export const fundAccount = async ({
  activePublicKey,
  publicKey,
}: {
  activePublicKey: string;
  publicKey: string;
}): Promise<void> => {
  try {
    await sendMessageToBackground({
      activePublicKey,
      publicKey,
      type: SERVICE_TYPES.FUND_ACCOUNT,
    });
  } catch (e) {
    console.error(e);
  }
};

export const addAccount = async ({
  activePublicKey,
  password,
  sourceId,
  accountName,
}: {
  activePublicKey: string;
  password: string;
  /** The phrase source to derive from; see `AddAccountMessage`. */
  sourceId?: string;
  /** The new account's name; see `AddAccountMessage`. */
  accountName?: string;
}): Promise<{
  publicKey: string;
  activeAccountId: string;
  allAccounts: Array<Account>;
  hasPrivateKey: boolean;
  secretSources: SecretSource[];
}> => {
  let error = "";
  let publicKey = "";
  let activeAccountId = "";
  let allAccounts = [] as Array<Account>;
  let hasPrivateKey = false;
  let secretSources = [] as SecretSource[];

  try {
    ({
      allAccounts,
      error,
      publicKey,
      activeAccountId,
      hasPrivateKey,
      secretSources,
    } = await sendMessageToBackground({
      activePublicKey,
      password,
      sourceId,
      accountName,
      type: SERVICE_TYPES.ADD_ACCOUNT,
    }));
  } catch (e) {
    console.error(e);
    throw e;
  }

  if (error) {
    throw new Error(error);
  }

  return {
    allAccounts,
    publicKey,
    activeAccountId,
    hasPrivateKey,
    secretSources: secretSources || [],
  };
};

/** Generates the phrase for a new source; see `GenerateRecoveryPhraseMessage`. */
export const generateRecoveryPhrase = async (): Promise<{
  mnemonicPhrase: string;
  pendingPhraseId: string;
}> => {
  let response = { mnemonicPhrase: "", pendingPhraseId: "" };

  try {
    response = await sendMessageToBackground({
      activePublicKey: null,
      type: SERVICE_TYPES.GENERATE_RECOVERY_PHRASE,
    });
  } catch (e) {
    console.error(e);
  }

  if (!response?.mnemonicPhrase || !response?.pendingPhraseId) {
    throw new Error("Unable to generate a recovery phrase");
  }

  return response;
};

/**
 * Drops a generated phrase the user backed out of; see
 * `ClearPendingRecoveryPhraseMessage`. Best effort: it runs from cleanup, so it
 * never throws.
 */
export const clearPendingRecoveryPhrase = async (
  pendingPhraseId: string,
): Promise<void> => {
  try {
    await sendMessageToBackground({
      activePublicKey: null,
      pendingPhraseId,
      type: SERVICE_TYPES.CLEAR_PENDING_RECOVERY_PHRASE,
    });
  } catch (e) {
    console.error(e);
  }
};

/** Stores the generated phrase; see `AddRecoveryPhraseSourceMessage`. */
export const addRecoveryPhraseSource = async ({
  activePublicKey,
  password,
  accountName,
  pendingPhraseId,
}: {
  activePublicKey: string;
  password: string;
  accountName?: string;
  pendingPhraseId: string;
}): Promise<{
  publicKey: string;
  activeAccountId: string;
  allAccounts: Array<Account>;
  hasPrivateKey: boolean;
  secretSources: SecretSource[];
}> => {
  let response = {
    error: "",
    publicKey: "",
    activeAccountId: "",
    allAccounts: [] as Array<Account>,
    hasPrivateKey: false,
    secretSources: [] as SecretSource[],
  };

  try {
    response = await sendMessageToBackground({
      activePublicKey,
      password,
      accountName,
      pendingPhraseId,
      type: SERVICE_TYPES.ADD_RECOVERY_PHRASE_SOURCE,
    });
  } catch (e) {
    console.error(e);
    throw e;
  }

  const { error, ...result } = response;
  if (error) {
    throw new Error(error);
  }

  return result;
};

/** Finds a phrase's funded indices ahead of `importRecoveryPhrase`. */
export const discoverPhraseAccounts = async ({
  mnemonicPhrase,
}: {
  mnemonicPhrase: string;
}): Promise<number[]> => {
  let response = { error: "", fundedIndices: [] as number[] };

  try {
    response = await sendMessageToBackground({
      activePublicKey: null,
      mnemonicPhrase,
      type: SERVICE_TYPES.DISCOVER_PHRASE_ACCOUNTS,
    });
  } catch (e) {
    console.error(e);
    throw e;
  }

  if (response.error) {
    throw new Error(response.error);
  }

  return response.fundedIndices;
};

/** Imports a further recovery phrase; see `ImportRecoveryPhraseMessage`. */
export const importRecoveryPhrase = async ({
  activePublicKey,
  password,
  mnemonicPhrase,
  fundedIndices,
}: {
  activePublicKey: string;
  password: string;
  mnemonicPhrase: string;
  fundedIndices: number[];
}): Promise<{
  publicKey: string;
  activeAccountId: string;
  allAccounts: Array<Account>;
  hasPrivateKey: boolean;
  secretSources: SecretSource[];
}> => {
  let response = {
    error: "",
    publicKey: "",
    activeAccountId: "",
    allAccounts: [] as Array<Account>,
    hasPrivateKey: false,
    secretSources: [] as SecretSource[],
  };

  try {
    response = await sendMessageToBackground({
      activePublicKey,
      password,
      mnemonicPhrase,
      fundedIndices,
      type: SERVICE_TYPES.IMPORT_RECOVERY_PHRASE,
    });
  } catch (e) {
    console.error(e);
    throw e;
  }

  const { error, ...result } = response;
  if (error) {
    throw new Error(error);
  }

  return result;
};

export const importAccount = async ({
  password,
  privateKey,
  activePublicKey,
}: {
  password: string;
  privateKey: string;
  activePublicKey: string;
}): Promise<{
  publicKey: string;
  activeAccountId: string;
  allAccounts: Array<Account>;
  hasPrivateKey: boolean;
}> => {
  let error = "";
  let publicKey = "";
  let activeAccountId = "";
  let allAccounts = [] as Array<Account>;
  let hasPrivateKey = false;

  try {
    ({ allAccounts, publicKey, activeAccountId, error, hasPrivateKey } =
      await sendMessageToBackground({
        activePublicKey,
        password,
        privateKey,
        type: SERVICE_TYPES.IMPORT_ACCOUNT,
      }));
  } catch (e) {
    console.error(e);
  }

  // @TODO: should this be universal? See asana ticket.
  if (error) {
    throw new Error(error);
  }

  return { allAccounts, publicKey, activeAccountId, hasPrivateKey };
};

export const importHardwareWallet = async ({
  activePublicKey,
  publicKey,
  hardwareWalletType,
  bipPath,
}: {
  activePublicKey: string;
  publicKey: string;
  hardwareWalletType: WalletType;
  bipPath: string;
}) => {
  let _publicKey = "";
  let activeAccountId = "";
  let allAccounts = [] as Array<Account>;
  let hasPrivateKey = false;
  let _bipPath = "";
  let error = "";
  try {
    ({
      publicKey: _publicKey,
      activeAccountId,
      allAccounts,
      hasPrivateKey,
      bipPath: _bipPath,
      error,
    } = await sendMessageToBackground({
      activePublicKey,
      publicKey,
      hardwareWalletType,
      bipPath,
      type: SERVICE_TYPES.IMPORT_HARDWARE_WALLET,
    }));
  } catch (e) {
    console.log({ e });
  }

  if (error) {
    throw new Error(error);
  }

  return {
    allAccounts,
    publicKey: _publicKey,
    activeAccountId,
    hasPrivateKey,
    bipPath: _bipPath,
  };
};

export const makeAccountActive = ({
  activePublicKey,
  account,
}: {
  activePublicKey: string;
  account: AccountRef;
}): Promise<{
  publicKey: string;
  activeAccountId: string;
  hasPrivateKey: boolean;
  bipPath: string;
}> =>
  sendMessageToBackground({
    activePublicKey,
    ...account,
    type: SERVICE_TYPES.MAKE_ACCOUNT_ACTIVE,
  });

export const updateAccountName = ({
  activePublicKey,
  accountName,
  id,
}: {
  activePublicKey: string;
  accountName: string;
  id: string;
}): Promise<{ allAccounts: Array<Account> }> =>
  sendMessageToBackground({
    activePublicKey,
    accountName,
    id,
    type: SERVICE_TYPES.UPDATE_ACCOUNT_NAME,
  });

export const loadAccount = (): Promise<{
  hasPrivateKey: boolean;
  publicKey: string;
  activeAccountId: string;
  applicationState: APPLICATION_STATE;
  allAccounts: Array<Account>;
  bipPath: string;
  tokenIdList: string[];
  /** Source ids another user owns, from /user/link. */
  linkConflicts?: string[];
  /** The wallet's phrases and imported keys, oldest first. */
  secretSources?: SecretSource[];
}> =>
  sendMessageToBackground({
    activePublicKey: null,
    type: SERVICE_TYPES.LOAD_ACCOUNT,
  });

export const getMnemonicPhrase = async (): Promise<{
  mnemonicPhrase: string;
}> => {
  let response = { mnemonicPhrase: "" };

  try {
    response = await sendMessageToBackground({
      activePublicKey: null,
      type: SERVICE_TYPES.GET_MNEMONIC_PHRASE,
    });
  } catch (e) {
    console.error(e);
  }
  return response;
};

export const getMigratedMnemonicPhrase = async (): Promise<{
  mnemonicPhrase: string;
}> => {
  let response = { mnemonicPhrase: "" };

  try {
    response = await sendMessageToBackground({
      activePublicKey: null,
      type: SERVICE_TYPES.GET_MIGRATED_MNEMONIC_PHRASE,
    });
  } catch (e) {
    console.error(e);
  }
  return response;
};

export const confirmMnemonicPhrase = async (
  mnemonicPhraseToConfirm: string,
): Promise<{
  isCorrectPhrase: boolean;
  applicationState: APPLICATION_STATE;
}> => {
  let response = {
    isCorrectPhrase: false,
    applicationState: APPLICATION_STATE.PASSWORD_CREATED,
  };

  try {
    response = await sendMessageToBackground({
      activePublicKey: null,
      mnemonicPhraseToConfirm,
      type: SERVICE_TYPES.CONFIRM_MNEMONIC_PHRASE,
    });
  } catch (e) {
    console.error(e);
  }
  return response;
};

export const confirmMigratedMnemonicPhrase = async (
  mnemonicPhraseToConfirm: string,
): Promise<{
  isCorrectPhrase: boolean;
}> => {
  let response = {
    isCorrectPhrase: false,
  };

  try {
    response = await sendMessageToBackground({
      activePublicKey: null,
      mnemonicPhraseToConfirm,
      type: SERVICE_TYPES.CONFIRM_MIGRATED_MNEMONIC_PHRASE,
    });
  } catch (e) {
    console.error(e);
  }
  return response;
};

export const recoverAccount = async ({
  password,
  recoverMnemonic,
  isOverwritingAccount = false,
}: {
  password: string;
  recoverMnemonic: string;
  isOverwritingAccount: boolean;
}): Promise<{
  publicKey: string;
  activeAccountId: string;
  allAccounts: Array<Account>;
  hasPrivateKey: boolean;
  error: string;
}> => {
  let publicKey = "";
  let activeAccountId = "";
  let allAccounts = [] as Array<Account>;
  let hasPrivateKey = false;
  let error = "";

  try {
    ({ allAccounts, publicKey, activeAccountId, hasPrivateKey, error } =
      await sendMessageToBackground({
        activePublicKey: null,
        password,
        recoverMnemonic,
        isOverwritingAccount,
        type: SERVICE_TYPES.RECOVER_ACCOUNT,
      }));
  } catch (e) {
    console.error(e);
  }

  return { allAccounts, publicKey, activeAccountId, hasPrivateKey, error };
};

export const recoverAccountFromSecretKey = async ({
  password,
  secretKey,
  isOverwritingAccount = false,
}: {
  password: string;
  secretKey: string;
  isOverwritingAccount: boolean;
}): Promise<{
  publicKey: string;
  activeAccountId: string;
  allAccounts: Array<Account>;
  hasPrivateKey: boolean;
  error: string;
}> => {
  let publicKey = "";
  let activeAccountId = "";
  let allAccounts = [] as Array<Account>;
  let hasPrivateKey = false;
  let error = "";

  try {
    ({ allAccounts, publicKey, activeAccountId, hasPrivateKey, error } =
      await sendMessageToBackground({
        activePublicKey: null,
        password,
        secretKey,
        isOverwritingAccount,
        type: SERVICE_TYPES.RECOVER_ACCOUNT_FROM_SECRET_KEY,
      }));
  } catch (e) {
    console.error("Failed to recover account from secret key");
  }

  return { allAccounts, publicKey, activeAccountId, hasPrivateKey, error };
};

export const confirmPassword = async (
  password: string,
): Promise<{
  publicKey: string;
  activeAccountId: string;
  hasPrivateKey: boolean;
  applicationState: APPLICATION_STATE;
  allAccounts: Array<Account>;
  bipPath: string;
  linkConflicts: string[];
  secretSources: SecretSource[];
}> => {
  let response = {
    publicKey: "",
    activeAccountId: "",
    hasPrivateKey: false,
    applicationState: APPLICATION_STATE.MNEMONIC_PHRASE_CONFIRMED,
    allAccounts: [] as Array<Account>,
    bipPath: "",
    linkConflicts: [] as string[],
    secretSources: [] as SecretSource[],
  };
  try {
    response = await sendMessageToBackground({
      activePublicKey: null,
      password,
      type: SERVICE_TYPES.CONFIRM_PASSWORD,
    });
  } catch (e) {
    console.error(e);
  }

  return response;
};

export const getAccountInfo = async ({
  publicKey,
  networkDetails,
}: {
  publicKey: string;
  networkDetails: NetworkDetails;
}) => {
  const { networkUrl } = networkDetails;

  const server = new Horizon.Server(networkUrl);

  let account;
  let signerArr = { records: [] as Horizon.ServerApi.AccountRecord[] };

  try {
    account = await server.loadAccount(publicKey);
    signerArr = await server.accounts().forSigner(publicKey).call();
  } catch (e) {
    console.error(e);
  }

  return {
    account,
    isSigner: signerArr.records.length > 1,
  };
};

export const getMigratableAccounts = async () => {
  let migratableAccounts: MigratableAccount[] = [];

  try {
    ({ migratableAccounts } = await sendMessageToBackground({
      activePublicKey: null,
      type: SERVICE_TYPES.GET_MIGRATABLE_ACCOUNTS,
    }));
  } catch (e) {
    console.error(e);
  }

  return { migratableAccounts };
};

/**
 * Fetches the analytics user id from the background. `isConfirmed` is true
 * when it is the server's canonical id, false when it is the pinned source
 * id standing in until the first link. The id is `null` when locked with
 * nothing cached, or if the message fails.
 */
export const getAnalyticsUserId = async (): Promise<{
  analyticsUserId: string | null;
  isConfirmed: boolean;
}> => {
  let analyticsUserId: string | null = null;
  let isConfirmed = false;

  try {
    ({ analyticsUserId = null, isConfirmed = false } =
      await sendMessageToBackground<{
        analyticsUserId?: string | null;
        isConfirmed?: boolean;
      }>({
        activePublicKey: null,
        type: SERVICE_TYPES.GET_ANALYTICS_USER_ID,
      }));
  } catch (e) {
    console.error(e);
  }

  return { analyticsUserId, isConfirmed };
};

export const migrateAccounts = async ({
  balancesToMigrate,
  isMergeSelected,
  recommendedFee,
}: {
  balancesToMigrate: BalanceToMigrate[];
  isMergeSelected: boolean;
  recommendedFee: string;
}): Promise<{
  publicKey: string;
  activeAccountId: string;
  migratedAccounts: Array<MigratedAccount>;
  allAccounts: Array<Account>;
  hasPrivateKey: boolean;
  error: string;
}> => {
  let publicKey = "";
  let activeAccountId = "";
  let migratedAccounts = [] as Array<MigratedAccount>;
  let allAccounts = [] as Array<Account>;
  let hasPrivateKey = false;
  let error = "";

  try {
    ({
      migratedAccounts,
      allAccounts,
      publicKey,
      activeAccountId,
      hasPrivateKey,
      error,
    } = await sendMessageToBackground({
      activePublicKey: null,
      balancesToMigrate,
      isMergeSelected,
      recommendedFee,
      type: SERVICE_TYPES.MIGRATE_ACCOUNTS,
    }));
  } catch (e) {
    console.error(e);
  }

  return {
    migratedAccounts,
    allAccounts,
    publicKey,
    activeAccountId,
    hasPrivateKey,
    error,
  };
};

export const getAccountIndexerBalances = async ({
  publicKey,
  networkDetails,
  shouldSkipScan,
}: {
  publicKey: string;
  networkDetails: NetworkDetails;
  shouldSkipScan?: boolean;
}): Promise<AccountBalancesInterface> => {
  const contractIds = await getTokenIds({
    activePublicKey: publicKey,
    network: networkDetails.network as NETWORKS,
  });
  const url = new URL(`${INDEXER_URL}/account-balances/${publicKey}`);
  url.searchParams.append("network", networkDetails.network);
  if (shouldSkipScan) {
    url.searchParams.append("should_skip_scan", "true");
  }
  for (const id of contractIds) {
    url.searchParams.append("contract_ids", id);
  }
  const response = await fetch(url.href);
  const data = (await response.json()) as AccountBalancesInterface;
  if (!response.ok) {
    const _err = JSON.stringify(data);
    captureException(
      `Failed to fetch account balances - ${response.status}: ${response.statusText}`,
    );
    throw new Error(_err);
  }

  if ("error" in data && (data?.error?.horizon || data?.error?.soroban)) {
    captureException(
      `Failed to fetch account balances - ${response.status}: ${response.statusText}`,
    );
  }

  const formattedBalances = {} as NonNullable<
    AccountBalancesInterface["balances"]
  >;
  for (const balanceKey of Object.keys(data.balances || {})) {
    const balance = data.balances![balanceKey];
    formattedBalances[balanceKey] = {
      ...balance,
      available: new BigNumber(balance.available),
      total: new BigNumber(balance.total),
    };
  }
  return {
    ...data,
    balances: formattedBalances,
    // v1 returns a contract-token balance only for an ID it was handed, so
    // every locally saved contract is removable from the balances view.
    localOnlyTokenIds: contractIds,
  };
};

export const getAccountBalancesV2 = async ({
  publicKey,
  networkDetails,
  shouldSkipScan,
}: {
  publicKey: string;
  networkDetails: NetworkDetails;
  shouldSkipScan?: boolean;
}): Promise<AccountBalancesInterface> => {
  // Multi-address fan-out endpoint; the extension fetches one account at a
  // time. Addresses travel in the POST body, so the URL carries no G-address
  // (unlike the v1 GET path, which needs the beforeSend URL scrubber). The
  // *response* does key its results by address, so bodies reported to Sentry
  // below go through redactErrorBody — beforeSend only rewrites request URLs,
  // never message strings.
  //
  // This is a freighter-backend-v2 call, so it goes through the background
  // chokepoint (callBackendV2), which attaches the per-request JWT (#2879).
  // Balances are only fetched from an unlocked wallet, so the request always
  // carries the JWT. The query lives in the path so callBackendV2 signs the
  // JWT's methodAndPath over the server's full request-target (path + query).
  const { status, body } = await fetchBackendV2({
    method: "POST",
    path: `/accounts/balances?network=${networkDetails.network}`,
    body: JSON.stringify({ addresses: [publicKey] }),
  });

  // Mirror getTokenPrices: a 200 without a `data` payload is still a failure —
  // callers' try/catch only handles throws, not bad returns.
  const parsedResponse = body as { data?: V2AccountBalances[] };
  if (status !== 200 || !parsedResponse?.data) {
    const _err = JSON.stringify(body);
    captureException(
      `Failed to fetch account balances v2 - ${status}: ${redactErrorBody(
        body,
      )}`,
    );
    throw new Error(_err);
  }

  const account = parsedResponse.data.find(
    (accountBalances) => accountBalances.address === publicKey,
  );
  // The backend includes every requested address in the fan-out result, with
  // is_funded=false for unfunded accounts. A missing entry is a malformed
  // response — treating it as "unfunded" would render (and cache) a funded
  // wallet as empty.
  if (!account) {
    captureException(
      `v2 balances response is missing the requested account - ${status}: ${redactErrorBody(
        body,
      )}`,
    );
    throw new Error(
      `v2 balances response is missing the requested account ${publicKey}`,
    );
  }
  // v2 takes account addresses only, so the locally saved custom-token
  // contract IDs the v1 path sent as `contract_ids` hints are merged in here
  // instead. Skipped for an unfunded account: the not-funded UI renders in
  // place of balances, so resolving tokens would only burn requests.
  const mappedBalances = mapAccountBalancesV2(account);
  const mergedBalances = account.is_funded
    ? await injectLocalTokenBalances({
        accountBalances: mappedBalances,
        backendTokenIds: new Set(
          (account.balances || []).map((balance) => balance.token_id),
        ),
        localTokenIds: await getTokenIds({
          activePublicKey: publicKey,
          network: networkDetails.network as NETWORKS,
        }),
        networkPassphrase: networkDetails.networkPassphrase,
        fetchTokenDetails: (contractId) =>
          getTokenDetails({
            contractId,
            publicKey,
            networkDetails,
            shouldFetchBalance: true,
          }),
      })
    : mappedBalances;

  // The v2 response has no Blockaid data yet — replicate the v1 backend's
  // scan-and-merge client-side so both paths return the same payload. Runs
  // after the merge so locally added tokens are scanned too, as they were on
  // v1.
  return await addBlockaidScanResults(
    mergedBalances,
    networkDetails,
    shouldSkipScan,
  );
};

export const getTokenPrices = async (
  tokens: string[],
  networkDetails: NetworkDetails,
  // Cancels the request when the caller no longer needs the answer (e.g. the
  // confirmation price snapshot's terminal-status deadline). The request runs
  // in the background service worker across a message boundary the signal
  // cannot cross, so it only skips a not-yet-sent request and rejects a
  // no-longer-wanted result.
  signal?: AbortSignal,
): Promise<ApiTokenPrices> => {
  // LP shares are never priceable (an LP id fails parsing at the batch
  // endpoint), so they are stripped. The Go backend prices SEP-41 tokens, so
  // custom tokens are sent.
  const nonLpTokens = tokens.filter((tokenId) => !tokenId.includes(":lp"));

  // The token-prices endpoint is a freighter-backend-v2 call, so it goes
  // through the background chokepoint (callBackendV2), which attaches the
  // per-request JWT (#2879). token-prices is only ever fetched from an unlocked
  // wallet (a locked wallet shows the login screen), so this request always
  // carries the JWT.
  //
  // The token-prices endpoint only supports pubnet and testnet. Derive the
  // price network from the passphrase rather than networkDetails.network so
  // that custom networks sharing the pubnet/testnet passphrase (stored as
  // STANDALONE) still resolve to the correct supported network. Anything else
  // (Futurenet, custom passphrases) is skipped to avoid a guaranteed error and
  // Sentry noise.
  const priceNetwork =
    PASSPHRASE_TO_PRICE_NETWORK[networkDetails.networkPassphrase];
  if (!priceNetwork) {
    return {};
  }
  // Nothing priceable left after filtering, so skip the request rather than
  // POST an empty tokens array and risk a 4xx that surfaces as an error.
  if (!nonLpTokens.length) {
    return {};
  }

  if (signal?.aborted) {
    throw new DOMException("token-prices request aborted", "AbortError");
  }

  // Query lives in the path so callBackendV2 signs the JWT's methodAndPath
  // over the server's full request-target (path + query) — see #2879.
  const { status, body } = await fetchBackendV2({
    method: "POST",
    path: `/token-prices?network=${priceNetwork}`,
    body: JSON.stringify({ tokens: nonLpTokens }),
  });

  // The background request cannot be cancelled mid-flight (see `signal`
  // param doc); reject a result nobody wants instead of returning it.
  if (signal?.aborted) {
    throw new DOMException("token-prices request aborted", "AbortError");
  }

  // Mirror getDiscoverData: a 200 without a `data` payload is still a
  // failure — returning undefined would violate the Promise<ApiTokenPrices>
  // contract (the caller's try/catch only handles throws, not bad returns).
  const parsed = body as { data?: ApiTokenPrices };
  if (status !== 200 || !parsed?.data) {
    const _err = JSON.stringify(body);
    captureException(
      `Failed to fetch token prices - ${status}: ${redactErrorBody(body)}`,
    );
    throw new Error(_err);
  }

  return parsed.data;
};

/**
 * `buildPath` must return the full path INCLUDING the query string:
 * `callBackendV2` signs the JWT over the whole request-target (#2879).
 */
const getBackendV2Json = async <T>({
  buildPath,
  networkDetails,
  label,
}: {
  buildPath: (priceNetwork: string) => string;
  networkDetails: NetworkDetails;
  /** Human-readable subject used in both error messages, e.g. "token stats". */
  label: string;
}): Promise<T> => {
  const priceNetwork =
    PASSPHRASE_TO_PRICE_NETWORK[networkDetails.networkPassphrase];
  if (!priceNetwork) {
    throw new Error(
      `${label} is not supported on ${networkDetails.networkName}`,
    );
  }

  const { status, body } = await fetchBackendV2({
    method: "GET",
    path: buildPath(priceNetwork),
  });

  const parsed = body as { data?: T };
  if (status !== 200 || !parsed?.data) {
    throw new Error(
      `Failed to fetch ${label} - ${status}: ${redactErrorBody(body)}`,
    );
  }
  return parsed.data;
};

/** No data is a 200 with `points: []` and `change: null`, never an error. */
/**
 * A `t` (or range end) that `Date` cannot represent would throw inside
 * `Intl.DateTimeFormat` during render and take down the whole popup via the
 * ErrorBoundary; rejecting here turns it into an ordinary fetch failure.
 */
/**
 * Unix seconds `Date` can represent. Finite is not enough: `Date` covers
 * ±8.64e15 ms, and `Intl.DateTimeFormat#format` throws beyond that.
 */
const isFormattableUnixSeconds = (value: unknown): value is number =>
  typeof value === "number" &&
  Number.isFinite(new Date(value * 1000).getTime());

/**
 * The response must be for the request that asked for it. The backend echoes
 * the token key (and range) verbatim; a well-formed body for another asset or
 * range would otherwise be cached under this key and drawn under this tab.
 * Same rule as the v2 balances client's requested-account check.
 */
const assertEchoes = <T extends object>(
  label: string,
  expected: Partial<Record<keyof T, string>>,
  data: T,
) => {
  for (const [field, want] of Object.entries(expected) as [keyof T, string][]) {
    const got: unknown = data?.[field];
    if (got !== want) {
      throw new Error(
        `${label}: response ${String(field)} ${String(got)} does not match requested ${want}`,
      );
    }
  }
};

/** A decimal string the chart can do arithmetic on — not merely non-empty. */
const isNumericString = (value: unknown): value is string =>
  typeof value === "string" &&
  value.trim() !== "" &&
  new BigNumber(value).isFinite();

/**
 * A quantity that cannot be negative — a price, a supply, a holder count.
 * `formatChartPrice` takes `abs()` before formatting, so a negative close
 * would be plotted against a normalized scale and then LABELLED as a positive
 * dollar amount: a malformed payload rendered as plausible market data. A
 * range `change` is the exception and is checked with `isNumericString`,
 * since a fall is legitimately negative.
 */
const isNonNegativeNumericString = (value: unknown): value is string =>
  isNumericString(value) && !new BigNumber(value).isNegative();

const assertDrawableSeries = (data: ApiTokenPriceHistory) => {
  if (!Array.isArray(data?.points)) {
    throw new Error("token price history: points is not an array");
  }
  // `resolutionSeconds` is added to the last timestamp to label the range's
  // end, so a non-finite value throws in Intl exactly as a bad `t` does.
  if (
    !(Number.isFinite(data?.resolutionSeconds) && data.resolutionSeconds > 0)
  ) {
    throw new Error(
      `token price history: non-positive or non-finite resolutionSeconds (${String(
        data?.resolutionSeconds,
      )})`,
    );
  }
  // Every label downstream prints these values with a "$". A payload in
  // another currency would be cached and displayed as dollars, so the wire
  // contract's USD is enforced here rather than assumed.
  if (data?.currency !== "USD") {
    throw new Error(
      `token price history: unexpected currency (${String(data?.currency)})`,
    );
  }
  // `null` means "verdict unavailable" and shows a warning; a missing or
  // stringly value would read as `false` and silence it.
  if (data?.lowVolume !== null && typeof data?.lowVolume !== "boolean") {
    throw new Error(
      `token price history: malformed lowVolume (${String(data?.lowVolume)})`,
    );
  }
  const bad = data.points.findIndex(
    (point) =>
      !isFormattableUnixSeconds(point?.t) ||
      !isNonNegativeNumericString(point?.p),
  );
  if (bad !== -1) {
    throw new Error(
      `token price history: malformed point at index ${bad} (t=${String(
        data.points[bad]?.t,
      )}, p=${String(data.points[bad]?.p)})`,
    );
  }
  // `getChartCoordinates` takes the FIRST bucket end as the x origin and
  // normalizes every point against it, clamping only the last. A series that
  // goes backwards — [200, 100, 300] — therefore yields a negative x and a
  // line that doubles back, cached and drawn rather than failing. Equal
  // timestamps collapse to one x, which the geometry already handles, so only
  // a strict decrease is rejected. Mirrors mobile's guard.
  const outOfOrder = data.points.findIndex(
    (point, index) => index > 0 && point.t < data.points[index - 1].t,
  );
  if (outOfOrder !== -1) {
    throw new Error(
      `token price history: points out of chronological order at index ${outOfOrder} (${String(
        data.points[outOfOrder - 1]?.t,
      )} then ${String(data.points[outOfOrder]?.t)})`,
    );
  }
  const last = data.points[data.points.length - 1];
  if (last && !isFormattableUnixSeconds(last.t + data.resolutionSeconds)) {
    throw new Error(
      `token price history: range end outside Date range (t=${String(
        last.t,
      )}, resolutionSeconds=${String(data.resolutionSeconds)})`,
    );
  }
  // `change` is NULLABLE, not optional: the §6.1 contract has it present on
  // every payload, `null` when the §4.2 coverage guard rejects the window.
  // `!= null` would wave through a missing field as though the backend had
  // deliberately declined to compute a change, and the empty header that
  // produces is indistinguishable from the legitimate null — cached, and
  // silently wrong. Same rule the `lowVolume` verdict above is held to.
  if (data.change === undefined) {
    throw new Error("token price history: missing change");
  }

  if (data.change !== null) {
    if (
      !isNumericString(data.change.absolute) ||
      !isNumericString(data.change.percent)
    ) {
      throw new Error(
        `token price history: malformed change (absolute=${String(
          data.change.absolute,
        )}, percent=${String(data.change.percent)})`,
      );
    }
    // The header prints ONE sign, taken from the percent, in front of both
    // halves — the dollar term is rendered by magnitude. So a payload whose
    // two halves disagree would not be rejected, it would be silently
    // restated: `absolute: "-1", percent: "2"` reads as "+$1.00 (2.00%)", a
    // loss shown as a gain. Either may be zero while the other is not, which
    // is ordinary rounding on a small move.
    const absoluteChange = new BigNumber(data.change.absolute);
    const percentChange = new BigNumber(data.change.percent);
    if (
      !absoluteChange.isZero() &&
      !percentChange.isZero() &&
      absoluteChange.isNegative() !== percentChange.isNegative()
    ) {
      throw new Error(
        `token price history: change halves disagree on sign (absolute=${data.change.absolute}, percent=${data.change.percent})`,
      );
    }
  }
};

export const getTokenPriceHistory = async ({
  token,
  range,
  networkDetails,
}: {
  token: string;
  range: `${TokenPriceHistoryRange}`;
  networkDetails: NetworkDetails;
}): Promise<ApiTokenPriceHistory> => {
  const data = await getBackendV2Json<ApiTokenPriceHistory>({
    networkDetails,
    label: "token price history",
    buildPath: (priceNetwork) =>
      `/token-price-history?token=${encodeURIComponent(
        token,
      )}&network=${priceNetwork}&range=${range}`,
  });
  assertEchoes("token price history", { token, range }, data);
  assertDrawableSeries(data);
  return data;
};

/**
 * Absent fields are the contract; present ones must be numeric, or the card
 * renders a literal "NaN" row (`BigNumber.DEBUG` is unset, so nothing throws).
 */
const assertTokenStats = (data: ApiTokenStats) => {
  if (
    data?.supplyOnStellar !== undefined &&
    !isNonNegativeNumericString(data.supplyOnStellar)
  ) {
    throw new Error(
      `token stats: malformed supplyOnStellar (${String(data.supplyOnStellar)})`,
    );
  }
  if (
    data?.holders !== undefined &&
    !(Number.isSafeInteger(data.holders) && data.holders >= 0)
  ) {
    // A holder count is a whole number of accounts. `formatStatValue` rounds
    // down, so a fractional 1.9 would render as a plausible "1".
    throw new Error(`token stats: malformed holders (${String(data.holders)})`);
  }
};

/** Fields may be absent per-asset; callers render only the rows present. */
export const getTokenStats = async ({
  token,
  networkDetails,
}: {
  token: string;
  networkDetails: NetworkDetails;
}): Promise<ApiTokenStats> => {
  const data = await getBackendV2Json<ApiTokenStats>({
    networkDetails,
    label: "token stats",
    buildPath: (priceNetwork) =>
      `/token-stats?token=${encodeURIComponent(token)}&network=${priceNetwork}`,
  });
  assertEchoes("token stats", { token }, data);
  assertTokenStats(data);
  return data;
};

/** A page of StellarExpert's `/asset` list, as StellarExpert sends it. */
export interface StellarExpertAssetPage<TRecord> {
  _embedded: { records: TRecord[] };
}

/**
 * StellarExpert's `/asset` list (a search, or a sorted list such as trending),
 * fetched through freighter-backend-v2 so the call carries our API key. `query`
 * takes StellarExpert's own parameters; the backend accepts `search`, `sort`,
 * `order`, `limit`, `cursor` and `includeUninitialized`. Networks StellarExpert
 * doesn't serve get an empty page without a request.
 *
 * As with token-prices, the request runs in the background, which `signal`
 * can't reach: an abort only skips a request not yet sent and rejects an
 * answer that arrives late.
 */
export const getStellarExpertAssets = async <TRecord>({
  networkDetails,
  query,
  signal,
}: {
  networkDetails: NetworkDetails;
  query: Record<string, string>;
  signal?: AbortSignal;
}): Promise<StellarExpertAssetPage<TRecord>> => {
  if (!PASSPHRASE_TO_PRICE_NETWORK[networkDetails.networkPassphrase]) {
    return { _embedded: { records: [] } };
  }
  if (signal?.aborted) {
    throw new DOMException("asset search request aborted", "AbortError");
  }

  const page = await getBackendV2Json<StellarExpertAssetPage<TRecord>>({
    networkDetails,
    label: "asset search",
    buildPath: (network) =>
      `/assets/search?${new URLSearchParams({ network, ...query }).toString()}`,
  });

  if (signal?.aborted) {
    throw new DOMException("asset search request aborted", "AbortError");
  }
  if (!Array.isArray(page._embedded?.records)) {
    throw new Error("asset search: response has no records");
  }
  return page;
};

export const getDiscoverData = async (): Promise<DiscoverData> => {
  const { status, body } = await fetchBackendV2({
    method: "GET",
    path: "/protocols",
  });

  const parsed = body as {
    data?: {
      protocols: {
        description: string;
        icon_url: string;
        name: string;
        website_url: string;
        tags: string[];
        is_blacklisted: boolean;
        background_url?: string;
        is_trending: boolean;
      }[];
    };
  };

  if (status !== 200 || !parsed?.data) {
    const _err = JSON.stringify(parsed);
    captureException(`Failed to fetch discover entries - ${status}`);
    throw new Error(_err);
  }

  return parsed.data.protocols.map((entry) => ({
    description: entry.description,
    iconUrl: entry.icon_url,
    name: entry.name,
    websiteUrl: entry.website_url,
    tags: entry.tags,
    isBlacklisted: entry.is_blacklisted,
    backgroundUrl: entry.background_url,
    isTrending: entry.is_trending,
  }));
};

export const getSorobanTokenBalance = async (
  server: SorobanRpc.Server,
  contractId: string,
  txBuilders: {
    // need a builder per operation, Soroban currently has single op transactions
    balance: TransactionBuilder;
    name: TransactionBuilder;
    decimals: TransactionBuilder;
    symbol: TransactionBuilder;
  },
  balanceParams: xdr.ScVal[],
) => {
  // Right now we can only have 1 operation per TX in Soroban
  // for now we need to do 4 tx simulations to show 1 user balance. :(
  // TODO: figure out how to fetch ledger keys to do this more efficiently
  const decimals = await getDecimals(contractId, server, txBuilders.decimals);
  const name = await getName(contractId, server, txBuilders.name);
  const symbol = await getSymbol(contractId, server, txBuilders.symbol);
  const balance = await getBalance(
    contractId,
    balanceParams,
    server,
    txBuilders.balance,
  );

  return {
    balance,
    decimals,
    name,
    symbol,
  };
};

export const getAccountBalancesStandalone = async ({
  publicKey,
  networkDetails,
  isMainnet,
}: {
  publicKey: string;
  networkDetails: NetworkDetails;
  isMainnet: boolean;
}) => {
  const { network, networkUrl, networkPassphrase } = networkDetails;

  let balances = {} as BalanceMap;
  let isFunded = null;
  let subentryCount = 0;

  try {
    const server = stellarSdkServer(networkUrl, networkPassphrase);
    const accountSummary = await server.accounts().accountId(publicKey).call();

    const displayableBalances = await makeDisplayableBalances(
      accountSummary,
      isMainnet,
    );
    const sponsor = accountSummary.sponsor
      ? { sponsor: accountSummary.sponsor }
      : {};
    const resp = {
      ...sponsor,
      id: accountSummary.id,
      subentryCount: accountSummary.subentry_count,
      sponsoredCount: accountSummary.num_sponsored,
      sponsoringCount: accountSummary.num_sponsoring,
      inflationDestination: accountSummary.inflation_destination,
      thresholds: accountSummary.thresholds,
      signers: accountSummary.signers,
      flags: accountSummary.flags,
      sequenceNumber: accountSummary.sequence,
      balances: displayableBalances,
    };

    balances = resp.balances;
    subentryCount = resp.subentryCount;

    for (let i = 0; i < Object.keys(resp.balances).length; i++) {
      const k = Object.keys(resp.balances)[i];
      const v = resp.balances[k];
      if (v.liquidityPoolId) {
        const server = stellarSdkServer(networkUrl, networkPassphrase);

        const lp = await server
          .liquidityPools()
          .liquidityPoolId(v.liquidityPoolId)
          .call();
        balances[k] = {
          ...balances[k],
          liquidityPoolId: v.liquidityPoolId,
          reserves: lp.reserves,
        };
      }
    }
    isFunded = true;
  } catch (e) {
    console.error(e);
    return {
      balances,
      isFunded: false,
      subentryCount,
    } as AccountBalancesInterface;
  }

  // Get token balances to combine with classic balances
  const tokenIdList = await getTokenIds({
    activePublicKey: publicKey,
    network: network as NETWORKS,
  });

  const tokenBalances = {} as any;

  if (tokenIdList.length) {
    if (!networkDetails.sorobanRpcUrl) {
      throw new SorobanRpcNotSupportedError();
    }

    const server = buildSorobanServer(
      networkDetails.sorobanRpcUrl,
      networkDetails.networkPassphrase,
    );

    const params = [new Address(publicKey).toScVal()];

    for (let i = 0; i < tokenIdList.length; i += 1) {
      const tokenId = tokenIdList[i];
      /*
        Right now, Soroban transactions only support 1 operation per tx
        so we need a builder per value from the contract,
        once/if multi-op transactions are supported this can send
        1 tx with an operation for each value.
      */
      try {
        const { balance, symbol, ...rest } = await getSorobanTokenBalance(
          server,
          tokenId,
          {
            balance: await getNewTxBuilder(publicKey, networkDetails, server),
            name: await getNewTxBuilder(publicKey, networkDetails, server),
            decimals: await getNewTxBuilder(publicKey, networkDetails, server),
            symbol: await getNewTxBuilder(publicKey, networkDetails, server),
          },
          params,
        );

        const total = new BigNumber(balance);

        tokenBalances[`${symbol}:${tokenId}`] = {
          token: { issuer: { key: tokenId }, code: symbol },
          contractId: tokenId,
          total,
          symbol,
          ...rest,
        };
      } catch (e) {
        console.error(`Token "${tokenId}" missing data on RPC server`);
      }
    }
  }

  return {
    balances: { ...balances, ...tokenBalances },
    isFunded,
    subentryCount,
    // Contract tokens on this path exist only because they are in the local
    // list, so all of them are removable from the balances view.
    localOnlyTokenIds: tokenIdList,
  } as AccountBalancesInterface;
};

export const getAccountHistoryStandalone = async ({
  publicKey,
  networkDetails,
  throwOnFailure = false,
}: {
  publicKey: string;
  networkDetails: NetworkDetails;
  /** Rethrow a failed read, so it can be told apart from no history. */
  throwOnFailure?: boolean;
}): Promise<HorizonOperation[]> => {
  const { networkUrl, networkPassphrase } = networkDetails;

  let operations = [] as HorizonOperation[];

  try {
    const server = stellarSdkServer(networkUrl, networkPassphrase);

    const operationsData = await server
      .operations()
      .forAccount(publicKey)
      .order("desc")
      .join("transactions")
      .limit(TRANSACTIONS_LIMIT)
      .includeFailed(true)
      .call();

    operations = (operationsData.records as HorizonOperation[]) || [];
  } catch (e) {
    console.error(e);
    if (throwOnFailure) {
      throw e;
    }
  }

  return operations;
};

export const getIndexerAccountHistory = async ({
  publicKey,
  networkDetails,
  throwOnFailure = false,
}: {
  publicKey: string;
  networkDetails: NetworkDetails;
  /** Rethrow a failed read, so it can be told apart from no history. */
  throwOnFailure?: boolean;
}): Promise<HorizonOperation[]> => {
  try {
    const url = new URL(
      `${INDEXER_URL}/account-history/${publicKey}?network=${networkDetails.network}&is_failed_included=true`,
    );

    const response = await fetch(url.href);

    const data = await response.json();
    if (!response.ok) {
      throw new Error(data);
    }

    return data;
  } catch (e) {
    console.error(e);
    if (throwOnFailure) {
      throw e;
    }
    return [];
  }
};

export const getContractSpec = async ({
  contractId,
  networkDetails,
}: {
  contractId: string;
  networkDetails: NetworkDetails;
}): Promise<Record<string, any>> => {
  if (isCustomNetwork(networkDetails)) {
    const data = await getContractSpecHelper(
      contractId,
      networkDetails.networkUrl,
    );
    return data;
  }
  const url = new URL(
    `${INDEXER_URL}/contract-spec/${contractId}?network=${networkDetails.network}`,
  );
  const response = await fetch(url.href);
  const { data, error } = await response.json();
  if (!response.ok) {
    throw new Error(error);
  }

  return data;
};

export const getIsTokenSpec = async ({
  contractId,
  networkDetails,
}: {
  contractId: string;
  networkDetails: NetworkDetails;
}): Promise<boolean> => {
  if (isCustomNetwork(networkDetails)) {
    const data = await getIsTokenSpecHelper(
      contractId,
      networkDetails.networkUrl,
    );
    return data;
  }
  const url = new URL(
    `${INDEXER_URL}/token-spec/${contractId}?network=${networkDetails.network}`,
  );
  const response = await fetch(url.href);
  const { data, error } = await response.json();
  if (!response.ok) {
    throw new Error(error);
  }

  return data;
};

export const getAccountHistory = async (
  publicKey: string,
  networkDetails: NetworkDetails,
  {
    throwOnFailure = false,
  }: {
    /** Rethrow a failed read, so it can be told apart from no history. */
    throwOnFailure?: boolean;
  } = {},
) => {
  if (isCustomNetwork(networkDetails)) {
    return await getAccountHistoryStandalone({
      publicKey,
      networkDetails,
      throwOnFailure,
    });
  }
  return await getIndexerAccountHistory({
    publicKey,
    networkDetails,
    throwOnFailure,
  });
};

export const getAccountBalances = async (
  publicKey: string,
  networkDetails: NetworkDetails,
  isMainnet: boolean,
  shouldSkipScan: boolean | undefined,
  // Required, not defaulted: callers must thread the `use_balances_v2` feature
  // flag so Amplitude can roll back to the v1 endpoint without a release. A
  // default silently opts new callers into v2 and defeats the kill switch.
  useV2: boolean,
) => {
  if (isCustomNetwork(networkDetails)) {
    return await getAccountBalancesStandalone({
      publicKey,
      networkDetails,
      isMainnet,
    });
  }
  // The v2 balances endpoint only supports pubnet and testnet; Futurenet
  // stays on v1 regardless of the flag.
  const isV2SupportedNetwork =
    networkDetails.network === NETWORKS.PUBLIC ||
    networkDetails.network === NETWORKS.TESTNET;
  if (useV2 && isV2SupportedNetwork) {
    return await getAccountBalancesV2({
      publicKey,
      networkDetails,
      shouldSkipScan,
    });
  }
  return await getAccountIndexerBalances({
    publicKey,
    networkDetails,
    shouldSkipScan,
  });
};

export const getTokenDetails = async ({
  contractId,
  publicKey,
  networkDetails,
  shouldFetchBalance,
  signal,
  throwOnFailure = false,
}: {
  contractId: string;
  publicKey: string;
  networkDetails: NetworkDetails;
  shouldFetchBalance?: boolean;
  signal?: AbortSignal;
  /** Rethrow a failed request, so it can be told apart from "not a token". */
  throwOnFailure?: boolean;
}): Promise<{
  name: string;
  decimals: number;
  symbol: string;
  balance?: string;
} | null> => {
  try {
    if (isCustomNetwork(networkDetails)) {
      if (!networkDetails.sorobanRpcUrl) {
        throw new SorobanRpcNotSupportedError();
      }

      // You need one Tx Builder per call in Soroban right now
      const server = buildSorobanServer(
        networkDetails.sorobanRpcUrl,
        networkDetails.networkPassphrase,
      );
      const name = await getName(
        contractId,
        server,
        await getNewTxBuilder(publicKey, networkDetails, server),
      );
      const symbol = await getSymbol(
        contractId,
        server,
        await getNewTxBuilder(publicKey, networkDetails, server),
      );
      const decimals = await getDecimals(
        contractId,
        server,
        await getNewTxBuilder(publicKey, networkDetails, server),
      );

      let balance;
      if (shouldFetchBalance) {
        balance = await getBalance(
          contractId,
          [new Address(publicKey).toScVal()],
          server,
          await getNewTxBuilder(publicKey, networkDetails, server),
        );
      }

      return {
        name,
        symbol,
        decimals,
        ...(balance ? { balance: balance.toString() } : {}),
      };
    }

    const response = await fetch(
      `${INDEXER_URL}/token-details/${contractId}?pub_key=${publicKey}&network=${
        networkDetails.network
      }${shouldFetchBalance ? "&should_fetch_balance=true" : ""}`,
      { signal },
    );
    // Not a token contract: an answer, not a failure. Checked before the
    // body is parsed, since a 400 can be plain text.
    if (response.status === 400) {
      return null;
    }
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data);
    }

    return data;
  } catch (error) {
    if (signal?.aborted) {
      return null;
    }
    console.error(error);
    captureException(
      `Failed to fetch token details - ${JSON.stringify(
        error,
      )} - ${contractId} - ${networkDetails.network}`,
    );
    if (throwOnFailure) {
      throw error;
    }
    return null;
  }
};

export const getAssetIconCache = async ({
  activePublicKey,
}: {
  activePublicKey: string | null;
}) => {
  let icons = {};
  try {
    ({ icons } = await sendMessageToBackground({
      activePublicKey,
      type: SERVICE_TYPES.GET_CACHED_ASSET_ICON_LIST,
    }));
  } catch (e) {
    return { icons };
  }
  return { icons };
};

/*
  getAssetIcons is used to get the icons for the assets in the balances.
  It can be used with or without lookup. Lookup is keyed off of passing assetListsData and networkDetails.
  
  Using this method without lookup is fastest as it just consults the cache and then returns the icons. 
  This is useful for quickly getting the icons without extra network calls.

  Using this method with lookup is slower as it needs to fetch the token lists and the issuer.
  This is useful for getting the icons for the first time. Once we've retrieved an icon, 
  we'll store it in the background's storage and then use this cache for future lookups.
*/

/**
 * Persists a token-list icon found on a cache miss, so cache-only
 * `getAssetIcons` calls (no lists passed) can serve it. Not awaited: the
 * lookup must not wait on one message per listed asset.
 */
const persistTokenListIcon = async ({
  canonical,
  icon,
}: {
  canonical: string;
  icon: string;
}) => {
  try {
    await sendMessageToBackground({
      activePublicKey: null,
      assetCanonical: canonical,
      iconUrl: icon,
      type: SERVICE_TYPES.CACHE_ASSET_ICON,
    });
  } catch (e) {
    console.error(e);
  }
};

export const getAssetIcons = async ({
  balances,
  networkDetails,
  assetsListsData,
  cachedIcons,
  additionalAssetIds,
}: {
  balances: Balances;
  networkDetails?: NetworkDetails;
  assetsListsData?: AssetListResponse[];
  cachedIcons: Record<string, string | null>;
  // Canonicals to resolve alongside the held balances, even when the account
  // doesn't hold them (e.g. the swap flow's default destination). Mirrors
  // getTokenPrices' additionalAssetIds.
  additionalAssetIds?: string[];
}) => {
  const assetIcons = {} as { [code: string]: string | null };
  const skipLookup = !assetsListsData || !networkDetails;
  const domainsToFetch = [] as { key: string; code: string }[];

  if (balances) {
    const balanceValues = Object.values(balances);

    for (let i = 0; i < balanceValues.length; i++) {
      const { token, contractId } = balanceValues[i];
      if (token && "issuer" in token) {
        const {
          issuer: { key },
          code,
        } = token;

        const canonical = getCanonicalFromAsset(code, key);
        const cachedIcon = cachedIcons[canonical];
        if (cachedIcon) {
          assetIcons[canonical] = cachedIcon;
          continue;
        }

        if (cachedIcon === null) {
          // if we've tried to fetch this icon before and it wasn't found, we marked it as null
          // don't bother trying to fetch it again
          // this null value is only stored in Redux, so we will re-try on next app reload
          continue;
        }

        if (skipLookup) {
          continue;
        }

        const tokenListIcon = findTokenListIcon({
          issuerId: key,
          contractId,
          code,
          assetsListsData,
        });
        if (tokenListIcon.icon && tokenListIcon.canonicalAsset) {
          assetIcons[tokenListIcon.canonicalAsset] = tokenListIcon.icon;
          void persistTokenListIcon({
            canonical: tokenListIcon.canonicalAsset,
            icon: tokenListIcon.icon,
          });
          continue;
        }

        // not in the cache or the lists: try the issuer toml. Aggregate the
        // missing icons and fetch all the domains at once below.
        domainsToFetch.push({ key, code });
        // null until the toml fetch below fills it in
        assetIcons[canonical] = null;
      }
    }
  }

  // Unheld extras run the same cache -> token lists -> issuer-toml chain as
  // the held balances above (toml via the shared domainsToFetch batch below).
  for (const canonical of additionalAssetIds || []) {
    const { code, issuer: key } = splitCanonical(canonical);
    if (!key || canonical in assetIcons) {
      // native (no issuer segment) or already covered by a held balance
      continue;
    }

    const cachedIcon = cachedIcons[canonical];
    if (cachedIcon) {
      assetIcons[canonical] = cachedIcon;
      continue;
    }
    if (cachedIcon === null || skipLookup) {
      continue;
    }

    const tokenListIcon = findTokenListIcon({
      issuerId: isContractId(key) ? undefined : key,
      contractId: isContractId(key) ? key : undefined,
      code,
      assetsListsData,
    });
    if (tokenListIcon.icon) {
      assetIcons[canonical] = tokenListIcon.icon;
      void persistTokenListIcon({ canonical, icon: tokenListIcon.icon });
      continue;
    }

    if (!isContractId(key)) {
      domainsToFetch.push({ key, code });
    } else {
      assetIcons[canonical] = null;
    }
  }

  if (domainsToFetch.length > 0 && networkDetails) {
    const assetDomains = await getAssetDomains({
      assetIssuerDomainsToFetch: domainsToFetch.map(({ key }) => key),
      networkDetails,
    });

    const iconsToFetch = [] as Promise<void>[];
    for (const { key, code } of domainsToFetch) {
      const canonical = getCanonicalFromAsset(code, key);
      if (assetDomains[key]) {
        const fetchIcon = getIconUrlFromIssuer({
          key,
          code,
          networkDetails,
          homeDomain: assetDomains[key],
        }).then((icon) => {
          assetIcons[canonical] = icon || null;
        });

        iconsToFetch.push(fetchIcon);
      } else {
        assetIcons[canonical] = null;
      }
    }
    await Promise.all(iconsToFetch);
  }
  return assetIcons;
};

export const retryAssetIcon = async ({
  key,
  code,
  assetIcons,
  networkDetails,
  activePublicKey,
}: {
  key: string;
  code: string;
  assetIcons: { [code: string]: string | null };
  networkDetails: NetworkDetails;
  activePublicKey: string | null;
}) => {
  const newAssetIcons = { ...assetIcons };
  try {
    await sendMessageToBackground({
      activePublicKey,
      assetCanonical: `${code}:${key}`,
      iconUrl: null,
      type: SERVICE_TYPES.CACHE_ASSET_ICON,
    });
  } catch (e) {
    return assetIcons;
  }
  const icon = await getIconUrlFromIssuer({ key, code, networkDetails });
  newAssetIcons[`${code}:${key}`] = icon;
  return newAssetIcons;
};

/**
 * getAssetDomains returns the home domain for a given asset issuer.
 *
 * @param assetIssuerDomainsToFetch - A list of asset issuer addresses to fetch the home domain for.
 * @param networkDetails - Network configuration details
 * @returns an object with the asset issuer address as the key and the home domain as the value.
 */
export const getAssetDomains = async ({
  assetIssuerDomainsToFetch,
  networkDetails,
}: {
  assetIssuerDomainsToFetch: string[];
  networkDetails: NetworkDetails;
}) => {
  let assetDomains = {} as { [code: string]: string };
  const filteredAssetIssuerDomainsToFetch = assetIssuerDomainsToFetch.filter(
    (domain) => StrKey.isValidEd25519PublicKey(domain),
  );
  if (filteredAssetIssuerDomainsToFetch.length === 0) {
    return assetDomains;
  }
  try {
    const fetchedAccounts = await getLedgerKeyAccounts({
      accountList: filteredAssetIssuerDomainsToFetch,
      networkDetails,
    });
    Object.entries(fetchedAccounts).forEach(([key, value]) => {
      assetDomains[key] = value.home_domain;
    });
  } catch (e) {
    captureException(`Error constructing asset domains: ${e}`);
    return {};
  }

  return assetDomains;
};

export const rejectAccess = async ({
  uuid,
}: {
  uuid: string;
}): Promise<void> => {
  try {
    await sendMessageToBackground({
      activePublicKey: null,
      uuid,
      type: SERVICE_TYPES.REJECT_ACCESS,
    });
  } catch (e) {
    console.error(e);
  }
};

export const grantAccess = async ({
  url,
  uuid,
}: {
  url: string;
  uuid: string;
}): Promise<void> => {
  try {
    await sendMessageToBackground({
      activePublicKey: null,
      url,
      uuid,
      type: SERVICE_TYPES.GRANT_ACCESS,
    });
  } catch (e) {
    console.error(e);
  }
};

/**
 * Reads a reportable message out of a background `{ error }` payload.
 *
 * The background returns whatever it caught, so the value is a string on some
 * paths and an Error on others. `JSON.stringify` renders an Error as "{}",
 * which reaches telemetry as a reason code with no information, so read the
 * usual message fields first.
 */
const backgroundErrorMessage = (error: unknown): string => {
  if (typeof error === "string") {
    return error;
  }
  if (error && typeof error === "object") {
    const { message, errorMessage } = error as {
      message?: unknown;
      errorMessage?: unknown;
    };
    if (typeof message === "string" && message) {
      return message;
    }
    if (typeof errorMessage === "string" && errorMessage) {
      return errorMessage;
    }
  }
  return "Unknown error";
};

export const handleSignedHwPayload = async ({
  signedPayload,
  signerAddress,
  uuid,
}: {
  signedPayload: string | Buffer;
  signerAddress?: string;
  uuid: string;
}): Promise<void> => {
  try {
    const res = await sendMessageToBackground<{
      error?: unknown;
    }>({
      activePublicKey: null,
      signedPayload,
      signerAddress,
      uuid,
      type: SERVICE_TYPES.HANDLE_SIGNED_HW_PAYLOAD,
    });

    // The background answers with `{ error }` rather than throwing, so a
    // signing failure previously looked identical to success: the caller
    // resolved, and telemetry recorded an approval that never happened.
    // Surface both kinds of failure so the caller can report the real outcome.
    if (res && res.error) {
      throw new Error(backgroundErrorMessage(res.error));
    }
  } catch (e) {
    console.error(e);
    throw e;
  }
};

export const addToken = async ({
  activePublicKey,
  uuid,
  isTrustlineBacked,
}: {
  activePublicKey: string;
  uuid: string;
  isTrustlineBacked?: boolean;
}): Promise<void> => {
  const response = await sendMessageToBackground<{ error?: string }>({
    activePublicKey,
    uuid,
    isTrustlineBacked,
    type: SERVICE_TYPES.ADD_TOKEN,
  });

  if (response?.error) {
    throw new Error(response.error);
  }
};

export const signTransaction = async ({
  activePublicKey,
  uuid,
}: {
  activePublicKey: string;
  uuid: string;
}): Promise<void> => {
  try {
    const res = await sendMessageToBackground<{
      error?: unknown;
    }>({
      activePublicKey,
      uuid,
      type: SERVICE_TYPES.SIGN_TRANSACTION,
    });

    // The background answers with `{ error }` rather than throwing, so a
    // signing failure previously looked identical to success: the caller
    // resolved, and telemetry recorded an approval that never happened.
    // Surface both kinds of failure so the caller can report the real outcome.
    if (res && res.error) {
      throw new Error(backgroundErrorMessage(res.error));
    }
  } catch (e) {
    console.error(e);
    throw e;
  }
};

export const signBlob = async ({
  apiVersion,
  activePublicKey,
  uuid,
}: {
  apiVersion?: string;
  activePublicKey: string;
  uuid: string;
}): Promise<void> => {
  try {
    const res = await sendMessageToBackground<{
      error?: unknown;
    }>({
      apiVersion,
      activePublicKey,
      uuid,
      type: SERVICE_TYPES.SIGN_BLOB,
    });

    // The background answers with `{ error }` rather than throwing, so a
    // signing failure previously looked identical to success: the caller
    // resolved, and telemetry recorded an approval that never happened.
    // Surface both kinds of failure so the caller can report the real outcome.
    if (res && res.error) {
      throw new Error(backgroundErrorMessage(res.error));
    }
  } catch (e) {
    console.error(e);
    throw e;
  }
};

export const signAuthEntry = async ({
  activePublicKey,
  uuid,
}: {
  activePublicKey: string;
  uuid: string;
}): Promise<void> => {
  try {
    const res = await sendMessageToBackground<{
      error?: unknown;
    }>({
      activePublicKey,
      uuid,
      type: SERVICE_TYPES.SIGN_AUTH_ENTRY,
    });

    // The background answers with `{ error }` rather than throwing, so a
    // signing failure previously looked identical to success: the caller
    // resolved, and telemetry recorded an approval that never happened.
    // Surface both kinds of failure so the caller can report the real outcome.
    if (res && res.error) {
      throw new Error(backgroundErrorMessage(res.error));
    }
  } catch (e) {
    console.error(e);
    throw e;
  }
};

export const signFreighterTransaction = async ({
  transactionXDR,
  network,
  activePublicKey,
}: {
  transactionXDR: string;
  network: string;
  activePublicKey: string;
}): Promise<{ signedTransaction: string }> => {
  const { signedTransaction, error } = await sendMessageToBackground({
    transactionXDR,
    network,
    activePublicKey,
    type: SERVICE_TYPES.SIGN_FREIGHTER_TRANSACTION,
  });

  if (error || !signedTransaction) {
    throw new Error(error);
  }

  return { signedTransaction };
};

export const signFreighterSorobanTransaction = async ({
  activePublicKey,
  transactionXDR,
  network,
}: {
  activePublicKey: string;
  transactionXDR: string;
  network: string;
}): Promise<{ signedTransaction: string }> => {
  const { signedTransaction, error } = await sendMessageToBackground({
    activePublicKey,
    transactionXDR,
    network,
    type: SERVICE_TYPES.SIGN_FREIGHTER_SOROBAN_TRANSACTION,
  });

  if (error || !signedTransaction) {
    throw new Error(error);
  }

  return { signedTransaction };
};

export const submitFreighterTransaction = ({
  signedXDR,
  networkDetails,
}: {
  signedXDR: string;
  networkDetails: NetworkDetails;
}) => {
  const Sdk = getSdk(networkDetails.networkPassphrase);
  const tx = Sdk.TransactionBuilder.fromXdr(
    signedXDR,
    networkDetails.networkPassphrase,
  );
  const server = stellarSdkServer(
    networkDetails.networkUrl,
    networkDetails.networkPassphrase,
  );

  return submitTx({ server, tx });
};

export const submitFreighterSorobanTransaction = async ({
  signedXDR,
  networkDetails,
}: {
  signedXDR: string;
  networkDetails: NetworkDetails;
}) => {
  let tx = {} as Transaction | FeeBumpTransaction;
  const Sdk = getSdk(networkDetails.networkPassphrase);
  try {
    tx = Sdk.TransactionBuilder.fromXdr(
      signedXDR,
      networkDetails.networkPassphrase,
    );
  } catch (e) {
    console.error(e);
  }

  if (!networkDetails.sorobanRpcUrl) {
    throw new SorobanRpcNotSupportedError();
  }

  const serverUrl = networkDetails.sorobanRpcUrl || "";

  const server = new Sdk.rpc.Server(serverUrl, {
    allowHttp: !serverUrl.startsWith("https"),
  });

  const response = await server.sendTransaction(tx);

  if (response.errorResult) {
    throw new Error(response.errorResult.result.toString());
  }

  if (response.status === SendTxStatus.Pending) {
    let txResponse = await server.getTransaction(response.hash);

    // Poll this until the status is not "NOT_FOUND"
    while (txResponse.status === GetTxStatus.NotFound) {
      // See if the transaction is complete

      txResponse = await server.getTransaction(response.hash);
      // Wait a second

      await new Promise((resolve) => setTimeout(resolve, 1000));
    }

    return response;
  } else {
    throw new Error(
      `Unabled to submit transaction, status: ${response.status}`,
    );
  }
};

export const addRecentAddress = async ({
  activePublicKey,
  address,
}: {
  activePublicKey: string;
  address: string;
}): Promise<{ recentAddresses: Array<string> }> => {
  return await sendMessageToBackground({
    activePublicKey,
    address,
    type: SERVICE_TYPES.ADD_RECENT_ADDRESS,
  });
};

export const loadRecentAddresses = async ({
  activePublicKey,
}: {
  activePublicKey: string;
}): Promise<{
  recentAddresses: Array<string>;
}> => {
  return await sendMessageToBackground({
    activePublicKey,
    type: SERVICE_TYPES.LOAD_RECENT_ADDRESSES,
  });
};

export const loadLastUsedAccount = async (): Promise<{
  lastUsedAccount: string;
}> => {
  return await sendMessageToBackground({
    activePublicKey: null,
    type: SERVICE_TYPES.LOAD_LAST_USED_ACCOUNT,
  });
};

type SignOutResponse =
  | { publicKey: string; applicationState: APPLICATION_STATE }
  | { error: string };

/**
 * Locks the wallet. Never rejects: resolves the background's reply when one
 * arrives, and `{ error }` when sending throws or no reply arrives at all
 * (`runtime.sendMessage` resolves `undefined` if the port closes first). Only
 * the background's own reply with an empty `publicKey` means the session is
 * locked, so there is no default that could read as one.
 */
export const signOut = async ({
  activePublicKey,
}: {
  activePublicKey: string;
}): Promise<SignOutResponse> => {
  try {
    const response = await sendMessageToBackground<SignOutResponse>({
      activePublicKey,
      type: SERVICE_TYPES.SIGN_OUT,
    });
    return response ?? { error: "No response from background" };
  } catch (e) {
    console.error(e);
    return { error: e instanceof Error ? e.message : String(e) };
  }
};

/**
 * Erases the wallet from the extension (lock screen → "Forgot password" →
 * "Reset wallet"), keeping app settings. Never rejects: resolves `{}` only
 * when the background replies that the wallet is erased, and `{ error }` when
 * it refuses or fails, when sending throws, or when no reply arrives at all
 * (`runtime.sendMessage` resolves `undefined` if the port closes first, e.g.
 * the MV3 service worker was terminated mid-reset). A missing reply leaves the
 * outcome unknown, so it is an error and the user can safely retry.
 */
export const resetWallet = async (): Promise<{ error?: string }> => {
  try {
    const response = await sendMessageToBackground<{ error?: string }>({
      activePublicKey: null,
      type: SERVICE_TYPES.RESET_WALLET,
    });
    return response ?? { error: "No response from background" };
  } catch (e) {
    console.error(e);
    return { error: e instanceof Error ? e.message : String(e) };
  }
};

export const showBackupPhrase = async ({
  activePublicKey,
  password,
  sourceId,
}: {
  activePublicKey: string | null;
  password: string;
  /** The phrase to reveal; the wallet's default phrase when omitted. */
  sourceId?: string;
}): Promise<{ mnemonicPhrase: string; error: string }> => {
  let response = { mnemonicPhrase: "", error: "" };
  try {
    response = await sendMessageToBackground({
      activePublicKey,
      password,
      sourceId,
      type: SERVICE_TYPES.SHOW_BACKUP_PHRASE,
    });
  } catch (e) {
    console.error(e);
  }

  return response;
};

export const revealSecretKey = async ({
  activePublicKey,
  accountId,
  password,
}: {
  activePublicKey: string | null;
  /** `Account.id`: two accounts can share a public key. */
  accountId: string;
  password: string;
}): Promise<{ secretKey: string; error: string }> => {
  let response = { secretKey: "", error: "" };
  try {
    response = await sendMessageToBackground({
      activePublicKey,
      accountId,
      password,
      type: SERVICE_TYPES.REVEAL_SECRET_KEY,
    });
  } catch (e) {
    console.error(e);
  }

  return response;
};

export const saveAllowList = async ({
  activePublicKey,
  domain,
  networkName,
}: {
  activePublicKey: string;
  domain: string;
  networkName: string;
}): Promise<{ allowList: AllowList }> => {
  let response = {
    allowList: DEFAULT_ALLOW_LIST,
  };

  try {
    response = await sendMessageToBackground({
      activePublicKey,
      domain,
      networkName,
      type: SERVICE_TYPES.SAVE_ALLOWLIST,
    });
  } catch (e) {
    console.error(e);
  }

  return response;
};

export const saveSettings = async ({
  activePublicKey,
  isDataSharingAllowed,
  isMemoValidationEnabled,
  isHideDustEnabled,
  isOpenSidebarByDefault,
  autoLockTimeoutMinutes,
}: {
  activePublicKey: string;
  isDataSharingAllowed: boolean;
  isMemoValidationEnabled: boolean;
  isHideDustEnabled: boolean;
  isOpenSidebarByDefault: boolean;
  autoLockTimeoutMinutes: AutoLockTimeoutMinutes;
}): Promise<SaveSettingsResponse> => {
  let response: SaveSettingsResponse = {
    allowList: DEFAULT_ALLOW_LIST,
    isDataSharingAllowed: false,
    networkDetails: MAINNET_NETWORK_DETAILS,
    networksList: DEFAULT_NETWORKS,
    isMemoValidationEnabled: true,
    isRpcHealthy: false,
    isSorobanPublicEnabled: false,
    isNonSSLEnabled: false,
    isHideDustEnabled: true,
    isOpenSidebarByDefault: false,
    autoLockTimeoutMinutes: DEFAULT_AUTO_LOCK_TIMEOUT_MINUTES,
  };

  try {
    const raw = await sendMessageToBackground<
      SaveSettingsResponse | { error: string }
    >({
      activePublicKey,
      isDataSharingAllowed,
      isMemoValidationEnabled,
      isHideDustEnabled,
      isOpenSidebarByDefault,
      autoLockTimeoutMinutes,
      type: SERVICE_TYPES.SAVE_SETTINGS,
    });

    if ("error" in raw && raw.error) {
      throw new Error(raw.error);
    }

    response = raw as SaveSettingsResponse;
  } catch (e) {
    console.error(e);
  }

  return response;
};

export const saveExperimentalFeatures = async ({
  activePublicKey,
  isExperimentalModeEnabled,
  isHashSigningEnabled,
  isNonSSLEnabled,
}: {
  activePublicKey: string;
  isExperimentalModeEnabled: boolean;
  isHashSigningEnabled: boolean;
  isNonSSLEnabled: boolean;
}): Promise<ExperimentalFeatures> => {
  let response = {
    isExperimentalModeEnabled: false,
    isHashSigningEnabled: false,
    isNonSSLEnabled: false,
    networkDetails: MAINNET_NETWORK_DETAILS,
    networksList: DEFAULT_NETWORKS,
    experimentalFeaturesState: SettingsState.IDLE,
    error: "",
  };

  try {
    response = await sendMessageToBackground({
      activePublicKey,
      isExperimentalModeEnabled,
      isHashSigningEnabled,
      isNonSSLEnabled,
      type: SERVICE_TYPES.SAVE_EXPERIMENTAL_FEATURES,
    });
  } catch (e) {
    console.error(e);
  }

  return response;
};

export const getBlockaidOverrideState = async (): Promise<string | null> => {
  // Only allow override state in dev mode
  if (!isDev) {
    return null;
  }

  const response = await sendMessageToBackground({
    activePublicKey: null,
    type: SERVICE_TYPES.GET_BLOCKAID_DEBUG_OVERRIDE,
  });

  if (response.error) {
    return null;
  }

  return response.overriddenBlockaidResponse ?? null;
};

export const saveBlockaidOverrideState = async ({
  overriddenBlockaidResponse,
}: {
  overriddenBlockaidResponse: string | null;
}): Promise<{ overriddenBlockaidResponse: string | null }> => {
  const response = await sendMessageToBackground({
    activePublicKey: null,
    overriddenBlockaidResponse,
    type: SERVICE_TYPES.SAVE_BLOCKAID_DEBUG_OVERRIDE,
  });

  if (response.error) {
    throw new Error(response.error);
  }

  return {
    overriddenBlockaidResponse: response.overriddenBlockaidResponse ?? null,
  };
};

export const changeNetwork = async ({
  activePublicKey,
  networkName,
}: {
  activePublicKey: string;
  networkName: string;
}): Promise<{ networkDetails: NetworkDetails; isRpcHealthy: boolean }> => {
  let networkDetails = MAINNET_NETWORK_DETAILS;
  let isRpcHealthy = false;
  let error = "";

  try {
    ({ networkDetails, isRpcHealthy, error } = await sendMessageToBackground({
      activePublicKey,
      networkName,
      type: SERVICE_TYPES.CHANGE_NETWORK,
    }));
  } catch (e) {
    console.error(e);
  }

  if (error) {
    throw new Error(error);
  }

  return { networkDetails, isRpcHealthy };
};

export const addCustomNetwork = async ({
  activePublicKey,
  networkDetails,
}: {
  activePublicKey: string;
  networkDetails: NetworkDetails;
}): Promise<{
  networksList: NetworkDetails[];
}> => {
  let response = {
    error: "",
    networksList: [] as NetworkDetails[],
  };

  try {
    response = await sendMessageToBackground({
      activePublicKey,
      networkDetails,
      type: SERVICE_TYPES.ADD_CUSTOM_NETWORK,
    });
  } catch (e) {
    console.error(e);
  }

  if (response.error) {
    throw new Error(response.error);
  }

  return response;
};

export const removeCustomNetwork = async ({
  activePublicKey,
  networkName,
}: {
  activePublicKey: string;
  networkName: string;
}) => {
  let response = {
    networkDetails: MAINNET_NETWORK_DETAILS,
    networksList: [] as NetworkDetails[],
    error: "",
  };

  try {
    response = await sendMessageToBackground({
      activePublicKey,
      networkName,
      type: SERVICE_TYPES.REMOVE_CUSTOM_NETWORK,
    });
  } catch (e) {
    console.error(e);
  }

  if (response.error) {
    throw new Error(response.error);
  }

  return response;
};

export const editCustomNetwork = async ({
  activePublicKey,
  networkDetails,
  networkIndex,
}: {
  activePublicKey: string;
  networkDetails: NetworkDetails;
  networkIndex: number;
}) => {
  let response = {
    networkDetails: MAINNET_NETWORK_DETAILS,
    networksList: [] as NetworkDetails[],
    error: "",
  };

  try {
    response = await sendMessageToBackground({
      activePublicKey,
      networkDetails,
      networkIndex,
      type: SERVICE_TYPES.EDIT_CUSTOM_NETWORK,
    });
  } catch (e) {
    console.error(e);
  }

  if (response.error) {
    throw new Error(response.error);
  }

  return response;
};

export const loadSettings = (): Promise<
  Settings &
    IndexerSettings &
    ExperimentalFeatures & { assetsLists: AssetsLists }
> =>
  sendMessageToBackground<
    Settings &
      IndexerSettings &
      ExperimentalFeatures & { assetsLists: AssetsLists }
  >({
    activePublicKey: null,
    type: SERVICE_TYPES.LOAD_SETTINGS,
  });

export const loadBackendSettings = async (): Promise<{
  isSorobanPublicEnabled: boolean;
  isRpcHealthy: boolean;
  userNotification: UserNotification;
}> => {
  return await sendMessageToBackground({
    activePublicKey: null,
    type: SERVICE_TYPES.LOAD_BACKEND_SETTINGS,
  });
};

export const getMemoRequiredAccounts = async ({
  activePublicKey,
}: {
  activePublicKey: string;
}) => {
  const resp = await sendMessageToBackground({
    activePublicKey,
    type: SERVICE_TYPES.GET_MEMO_REQUIRED_ACCOUNTS,
  });
  return resp;
};

export const addTokenId = async ({
  activePublicKey,
  publicKey,
  tokenId,
  network,
}: {
  activePublicKey: string;
  publicKey: string;
  tokenId: string;
  network: Networks;
}): Promise<{
  tokenIdList: string[];
}> => {
  let error = "";
  let tokenIdList = [] as string[];

  try {
    ({ tokenIdList, error } = await sendMessageToBackground({
      activePublicKey,
      publicKey,
      tokenId,
      network,
      type: SERVICE_TYPES.ADD_TOKEN_ID,
    }));
  } catch (e) {
    console.error(e);
  }

  if (error) {
    throw new Error(error);
  }

  return { tokenIdList };
};

export const getTokenIds = async ({
  activePublicKey,
  network,
}: {
  activePublicKey: string;
  network: NETWORKS;
}): Promise<string[]> => {
  const { tokenIdList, error } = await sendMessageToBackground({
    activePublicKey,
    type: SERVICE_TYPES.GET_TOKEN_IDS,
    network,
  });

  if (error) {
    return [];
  }

  return tokenIdList;
};

export const getEthenaLaunchBannerDismissed = async (): Promise<boolean> => {
  const { isDismissed, error } = await sendMessageToBackground({
    activePublicKey: null,
    type: SERVICE_TYPES.GET_ETHENA_LAUNCH_BANNER_DISMISSED,
  });

  if (error) {
    throw new Error(error);
  }

  return !!isDismissed;
};

export const dismissEthenaLaunchBanner = async (): Promise<{
  isDismissed: boolean;
}> => {
  const { isDismissed, error } = await sendMessageToBackground({
    activePublicKey: null,
    type: SERVICE_TYPES.DISMISS_ETHENA_LAUNCH_BANNER,
  });

  if (error) {
    throw new Error(error);
  }

  return { isDismissed: !!isDismissed };
};

export const saveThemePreference = async (
  themePreference: ThemePreference,
): Promise<ThemePreference> => {
  const { themePreference: saved, error } = await sendMessageToBackground({
    activePublicKey: null,
    type: SERVICE_TYPES.SAVE_THEME_PREFERENCE,
    themePreference,
  });

  if (error) {
    throw new Error(error);
  }

  return saved;
};

export const removeTokenId = async ({
  activePublicKey,
  contractId,
  network,
}: {
  activePublicKey: string;
  contractId: string;
  network: NETWORKS;
}): Promise<string[]> => {
  const resp = await sendMessageToBackground({
    type: SERVICE_TYPES.REMOVE_TOKEN_ID,
    contractId,
    network,
    activePublicKey,
  });
  return resp.tokenIdList;
};

export const addAssetsList = async ({
  activePublicKey,
  assetsList,
  network,
}: {
  activePublicKey: string;
  assetsList: AssetsListItem;
  network: NETWORKS;
}) => {
  let response = {
    error: "",
    assetsLists: {} as AssetsLists,
  };

  response = await sendMessageToBackground({
    type: SERVICE_TYPES.ADD_ASSETS_LIST,
    assetsList,
    network,
    activePublicKey,
  });

  return { assetsLists: response.assetsLists, error: response.error };
};

export const modifyAssetsList = async ({
  activePublicKey,
  assetsList,
  network,
  isDeleteAssetsList,
}: {
  activePublicKey: string;
  assetsList: AssetsListItem;
  network: NETWORKS;
  isDeleteAssetsList: boolean;
}) => {
  let response = {
    error: "",
    assetsLists: {} as AssetsLists,
  };

  response = await sendMessageToBackground({
    type: SERVICE_TYPES.MODIFY_ASSETS_LIST,
    assetsList,
    network,
    isDeleteAssetsList,
    activePublicKey,
  });

  return { assetsLists: response.assetsLists, error: response.error };
};

export const simulateSendCollectible = async (args: {
  collectionAddress: string;
  publicKey: string;
  params: {
    publicKey: string;
    destination: string;
    collectionAddress: string;
    tokenId: number;
  };
  networkDetails: NetworkDetails;
  transactionFee: string;
}): Promise<{
  ok: boolean;
  response: {
    preparedTransaction: string;
    simulationResponse: SorobanRpc.Api.SimulateTransactionSuccessResponse;
  };
}> => {
  const {
    collectionAddress,
    publicKey,
    params,
    networkDetails,
    transactionFee,
  } = args;
  if (!networkDetails.sorobanRpcUrl) {
    throw new SorobanRpcNotSupportedError();
  }
  const server = stellarSdkServer(
    networkDetails.networkUrl,
    networkDetails.networkPassphrase,
  );
  const Sdk = getSdk(networkDetails.networkPassphrase);
  const sourceAccount = await server.loadAccount(publicKey);
  const builder = new Sdk.TransactionBuilder(sourceAccount, {
    fee: xlmToStroop(transactionFee).toFixed(),
    networkPassphrase: networkDetails.networkPassphrase,
  });

  const sendCollectibleParams = [
    new Address(publicKey).toScVal(), // from
    new Address(params.destination).toScVal(), // to
    xdr.ScVal.scvU32(params.tokenId), // token id
  ];
  const transaction = transfer(
    collectionAddress,
    sendCollectibleParams,
    undefined,
    builder,
  );

  const simulationResponse = (await simulateTransaction({
    xdr: transaction.toXdr(),
    networkDetails: networkDetails,
  })) as {
    ok: boolean;
    response: {
      preparedTransaction: string;
      simulationResponse: SorobanRpc.Api.SimulateTransactionSuccessResponse;
    };
  };

  return simulationResponse;
};

export const simulateTokenTransfer = async (args: {
  address: string;
  publicKey: string;
  memo?: string;
  params: {
    publicKey: string;
    destination: string;
    amount: number;
  };
  networkDetails: NetworkDetails;
  transactionFee: string;
}): Promise<{
  ok: boolean;
  response: {
    preparedTransaction: string;
    simulationResponse: SorobanRpc.Api.SimulateTransactionSuccessResponse;
  };
}> => {
  const { address, publicKey, memo, params, networkDetails, transactionFee } =
    args;

  if (isCustomNetwork(networkDetails)) {
    if (!networkDetails.sorobanRpcUrl) {
      throw new SorobanRpcNotSupportedError();
    }
    const server = buildSorobanServer(
      networkDetails.sorobanRpcUrl,
      networkDetails.networkPassphrase,
    );
    const builder = await getNewTxBuilder(
      publicKey,
      networkDetails,
      server,
      xlmToStroop(transactionFee).toFixed(),
    );

    const transferParams = [
      new Address(publicKey).toScVal(), // from
      new Address(params.destination).toScVal(), // to (may be muxed address)
      new XdrLargeInt("i128", params.amount).toI128(), // amount
    ];
    const transaction = transfer(address, transferParams, memo, builder);
    // TODO: type narrow instead of cast
    const simulationResponse = (await server.simulateTransaction(
      transaction,
    )) as SorobanRpc.Api.SimulateTransactionSuccessResponse;

    const preparedTransaction = SorobanRpc.assembleTransaction(
      transaction,
      simulationResponse,
    )
      .build()
      .toXdr();

    return {
      ok: true,
      response: {
        simulationResponse,
        preparedTransaction,
      },
    };
  }

  // Build request body - ensure memo is a string (empty string if undefined/null for muxed addresses)
  const requestBody: {
    address: string;
    pub_key: string;
    memo: string;
    fee: string;
    params: {
      publicKey: string;
      destination: string;
      amount: number;
    };
    network_passphrase: string;
  } = {
    address,
    pub_key: publicKey,
    memo: memo || "", // Backend requires memo as string, use empty string if undefined
    fee: xlmToStroop(transactionFee).toFixed(),
    params,
    network_passphrase: networkDetails.networkPassphrase,
  };

  const options = {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(requestBody),
  };
  const res = await fetch(`${INDEXER_URL}/simulate-token-transfer`, options);
  const response = await res.json();
  return {
    ok: res.ok,
    response,
  };
};

export const simulateTransaction = async (args: {
  xdr: string;
  networkDetails: NetworkDetails;
}) => {
  const { xdr, networkDetails } = args;
  const options = {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      xdr,
      network_passphrase: networkDetails.networkPassphrase,
    }),
  };
  const res = await fetch(`${INDEXER_URL}/simulate-tx`, options);
  // The backend answers a rejected simulation with a 400 whose body is plain
  // text (its error message, then the stack), so a failure is returned as
  // that text: parsing it as JSON would throw, and the reason would be lost.
  if (!res.ok) {
    return {
      ok: false,
      response: await res.text(),
    };
  }
  return {
    ok: true,
    response: await res.json(),
  };
};

export const getIsAccountMismatch = async ({
  activePublicKey,
}: {
  activePublicKey: string;
}) => {
  let response = {
    error: "",
    isAccountMismatch: false,
  };

  response = await sendMessageToBackground({
    type: SERVICE_TYPES.GET_IS_ACCOUNT_MISMATCH,
    activePublicKey,
  });

  if (response.error) {
    throw new Error(response.error);
  }

  return {
    isAccountMismatch: response.isAccountMismatch,
    error: response.error,
  };
};

/**
 * Hidden assets for an account on a network. Defaults to the active account.
 */
export const getHiddenAssets = async ({
  activePublicKey,
  network,
  publicKey = activePublicKey,
}: {
  activePublicKey: string;
  network: string;
  publicKey?: string;
}) => {
  let response = {
    error: "",
    hiddenAssets: {} as Record<IssuerKey, AssetVisibility>,
  };

  response = await sendMessageToBackground({
    type: SERVICE_TYPES.GET_HIDDEN_ASSETS,
    activePublicKey,
    publicKey,
    network,
  });

  return { hiddenAssets: response.hiddenAssets || {}, error: response.error };
};

/**
 * Hides or shows an asset for the active account on a network.
 */
export const changeAssetVisibility = async ({
  assetIssuer,
  assetVisibility,
  activePublicKey,
  network,
}: {
  assetIssuer: IssuerKey;
  assetVisibility: AssetVisibility;
  activePublicKey: string;
  network: string;
}) => {
  let response = {
    error: "",
    hiddenAssets: {} as Record<IssuerKey, AssetVisibility>,
  };

  response = await sendMessageToBackground({
    type: SERVICE_TYPES.CHANGE_ASSET_VISIBILITY,
    assetVisibility: {
      issuer: assetIssuer,
      visibility: assetVisibility,
    },
    activePublicKey,
    publicKey: activePublicKey,
    network,
  });

  return { hiddenAssets: response.hiddenAssets, error: response.error };
};

export const addCollectible = async ({
  publicKey,
  network,
  collectibleContractAddress,
  collectibleTokenId,
}: {
  publicKey: string;
  network: string;
  collectibleContractAddress: string;
  collectibleTokenId: string;
}) => {
  let response = {
    error: "",
    collectiblesList: [] as CollectibleContract[],
  };

  try {
    response = await sendMessageToBackground({
      type: SERVICE_TYPES.ADD_COLLECTIBLE,
      activePublicKey: publicKey,
      publicKey,
      network,
      collectibleContractAddress,
      collectibleTokenId,
    });
  } catch (e) {
    console.error(e);
  }

  return response;
};

export const getCollectibles = async ({
  publicKey,
  network,
}: {
  publicKey: string;
  network: string;
}) => {
  let response = {
    error: "",
    collectiblesList: [] as CollectibleContract[],
  };

  try {
    response = await sendMessageToBackground({
      type: SERVICE_TYPES.GET_COLLECTIBLES,
      activePublicKey: publicKey,
      publicKey,
      network,
    });
  } catch (e) {
    console.error(e);
  }

  return response;
};

/**
 * Hides or shows a collectible for the active account on a network.
 */
export const changeCollectibleVisibility = async ({
  collectibleKey,
  collectibleVisibility,
  activePublicKey,
  network,
}: {
  collectibleKey: string;
  collectibleVisibility: AssetVisibility;
  activePublicKey: string;
  network: string;
}) => {
  const response = await sendMessageToBackground({
    type: SERVICE_TYPES.CHANGE_COLLECTIBLE_VISIBILITY,
    collectibleVisibility: {
      collectible: collectibleKey,
      visibility: collectibleVisibility,
    },
    activePublicKey,
    publicKey: activePublicKey,
    network,
  });

  return {
    hiddenCollectibles: response?.hiddenCollectibles || {},
    error: response?.error || "",
  };
};

export const getHiddenCollectibles = async ({
  activePublicKey,
  network,
}: {
  activePublicKey: string;
  network: string;
}) => {
  const response = await sendMessageToBackground({
    type: SERVICE_TYPES.GET_HIDDEN_COLLECTIBLES,
    activePublicKey,
    publicKey: activePublicKey,
    network,
  });

  return {
    hiddenCollectibles: response?.hiddenCollectibles || {},
    error: response?.error || "",
  };
};

export const markQueueActive = async ({
  uuid,
  isActive,
}: {
  uuid: string;
  isActive: boolean;
}): Promise<void> => {
  try {
    await sendMessageToBackground({
      activePublicKey: null,
      uuid,
      isActive,
      type: SERVICE_TYPES.MARK_QUEUE_ACTIVE,
    });
  } catch (e) {
    console.error(e);
  }
};

export const rejectSigningRequest = async ({
  uuid,
}: {
  uuid: string;
}): Promise<void> => {
  try {
    await sendMessageToBackground({
      activePublicKey: null,
      uuid,
      type: SERVICE_TYPES.REJECT_SIGNING_REQUEST,
    });
  } catch (e) {
    console.error(e);
  }
};

export const getRecentProtocols = async (): Promise<RecentProtocolEntry[]> => {
  const { recentProtocols, error } = await sendMessageToBackground({
    activePublicKey: null,
    type: SERVICE_TYPES.GET_RECENT_PROTOCOLS,
  });

  if (error) {
    return [];
  }

  return recentProtocols || [];
};

export const addRecentProtocol = async (
  websiteUrl: string,
): Promise<RecentProtocolEntry[]> => {
  const { recentProtocols, error } = await sendMessageToBackground({
    activePublicKey: null,
    websiteUrl,
    type: SERVICE_TYPES.ADD_RECENT_PROTOCOL,
  });

  if (error) {
    throw new Error(error);
  }

  return recentProtocols || [];
};

export const clearRecentProtocols = async (): Promise<
  RecentProtocolEntry[]
> => {
  const { recentProtocols, error } = await sendMessageToBackground({
    activePublicKey: null,
    type: SERVICE_TYPES.CLEAR_RECENT_PROTOCOLS,
  });

  if (error) {
    throw new Error(error);
  }

  return recentProtocols || [];
};

export const getHasSeenDiscoverWelcome = async (): Promise<boolean> => {
  const { hasSeenDiscoverWelcome, error } = await sendMessageToBackground({
    activePublicKey: null,
    type: SERVICE_TYPES.GET_DISCOVER_WELCOME_SEEN,
  });

  if (error) {
    throw new Error(error);
  }

  return !!hasSeenDiscoverWelcome;
};

export const dismissDiscoverWelcome = async (): Promise<boolean> => {
  const { hasSeenDiscoverWelcome, error } = await sendMessageToBackground({
    activePublicKey: null,
    type: SERVICE_TYPES.DISMISS_DISCOVER_WELCOME,
  });

  if (error) {
    throw new Error(error);
  }

  return !!hasSeenDiscoverWelcome;
};

export const getHasSeenEarnIntro = async (): Promise<boolean> => {
  const { hasSeenEarnIntro, error } = await sendMessageToBackground({
    activePublicKey: null,
    type: SERVICE_TYPES.GET_EARN_INTRO_SEEN,
  });

  if (error) {
    throw new Error(error);
  }

  return !!hasSeenEarnIntro;
};

export const dismissEarnIntro = async (): Promise<boolean> => {
  const { hasSeenEarnIntro, error } = await sendMessageToBackground({
    activePublicKey: null,
    type: SERVICE_TYPES.DISMISS_EARN_INTRO,
  });

  if (error) {
    throw new Error(error);
  }

  return !!hasSeenEarnIntro;
};

// True once per eligible wallet: the background flips pending to seen as it
// answers, so only the first surface to ask shows the announcement.
export const claimRebrandAnnouncement = async (): Promise<boolean> => {
  const { shouldShowRebrandAnnouncement, error } =
    await sendMessageToBackground({
      activePublicKey: null,
      type: SERVICE_TYPES.CLAIM_REBRAND_ANNOUNCEMENT,
    });

  if (error) {
    throw new Error(error);
  }

  return Boolean(shouldShowRebrandAnnouncement);
};

// True once per eligible wallet, like the rebrand announcement above: the
// background flips pending to seen as it answers.
export const claimEthenaLaunchPromo = async (): Promise<boolean> => {
  const { shouldShowEthenaLaunchPromo, error } = await sendMessageToBackground({
    activePublicKey: null,
    type: SERVICE_TYPES.CLAIM_ETHENA_LAUNCH_PROMO,
  });

  if (error) {
    throw new Error(error);
  }

  return Boolean(shouldShowEthenaLaunchPromo);
};

export const getCachedSwapTopTokens = async (
  network: string,
): Promise<{ tokens: TrendingAsset[]; updatedAt: number } | null> => {
  const { cachedSwapTopTokens, error } = await sendMessageToBackground({
    activePublicKey: null,
    type: SERVICE_TYPES.GET_CACHED_SWAP_TOP_TOKENS,
    network,
  });

  if (error) {
    throw new Error(error);
  }

  return cachedSwapTopTokens || null;
};

export const cacheSwapTopTokens = async (
  network: string,
  tokens: TrendingAsset[],
): Promise<void> => {
  const { error } = await sendMessageToBackground({
    activePublicKey: null,
    type: SERVICE_TYPES.CACHE_SWAP_TOP_TOKENS,
    network,
    tokens,
  });

  if (error) {
    throw new Error(error);
  }
};
