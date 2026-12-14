import browser from "webextension-polyfill";
import { Store } from "redux";
import {
  ResponseQueue,
  ServiceMessageRequest,
  TransactionQueue,
  BlobQueue,
  EntryQueue,
  TokenQueue,
  SignTransactionResponse,
  SignBlobResponse,
  SignAuthEntryResponse,
  AddTokenResponse,
  RequestAccessResponse,
  SetAllowedStatusResponse,
  RejectAccessResponse,
  RejectTransactionResponse,
  SignedHwPayloadResponse,
  MarkQueueActiveMessage,
  OpenSidebarMessage,
} from "@shared/api/types/message-request";
import {
  SERVICE_TYPES,
  DEV_SERVER,
  DEV_SERVER_URL,
} from "@shared/constants/services";
import { DataStorageAccess } from "background/helpers/dataStorageAccess";
import { getAnalyticsUserId } from "background/helpers/analyticsUserId";
import { KeyManager } from "@stellar/typescript-wallet-sdk-km";
import { SessionTimer } from "background/helpers/session";
import { publicKeySelector } from "background/ducks/session";
import {
  startQueueCleanup,
  activeQueueUuids,
  sidebarQueueUuids,
} from "background/helpers/queueCleanup";
import { notifySidebarConnected } from "background/helpers/sidebarHandoff";

