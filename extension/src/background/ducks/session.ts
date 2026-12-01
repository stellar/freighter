import {
  createAsyncThunk,
  createSelector,
  createSlice,
} from "@reduxjs/toolkit";

import { Account, ErrorMessage } from "@shared/api/types";
import {
  getIsHardwareWalletActive,
  setLastUsedAccount,
} from "background/helpers/account";
import { DataStorageAccess } from "background/helpers/dataStorageAccess";
import { TEMPORARY_STORE_ID } from "constants/localStorageTypes";

export const logIn = createAsyncThunk<
  UiData,
  UiData & { localStore: DataStorageAccess },
  { rejectValue: ErrorMessage }
>("logIn", async ({ publicKey, allAccounts, localStore }, thunkApi) => {
  try {
    await setLastUsedAccount({ publicKey, localStore });
    return {
      publicKey,
      allAccounts,
    };
  } catch (e) {
    const message = e instanceof Error ? e.message : JSON.stringify(e);
    return thunkApi.rejectWithValue({ errorMessage: message });
  }
});

export const setActivePublicKey = createAsyncThunk<
  UiData,
  UiData & { localStore: DataStorageAccess },
  { rejectValue: ErrorMessage }
>("setActivePublicKey", async ({ publicKey, localStore }, thunkApi) => {
  try {
    await setLastUsedAccount({ publicKey, localStore });
    return {
      publicKey,
      privateKey: "",
    };
  } catch (e) {
    const message = e instanceof Error ? e.message : JSON.stringify(e);
    return thunkApi.rejectWithValue({ errorMessage: message });
  }
});

export type InitialState = UiData & AppData;

export interface SessionState {
  session: InitialState;
}

const initialState: InitialState = {
  publicKey: "",
  hashKey: {
    key: "",
  },
  allAccounts: [] as Account[],
  migratedMnemonicPhrase: "",
  pendingMnemonicPhrase: "",
  pendingMnemonicPhraseId: "",
  isHardwareWalletLocked: false,
};

interface UiData {
  publicKey: string;
  allAccounts?: Account[];
  migratedMnemonicPhrase?: string;
  /**
   * A phrase generated for a new source in an existing wallet, held until the
   * user confirms they saved it. Cleared once stored, and on lock or log out.
   */
  pendingMnemonicPhrase?: string;
  /**
   * Identifies the generation `pendingMnemonicPhrase` came from. Windows share
   * the session, so confirming must name the generation the user saw.
   */
  pendingMnemonicPhraseId?: string;
}

interface AppData {
  privateKey?: string;
  hashKey?: { key: string };
  password?: string;
  // True once the idle auto-lock alarm fires on a hardware-wallet-active
  // session. Hot-wallet (mnemonic) sessions are gated by `hashKey`
  // instead, which `timeoutAccountAccess` already clears. HW sessions
  // need a dedicated flag because `getIsHardwareWalletActive` is stored
  // in `localStore` and is not cleared by the lock path.
  isHardwareWalletLocked?: boolean;
}

