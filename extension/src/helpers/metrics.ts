import * as amplitude from "@amplitude/analytics-browser";
import * as Sentry from "@sentry/browser";
import { Action, Middleware } from "redux";
import { PayloadAction } from "@reduxjs/toolkit";
import { Location } from "react-router-dom";
import { hash, xdr } from "stellar-sdk";

import browser from "webextension-polyfill";

import { store } from "popup/App";
import {
  ACCOUNT_FUNDING_RECORDS_ID,
  METRICS_ANON_USER_ID,
  METRICS_DATA,
  METRICS_ID_MODE,
  METRICS_USER_ID,
} from "constants/localStorageTypes";
import { AMPLITUDE_KEY, APP_VERSION } from "constants/env";
import { initExperimentClient } from "helpers/experimentClient";
import { BUNDLE_ID_USER_PROPERTY_KEY, getBundleId } from "helpers/analytics";
import { isDev } from "@shared/helpers/dev";
import { isSidebarMode } from "popup/helpers/isSidebarMode";
import { ThemePreference } from "@shared/constants/theme";
import {
  getAppliedColorScheme,
  getThemePreferenceInEffect,
} from "popup/helpers/systemTheme";
import {
  setDataCollectionGrants,
  settingsDataSharingSelector,
  settingsNetworkDetailsSelector,
  settingsPersonalDataSelector,
  settingsWalletLinkedIdSelector,
} from "popup/ducks/settings";
import {
  readDataCollectionGrants,
  watchDataCollectionGrants,
} from "popup/helpers/dataCollectionConsent";
import {
  publicKeySelector,
  allAccountsSelector,
} from "popup/ducks/accountServices";
import { Account, AccountType } from "@shared/api/types";
import { METRIC_NAMES } from "popup/constants/metricsNames";
import { getAnalyticsUserId } from "@shared/api/internal";

// Console log message constants
const LOG_MESSAGES = {
  AMPLITUDE_PREFIX: "[Amplitude]",
  MISSING_KEY: "Missing AMPLITUDE_KEY — events will not be uploaded",
  INIT_FAILED: "Failed to initialize",
  IDENTIFY_FAILED: "Failed to send Identify",
  EVENT_NOT_UPLOADED: "Amplitude event (not uploaded):",
} as const;

const isRuntimeTestEnv = (): boolean => {
  if (typeof window === "undefined") {
    return false;
  }

  return (
    (window as Window & { IS_PLAYWRIGHT?: string }).IS_PLAYWRIGHT === "true"
  );
};

type MetricsPayloadAction = PayloadAction<{
  errorMessage?: string;
  location?: Location;
}> & {
  // Present at runtime on createAsyncThunk actions: `meta.arg` is the dispatched
  // thunk argument (used to read the dApp `url`→`origin`), and `.error` carries
  // a runtime rejection's message. Typed optional so metrics handlers can read
  // them without casting.
  meta?: { arg?: { url?: string; assetCode?: string } };
  error?: { message?: string };
};
type MetricHandler<AppState> = (
  state: AppState,
  action: MetricsPayloadAction,
) => void;
// `any` is intentional: handlers register with specific AppState generics
// (e.g. MetricHandler<PopupState>) but are stored heterogeneously. Using
// `unknown` would break assignment due to function parameter contravariance.
const handlersLookup: Record<string, MetricHandler<any>[]> = {};

/*
 * metricsMiddleware is a redux middleware that calls handlers specified to
 * respond to a specific action type. For each action dispatched, it gets a list
 * of registered handlers and passes the current state and action. These are
 * intended for metrics emission, nothing else.
 */
export function metricsMiddleware<State>(): Middleware<Action, State> {
  return ({ getState }) =>
    (next) =>
    (action: unknown) => {
      const state = getState();
      const _action = action as PayloadAction<{ errorMessage: string }>; // Redux Middleware type forces this unknown for some reason
      (handlersLookup[_action.type] || []).forEach((handler) =>
        handler(state, _action),
      );
      return next(action);
    };
}

/**
 * registerHandler registers a new function to be called any time the specified
 * action has been dispatched. This should be used to emit metrics.
 * @param {ActionType} actionType The action type. This can be a thunk action
 * type or a string.
 * @param {function} handler A callback to run when the actionType has been
 * dispatched.
 * @returns {void}
 */
export function registerHandler<State>(
  actionType: string | { type: string },
  handler: (state: State, action: MetricsPayloadAction) => void,
) {
  const type = typeof actionType === "string" ? actionType : actionType.type;
  (handlersLookup[type] ??= []).push(handler);
}

/**
 * Client-side funding state of one own account on one network. The key is
 * `${network}:${account_id_hash}`, so no G address is stored.
 */
export interface FundingRecord {
  /**
   * Event state. Only results from the active-account fetch change it.
   * - not set: no active-account result yet
   * - unfunded: the last active-account result was unfunded
   * - pending: a transition to funded occurred, but consent dropped the event
   * - funded: the last active-account result was funded, and nothing is left
   *   to report
   */
  status?: "unfunded" | "pending" | "funded";
}