import { fundAccount } from "./handlers/fundAccount";
import { createAccount } from "./handlers/createAccount";
import { addAccount } from "./handlers/addAccount";
import { importAccount } from "./handlers/importAccount";
import { importHardwareWallet } from "./handlers/importHardwareWallet";
import { makeAccountActive } from "./handlers/makeAccountActive";
import { updateAccountName } from "./handlers/updateAccountName";
import { addCustomNetwork } from "./handlers/addCustomNetwork";
import { removeCustomNetwork } from "./handlers/removeCustomNetwork";
import { editCustomNetwork } from "./handlers/editCustomNetwork";
import { changeNetwork } from "./handlers/changeNetwork";
import { loadAccount } from "./handlers/loadAccount";
import { getMnemonicPhrase } from "./handlers/getMnemonicPhrase";
import { confirmMnemonicPhrase } from "./handlers/confirmMnemonicPhrase";
import { confirmMigratedMnemonicPhrase } from "./handlers/confirmMigratedMnemonicPhrase";
import { recoverAccount } from "./handlers/recoverAccount";
import { recoverAccountFromSecretKey } from "./handlers/recoverAccountFromSecretKey";
import { showBackupPhrase } from "./handlers/showBackupPhrase";
import { revealSecretKey } from "./handlers/revealSecretKey";
import { confirmPassword } from "./handlers/confirmPassword";
import { grantAccess } from "./handlers/grantAccess";
import { rejectAccess } from "./handlers/rejectAccess";
import { handleSignedHwPayload } from "./handlers/handleSignedHwPayload";
import { addToken } from "./handlers/addToken";
import { signTransaction } from "./handlers/signTransaction";
import { signBlob } from "./handlers/signBlob";
import { signAuthEntry } from "./handlers/signAuthEntry";
import { rejectTransaction } from "./handlers/rejectTransaction";
import { rejectSigningRequest } from "./handlers/rejectSigningRequest";
import { signFreighterTransaction } from "./handlers/signFreighterTransaction";
import { addRecentAddress } from "./handlers/addRecentAddress";
import { loadRecentAddresses } from "./handlers/loadRecentAddresses";
import { loadLastUsedAccount } from "./handlers/loadLastAccountUsed";
import { signOut } from "./handlers/signOut";
import { resetWallet } from "./handlers/resetWallet";
import { saveAllowList } from "./handlers/saveAllowList";
import { saveSettings } from "./handlers/saveSettings";
import { userActivity } from "./handlers/userActivity";
import { saveExperimentalFeatures } from "./handlers/saveExperimentalFeatures";
import { loadSettings } from "./handlers/loadSettings";
import { getCachedAssetIconList } from "./handlers/getCachedAssetIconList";
import { getCachedAssetIcon } from "./handlers/getCachedAssetIcons";
import { cacheAssetIcon } from "./handlers/cacheAssetIcon";
import { getCachedAssetDomain } from "./handlers/getCachedDomain";
import { cacheAssetDomain } from "./handlers/cacheAssetDomain";
import { getMemoRequiredAccounts } from "./handlers/getMemoRequiredAccounts";
import { resetExperimentalData } from "./handlers/resetExperimentalData";
import { addTokenId } from "./handlers/addTokenId";
import { getTokenIds } from "./handlers/getTokenIds";
import { removeTokenId } from "./handlers/removeTokenId";
import { getMigratableAccounts } from "./handlers/getMigratableAccounts";
import { getMigratedMnemonicPhrase } from "./handlers/getMigratedMnemonicPhrase";
import { generateRecoveryPhrase } from "./handlers/generateRecoveryPhrase";
import { clearPendingRecoveryPhrase } from "./handlers/clearPendingRecoveryPhrase";
import { addRecoveryPhraseSource } from "./handlers/addRecoveryPhraseSource";
import { importRecoveryPhrase } from "./handlers/importRecoveryPhrase";
import { discoverPhraseAccounts } from "./handlers/discoverPhraseAccounts";
import { migrateAccounts } from "./handlers/migrateAccounts";
import { addAssetsList } from "./handlers/addAssetsList";
import { modifyAssetsList } from "./handlers/modifyAssetsList";
import { getIsAccountMismatch } from "./handlers/getIsAccountMismatch";
import { changeAssetVisibility } from "./handlers/changeAssetVisibility";
import { getHiddenAssets } from "./handlers/getHiddenAssets";
import { getEthenaLaunchBannerDismissed } from "./handlers/getEthenaLaunchBannerDismissed";
import { dismissEthenaLaunchBanner } from "./handlers/dismissEthenaLaunchBanner";
import { saveThemePreference } from "./handlers/saveThemePreference";
import { loadBackendSettings } from "./handlers/loadBackendSettings";
import { saveBlockaidOverrideState } from "./handlers/saveDebugOverride";
import { getBlockaidOverrideState } from "./handlers/getDebugOverride";
import { addCollectible } from "./handlers/addCollectible";
import { getCollectibles } from "./handlers/getCollectibles";
import { changeCollectibleVisibility } from "./handlers/changeCollectibleVisibility";
import { getHiddenCollectibles } from "./handlers/getHiddenCollectibles";
import { getRecentProtocols } from "./handlers/getRecentProtocols";
import { addRecentProtocol } from "./handlers/addRecentProtocol";
import { clearRecentProtocols } from "./handlers/clearRecentProtocols";
import { getDiscoverWelcomeSeen } from "./handlers/getDiscoverWelcomeSeen";
import { dismissDiscoverWelcome } from "./handlers/dismissDiscoverWelcome";
import { getEarnIntroSeen } from "./handlers/getEarnIntroSeen";
import { dismissEarnIntro } from "./handlers/dismissEarnIntro";
import { claimRebrandAnnouncement } from "./handlers/claimRebrandAnnouncement";
import { claimEthenaLaunchPromo } from "./handlers/claimEthenaLaunchPromo";
import { callBackendV2 } from "background/helpers/callBackendV2";
import { getCachedSwapTopTokens } from "./handlers/getCachedSwapTopTokens";
import { cacheSwapTopTokens } from "./handlers/cacheSwapTopTokens";

const numOfPublicKeysToCheck = 5;
const phraseImportDiscoveryDepth = 50;

let sidebarWindowId: number | null = null;

export const getSidebarWindowId = (): number | null => sidebarWindowId;
export const setSidebarWindowId = (id: number) => {
  sidebarWindowId = id;
  // A request may be waiting for a sidebar it just opened.
  notifySidebarConnected(id);
};
export const clearSidebarWindowId = () => {
  sidebarWindowId = null;
};

