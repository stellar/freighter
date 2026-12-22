import { METRIC_NAMES } from "popup/constants/metricsNames";

import {
  registerHandler,
  emitMetric,
  clearWalletUserIdForAnalytics,
  identifyNewWalletForAnalytics,
  whenAnalyticsUserIdReady,
} from "helpers/metrics";
import { scrubStrKeys } from "helpers/stellarStrKey";

import {
  createAccount,
  confirmPassword,
  confirmMnemonicPhrase,
  recoverAccount,
  resetWallet,
} from "popup/ducks/accountServices";
import { AppState } from "popup/App";

registerHandler<AppState>(createAccount.fulfilled, () => {
  emitMetric(METRIC_NAMES.onboardingPasswordCreated);
  // The wallet now exists and its mnemonic is in the session. Set the wallet
  // id as the Amplitude user id now, before onboarding.completed. The
  // earlier onboarding events are anonymous, and Amplitude merges them into
  // this user.
  void identifyNewWalletForAnalytics();
});
registerHandler<AppState>(createAccount.rejected, (_state, action) => {
  const { errorMessage } = action.payload;

  emitMetric(METRIC_NAMES.onboardingPasswordCreateFailed, {
    reason_code: scrubStrKeys(errorMessage) ?? errorMessage,
  });
});

registerHandler<AppState>(confirmPassword.fulfilled, () => {
  emitMetric(METRIC_NAMES.reauthCompleted);
});
registerHandler<AppState>(confirmPassword.rejected, (_state, action) => {
  const { errorMessage } = action.payload;

  emitMetric(METRIC_NAMES.reauthFailed, {
    reason_code: scrubStrKeys(errorMessage) ?? errorMessage,
  });
});

registerHandler<AppState>(confirmMnemonicPhrase.fulfilled, () => {
  emitMetric(METRIC_NAMES.onboardingRecoveryPhraseConfirmed);
  // Create-account onboarding completes on mnemonic confirm (also the skip
  // paths dispatch confirmMnemonicPhrase). Mirrors mobile's onboarding.completed.
  // Wait for the wallet id from createAccount, in case the user skipped the
  // phrase screen before the id resolved. Else the event is anonymous.
  whenAnalyticsUserIdReady(() => emitMetric(METRIC_NAMES.onboardingCompleted));
});
registerHandler<AppState>(confirmMnemonicPhrase.rejected, (_state, action) => {
  const { errorMessage } = action.payload;

  emitMetric(METRIC_NAMES.onboardingRecoveryPhraseConfirmFailed, {
    reason_code: scrubStrKeys(errorMessage) ?? errorMessage,
  });
});

registerHandler<AppState>(recoverAccount.fulfilled, () => {
  // The recovered wallet now exists. Set its id as the Amplitude user id
  // (see createAccount.fulfilled above), then send the completion event.
  void identifyNewWalletForAnalytics();
  // account_recovery.completed carries recovery_method.
  whenAnalyticsUserIdReady(() =>
    emitMetric(METRIC_NAMES.accountRecoveryCompleted, {
      recovery_method: "recovery_phrase",
    }),
  );
});
registerHandler<AppState>(recoverAccount.rejected, (_state, action) => {
  const { errorMessage } = action.payload;

  emitMetric(METRIC_NAMES.accountRecoveryFailed, {
    reason_code: scrubStrKeys(errorMessage) ?? errorMessage,
  });
});

registerHandler<AppState>(resetWallet.fulfilled, () => {
  // The wallet is erased, and the thunk removed the stored id. Clear the
  // Amplitude user id too, so the next wallet's onboarding in this page is
  // not sent under the erased wallet's user.
  clearWalletUserIdForAnalytics();
});
