import { useCallback, useReducer, useRef } from "react";
import { useDispatch } from "react-redux";
import { captureException } from "@sentry/browser";

import { RequestState } from "constants/request";
import { initialState, isError, reducer } from "helpers/request";
import { AllowList } from "@shared/api/types";
import {
  AppDataType,
  NeedsReRoute,
  useGetAppData,
} from "helpers/hooks/useGetAppData";
import { NetworkDetails } from "@shared/constants/stellar";
import { APPLICATION_STATE } from "@shared/constants/applicationState";
import { AppDispatch } from "popup/App";
import { makeAccountActive } from "popup/ducks/accountServices";
import { changeNetwork, saveBackendSettingsAction } from "popup/ducks/settings";
import { loadBackendSettings } from "@shared/api/internal";

/**
 * What Home needs before it can render: the account and network, the
 * connected apps and the onboarding state. Balances, positions, collectibles
 * and Earn's catalog are each read by a section of their own.
 */
export interface HomeShell {
  type: AppDataType.RESOLVED;
  publicKey: string;
  networkDetails: NetworkDetails;
  allowList: AllowList;
  applicationState: APPLICATION_STATE;
  /** False after an account switch: the new account's cache isn't shown. */
  useCache: boolean;
}

type ShellData = NeedsReRoute | HomeShell;

/**
 * Home's shell: the app data request that the full-screen loader covers on
 * a popup open. An account switch keeps Home on screen: the shell keeps its
 * data while the account is made active and the app data is read again, and
 * Home's sections load the new account's data on their own meanwhile.
 */
function useGetAccountData() {
  const reduxDispatch = useDispatch<AppDispatch>();
  const [state, dispatch] = useReducer(
    reducer<ShellData, unknown>,
    initialState,
  );
  const { fetchData: fetchAppData } = useGetAppData();
  // A switch reads the shell on screen when it starts, which may be newer
  // than the render it was called from.
  const latestStateRef = useRef(state);
  latestStateRef.current = state;

  const dispatchShell = useCallback((payload: ShellData) => {
    latestStateRef.current = {
      state: RequestState.SUCCESS,
      data: payload,
      error: null,
    };
    dispatch({ type: "FETCH_DATA_SUCCESS", payload });
  }, []);

  /**
   * Backend settings land after the shell, not before it: Home doesn't wait
   * for them.
   */
  const refreshBackendSettings = useCallback(() => {
    loadBackendSettings().then(
      (backendSettings) => {
        reduxDispatch(saveBackendSettingsAction(backendSettings));
      },
      (error) => {
        captureException(
          `Error loading backend settings on Account - ${error}`,
        );
      },
    );
  }, [reduxDispatch]);

  const fetchData = async ({
    useAppDataCache = true,
    updatedAppData,
    shouldForceBalancesRefresh,
  }: {
    useAppDataCache: boolean;
    updatedAppData?: {
      publicKey?: string;
      network?: NetworkDetails;
    };
    shouldForceBalancesRefresh?: boolean;
  }): Promise<ShellData | unknown> => {
    const current = latestStateRef.current;
    const isSwitch = Boolean(updatedAppData?.publicKey);
    const shownShell =
      current.state === RequestState.SUCCESS &&
      current.data.type === AppDataType.RESOLVED
        ? current.data
        : null;
    // Marked before the account changes in Redux, which is where Home's
    // sections read it from: the new account's first load mustn't show a
    // cached copy.
    if (shouldForceBalancesRefresh && shownShell) {
      dispatchShell({ ...shownShell, useCache: false });
    }
    // Only a popup open shows the full-screen loader; a switch keeps Home,
    // and whatever the shell holds, on screen.
    if (!isSwitch || current.state === RequestState.IDLE) {
      dispatch({ type: "FETCH_DATA_START" });
    }
    try {
      if (updatedAppData && updatedAppData.publicKey) {
        const result = await reduxDispatch(
          makeAccountActive(updatedAppData.publicKey),
        );
        if (makeAccountActive.rejected.match(result)) {
          throw new Error(
            `Failed to make the account active - ${result.payload?.errorMessage}`,
          );
        }
      }

      if (updatedAppData && updatedAppData.network) {
        await reduxDispatch(changeNetwork(updatedAppData.network));
      }

      const appData = await fetchAppData(useAppDataCache, false);
      if (isError(appData)) {
        throw new Error(appData.message);
      }

      if (appData.type === AppDataType.REROUTE) {
        dispatchShell(appData);
        return appData;
      }

      const shell: HomeShell = {
        type: AppDataType.RESOLVED,
        publicKey: appData.account.publicKey,
        networkDetails: appData.settings.networkDetails,
        allowList: appData.settings.allowList,
        applicationState: appData.account.applicationState,
        useCache: !shouldForceBalancesRefresh && (shownShell?.useCache ?? true),
      };
      dispatchShell(shell);
      refreshBackendSettings();
      return shell;
    } catch (error) {
      captureException(`Error loading account data on Account - ${error}`);
      // A failed switch leaves the shell on screen as it was, and Home keeps
      // rendering from it; the switcher reports the failure.
      if (!isSwitch || !shownShell) {
        dispatch({ type: "FETCH_DATA_ERROR", payload: error });
      }
      return error;
    }
  };

  /** Re-reads the app data with the shell on screen, as after a dApp disconnects. */
  const refreshAppData = async () => {
    try {
      const appData = await fetchAppData(false);
      if (isError(appData)) {
        throw new Error(appData.message);
      }

      if (appData.type === AppDataType.REROUTE) {
        return appData;
      }

      const current = latestStateRef.current;
      const shell: HomeShell = {
        type: AppDataType.RESOLVED,
        publicKey: appData.account.publicKey,
        networkDetails: appData.settings.networkDetails,
        allowList: appData.settings.allowList,
        applicationState: appData.account.applicationState,
        useCache:
          current.state === RequestState.SUCCESS &&
          current.data.type === AppDataType.RESOLVED
            ? current.data.useCache
            : true,
      };
      dispatchShell(shell);
      return shell;
    } catch (error) {
      captureException(`Error loading refresh app data on Account - ${error}`);
      return error;
    }
  };

  return {
    state,
    fetchData,
    refreshAppData,
  };
}

export { useGetAccountData, RequestState };
