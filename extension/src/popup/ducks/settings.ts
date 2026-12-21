import {
  createSelector,
  createAsyncThunk,
  createSlice,
  PayloadAction,
} from "@reduxjs/toolkit";

import {
  saveAllowList as saveAllowListService,
  saveSettings as saveSettingsService,
  saveExperimentalFeatures as saveExperimentalFeaturesService,
  changeNetwork as changeNetworkService,
  addCustomNetwork as addCustomNetworkService,
  removeCustomNetwork as removeCustomNetworkService,
  editCustomNetwork as editCustomNetworkService,
  addAssetsList as addAssetsListService,
  modifyAssetsList as modifyAssetsListService,
  DEFAULT_ALLOW_LIST,
} from "@shared/api/internal";
import {
  NETWORKS,
  NetworkDetails,
  DEFAULT_NETWORKS,
  MAINNET_NETWORK_DETAILS,
} from "@shared/constants/stellar";
import {
  AssetsListItem,
  AssetsLists,
  DEFAULT_ASSETS_LISTS,
} from "@shared/constants/soroban/asset-list";
import {
  AutoLockTimeoutMinutes,
  DEFAULT_AUTO_LOCK_TIMEOUT_MINUTES,
} from "@shared/constants/autoLock";

import {
  AllowList,
  Settings,
  IndexerSettings,
  SettingsState,
  ExperimentalFeatures,
  SaveSettingsResponse,
} from "@shared/api/types";
import { publicKeySelector } from "popup/ducks/accountServices";
import { AppState } from "popup/App";

import { isMainnet } from "helpers/stellar";
import {
  DATA_COLLECTION_UNKNOWN,
  DataCollectionGrants,
} from "popup/helpers/dataCollectionConsent";

interface ErrorMessage {
  errorMessage: string;
}

const settingsInitialState: Settings = {
  allowList: DEFAULT_ALLOW_LIST,
  isDataSharingAllowed: false,
  networkDetails: {
    network: "",
    networkName: "",
    networkUrl: "",
    networkPassphrase: "",
    sorobanRpcUrl: "",
  } as NetworkDetails,
  networksList: DEFAULT_NETWORKS,
  isMemoValidationEnabled: true,
  isHideDustEnabled: true,
  isOpenSidebarByDefault: false,
  autoLockTimeoutMinutes:
    DEFAULT_AUTO_LOCK_TIMEOUT_MINUTES as AutoLockTimeoutMinutes,
  error: "",
};

const experimentalFeaturesInitialState = {
  isExperimentalModeEnabled: false,
  isHashSigningEnabled: false,
  isNonSSLEnabled: false,
  experimentalFeaturesState: SettingsState.IDLE,
};

const debugInitialState = {
  overriddenBlockaidResponse: null as string | null,
};

const indexerInitialState: IndexerSettings = {
  settingsState: SettingsState.IDLE,
  isSorobanPublicEnabled: true,
  isRpcHealthy: true,
  userNotification: { enabled: false, message: "" },
};

const initialState = {
  ...settingsInitialState,
  ...indexerInitialState,
  ...experimentalFeaturesInitialState,
  ...debugInitialState,
  assetsLists: DEFAULT_ASSETS_LISTS,
  dataCollectionGrants: DATA_COLLECTION_UNKNOWN,
};

export const saveAllowList = createAsyncThunk<
  { allowList: AllowList },
  {
    domain: string;
    networkName: string;
  },
  { rejectValue: ErrorMessage; state: AppState }
>(
  "settings/saveAllowList",
  async ({ domain, networkName }, { getState, rejectWithValue }) => {
    let res = { allowList: settingsInitialState.allowList };
    const activePublicKey = publicKeySelector(getState());

    try {
      res = await saveAllowListService({
        activePublicKey,
        domain,
        networkName,
      });
    } catch (e) {
      console.error(e);
      const message = e instanceof Error ? e.message : JSON.stringify(e);
      return rejectWithValue({
        errorMessage: message,
      });
    }

    return res;
  },
);

export const saveSettings = createAsyncThunk<
  SaveSettingsResponse,
  {
    isDataSharingAllowed: boolean;
    isMemoValidationEnabled: boolean;
    isHideDustEnabled: boolean;
    isOpenSidebarByDefault: boolean;
    autoLockTimeoutMinutes: AutoLockTimeoutMinutes;
  },
  { rejectValue: ErrorMessage; state: AppState }