export type FundingRecords = Record<string, FundingRecord>;

export interface MetricsData {
  accountType: AccountType;
  hwExists: boolean;
  importedExists: boolean;
}

let hasInitialized = false;

/**
 * Amplitude flush interval in milliseconds. Reduced from the default 1 second
 * so queued events are sent promptly before the extension popup closes.
 */
const AMPLITUDE_FLUSH_INTERVAL_MS = 500;

/**
 * Schema generation marker for the cross-platform property model. Bumped to
 * "4" for the signing/step alignment: `step: "confirm"` now marks the review
 * screen (before the user decides) rather than the submitting screen, so
 * without a bump a `confirm` event is ambiguous between a pre-change and a
 * post-change client.
 */
export const SCHEMA_VERSION = "4";

/** Maps the internal account type to the RFC's wire value for `account_type`. */
const ACCOUNT_TYPE_WIRE: Record<AccountType, string> = {
  [AccountType.FREIGHTER]: "freighter",
  [AccountType.HW]: "hardware",
  [AccountType.IMPORTED]: "imported_secret_key",
};

/** Resolves an account's type from its discriminating fields. */
const resolveAccountType = (account: Account): AccountType => {
  if (account.hardwareWalletType) return AccountType.HW;
  if (account.imported) return AccountType.IMPORTED;
  return AccountType.FREIGHTER;
};

// ---------------------------------------------------------------------------
// User identity (mirrors mobile's src/services/analytics/user.ts)
// ---------------------------------------------------------------------------

/**
 * The wallet-level analytics user id is the lowercase hex auth public key
 * (64 chars). Only this id goes to Amplitude as `user_id`.
 */
const WALLET_USER_ID_PATTERN = /^[0-9a-f]{64}$/;

/** Tells if an id is the wallet-level (seed-derived) analytics user id. */
export const isWalletUserId = (id: string | null | undefined): id is string =>
  !!id && WALLET_USER_ID_PATTERN.test(id);

/**
 * Pushes the wallet user id to Amplitude, or clears the Amplitude user id
 * when there is no wallet id. Amplitude merges anonymous (device-only)
 * events into the first user id it sees, but never merges two user ids.
 * Thus we must not send a placeholder id before the wallet exists.
 * This does not change the device id.
 *
 * Calls setUserId every time, and does not compare with
 * amplitude.getUserId(). amplitude.init() is async: before it ends, the
 * getter returns undefined, and init later restores the saved id. The SDK
 * queues setUserId until init ends, and the same id again is a no-op.
 */
const applyAmplitudeUserId = (walletUserId: string | undefined): void => {
  amplitude.setUserId(walletUserId);
};

/**
 * Tells if the user allows data sharing. The wallet id goes to the Amplitude
 * SDK only with this consent. setOptOut stops event uploads, but the
 * Experiment client (initializeWithAmplitudeAnalytics) reads the user id from
 * the SDK and sends it with each flag fetch.
 */
const isDataSharingAllowed = (): boolean =>
  !!settingsDataSharingSelector(store.getState());

/**
 * Tells if this page links analytics to the wallet (the seed-derived id).
 * Always false on Firefox: there, Amplitude and Sentry get only the random
 * per-install id (see applyAnalyticsIdentity), and this file's wallet id
 * logic must not change the Amplitude user id.
 */
const isWalletLinked = (): boolean => {
  try {
    return !!settingsWalletLinkedIdSelector(store.getState());
  } catch {
    return false;
  }
};

const syncAmplitudeUserId = (walletUserId: string | undefined): void => {
  if (!hasInitialized || !AMPLITUDE_KEY || !isWalletLinked()) return;
  applyAmplitudeUserId(isDataSharingAllowed() ? walletUserId : undefined);
};

/**
 * Reads the stored analytics user id. Returns null when storage is not
 * available, so a storage error does not stop Amplitude init.
 */
const readStoredUserId = (): string | null => {
  try {
    return localStorage.getItem(METRICS_USER_ID);
  } catch {
    return null;
  }
};

/**
 * Sentry-only fallback id. Mirrors mobile's `generateRandomUserId`: a numeric
 * decimal string. Amplitude never gets this id (see syncAmplitudeUserId).
 */
const generateRandomUserId = (): string =>
  crypto.getRandomValues(new BigUint64Array(1))[0].toString();

/** Session-level cache per storage key, mirrors mobile's `sessionUserId` fallback. */
const sessionUserIds: Record<string, string> = {};

/**
 * Once-per-unlocked-session guard for `reconcileAnalyticsUserId`.
 * `fetchData` (useGetAppData) runs on many screens and re-runs on every
 * navigation/refresh; each reconcile hits the background's
 * `getAnalyticsUserId`, which decrypts the mnemonic and runs BIP39 seed
 * derivation (see callBackendV2's per-request PBKDF2 note). We only need to
 * reconcile once per unlocked session, so short-circuit after the first
 * successful resolve and reset the flag on lock (see
 * `resetAnalyticsUserIdReconciliation`, wired into SessionLockListener) so a
 * later unlock — possibly of a different wallet — reconciles again.
 */
