import { Store } from "redux";
import { captureException } from "@sentry/browser";
import StellarHDWallet from "stellar-hd-wallet";
import { KeyManager } from "@stellar/typescript-wallet-sdk-km";

import { CreateAccountMessage } from "@shared/api/types/message-request";
import { getActiveAccountId } from "background/helpers/account";
import { clearAccount } from "../helpers/clear-account";
import { DataStorageAccess } from "background/helpers/dataStorageAccess";
import {
  APPLICATION_ID,
  REBRAND_ANNOUNCEMENT_STATUS_ID,
  ETHENA_LAUNCH_PROMO_STATUS_ID,
} from "constants/localStorageTypes";
import { REBRAND_ANNOUNCEMENT_STATUS } from "constants/rebrandAnnouncement";
import { ETHENA_LAUNCH_PROMO_STATUS } from "constants/ethenaLaunchPromo";
import { clearSession, SessionTimer } from "background/helpers/session";
import { storeAccount } from "../helpers/store-account";
import {
  addSecretSource,
  getPhraseSourceId,
} from "background/helpers/secret-sources";
import { SecretSourceType } from "@shared/api/types";
import { APPLICATION_STATE } from "@shared/constants/applicationState";
import {
  allAccountsSelector,
  buildHasPrivateKeySelector,
  publicKeySelector,
  reset,
} from "background/ducks/session";

const { fromMnemonic, generateMnemonic } = StellarHDWallet;

export const createAccount = async ({
  request,
  localStore,
  sessionStore,
  keyManager,
  sessionTimer,
}: {
  request: CreateAccountMessage;
  localStore: DataStorageAccess;
  sessionStore: Store;
  keyManager: KeyManager;
  sessionTimer: SessionTimer;
}) => {
  const { password, isOverwritingAccount } = request;

  if (isOverwritingAccount) {
    await clearAccount(localStore);
    sessionStore.dispatch(reset());
  }

  const mnemonicPhrase = generateMnemonic({ entropyBits: 128 });
  const wallet = fromMnemonic(mnemonicPhrase);

  // A new phrase's first account is its index 0.
  const DERIVATION_INDEX = 0;

  const keyPair = {
    publicKey: wallet.getPublicKey(DERIVATION_INDEX),
    privateKey: wallet.getSecret(DERIVATION_INDEX),
  };

  await clearSession({ localStore, sessionStore });

  try {
    const phraseSourceId = await getPhraseSourceId(mnemonicPhrase);
    await storeAccount({
      password,
      keyPair,
      mnemonicPhrase,
      phraseSourceId,
      sourceId: phraseSourceId,
      derivationIndex: DERIVATION_INDEX,
      isSettingHashKey: true,
      localStore,
      sessionStore,
      keyManager,
    });
    await addSecretSource({
      localStore,
      id: phraseSourceId,
      type: SecretSourceType.PHRASE,
    });
  } catch (e) {
    console.error(e);
    captureException(`Error creating account: ${JSON.stringify(e)}`);
    return { error: "Error creating account" };
  }

  await localStore.setItem(APPLICATION_ID, APPLICATION_STATE.PASSWORD_CREATED);
  // A new wallet goes through onboarding, which must not be followed by the
  // one-time rebrand announcement or launch promo.
  await localStore.setItem(
    REBRAND_ANNOUNCEMENT_STATUS_ID,
    REBRAND_ANNOUNCEMENT_STATUS.SEEN,
  );
  await localStore.setItem(
    ETHENA_LAUNCH_PROMO_STATUS_ID,
    ETHENA_LAUNCH_PROMO_STATUS.SEEN,
  );

  const currentState = sessionStore.getState();

  await sessionTimer.startSession();
  const hasPrivateKeySelector = buildHasPrivateKeySelector(localStore);

  return {
    allAccounts: allAccountsSelector(currentState),
    publicKey: publicKeySelector(currentState),
    activeAccountId: await getActiveAccountId({ localStore }),
    hasPrivateKey: await hasPrivateKeySelector(currentState),
  };
};