>(
  "settings/saveSettings",
  async (
    {
      isDataSharingAllowed,
      isMemoValidationEnabled,
      isHideDustEnabled,
      isOpenSidebarByDefault,
      autoLockTimeoutMinutes,
    },
    { getState, rejectWithValue },
  ) => {
    let res: SaveSettingsResponse = {
      allowList: DEFAULT_ALLOW_LIST,
      isDataSharingAllowed: false,
      isMemoValidationEnabled: false,
      networkDetails: settingsInitialState.networkDetails,
      networksList: settingsInitialState.networksList,
      isRpcHealthy: false,
      isSorobanPublicEnabled: false,
      isNonSSLEnabled: false,
      isHideDustEnabled: true,
      isOpenSidebarByDefault: false,
      autoLockTimeoutMinutes: DEFAULT_AUTO_LOCK_TIMEOUT_MINUTES,
    };
    const activePublicKey = publicKeySelector(getState());

    try {
      res = await saveSettingsService({
        activePublicKey,
        isDataSharingAllowed,
        isMemoValidationEnabled,
        isHideDustEnabled,
        isOpenSidebarByDefault,
        autoLockTimeoutMinutes,
      });
    } catch (e) {
      console.error(e);
      const message = e instanceof Error ? e.message : JSON.stringify(e);
      return rejectWithValue({
        errorMessage: message,
      });
    }

    return res;
  },
);

export const saveExperimentalFeatures = createAsyncThunk<
  ExperimentalFeatures,
  {
    isExperimentalModeEnabled: boolean;
    isHashSigningEnabled: boolean;
    isNonSSLEnabled: boolean;
  },
  { rejectValue: ErrorMessage; state: AppState }
>(
  "settings/saveExperimentalFeaturss",
  async (
    { isExperimentalModeEnabled, isHashSigningEnabled, isNonSSLEnabled },
    { getState, rejectWithValue },
  ) => {
    let res = {
      ...experimentalFeaturesInitialState,
      networkDetails: settingsInitialState.networkDetails,
      networksList: settingsInitialState.networksList,
    };
    const activePublicKey = publicKeySelector(getState());

    try {
      res = await saveExperimentalFeaturesService({
        activePublicKey,
        isExperimentalModeEnabled,
        isHashSigningEnabled,
        isNonSSLEnabled,
      });
    } catch (e) {
      console.error(e);
      const message = e instanceof Error ? e.message : JSON.stringify(e);
      return rejectWithValue({
        errorMessage: message,
      });
    }

    return res;
  },
);

export const changeNetwork = createAsyncThunk<
  { networkDetails: NetworkDetails; isRpcHealthy: boolean },
  { networkName: string },
  { rejectValue: ErrorMessage; state: AppState }
>("settings/changeNetwork", ({ networkName }, { getState }) => {
  const activePublicKey = publicKeySelector(getState());

  return changeNetworkService({ activePublicKey, networkName });
});

export const addCustomNetwork = createAsyncThunk<
  { networksList: NetworkDetails[] },
  { networkDetails: NetworkDetails },
  { rejectValue: ErrorMessage; state: AppState }
>(
  "settings/addCustomNetwork",
  async ({ networkDetails }, { getState, rejectWithValue }) => {
    const activePublicKey = publicKeySelector(getState());
    let res;
    try {
      res = await addCustomNetworkService({ activePublicKey, networkDetails });
    } catch (e) {
      console.error(e);
      const message = e instanceof Error ? e.message : JSON.stringify(e);
      return rejectWithValue({
        errorMessage: message,
      });
    }

    return res;
  },
);

export const removeCustomNetwork = createAsyncThunk<
  { networkDetails: NetworkDetails; networksList: NetworkDetails[] },
  { networkName: string },
  { rejectValue: ErrorMessage; state: AppState }
>(
  "settings/removeCustomNetwork",
  async ({ networkName }, { getState, rejectWithValue }) => {
    const activePublicKey = publicKeySelector(getState());

    const res = await removeCustomNetworkService({
      activePublicKey,
      networkName,
    });

    if (res.error) {
      return rejectWithValue({
        errorMessage: res.error || "Unable to edit custom network",
      });
    }

    return res;
  },
);

export const editCustomNetwork = createAsyncThunk<
  {
    networkDetails: NetworkDetails;
    networksList: NetworkDetails[];
    error: string;
  },
  { networkDetails: NetworkDetails; networkIndex: number },
  { rejectValue: ErrorMessage; state: AppState }