let hasReconciledUserId = false;

/**
 * Clears the once-per-session reconciliation guard so the next
 * `reconcileAnalyticsUserId` call re-derives the auth id. Called on every
 * lock transition (auto-lock and manual sign-out both broadcast
 * `SESSION_LOCKED`).
 */
export const resetAnalyticsUserIdReconciliation = (): void => {
  // A lookup that started before the lock drops its result. The next unlock
  // reconciles again.
  identityGeneration += 1;
  hasReconciledUserId = false;
};

/**
 * Follows wallet id changes that another extension page (popup, fullpage,
 * sidebar) makes in the shared localStorage: a new wallet, a reset, or a
 * reconcile. Each page has its own module state, so without this a lookup
 * that is pending in this page could commit after another page changed the
 * wallet. The change invalidates pending lookups here, and the Amplitude
 * user id follows the stored id (with consent). A page that commits a stale
 * id in the short time before the event arrives is corrected by the next
 * unlock reconcile, which reads the current wallet from the background.
 */
const handleStoredUserIdChange = (event: StorageEvent): void => {
  // A null key means another page cleared all of localStorage.
  if (event.key !== null && event.key !== METRICS_USER_ID) return;
  if (event.oldValue === event.newValue && event.key !== null) return;

  identityGeneration += 1;
  delete sessionUserIds[METRICS_USER_ID];
  hasReconciledUserId = false;
  try {
    const storedUserId = readStoredUserId();
    syncAmplitudeUserId(
      isWalletUserId(storedUserId) ? storedUserId : undefined,
    );
  } catch {
    // never throw into the event loop
  }
};

/**
 * Gets or creates a persistent user ID for Sentry "users affected" counts.
 * Amplitude only gets this id when it is the wallet id (isWalletUserId).
 * Mirrors mobile's `getUserId` from `src/services/analytics/user.ts`:
 * - Reads from localStorage under key `"metrics_user_id"`
 * - Falls back to a session-only ID if storage is unavailable
 */
export const getUserId = (): string => {
  // Without the wallet link (always on Firefox), use a separate random id:
  // METRICS_USER_ID may already hold the seed-derived id from a reconcile.
  let key = METRICS_ANON_USER_ID;
  try {
    if (settingsWalletLinkedIdSelector(store.getState())) key = METRICS_USER_ID;
  } catch {
    // Store not ready: stay on the anonymous id.
  }

  try {
    const stored = localStorage.getItem(key);
    if (stored) {
      sessionUserIds[key] = stored;
      return stored;
    }

    const newId = generateRandomUserId();
    try {
      localStorage.setItem(key, newId);
    } catch {
      // Storage write failed — hold in session only
    }
    sessionUserIds[key] = newId;
    return newId;
  } catch {
    sessionUserIds[key] ??= generateRandomUserId();
    return sessionUserIds[key];
  }
};

/**
 * The in-flight reconcile that onboarding started (see
 * `identifyNewWalletForAnalytics`). `whenAnalyticsUserIdReady` waits for it.
 */
let pendingWalletIdentification: Promise<void> | null = null;

/**
 * Goes up each time the wallet changes (new wallet identified, or wallet
 * reset). A reconcile that started before the change drops its result, so
 * it cannot write the previous wallet's id back.
 */
let identityGeneration = 0;

/**
 * Forgets the current wallet id: the stored id, the session id, the
 * reconcile guard and the Amplitude user id. Sentry's getUserId() then
 * creates a random fallback id when it needs one. Never throws.
 */
const forgetWalletUserId = (): void => {
  identityGeneration += 1;
  delete sessionUserIds[METRICS_USER_ID];
  hasReconciledUserId = false;
  try {
    localStorage.removeItem(METRICS_USER_ID);
  } catch {
    // Storage is not available: nothing is stored to restore later.
  }
  try {
    syncAmplitudeUserId(undefined);
  } catch {
    // never throw into callers
  }
};

/**
 * Resolves the seed-derived auth user id from the background and adopts it
 * as the canonical analytics/Sentry user id (overwriting the random
 * bootstrap id — this migrates existing users onto a stable,
 * cross-platform-consistent id). Idempotent; no-op when locked (background
 * returns `null`) or already reconciled, unless `force` is set. Never
 * throws into callers.
 */