export const sessionSlice = createSlice({
  name: "session",
  initialState,
  reducers: {
    reset: () => initialState,
    logOut: () => initialState,
    setActiveHashKey: (state, action: { payload: AppData }) => {
      const {
        hashKey = {
          key: "",
        },
      } = action.payload;

      return {
        ...state,
        hashKey,
      };
    },
    setMigratedMnemonicPhrase: (
      state,
      action: { payload: { migratedMnemonicPhrase: string } },
    ) => {
      const { migratedMnemonicPhrase = "" } = action.payload;

      return {
        ...state,
        migratedMnemonicPhrase,
      };
    },
    setPendingMnemonicPhrase: (
      state,
      action: {
        payload: {
          pendingMnemonicPhrase: string;
          pendingMnemonicPhraseId: string;
        };
      },
    ) => ({
      ...state,
      pendingMnemonicPhrase: action.payload.pendingMnemonicPhrase,
      pendingMnemonicPhraseId: action.payload.pendingMnemonicPhraseId,
    }),
    timeoutAccountAccess: (state) => ({
      ...state,
      pendingMnemonicPhrase: "",
      pendingMnemonicPhraseId: "",
      hashKey: {
        key: "",
      },
      password: "",
    }),
    // Idle auto-lock for hardware-wallet sessions. `timeoutAccountAccess`
    // clears the hot-wallet `hashKey`, but hardware-wallet "unlocked"
    // state is read off `localStore.isHardwareWalletActive` and is
    // unaffected by that — so without this flag, the idle alarm firing
    // on an HW-only session would be a silent no-op.
    lockHardwareWallet: (state) => ({
      ...state,
      isHardwareWalletLocked: true,
    }),
    unlockHardwareWallet: (state) => ({
      ...state,
      isHardwareWalletLocked: false,
    }),
    updateAccountName: (
      state,
      action: { payload: { id: string; updatedAccountName: string } },
    ) => {
      const { updatedAccountName, id } = action.payload;
      if (!state.allAccounts) {
        return state;
      }

      const newAllAccounts = state.allAccounts.map((account) => {
        if (id === account.id) {
          return {
            ...account,
            name: updatedAccountName,
          };
        }

        return account;
      });

      return {
        ...state,
        allAccounts: newAllAccounts,
      };
    },
  },
  extraReducers: (builder) => {
    builder.addCase(logIn.fulfilled, (state, action) => {
      state.publicKey = action.payload.publicKey;
      state.allAccounts = action.payload.allAccounts || [];
    });
    builder.addCase(setActivePublicKey.fulfilled, (state, action) => {
      state.publicKey = action.payload.publicKey;
      state.privateKey = "";
    });
  },
});

export const sessionSelector = (state: { session: UiData & AppData }) =>
  state.session;

export const {
  actions: {
    reset,
    logOut,
    setActiveHashKey,
    timeoutAccountAccess,
    lockHardwareWallet,
    unlockHardwareWallet,
    setMigratedMnemonicPhrase,
    setPendingMnemonicPhrase,
    updateAccountName,
  },
} = sessionSlice;

export const publicKeySelector = createSelector(
  sessionSelector,
  (session) => session.publicKey,
);
export const migratedMnemonicPhraseSelector = createSelector(
  sessionSelector,
  (session) => session.migratedMnemonicPhrase,
);
export const pendingMnemonicPhraseSelector = createSelector(
  sessionSelector,
  (session) => session.pendingMnemonicPhrase || "",
);
export const pendingMnemonicPhraseIdSelector = createSelector(
  sessionSelector,
  (session) => session.pendingMnemonicPhraseId || "",
);
export const allAccountsSelector = createSelector(
  sessionSelector,
  (session) => session.allAccounts || [],
);

export const buildHasPrivateKeySelector = (localStore: DataStorageAccess) =>
  createSelector(sessionSelector, async (session) => {
    const isHardwareWalletActive = await getIsHardwareWalletActive({
      localStore,
    });
    // A hardware-wallet session is unlocked only when it has not been
    // idle-locked AND the session still holds a public key. The session
    // store lives in `storage.session`, which the browser wipes on restart
    // and on extension reload/update. After a wipe, `isHardwareWalletLocked`
    // falls back to its `false` default, so without the public key check
    // an empty session would read as unlocked. The popup would then show
    // the unlock screen (no public key) while already treating the wallet
    // as unlocked, and a correct password would never navigate away.
    if (
      isHardwareWalletActive &&
      !session?.isHardwareWalletLocked &&
      !!session?.publicKey
    ) {
      return true;
    }
    if (!session?.hashKey?.key) {
      return false;
    }
    const temporaryStore = await localStore.getItem(TEMPORARY_STORE_ID);
    return !!temporaryStore && Object.keys(temporaryStore).length > 0;
  });

export const isHardwareWalletLockedSelector = createSelector(
  sessionSelector,
  (session) => !!session?.isHardwareWalletLocked,
);

export const hashKeySelector = createSelector(
  sessionSelector,
  (session) => session.hashKey,
);