>(
  "settings/editCustomNetwork",
  async ({ networkDetails, networkIndex }, { getState, rejectWithValue }) => {
    const activePublicKey = publicKeySelector(getState());

    const res = await editCustomNetworkService({
      activePublicKey,
      networkDetails,
      networkIndex,
    });

    if (res.error) {
      return rejectWithValue({
        errorMessage: res.error || "Unable to edit custom network",
      });
    }

    return res;
  },
);

export const addAssetsList = createAsyncThunk<
  { assetsLists: AssetsLists; error: string },
  { assetsList: AssetsListItem; network: NETWORKS },
  { rejectValue: ErrorMessage; state: AppState }
>(
  "settings/addAssetsList",
  async ({ assetsList, network }, { getState, rejectWithValue }) => {
    const activePublicKey = publicKeySelector(getState());

    const res = await addAssetsListService({
      activePublicKey,
      assetsList,
      network,
    });

    if (res.error) {
      return rejectWithValue({
        errorMessage: res.error || "Unable to add asset list",
      });
    }

    return res;
  },
);

export const modifyAssetsList = createAsyncThunk<
  { assetsLists: AssetsLists; error: string },
  {
    assetsList: AssetsListItem;
    network: NETWORKS;
    isDeleteAssetsList: boolean;
  },
  { rejectValue: ErrorMessage; state: AppState }
>(
  "settings/modifyAssetsList",
  async (
    { assetsList, network, isDeleteAssetsList },
    { getState, rejectWithValue },
  ) => {
    const activePublicKey = publicKeySelector(getState());

    const res = await modifyAssetsListService({
      activePublicKey,
      assetsList,
      network,
      isDeleteAssetsList,
    });

    if (res.error) {
      return rejectWithValue({
        errorMessage: res.error || "Unable to modify asset list",
      });
    }

    return res;
  },
);