export const reconcileAnalyticsUserId = async ({
  force = false,
}: { force?: boolean } = {}): Promise<void> => {
  // Already reconciled this unlocked session — skip the background round-trip
  // (mnemonic decrypt + BIP39 derivation) entirely. The guard is reset on
  // lock so the next unlocked session reconciles once more. Onboarding sets
  // `force`, because a new wallet can replace the one this session knew.
  if (hasReconciledUserId && !force) return;

  // A wallet change during the background lookup makes this result stale.
  const generation = identityGeneration;

  // Whole body wrapped in one try/catch — a storage-quota throw from
  // setItem, or anything unexpected from amplitude/Sentry, must never
  // become an unhandled rejection for callers. Catch → return.
  try {
    if (!settingsWalletLinkedIdSelector(store.getState())) return;

    const res = await getAnalyticsUserId();
    const authUserId = res.analyticsUserId;

    // The wallet changed (reset, or a new wallet was identified) while the
    // lookup was pending. The result can be the previous wallet's id.
    if (generation !== identityGeneration) return;

    // No id means the wallet is locked/unavailable; leave the guard unset so
    // we retry once the session is actually unlocked.
    if (!authUserId) return;
    // A real id resolved — this session is reconciled. Mark it before the
    // already-matching early return so routine reloads short-circuit above.
    hasReconciledUserId = true;

    // syncAmplitudeUserId sends the id only with data-sharing consent. Send
    // it even when storage already holds the id: the SDK value can lag the
    // stored id (e.g. another extension page stored the id first).
    syncAmplitudeUserId(authUserId);

    if (localStorage.getItem(METRICS_USER_ID) === authUserId) return;

    localStorage.setItem(METRICS_USER_ID, authUserId);
    sessionUserIds[METRICS_USER_ID] = authUserId;

    // Consent-gate the Sentry write: when data-sharing is off, ErrorTracking
    // owns the opted-out identity (setUser(null) + close()) — don't
    // re-identify the user behind its back.
    if (isDataSharingAllowed()) {
      Sentry.setUser({ id: authUserId });
    }
  } catch {
    return; // never throw into callers
  }
};

/**
 * Sets the new wallet's id as the Amplitude user id as soon as the wallet
 * exists (create or recover). Call it when the background has stored the new
 * mnemonic in the session. `onboarding.completed` waits for it (see
 * `whenAnalyticsUserIdReady`), so onboarding and post-onboarding events share
 * one Amplitude user, and Amplitude merges the earlier anonymous events into
 * it. Never throws.
 */
export const identifyNewWalletForAnalytics = (): Promise<void> => {
  // A previous wallet's id can still be stored or in the SDK (for example,
  // an isOverwritingAccount recover, which does not run resetWallet). Forget
  // it first: if the new id cannot be resolved, the completion event is
  // anonymous, and a later page load does not restore the previous wallet's
  // id. This also makes any older in-flight reconcile drop its result. The
  // next unlock reconcile then sets the id.
  forgetWalletUserId();
  const pending = reconcileAnalyticsUserId({ force: true }).finally(() => {
    if (pendingWalletIdentification === pending) {
      pendingWalletIdentification = null;
    }
  });
  pendingWalletIdentification = pending;
  return pending;
};

/**
 * Forgets the wallet id when the wallet is erased, so the next wallet's
 * onboarding is not sent under the erased wallet's Amplitude user. Clears
 * only the user id. It does not call amplitude.reset(), so the device id
 * stays the same. Any in-flight reconcile drops its result.
 */
export const clearWalletUserIdForAnalytics = (): void => {
  forgetWalletUserId();
};

/**
 * Runs `callback` after any in-flight new-wallet identification. Runs it
 * synchronously when nothing is in flight, so event order stays the same in
 * the usual case.
 */
export const whenAnalyticsUserIdReady = (callback: () => void): void => {
  if (!pendingWalletIdentification) {
    callback();
    return;
  }
  void pendingWalletIdentification.then(callback, callback);
};

/**
 * At wallet reset, without the wallet link (Firefox): gives this page new ids
 * now. Amplitude saves its in-memory ids on every tracked event, so a page
 * left open would otherwise write the erased wallet's ids back after the
 * Welcome tab rotated them. Call after resetWallet clears the stored ids.
 */
export const rotateAnalyticsIdentityAfterReset = () => {
  try {
    if (settingsWalletLinkedIdSelector(store.getState())) return;
    // Not started here: the next start rotates, since the mode was cleared.
    if (!AMPLITUDE_KEY || !hasInitialized) return;
    amplitude.reset();
    localStorage.setItem(METRICS_ID_MODE, "anonymous");
    amplitude.setUserId(getUserId());
  } catch {
    // Never throw into the reset.
  }
};

const loadDataCollectionGrants = async () => {
  const grants = await readDataCollectionGrants();
  store.dispatch(setDataCollectionGrants(grants));
  return grants;
};

/**
 * Sets the Amplitude user id when there is no wallet link (Firefox). First
 * drops the device id once per profile: an earlier build joined it to the
 * seed-derived id, so keeping it would keep linking events to the wallet.
 */
const applyAnalyticsIdentity = () => {
  try {
    if (
      !settingsWalletLinkedIdSelector(store.getState()) &&
      localStorage.getItem(METRICS_ID_MODE) !== "anonymous"
    ) {
      amplitude.reset();
      localStorage.setItem(METRICS_ID_MODE, "anonymous");
    }
  } catch {
    // Storage unavailable: keep going with the id getUserId hands out.
  }
  amplitude.setUserId(getUserId());
};

/**
 * Initializes the Amplitude SDK. Should be called once at app startup.
 * In development (no AMPLITUDE_KEY), events are logged to console only.
 */