export const responseQueue: ResponseQueue<
  | RequestAccessResponse
  | SignTransactionResponse
  | SignBlobResponse
  | SignAuthEntryResponse
  | AddTokenResponse
  | SetAllowedStatusResponse
  | RejectAccessResponse
  | RejectTransactionResponse
  | SignedHwPayloadResponse
> = [];
export const transactionQueue: TransactionQueue = [];
export const tokenQueue: TokenQueue = [];
export const blobQueue: BlobQueue = [];
export const authEntryQueue: EntryQueue = [];

// Start periodic cleanup of expired queue items
startQueueCleanup({
  responseQueue,
  transactionQueue,
  tokenQueue,
  blobQueue,
  authEntryQueue,
});

/*
  Messages that skip the active-key mismatch check. None of them act on the
  active key: signing out is safe whichever account is active, and the rest
  target an explicit account id, source or new key. Account-changing messages
  run one at a time, so one queued behind an import or switch from another
  surface sees the new active key, and refusing it would only drop the
  request (a refused sign-out leaves the wallet unlocked).
*/
const ACTIVE_KEY_INDEPENDENT_SERVICE_TYPES: ReadonlySet<SERVICE_TYPES> =
  new Set([
    SERVICE_TYPES.GET_IS_ACCOUNT_MISMATCH,
    SERVICE_TYPES.SIGN_OUT,
    SERVICE_TYPES.UPDATE_ACCOUNT_NAME,
    SERVICE_TYPES.MAKE_ACCOUNT_ACTIVE,
    SERVICE_TYPES.ADD_ACCOUNT,
    SERVICE_TYPES.IMPORT_ACCOUNT,
    SERVICE_TYPES.IMPORT_HARDWARE_WALLET,
    SERVICE_TYPES.ADD_RECOVERY_PHRASE_SOURCE,
    SERVICE_TYPES.IMPORT_RECOVERY_PHRASE,
  ]);