const settingsSlice = createSlice({
  name: "settings",
  initialState,
  reducers: {
    clearSettingsError(state) {
      state.error = "";
    },
    saveSettings(state, action) {
      const payload = action?.payload || { ...initialState };
      const {
        allowList,
        isDataSharingAllowed,
        networkDetails,
        networksList,
        isMemoValidationEnabled,
        isExperimentalModeEnabled,
        isHashSigningEnabled,
        assetsLists,
        isNonSSLEnabled,
        isHideDustEnabled,
        isOpenSidebarByDefault,
        autoLockTimeoutMinutes,
      } = payload;
      state.allowList = allowList;
      state.isDataSharingAllowed = isDataSharingAllowed;
      state.networkDetails = networkDetails;
      state.networksList = networksList;
      state.isMemoValidationEnabled = isMemoValidationEnabled;
      state.isExperimentalModeEnabled = isExperimentalModeEnabled;
      state.isHashSigningEnabled = isHashSigningEnabled;
      state.assetsLists = assetsLists;
      state.isNonSSLEnabled = isNonSSLEnabled;
      state.isHideDustEnabled = isHideDustEnabled;
      state.isOpenSidebarByDefault = isOpenSidebarByDefault;
      state.autoLockTimeoutMinutes =
        autoLockTimeoutMinutes ?? DEFAULT_AUTO_LOCK_TIMEOUT_MINUTES;
      state.overriddenBlockaidResponse =
        payload.overriddenBlockaidResponse ?? null;
      state.settingsState = SettingsState.SUCCESS;
    },
    saveBackendSettings(state, action) {
      const { isSorobanPublicEnabled, isRpcHealthy, userNotification } =
        action?.payload || {
          ...initialState,
        };
      state.isSorobanPublicEnabled = isSorobanPublicEnabled;
      state.isRpcHealthy = isRpcHealthy;
      state.userNotification = userNotification;
    },
    setOverriddenBlockaidResponse(state, action: PayloadAction<string | null>) {
      state.overriddenBlockaidResponse = action.payload;
    },
    clearOverriddenBlockaidResponse(state) {
      state.overriddenBlockaidResponse = null;
    },
    setDataCollectionGrants(
      state,
      action: PayloadAction<DataCollectionGrants>,
    ) {
      state.dataCollectionGrants = action.payload;
    },
  },
  extraReducers: (builder) => {
    builder.addCase(
      saveAllowList.fulfilled,
      (
        state,
        action: PayloadAction<{
          allowList: AllowList;
        }>,
      ) => {
        const { allowList } = action?.payload || {
          networksList: initialState.allowList,
        };

        return {
          ...state,
          allowList,
        };
      },
    );
    builder.addCase(saveSettings.fulfilled, (state, action) => {
      const {
        isDataSharingAllowed,
        networkDetails,
        isMemoValidationEnabled,
        networksList,
        isRpcHealthy,
        isSorobanPublicEnabled,
        isHideDustEnabled,
        isOpenSidebarByDefault,
        autoLockTimeoutMinutes,
      } = action?.payload || {
        ...initialState,
      };

      return {
        ...state,
        isDataSharingAllowed,
        isMemoValidationEnabled,
        networkDetails,
        networksList,
        isRpcHealthy,
        isSorobanPublicEnabled,
        isHideDustEnabled,
        isOpenSidebarByDefault: isOpenSidebarByDefault ?? false,
        autoLockTimeoutMinutes:
          autoLockTimeoutMinutes ?? DEFAULT_AUTO_LOCK_TIMEOUT_MINUTES,
      };
    });
    builder.addCase(saveExperimentalFeatures.pending, (state) => ({
      ...state,
      experimentalFeaturesState: SettingsState.LOADING,
    }));
    builder.addCase(saveExperimentalFeatures.fulfilled, (state, action) => {
      const {
        isExperimentalModeEnabled,
        isHashSigningEnabled,
        isNonSSLEnabled,
        networkDetails,
        networksList,
      } = action?.payload || {
        ...initialState,
      };

      return {
        ...state,
        isExperimentalModeEnabled,
        isHashSigningEnabled,
        isNonSSLEnabled,
        networkDetails,
        networksList,
        experimentalFeaturesState: SettingsState.SUCCESS,
      };
    });
    builder.addCase(
      changeNetwork.fulfilled,
      (
        state,
        action: PayloadAction<{
          networkDetails: NetworkDetails;
          isRpcHealthy: boolean;
        }>,
      ) => {
        const { networkDetails, isRpcHealthy } = action?.payload || {
          networkDetails: MAINNET_NETWORK_DETAILS,
          isRpcHealthy: false,
        };

        return {
          ...state,
          networkDetails,
          isRpcHealthy,
          settingsState: SettingsState.SUCCESS,
        };
      },
    );
    builder.addCase(changeNetwork.pending, (state) => ({
      ...state,
      settingsState: SettingsState.LOADING,
    }));
    builder.addCase(changeNetwork.rejected, (state) => ({
      ...state,
      settingsState: SettingsState.ERROR,
    }));
    builder.addCase(
      addCustomNetwork.fulfilled,
      (
        state,
        action: PayloadAction<{
          networksList: NetworkDetails[];
        }>,
      ) => {
        const { networksList } = action?.payload || {
          networksList: DEFAULT_NETWORKS,
        };

        return {
          ...state,
          networksList,
        };
      },
    );
    builder.addCase(addCustomNetwork.rejected, (state, action) => {
      const { errorMessage } = action.payload || { errorMessage: "" };

      return {
        ...state,
        error: errorMessage,
      };
    });
    builder.addCase(
      removeCustomNetwork.fulfilled,
      (
        state,
        action: PayloadAction<{
          networksList: NetworkDetails[];
        }>,
      ) => {
        const { networksList } = action?.payload || {
          networksList: DEFAULT_NETWORKS,
        };

        return {
          ...state,
          networksList,
        };
      },
    );
    builder.addCase(
      editCustomNetwork.fulfilled,
      (
        state,
        action: PayloadAction<{
          networkDetails: NetworkDetails;
          networksList: NetworkDetails[];
        }>,
      ) => {
        const { networkDetails, networksList } = action?.payload || {
          networkDetails: MAINNET_NETWORK_DETAILS,
          networksList: DEFAULT_NETWORKS,
        };

        return {
          ...state,
          networkDetails,
          networksList,
        };
      },
    );
    builder.addCase(
      addAssetsList.fulfilled,
      (
        state,
        action: PayloadAction<{
          assetsLists: AssetsLists;
        }>,
      ) => {
        const { assetsLists } = action?.payload || {
          assetsLists: initialState.assetsLists,
        };

        return {
          ...state,
          assetsLists,
        };
      },
    );
    builder.addCase(
      modifyAssetsList.fulfilled,
      (
        state,
        action: PayloadAction<{
          assetsLists: AssetsLists;
        }>,
      ) => {
        const { assetsLists } = action?.payload || {
          assetsLists: initialState.assetsLists,
        };

        return {
          ...state,
          assetsLists,
        };
      },
    );
  },
});