const initAmplitudeOnce = async () => {
  if (hasInitialized) return;

  // Before any id is chosen or event sent: on Firefox the grants decide both.
  const grants = await loadDataCollectionGrants();
  watchDataCollectionGrants(() => {
    loadDataCollectionGrants();
  });

  if (!AMPLITUDE_KEY) {
    if (!isDev && !isRuntimeTestEnv()) {
      console.error(
        `${LOG_MESSAGES.AMPLITUDE_PREFIX} ${LOG_MESSAGES.MISSING_KEY}`,
      );
    }

    if (isRuntimeTestEnv()) {
      initExperimentClient();
    }

    hasInitialized = true;
    return;
  }

  try {
    amplitude.init(AMPLITUDE_KEY, undefined, {
      // Use localStorage for identity persistence. The SDK will automatically
      // generate a UUID deviceId and persist it across sessions.
      identityStorage: "localStorage",
      autocapture: false,
      appVersion: APP_VERSION || undefined,
      // The extension popup can close at any time; reduce the flush interval
      // so queued events are sent promptly instead of waiting the default 1 s.
      flushIntervalMillis: AMPLITUDE_FLUSH_INTERVAL_MS,
      // Amplitude restores its last saved opt-out, and checks it when an
      // event is tracked: without this, the identify below goes out before
      // the opt-out sync further down runs. Undefined keeps the saved value.
      optOut: grants.status === "supported" ? !grants.technical : undefined,
    });

    // Chrome: send a user id only when it is the wallet id and the user
    // allows data sharing. Before the wallet exists (welcome and onboarding
    // screens), events stay anonymous (device id only). This also clears a
    // numeric placeholder id that older versions persisted in the SDK
    // storage. Do NOT call amplitude.reset() here: the device id must stay
    // the same, so Amplitude can merge the anonymous events into the
    // wallet's user when the wallet id arrives. syncDataSharing below updates
    // the id when the consent changes (the consent hydrates after init).
    // Firefox (no wallet link) always uses the random per-install id.
    const walletLinked = isWalletLinked();
    const getConsentedStoredWalletId = (): string | undefined => {
      const storedUserId = readStoredUserId();
      return isDataSharingAllowed() && isWalletUserId(storedUserId)
        ? storedUserId
        : undefined;
    };
    let userIdConsent = isDataSharingAllowed();
    if (walletLinked) {
      applyAmplitudeUserId(getConsentedStoredWalletId());
    } else {
      applyAnalyticsIdentity();
    }

    // Set persistent user properties (mirrors mobile's setAmplitudeUserProperties)
    const identify = new amplitude.Identify();
    identify.set(BUNDLE_ID_USER_PROPERTY_KEY, getBundleId());
    amplitude.identify(identify);

    hasInitialized = true;

    // Follow wallet id changes from other extension pages. Register it
    // early, so an error later in init cannot skip it.
    if (typeof window !== "undefined") {
      window.addEventListener("storage", handleStoredUserIdChange);
    }

    // Initialize Experiment client now that analytics is ready.
    // initializeWithAmplitudeAnalytics requires the analytics SDK to be started first.
    initExperimentClient();

    // Resolve the surface once (async) so getSurface() is synchronous afterward.
    await resolveSurface();

    // The persisted data-sharing preference has NOT hydrated yet at init — it
    // defaults to `false` and the real value arrives asynchronously. Emitting
    // app.opened here would be suppressed (emitMetric's consent gate) or dropped
    // by the SDK (opt-out), yet lost forever. So defer it: emit exactly once, the
    // moment data-sharing is (or becomes) allowed.
    let hasEmittedAppOpened = false;
    const emitAppOpenedOnce = () => {
      if (hasEmittedAppOpened) return;
      hasEmittedAppOpened = true;

      const nav = navigator as Navigator & {
        connection?: { type?: string; effectiveType?: string };
      };
      emitMetric(METRIC_NAMES.appOpened, {
        connection_type: nav.connection?.type ?? "unknown",
        ...(nav.connection?.effectiveType
          ? { effective_type: nav.connection.effectiveType }
          : {}),
      });
    };

    // Keep Amplitude opt-out synced with the data-sharing preference (the
    // authoritative source of truth). Primes immediately for the case where
    // settings are already hydrated, and updates on every change. Fires the
    // one-shot app.opened the first time consent resolves to allowed.
    let lastDataSharingAllowed: boolean | null = null;
    const syncDataSharing = () => {
      const allowed = settingsDataSharingSelector(store.getState());
      // Set the wallet id when consent is given, and clear it when consent
      // is withdrawn. Do this before app.opened, so app.opened has the id.
      if (walletLinked && !!allowed !== userIdConsent) {
        userIdConsent = !!allowed;
        applyAmplitudeUserId(getConsentedStoredWalletId());
      }
      if (allowed !== lastDataSharingAllowed) {
        lastDataSharingAllowed = allowed;
        amplitude.setOptOut(!allowed);
        if (allowed) {
          emitAppOpenedOnce();
          // Account-load sends run before settings hydrate, so consent is
          // still false there; this is where the trait first gets through.
          syncPreferredThemeTrait(getThemePreferenceInEffect());
        }
      }
    };
    store.subscribe(syncDataSharing);
    syncDataSharing();

    // Flush any queued events before the popup window closes so they aren't lost.
    if (typeof window !== "undefined") {
      window.addEventListener("beforeunload", () => {
        amplitude.flush();
      });
    }
  } catch (e) {
    console.error(
      `${LOG_MESSAGES.AMPLITUDE_PREFIX} ${LOG_MESSAGES.INIT_FAILED}`,
      e,
    );
  }
};