export const popupMessageListener = (
  request: ServiceMessageRequest,
  sessionStore: Store,
  localStore: DataStorageAccess,
  keyManager: KeyManager,
  sessionTimer: SessionTimer,
  sender: { tab?: unknown; id?: string; url?: string },
) => {
  const currentState = sessionStore.getState();
  const publicKey = publicKeySelector(currentState);

  // Content scripts (dapp pages) carry `sender.tab` with a non-extension
  // `sender.url`. Extension pages may also carry `sender.tab` when they
  // live in their own tab/window (e.g. dApp-spawned signing popups
  // created via `browser.windows.create`, fullscreen mode); those still
  // have an extension-origin `sender.url`. So the right check is:
  // `sender.id` matches our extension AND either there is no tab
  // (browser-action popup, sidepanel) OR the URL is on our extension
  // origin (popup window, options page, fullscreen).
  const extensionOrigin = browser?.runtime?.getURL?.("") ?? "";
  const isFromOwnExtension = !sender.id || sender.id === browser?.runtime?.id;
  const isExtensionUrl =
    !!extensionOrigin &&
    typeof sender.url === "string" &&
    sender.url.startsWith(extensionOrigin);
  const isFromExtensionPage =
    isFromOwnExtension && (!sender.tab || isExtensionUrl);

  // Under the webpack dev server the popup relays through the content script,
  // so the message arrives with a dev-server tab sender and
  // isFromExtensionPage is false. Scope that carve-out to the dev-server
  // origin (DEV_SERVER_URL, injected at build time and empty in production)
  // rather than trusting every dev-mode tab: with DEV_EXTENSION on, the
  // content script forwards arbitrary internal service types from any visited
  // page, so a bare `!DEV_SERVER` gate would let any page reach dev-only
  // handlers while the wallet is unlocked.
  const isFromDevServer =
    !!DEV_SERVER &&
    !!DEV_SERVER_URL &&
    typeof sender.url === "string" &&
    sender.url.startsWith(DEV_SERVER_URL);

  if (
    request.activePublicKey &&
    request.activePublicKey !== publicKey &&
    !ACTIVE_KEY_INDEPENDENT_SERVICE_TYPES.has(request.type)
  ) {
    return { error: "Public key does not match active public key" };
  }

  switch (request.type) {
    case SERVICE_TYPES.FUND_ACCOUNT: {
      return fundAccount({ request, localStore });
    }
    case SERVICE_TYPES.CREATE_ACCOUNT: {
      // With `isOverwritingAccount` this clears the wallet without a password,
      // so only our own pages may send it: dev builds forward any type from
      // any page (see `isFromDevServer` above).
      if (!isFromExtensionPage && !isFromDevServer) {
        return { error: "Unauthorized" };
      }
      return createAccount({
        request,
        localStore,
        sessionStore,
        keyManager,
        sessionTimer,
      });
    }
    case SERVICE_TYPES.ADD_ACCOUNT: {
      return addAccount({
        request,
        localStore,
        sessionStore,
        keyManager,
        sessionTimer,
      });
    }
    case SERVICE_TYPES.GENERATE_RECOVERY_PHRASE: {
      // A new phrase is generated and held only for our own pages (and the
      // dev-server popup, which relays through the content script).
      if (!isFromExtensionPage && !isFromDevServer) {
        return { error: "Unauthorized" };
      }
      return generateRecoveryPhrase({ sessionStore });
    }
    case SERVICE_TYPES.ADD_RECOVERY_PHRASE_SOURCE: {
      // Same gate as GENERATE_RECOVERY_PHRASE.
      if (!isFromExtensionPage && !isFromDevServer) {
        return { error: "Unauthorized" };
      }
      return addRecoveryPhraseSource({
        request,
        localStore,
        sessionStore,
        keyManager,
        sessionTimer,
      });
    }
    case SERVICE_TYPES.CLEAR_PENDING_RECOVERY_PHRASE: {
      // Same gate as GENERATE_RECOVERY_PHRASE.
      if (!isFromExtensionPage && !isFromDevServer) {
        return { error: "Unauthorized" };
      }
      return clearPendingRecoveryPhrase({ request, sessionStore });
    }
    case SERVICE_TYPES.DISCOVER_PHRASE_ACCOUNTS: {
      // Off the lock and read-only, but it fans out to Horizon, so only our
      // own pages may start it.
      if (!isFromExtensionPage && !isFromDevServer) {
        return { error: "Unauthorized" };
      }
      return discoverPhraseAccounts({
        request,
        localStore,
        discoveryDepth: phraseImportDiscoveryDepth,
      });
    }
    case SERVICE_TYPES.IMPORT_RECOVERY_PHRASE: {
      // Same gate as GENERATE_RECOVERY_PHRASE.
      if (!isFromExtensionPage && !isFromDevServer) {
        return { error: "Unauthorized" };
      }
      return importRecoveryPhrase({
        request,
        localStore,
        sessionStore,
        keyManager,
        sessionTimer,
        discoveryDepth: phraseImportDiscoveryDepth,
      });
    }
    case SERVICE_TYPES.IMPORT_ACCOUNT: {
      return importAccount({
        request,
        localStore,
        sessionStore,
        keyManager,
        sessionTimer,
      });
    }
    case SERVICE_TYPES.IMPORT_HARDWARE_WALLET: {
      return importHardwareWallet({
        request,
        localStore,
        sessionStore,
        sessionTimer,
      });
    }
    case SERVICE_TYPES.MAKE_ACCOUNT_ACTIVE: {
      return makeAccountActive({
        request,
        localStore,
        sessionStore,
      });
    }
    case SERVICE_TYPES.UPDATE_ACCOUNT_NAME: {
      return updateAccountName({
        request,
        localStore,
        sessionStore,
      });
    }
    case SERVICE_TYPES.ADD_CUSTOM_NETWORK: {
      return addCustomNetwork({
        request,
        localStore,
      });
    }
    case SERVICE_TYPES.REMOVE_CUSTOM_NETWORK: {
      return removeCustomNetwork({
        request,
        localStore,
      });
    }
    case SERVICE_TYPES.EDIT_CUSTOM_NETWORK: {
      return editCustomNetwork({
        request,
        localStore,
      });
    }
    case SERVICE_TYPES.CHANGE_NETWORK: {
      return changeNetwork({
        request,
        localStore,
      });
    }
    case SERVICE_TYPES.LOAD_ACCOUNT: {
      return loadAccount({
        localStore,
        sessionStore,
      });
    }
    case SERVICE_TYPES.GET_MNEMONIC_PHRASE: {
      return getMnemonicPhrase({
        request,
        localStore,
        sessionStore,
        keyManager,
      });
    }
    case SERVICE_TYPES.CONFIRM_MNEMONIC_PHRASE: {
      return confirmMnemonicPhrase({
        request,
        localStore,
        sessionStore,
      });
    }
    case SERVICE_TYPES.CONFIRM_MIGRATED_MNEMONIC_PHRASE: {
      return confirmMigratedMnemonicPhrase({
        request,
        sessionStore,
      });
    }
    case SERVICE_TYPES.RECOVER_ACCOUNT: {
      // Recovery replaces the whole wallet and has no password to verify, so
      // only our own pages may send it: dev builds forward any type from any
      // page (see `isFromDevServer` above).
      if (!isFromExtensionPage && !isFromDevServer) {
        return { error: "Unauthorized" };
      }
      return recoverAccount({
        request,
        sessionStore,
        localStore,
        keyManager,
        sessionTimer,
        numOfPublicKeysToCheck,
      });
    }
    case SERVICE_TYPES.RECOVER_ACCOUNT_FROM_SECRET_KEY: {
      // Same as RECOVER_ACCOUNT: this replaces the wallet with the submitted
      // key and has no password to verify.
      if (!isFromExtensionPage && !isFromDevServer) {
        return { error: "Unauthorized" };
      }
      return recoverAccountFromSecretKey({
        request,
        sessionStore,
        localStore,
        keyManager,
        sessionTimer,
      });
    }
    case SERVICE_TYPES.SHOW_BACKUP_PHRASE: {
      // The recovery phrase leaves the background only for our own pages
      // (and the dev-server popup, which relays through the content script).
      if (!isFromExtensionPage && !isFromDevServer) {
        return { error: "Unauthorized" };
      }
      return showBackupPhrase({
        request,
        sessionStore,
        localStore,
        keyManager,
        sessionTimer,
      });
    }
    case SERVICE_TYPES.REVEAL_SECRET_KEY: {
      // A secret key leaves the background only for our own pages
      // (and the dev-server popup, which relays through the content script).
      if (!isFromExtensionPage && !isFromDevServer) {
        return { error: "Unauthorized" };
      }
      return revealSecretKey({
        request,
        localStore,
        keyManager,
      });
    }
    case SERVICE_TYPES.CONFIRM_PASSWORD: {
      return confirmPassword({
        request,
        sessionStore,
        localStore,
        keyManager,
        sessionTimer,
      });
    }
    case SERVICE_TYPES.GRANT_ACCESS: {
      return grantAccess({
        request,
        sessionStore,
        localStore,
        responseQueue,
      });
    }
    case SERVICE_TYPES.REJECT_ACCESS: {
      return rejectAccess({
        request,
        responseQueue,
      });
    }
    case SERVICE_TYPES.HANDLE_SIGNED_HW_PAYLOAD: {
      return handleSignedHwPayload({
        request,
        responseQueue,
        sessionTimer,
      });
    }
    case SERVICE_TYPES.ADD_TOKEN: {
      return addToken({
        request,
        localStore,
        sessionStore,
        tokenQueue,
        responseQueue,
      });
    }
    case SERVICE_TYPES.SIGN_TRANSACTION: {
      return signTransaction({
        request,
        localStore,
        sessionStore,
        responseQueue,
        transactionQueue,
      });
    }
    case SERVICE_TYPES.SIGN_BLOB: {
      return signBlob({
        request,
        localStore,
        sessionStore,
        responseQueue,
        blobQueue,
      });
    }
    case SERVICE_TYPES.SIGN_AUTH_ENTRY: {
      return signAuthEntry({
        request,
        localStore,
        sessionStore,
        responseQueue,
        authEntryQueue,
      });
    }
    case SERVICE_TYPES.REJECT_TRANSACTION: {
      return rejectTransaction({
        request,
        responseQueue,
        transactionQueue,
      });
    }
    case SERVICE_TYPES.REJECT_SIGNING_REQUEST: {
      if (!isFromExtensionPage) return { error: "Unauthorized" };
      return rejectSigningRequest({
        request,
        responseQueue,
        transactionQueue,
        blobQueue,
        authEntryQueue,
        tokenQueue,
      });
    }
    case SERVICE_TYPES.SIGN_FREIGHTER_TRANSACTION: {
      return signFreighterTransaction({
        request,
        localStore,
        sessionStore,
      });
    }
    case SERVICE_TYPES.SIGN_FREIGHTER_SOROBAN_TRANSACTION: {
      return signFreighterTransaction({
        request,
        localStore,
        sessionStore,
      });
    }
    case SERVICE_TYPES.ADD_RECENT_ADDRESS: {
      return addRecentAddress({
        request,
        localStore,
      });
    }
    case SERVICE_TYPES.LOAD_RECENT_ADDRESSES: {
      return loadRecentAddresses({
        localStore,
      });
    }
    case SERVICE_TYPES.LOAD_LAST_USED_ACCOUNT: {
      return loadLastUsedAccount({
        localStore,
      });
    }
    case SERVICE_TYPES.SIGN_OUT: {
      return signOut({
        localStore,
        sessionStore,
        sessionTimer,
      });
    }
    case SERVICE_TYPES.RESET_WALLET: {
      // Erases the wallet, so only our own extension pages may call it.
      // Production content scripts never forward internal types, but DEV
      // builds forward any type from any page (see `isFromDevServer` above).
      if (!isFromExtensionPage && !isFromDevServer) {
        return { error: "Unauthorized" };
      }
      return resetWallet({ localStore, sessionStore, sessionTimer });
    }
    case SERVICE_TYPES.SAVE_ALLOWLIST: {
      return saveAllowList({
        request,
        localStore,
        sessionStore,
      });
    }
    case SERVICE_TYPES.SAVE_SETTINGS: {
      return saveSettings({
        request,
        localStore,
        sessionStore,
        sessionTimer,
      });
    }
    case SERVICE_TYPES.SAVE_EXPERIMENTAL_FEATURES: {
      return saveExperimentalFeatures({
        request,
        localStore,
      });
    }
    case SERVICE_TYPES.LOAD_SETTINGS: {
      return loadSettings({
        localStore,
      });
    }
    case SERVICE_TYPES.LOAD_BACKEND_SETTINGS: {
      return loadBackendSettings({ localStore, sessionStore });
    }
    case SERVICE_TYPES.SAVE_BLOCKAID_DEBUG_OVERRIDE: {
      return saveBlockaidOverrideState({
        request,
        localStore,
      });
    }
    case SERVICE_TYPES.GET_CACHED_ASSET_ICON_LIST: {
      return getCachedAssetIconList({
        localStore,
      });
    }
    case SERVICE_TYPES.GET_CACHED_ASSET_ICON: {
      return getCachedAssetIcon({
        request,
        localStore,
      });
    }
    case SERVICE_TYPES.CACHE_ASSET_ICON: {
      return cacheAssetIcon({
        request,
        localStore,
      });
    }
    case SERVICE_TYPES.GET_CACHED_ASSET_DOMAIN: {
      return getCachedAssetDomain({
        request,
        localStore,
      });
    }
    case SERVICE_TYPES.CACHE_ASSET_DOMAIN: {
      return cacheAssetDomain({
        request,
        localStore,
      });
    }
    case SERVICE_TYPES.GET_MEMO_REQUIRED_ACCOUNTS: {
      return getMemoRequiredAccounts();
    }
    case SERVICE_TYPES.RESET_EXP_DATA: {
      return resetExperimentalData({
        localStore,
        sessionStore,
      });
    }
    case SERVICE_TYPES.ADD_TOKEN_ID: {
      return addTokenId({
        request,
        localStore,
      });
    }
    case SERVICE_TYPES.GET_TOKEN_IDS: {
      return getTokenIds({
        request,
        localStore,
      });
    }
    case SERVICE_TYPES.REMOVE_TOKEN_ID: {
      return removeTokenId({
        request,
        localStore,
      });
    }
    case SERVICE_TYPES.GET_MIGRATABLE_ACCOUNTS: {
      return getMigratableAccounts({
        localStore,
        sessionStore,
        numOfPublicKeysToCheck,
      });
    }
    case SERVICE_TYPES.GET_MIGRATED_MNEMONIC_PHRASE: {
      // The migrated recovery phrase leaves the background only for our own
      // pages (and the dev-server popup, which relays through the content
      // script).
      if (!isFromExtensionPage && !isFromDevServer) {
        return { error: "Unauthorized" };
      }
      return getMigratedMnemonicPhrase({
        sessionStore,
      });
    }
    case SERVICE_TYPES.MIGRATE_ACCOUNTS: {
      return migrateAccounts({
        request,
        localStore,
        sessionStore,
        keyManager,
        sessionTimer,
      });
    }
    case SERVICE_TYPES.ADD_ASSETS_LIST: {
      return addAssetsList({
        request,
        localStore,
      });
    }
    case SERVICE_TYPES.MODIFY_ASSETS_LIST: {
      return modifyAssetsList({
        request,
        localStore,
      });
    }
    case SERVICE_TYPES.GET_IS_ACCOUNT_MISMATCH: {
      return getIsAccountMismatch({
        request,
        sessionStore,
      });
    }
    case SERVICE_TYPES.CHANGE_ASSET_VISIBILITY: {
      return changeAssetVisibility({
        request,
        localStore,
        sessionStore,
      });
    }
    case SERVICE_TYPES.GET_HIDDEN_ASSETS: {
      return getHiddenAssets({
        request,
        localStore,
        sessionStore,
      });
    }
    case SERVICE_TYPES.GET_ETHENA_LAUNCH_BANNER_DISMISSED: {
      return getEthenaLaunchBannerDismissed({
        localStore,
      });
    }
    case SERVICE_TYPES.DISMISS_ETHENA_LAUNCH_BANNER: {
      return dismissEthenaLaunchBanner({
        localStore,
      });
    }
    case SERVICE_TYPES.SAVE_THEME_PREFERENCE: {
      return saveThemePreference({ request, localStore });
    }
    case SERVICE_TYPES.GET_BLOCKAID_DEBUG_OVERRIDE: {
      return getBlockaidOverrideState({
        localStore,
      });
    }
    case SERVICE_TYPES.ADD_COLLECTIBLE: {
      return addCollectible({
        request,
        localStore,
      });
    }
    case SERVICE_TYPES.GET_COLLECTIBLES: {
      return getCollectibles({
        request,
        localStore,
      });
    }
    case SERVICE_TYPES.CHANGE_COLLECTIBLE_VISIBILITY: {
      return changeCollectibleVisibility({
        request,
        localStore,
        sessionStore,
      });
    }
    case SERVICE_TYPES.GET_HIDDEN_COLLECTIBLES: {
      return getHiddenCollectibles({
        request,
        localStore,
        sessionStore,
      });
    }
    case SERVICE_TYPES.GET_RECENT_PROTOCOLS: {
      return getRecentProtocols({ localStore });
    }
    case SERVICE_TYPES.ADD_RECENT_PROTOCOL: {
      return addRecentProtocol({ request, localStore });
    }
    case SERVICE_TYPES.CLEAR_RECENT_PROTOCOLS: {
      return clearRecentProtocols({ localStore });
    }
    case SERVICE_TYPES.GET_DISCOVER_WELCOME_SEEN: {
      return getDiscoverWelcomeSeen({ localStore });
    }
    case SERVICE_TYPES.DISMISS_DISCOVER_WELCOME: {
      return dismissDiscoverWelcome({ localStore });
    }
    case SERVICE_TYPES.GET_EARN_INTRO_SEEN: {
      return getEarnIntroSeen({ localStore });
    }
    case SERVICE_TYPES.DISMISS_EARN_INTRO: {
      return dismissEarnIntro({ localStore });
    }
    case SERVICE_TYPES.CLAIM_REBRAND_ANNOUNCEMENT: {
      return claimRebrandAnnouncement({ localStore });
    }
    case SERVICE_TYPES.CLAIM_ETHENA_LAUNCH_PROMO: {
      return claimEthenaLaunchPromo({ localStore });
    }
    case SERVICE_TYPES.GET_CACHED_SWAP_TOP_TOKENS: {
      return getCachedSwapTopTokens({ request, localStore });
    }
    case SERVICE_TYPES.CACHE_SWAP_TOP_TOKENS: {
      return cacheSwapTopTokens({ request, localStore });
    }
    case SERVICE_TYPES.MARK_QUEUE_ACTIVE: {
      const { uuid, isActive } = request as MarkQueueActiveMessage;
      if (isActive) {
        activeQueueUuids.add(uuid);
        // sidebarQueueUuids is populated at routing time in
        // openSigningWindow, not here — this avoids missing requests
        // that are behind the ConfirmSidebarRequest interstitial.
      } else {
        activeQueueUuids.delete(uuid);
        sidebarQueueUuids.delete(uuid);
      }
      return {};
    }

    case SERVICE_TYPES.OPEN_SIDEBAR: {
      if (!isFromExtensionPage) return { error: "Unauthorized" };
      const { windowId } = request as OpenSidebarMessage;
      if (typeof windowId !== "number") return { error: "Invalid windowId" };
      return (async () => {
        await chrome.sidePanel
          .setOptions({ path: "index.html?mode=sidebar", enabled: true })
          .catch((e) => console.error("Failed to set sidebar options:", e));
        await chrome.sidePanel
          .open({ windowId })
          .catch((e) => console.error("Failed to open sidebar:", e));
        return {};
      })();
    }

    case SERVICE_TYPES.USER_ACTIVITY: {
      if (!isFromExtensionPage) return { error: "Unauthorized" };
      return userActivity({ sessionTimer, sessionStore, localStore });
    }

    case SERVICE_TYPES.FETCH_BACKEND_V2: {
      // Dev-server carve-out (see isFromDevServer above): the popup relays
      // through the content script under the webpack dev server, so the
      // message arrives with a dev-server tab sender and isFromExtensionPage
      // is false. Without this, every v2 call (Discover, prices, collectibles,
      // ledger-key import) breaks in local dev. The gate stays intact in
      // production, where DEV_SERVER=false.
      if (!isFromExtensionPage && !isFromDevServer)
        return { error: "Unauthorized" };
      return callBackendV2({
        method: request.method,
        path: request.path,
        body: request.body,
        // callBackendV2 ignores anything but a positive finite number.
        timeoutMs: request.timeoutMs,
        sessionStore,
        localStore,
      });
    }

    case SERVICE_TYPES.GET_ANALYTICS_USER_ID: {
      // Mirrors the FETCH_BACKEND_V2 guard immediately above: this handler
      // also derives from the auth keypair, so a dev-mode web page must not
      // be able to reach it either. Same origin-scoped dev-server carve-out
      // for the webpack dev-server popup relay.
      if (!isFromExtensionPage && !isFromDevServer)
        return { error: "Unauthorized" };
      return getAnalyticsUserId(sessionStore, localStore);
    }

    default:
      return { error: "Message type not supported" };
  }
};