export const { reducer } = settingsSlice;

export const { clearSettingsError } = settingsSlice.actions;
export const saveSettingsAction = settingsSlice.actions.saveSettings;
export const saveBackendSettingsAction =
  settingsSlice.actions.saveBackendSettings;
export const setOverriddenBlockaidResponseAction =
  settingsSlice.actions.setOverriddenBlockaidResponse;
export const clearOverriddenBlockaidResponseAction =
  settingsSlice.actions.clearOverriddenBlockaidResponse;
export const { setDataCollectionGrants } = settingsSlice.actions;

export const settingsSelector = (state: {
  settings: Settings &
    IndexerSettings &
    ExperimentalFeatures & {
      assetsLists: AssetsLists;
      dataCollectionGrants?: DataCollectionGrants;
    } & typeof debugInitialState;
}) => state.settings;

export const settingsDataCollectionGrantsSelector = createSelector(
  settingsSelector,
  (settings) => settings.dataCollectionGrants ?? DATA_COLLECTION_UNKNOWN,
);

/**
 * Whether analytics and crash reports may be sent. On Firefox the built-in
 * data consent grant replaces the data-sharing setting, whose default is on.
 */
export const settingsDataSharingSelector = createSelector(
  settingsSelector,
  settingsDataCollectionGrantsSelector,
  (settings, grants) => {
    if (grants.status === "unknown") return false;
    if (grants.status === "supported") return grants.technical;
    return settings.isDataSharingAllowed;
  },
);

/**
 * Whether analytics may carry the seed-derived id and account_id_hash. Never on
 * Firefox: AMO rejected the id as ancillary personal data, consent or not.
 */
export const settingsWalletLinkedIdSelector = createSelector(
  settingsDataCollectionGrantsSelector,
  (grants) => grants.status === "unsupported",
);

/** Whether analytics may carry amounts and dApp sites. */
export const settingsPersonalDataSelector = createSelector(
  settingsDataCollectionGrantsSelector,
  (grants) => {
    if (grants.status === "unknown") return false;
    if (grants.status === "supported") return grants.personal;
    return true;
  },
);

export const settingsExperimentalModeSelector = createSelector(
  settingsSelector,
  (settings) => settings.isExperimentalModeEnabled,
);

export const settingsSorobanSupportedSelector = createSelector(
  settingsSelector,
  (settings) =>
    settings.networkDetails.network === MAINNET_NETWORK_DETAILS.network
      ? settings.isSorobanPublicEnabled && settings.isRpcHealthy
      : settings.isRpcHealthy,
);

export const settingsNetworkDetailsSelector = createSelector(
  settingsSelector,
  (settings) => settings.networkDetails,
);

export const settingsNetworksListSelector = createSelector(
  settingsSelector,
  (settings) => settings.networksList,
);

export const settingsPreferencesSelector = createSelector(
  settingsSelector,
  ({
    isDataSharingAllowed,
    isMemoValidationEnabled,
    isExperimentalModeEnabled,
  }) => ({
    isDataSharingAllowed,
    isMemoValidationEnabled,
    isExperimentalModeEnabled,
  }),
);

export const settingsErrorSelector = createSelector(
  settingsSelector,
  (settings) => settings.error,
);

export const settingsStateSelector = createSelector(
  settingsSelector,
  (settings) => settings.settingsState,
);

export const isNonSSLEnabledSelector = createSelector(
  settingsSelector,
  (settings) => !isMainnet(settings.networkDetails) || settings.isNonSSLEnabled,
);

export const overriddenBlockaidResponseSelector = createSelector(
  settingsSelector,
  (settings) => settings.overriddenBlockaidResponse,
);

export const isOpenSidebarByDefaultSelector = createSelector(
  settingsSelector,
  (settings) => settings.isOpenSidebarByDefault,
);

export const autoLockTimeoutMinutesSelector = createSelector(
  settingsSelector,
  (settings): AutoLockTimeoutMinutes =>
    settings.autoLockTimeoutMinutes ?? DEFAULT_AUTO_LOCK_TIMEOUT_MINUTES,
);