let initAmplitudePromise: Promise<void> | null = null;

/**
 * Starts analytics once; later calls share the same run. The feature-flag
 * fetch awaits it, because the Experiment client is only created once the
 * consent grants have been read.
 */
export const initAmplitude = (): Promise<void> =>
  (initAmplitudePromise ??= initAmplitudeOnce());

/** The network that has prices, so the only network with funding records. */
export const FUNDING_NETWORK = "PUBLIC";

/** The key of the funding record of one account on one network. */
export const getFundingRecordKey = (network: string, publicKey: string) =>
  `${network}:${getAccountIdHash(publicKey)}`;

/** Derives the durable Identify traits from the full account list. */
export const deriveIdentifyTraits = (allAccounts: Account[]) => {
  let hasHardware = false;
  let hasImported = false;
  allAccounts.forEach((acc) => {
    if (acc.hardwareWalletType) {
      hasHardware = true;
    } else if (acc.imported) {
      hasImported = true;
    }
  });
  return {
    wallet_count: allAccounts.length,
    has_hardware_wallet: hasHardware,
    has_imported_account: hasImported,
  };
};

// Only re-send Identify when a durable trait actually changed.
let lastIdentifiedTraits: string | null = null;

let lastIdentifiedThemePreference: ThemePreference | null = null;

// Extension's own name so it doesn't collide and overwrite mobile's
const PREFERRED_THEME_USER_PROPERTY = "preferred_extension_theme";

/** `force` resends an unchanged value, since another open extension page may have overwritten it. */
export const syncPreferredThemeTrait = (
  preference: ThemePreference,
  { force = false }: { force?: boolean } = {},
): void => {
  if (!force && preference === lastIdentifiedThemePreference) return;
  if (!AMPLITUDE_KEY || !hasInitialized) return;
  if (!settingsDataSharingSelector(store.getState())) return;

  try {
    const identify = new amplitude.Identify();
    identify.set(PREFERRED_THEME_USER_PROPERTY, preference);
    amplitude.identify(identify);
    lastIdentifiedThemePreference = preference;
  } catch (e) {
    console.error(
      `${LOG_MESSAGES.AMPLITUDE_PREFIX} ${LOG_MESSAGES.IDENTIFY_FAILED}`,
      e,
    );
  }
};

/** Sends durable wallet-composition traits to Amplitude Identify (dirty-checked). */
export const syncIdentifyTraits = (allAccounts: Account[]): void => {
  const traits = deriveIdentifyTraits(allAccounts);
  const fingerprint = JSON.stringify(traits);
  if (fingerprint === lastIdentifiedTraits) return;

  if (!AMPLITUDE_KEY || !hasInitialized) return;

  // Don't cache the fingerprint unless the Identify can actually be sent. During
  // startup this runs before the data-sharing preference hydrates (SDK still
  // opted out), so caching here would record traits as "sent" while the SDK
  // drops them — and the unchanged traits would then be suppressed forever. Skip
  // without caching so a later call (after consent hydrates) re-syncs.
  if (!settingsDataSharingSelector(store.getState())) return;

  // Cache the fingerprint only after the Identify has been dispatched
  // successfully. Caching before the send would mean a one-off throw leaves the
  // dirty-check short-circuiting every later sync with the same traits, so they'd
  // never retry. Mirrors the mobile implementation (freighter-mobile#936).
  try {
    const identify = new amplitude.Identify();
    identify.set("wallet_count", traits.wallet_count);
    identify.set("has_hardware_wallet", traits.has_hardware_wallet);
    identify.set("has_imported_account", traits.has_imported_account);
    amplitude.identify(identify);

    lastIdentifiedTraits = fingerprint;
  } catch (e) {
    // Leave lastIdentifiedTraits unset so the next call retries.
    console.error(
      `${LOG_MESSAGES.AMPLITUDE_PREFIX} ${LOG_MESSAGES.IDENTIFY_FAILED}`,
      e,
    );
  }
};

// ---------------------------------------------------------------------------
// Common context (mirrors mobile's buildCommonContext)
// ---------------------------------------------------------------------------

export type Surface = "popup" | "sidebar" | "fullpage";

// Resolved once at init: browser.tabs.getCurrent() is async, but the emit path
// must be synchronous, so cache the surface in a module variable.
let cachedSurface: Surface | null = null;

