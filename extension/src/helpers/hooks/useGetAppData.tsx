import { useReducer } from "react";
import { useDispatch, useSelector, useStore } from "react-redux";
import * as Sentry from "@sentry/browser";

import { initialState, reducer } from "../request";
import { reconcileAnalyticsUserId, storeAccountMetricsData } from "../metrics";
import {
  loadAccount,
  loadBackendSettings,
  loadSettings,
} from "@shared/api/internal";
import {
  accountSelector,
  publicKeySelector,
  saveAccount,
  saveAccountError,
  saveApplicationState,
} from "../../popup/ducks/accountServices";
import {
  saveSettingsAction,
  saveBackendSettingsAction,
  settingsSelector,
} from "../../popup/ducks/settings";
import { APPLICATION_STATE } from "@shared/constants/applicationState";
import { ROUTES } from "popup/constants/routes";
import { isSidebarMode } from "popup/helpers/isSidebarMode";
import { POPUP_WIDTH } from "constants/dimensions";

export enum AppDataType {
  REROUTE = "re-route",
  RESOLVED = "resolved",
}
export interface NeedsReRoute {
  type: AppDataType.REROUTE;
  routeTarget: ROUTES.unlockAccount | ROUTES.welcome;
  shouldOpenTab: boolean;
}

interface ResolvedData {
  type: AppDataType.RESOLVED;
  account: Awaited<ReturnType<typeof loadAccount>>;
  settings: Awaited<ReturnType<typeof loadSettings>>;
}

export type AppData = NeedsReRoute | ResolvedData;

function useGetAppData() {
  const [state, dispatch] = useReducer(reducer<AppData, unknown>, initialState);
  const reduxDispatch = useDispatch();
  const currentAccount = useSelector(accountSelector);
  const currentSettings = useSelector(settingsSelector);
  const store = useStore();

  const fetchData = async (
    useCache = true,
    useBackendSettings = true,
  ): Promise<AppData | Error> => {
    dispatch({ type: "FETCH_DATA_START" });
    // The active account when the fetch started. Another screen can switch
    // it before the background answers (in the sidebar, a request activates
    // the account it signs with while Home loads underneath).
    const startPublicKey = publicKeySelector(store.getState() as never);
    reduxDispatch(saveApplicationState(APPLICATION_STATE.APPLICATION_LOADING));
    try {
      if (
        useCache &&
        currentAccount.publicKey &&
        currentAccount.hasPrivateKey
      ) {
        const payload = {
          type: "resolved",
          account: currentAccount,
          settings: currentSettings,
        } as ResolvedData;
        dispatch({ type: "FETCH_DATA_SUCCESS", payload });
        // Fire-and-forget: reconcile the analytics/Sentry user id against
        // the background's auth-derived id now that app data has resolved
        // for an already-unlocked session.
        void reconcileAnalyticsUserId();
        return payload;
      }
      const fetchedAccount = await loadAccount();
      const settings = await loadSettings();

      // If the active account changed meanwhile, this answer may predate the
      // switch: keep the newer account rather than switch back to it.
      const activePublicKey = publicKeySelector(store.getState() as never);
      // Also from no account (a cold sidebar loading Home as a request comes).
      const isStale = activePublicKey !== startPublicKey;
      const activeAccount = accountSelector(store.getState() as never);
      const account = isStale
        ? {
            ...fetchedAccount,
            publicKey: activeAccount.publicKey,
            hasPrivateKey: activeAccount.hasPrivateKey,
            bipPath: activeAccount.bipPath,
            tokenIdList: activeAccount.tokenIdList,
          }
        : fetchedAccount;

      if (!isStale) {
        storeAccountMetricsData(account.publicKey, account.allAccounts);
        reduxDispatch(saveAccount(account));
      }
      reduxDispatch(saveSettingsAction(settings));
      reduxDispatch(saveApplicationState(account.applicationState));

      if (
        !account.publicKey ||
        !account.hasPrivateKey ||
        account.applicationState === APPLICATION_STATE.APPLICATION_STARTED
      ) {
        const hasOnboarded =
          account.applicationState ===
          APPLICATION_STATE.MNEMONIC_PHRASE_CONFIRMED;
        const payload = {
          type: "re-route",
          routeTarget: hasOnboarded ? ROUTES.unlockAccount : ROUTES.welcome,
          // The sidebar, like the popup, hands onboarding to a full tab.
          shouldOpenTab:
            !hasOnboarded &&
            (isSidebarMode() || window.innerWidth === POPUP_WIDTH),
        } as NeedsReRoute;
        dispatch({ type: "FETCH_DATA_SUCCESS", payload });
        // Locked: adopt the background's cached canonical id, if any, so
        // events sent from the lock screen carry it.
        void reconcileAnalyticsUserId({ settle: false });
        return payload;
      }

      let backendSettings = {};

      if (useBackendSettings) {
        backendSettings = await loadBackendSettings();
        reduxDispatch(saveBackendSettingsAction(backendSettings));
      }

      const payload = {
        type: "resolved",
        account,
        settings: { ...settings, ...backendSettings },
      } as ResolvedData;
      dispatch({ type: "FETCH_DATA_SUCCESS", payload });
      // Fire-and-forget: reconcile the analytics/Sentry user id against the
      // background's auth-derived id now that app data has resolved
      // post-unlock. Idempotent and never throws.
      void reconcileAnalyticsUserId();

      return payload;
    } catch (error) {
      dispatch({ type: "FETCH_DATA_ERROR", payload: error });
      reduxDispatch(saveAccountError(error));
      Sentry.captureException(`Error loading app data: ${error}`);
      throw new Error(`Failed to fetch app data - ${error}`);
    }
  };

  return {
    state,
    fetchData,
  };
}

export { useGetAppData };