/** Resolve and cache the surface. Call once during init, before app.opened. */
export const resolveSurface = async (): Promise<void> => {
  if (isSidebarMode()) {
    cachedSurface = "sidebar";
    return;
  }
  try {
    const tab = await browser.tabs.getCurrent();
    cachedSurface = tab ? "fullpage" : "popup";
  } catch {
    cachedSurface = "popup";
  }
};

/** Synchronous surface accessor for the emit path. */
export const getSurface = (): Surface =>
  cachedSurface ?? (isSidebarMode() ? "sidebar" : "popup");

/**
 * Cross-platform account identifier: lowercase hex SHA-256 of the full
 * G-address string. Never emit a raw/truncated public key. Memoized per key
 * so the hot emit path stays synchronous and does no repeat work. Mobile must
 * hash the same G-address string with SHA-256 to produce a matching value.
 */
const accountIdHashCache = new Map<string, string>();
export const getAccountIdHash = (publicKey: string): string => {
  const cached = accountIdHashCache.get(publicKey);
  if (cached) return cached;
  try {
    const digest = xdr.encodeBytes(hash(Buffer.from(publicKey, "utf8")), "hex");
    accountIdHashCache.set(publicKey, digest);
    return digest;
  } catch {
    return "";
  }
};

/**
 * Builds the event-level "volatile context" bucket attached to every event,
 * plus schema_version. Durable traits live in Identify (see syncIdentifyTraits);
 * device/app metadata comes from the Amplitude SDK; connectivity is on app.opened.
 */
export const buildCommonContext = (
  state: ReturnType<typeof store.getState>,
): Record<string, unknown> => {
  const activePublicKey = publicKeySelector(state);
  const networkDetails = settingsNetworkDetailsSelector(state);

  const context: Record<string, unknown> = {
    schema_version: SCHEMA_VERSION,
    surface: getSurface(),
    network: networkDetails?.network ?? "UNKNOWN",
    // Event property, not an Identify trait: devices set to "automatic" flip
    // theme on sunset, so a profile property would thrash — stickiness gets
    // inferred in Amplitude instead (thread linked from mobile#26).
    color_scheme: getAppliedColorScheme(),
  };

  // Active-account fields are meaningful only when there is an active account.
  // Pre-unlock (no active key) we omit them rather than emit a default
  // "freighter/false" context that misrepresents state.
  if (activePublicKey) {
    if (settingsWalletLinkedIdSelector(state)) {
      const idHash = getAccountIdHash(activePublicKey);
      if (idHash) context.account_id_hash = idHash;
    }

    // Resolve account_type/is_hardware_account LIVE from the Redux account
    // list, keyed on the active public key — not from the localStorage
    // metricsData cache. Account-mutation thunks (importAccount,
    // importHardwareWallet, addAccount, createAccount) switch the active
    // account without refreshing metricsData, so the cache can lag a switch
    // and mislabel e.g. a freshly-imported secret-key account as "freighter"
    // until the next full app-data reload. If the active key isn't resolvable
    // in allAccounts (an auth-store update race), OMIT these fields rather
    // than guessing — matching mobile's fail-safe behavior.
    const activeAccount = (allAccountsSelector(state) ?? []).find(
      (acc: Account) => acc.publicKey === activePublicKey,
    );
    if (activeAccount) {
      const accountType = resolveAccountType(activeAccount);
      context.account_type = ACCOUNT_TYPE_WIRE[accountType];
      context.is_hardware_account = accountType === AccountType.HW;
    }
  }

  return context;
};

// ---------------------------------------------------------------------------
// localStorage helpers
// ---------------------------------------------------------------------------

/**
 * Reads all funding records from localStorage. Returns an empty map if the
 * entry is missing or contains invalid JSON.
 */
const getFundingRecords = (): FundingRecords => {
  try {
    const raw = localStorage.getItem(ACCOUNT_FUNDING_RECORDS_ID);
    return raw ? (JSON.parse(raw) as FundingRecords) : {};
  } catch {
    return {};
  }
};

/** Reads the funding record of one account on one network. */
export const getFundingRecord = (
  network: string,
  publicKey: string,
): FundingRecord | undefined =>
  getFundingRecords()[getFundingRecordKey(network, publicKey)];

/**
 * Writes the funding record of one account on one network. localStorage is
 * synchronous, so a read and a write in one call cannot interleave with
 * another update.
 */
export const saveFundingRecord = (
  network: string,
  publicKey: string,
  record: FundingRecord,
): void => {
  try {
    const fundingRecords = {
      ...getFundingRecords(),
      [getFundingRecordKey(network, publicKey)]: record,
    };
    localStorage.setItem(
      ACCOUNT_FUNDING_RECORDS_ID,
      JSON.stringify(fundingRecords),
    );
  } catch {
    // Storage write failed. The next result writes the record again.
  }
};

// ---------------------------------------------------------------------------
// Event emission
// ---------------------------------------------------------------------------

/**
 * Emits a named analytics event to Amplitude with optional metadata.
 * Respects the user's data-sharing preference; no-ops if disabled.
 * @param name The event name for the Amplitude dashboard.
 * @param body Optional object containing event-specific metadata.
 * @returns `false` when the event was dropped: data sharing is off, or the
 * SDK is not initialized. `true` when the event was sent, or logged because
 * no Amplitude key exists (development).
 */
// Financial (amounts, USD values) and browsing-activity (dApp sites, the
// Discover protocol opened) data: Firefox grants these with the personal
// types, not with technical data. Issuers and collectible ids are dropped too:
// with the event time they can point to the wallet's ledger transaction.
const PERSONAL_PROPERTY =
  /(^|_)amount(_|$)|(^|_)issuer$|^(url|origin|domain|subdomain|protocol_id|protocol_name|collection_address|token_id)$/;

export const emitMetric = (
  name: string,
  body?: Record<string, unknown>,
): boolean => {
  const state = store.getState();

  const eventProperties: Record<string, unknown> = {
    ...buildCommonContext(state),
    ...body,
  };
  if (!settingsPersonalDataSelector(state)) {
    for (const key of Object.keys(eventProperties)) {
      if (PERSONAL_PROPERTY.test(key)) delete eventProperties[key];
    }
  }

  const isDataSharingAllowed = settingsDataSharingSelector(state);
  if (!isDataSharingAllowed) {
    return false;
  }

  if (!AMPLITUDE_KEY || !hasInitialized) {
    console.log(LOG_MESSAGES.EVENT_NOT_UPLOADED, name, eventProperties);
    return !AMPLITUDE_KEY;
  }

  amplitude.track(name, eventProperties);
  return true;
};

// ---------------------------------------------------------------------------
// Screen views (screen.viewed consolidation)
// ---------------------------------------------------------------------------

/**
 * The product areas a screen can belong to. Attached to `screen.viewed` as the
 * `flow` property so screens can be grouped cross-platform. `undefined` when no
 * flow is a good fit (e.g. the home account view, debug/integration screens).
 */
export type Flow =
  | "onboarding"
  | "send"
  | "swap"
  | "earn"
  | "signing"
  | "assets"
  | "settings"
  | "discovery"
  | "security"
  | "history";

/**
 * Canonical cross-platform `step` vocabulary (RFC #2883): a screen's position
 * within a multi-step flow. Closed set, applied identically on mobile — a
 * screen present on both platforms MUST carry the same `step`.
 *   - `confirm`:    the review/confirm stage before submitting (send/swap).
 *   - `processing`: the in-flight submission stage.
 *   - `success`:    the terminal completion stage of a flow.
 */
export type Step = "confirm" | "processing" | "success";

/** Extra, screen-specific properties carried alongside the canonical event. */
export interface ScreenViewedProps {
  /** Product-area grouping; omitted from the event when undefined. */
  flow?: Flow;
  /** Stage within a flow (see Step); omitted when undefined. */
  step?: Step;
  [key: string]: unknown;
}

/**
 * Emits the single canonical screen-view event, `screen.viewed`, carrying a
 * `screen_name` plus optional `flow`, `step`, and any preserved extra props.
 * `surface` and the rest of the common context are attached by emitMetric.
 * Properties whose value is `undefined` are dropped so the wire payload stays
 * clean (e.g. no `flow: undefined`).
 */
export const emitScreenViewed = (
  screenName: string,
  props: ScreenViewedProps = {},
) => {
  const body: Record<string, unknown> = { screen_name: screenName };
  Object.entries(props).forEach(([key, value]) => {
    if (value !== undefined) {
      body[key] = value;
    }
  });
  emitMetric(METRIC_NAMES.screenViewed, body);
};

/**
 * Persists account-type metrics data derived from the user's full account list.
 * Records whether HW or imported accounts exist, and sets the active account
 * type for subsequent metric emissions.
 * @param publicKey The currently active Stellar public key.
 * @param allAccounts All accounts known to the wallet.
 */
export const storeAccountMetricsData = (
  publicKey: string,
  allAccounts: Account[],
) => {
  // Build a new object, not a merge into the stored one. Thus each write
  // drops fields that the code no longer uses.
  const metricsData: MetricsData = {
    accountType: AccountType.FREIGHTER,
    hwExists: false,
    importedExists: false,
  };

  let accountType = AccountType.FREIGHTER;
  allAccounts.forEach((acc: Account) => {
    if (acc.hardwareWalletType) {
      metricsData.hwExists = true;
    } else if (acc.imported) {
      metricsData.importedExists = true;
    }

    if (acc.publicKey === publicKey) {
      if (acc.hardwareWalletType) {
        accountType = AccountType.HW;
      } else if (acc.imported) {
        accountType = AccountType.IMPORTED;
      } else {
        accountType = AccountType.FREIGHTER;
      }
    }
  });
  metricsData.accountType = accountType;
  localStorage.setItem(METRICS_DATA, JSON.stringify(metricsData));

  syncIdentifyTraits(allAccounts);
  syncPreferredThemeTrait(getThemePreferenceInEffect());
};
