import { captureException } from "@sentry/browser";

import { METRIC_NAMES } from "popup/constants/metricsNames";

import {
  registerHandler,
  emitMetric,
  emitScreenViewed,
  Flow,
  Step,
} from "helpers/metrics";
import { getTransactionInfo } from "helpers/stellar";
import { parsedSearchParam, getUrlHostname, getUrlDomain } from "helpers/urls";
import { isSidebarMode } from "popup/helpers/isSidebarMode";

import { navigate } from "popup/ducks/views";
import { AppState } from "popup/App";
import { ROUTES } from "popup/constants/routes";

interface ScreenDef {
  /**
   * Canonical, cross-platform screen name, declared as a literal so this map
   * is the single source of truth for screen identity.
   */
  screen_name: string;
  /** Product-area grouping; omit when no flow is a good fit. */
  flow?: Flow;
  /** Stage within a flow (see Step); omit for distinct-destination screens. */
  step?: Step;
}

/**
 * Single source of truth mapping each route to its canonical screen definition.
 * A navigate to any of these routes emits the consolidated `screen.viewed`
 * event carrying `screen_name` (+ `flow`/`step` where applicable). The legacy
 * per-screen "loaded screen: X" event names have been retired.
 *
 * Note: ROUTES.manageAssetsListsModifyAssetList is intentionally absent — it
 * historically emits a non-screen (action) event, which this change does not touch.
 */
const SCREEN_BY_ROUTE: Partial<Record<ROUTES, ScreenDef>> = {
  [ROUTES.welcome]: { screen_name: "welcome", flow: "onboarding" },
  [ROUTES.account]: { screen_name: "account", flow: "assets" },
  [ROUTES.discover]: { screen_name: "discover", flow: "discovery" },
  [ROUTES.accountHistory]: { screen_name: "account_history", flow: "history" },
  [ROUTES.addWallet]: { screen_name: "add_wallet", flow: "onboarding" },
  [ROUTES.createWallet]: { screen_name: "create_wallet", flow: "onboarding" },
  [ROUTES.importRecoveryPhrase]: {
    screen_name: "import_recovery_phrase",
    flow: "onboarding",
  },
  [ROUTES.importAccount]: { screen_name: "import_account", flow: "onboarding" },
  [ROUTES.connectWallet]: { screen_name: "connect_wallet", flow: "onboarding" },
  [ROUTES.connectWalletPlugin]: {
    screen_name: "connect_wallet_plugin",
    flow: "onboarding",
  },
  [ROUTES.connectDevice]: { screen_name: "connect_device", flow: "onboarding" },
  [ROUTES.addToken]: { screen_name: "add_token", flow: "signing" },
  [ROUTES.signMessage]: { screen_name: "sign_message", flow: "signing" },
  [ROUTES.signTransaction]: {
    screen_name: "sign_transaction",
    flow: "signing",
  },
  [ROUTES.reviewAuthorization]: {
    screen_name: "review_authorization",
    flow: "signing",
  },
  [ROUTES.signAuthEntry]: { screen_name: "sign_auth_entry", flow: "signing" },
  [ROUTES.grantAccess]: { screen_name: "grant_access", flow: "signing" },
  [ROUTES.mnemonicPhrase]: {
    screen_name: "mnemonic_phrase",
    flow: "onboarding",
  },
  [ROUTES.unlockAccount]: { screen_name: "unlock_account", flow: "security" },
  [ROUTES.rebrandAnnouncement]: { screen_name: "rebrand_announcement" },
  [ROUTES.ethenaLaunch]: { screen_name: "ethena_launch" },
  [ROUTES.verifyAccount]: { screen_name: "verify_account", flow: "security" },
  [ROUTES.mnemonicPhraseConfirmed]: {
    screen_name: "account_creator_finished",
    flow: "onboarding",
    step: "success",
  },
  [ROUTES.accountCreator]: {
    screen_name: "account_creator",
    flow: "onboarding",
  },
  [ROUTES.recoverAccount]: {
    screen_name: "recover_account",
    flow: "onboarding",
  },
  [ROUTES.displayBackupPhrase]: {
    // Canonical cross-platform name (RFC #2883): mobile uses show_recovery_phrase.
    screen_name: "show_recovery_phrase",
    flow: "security",
  },
  [ROUTES.revealSecretKey]: {
    screen_name: "show_secret_key",
    flow: "security",
  },
  [ROUTES.revealRecoveryPhrase]: {
    screen_name: "show_recovery_phrase",
    flow: "security",
  },
  [ROUTES.editAccount]: { screen_name: "edit_account", flow: "settings" },
  [ROUTES.accountsRecovery]: {
    screen_name: "accounts_recovery",
    flow: "settings",
  },
  [ROUTES.settings]: { screen_name: "settings", flow: "settings" },
  [ROUTES.preferences]: { screen_name: "preferences", flow: "settings" },
  [ROUTES.security]: { screen_name: "security", flow: "security" },
  [ROUTES.manageConnectedApps]: {
    screen_name: "manage_connected_apps",
    flow: "settings",
  },
  [ROUTES.about]: { screen_name: "about", flow: "settings" },
  [ROUTES.viewPublicKey]: {
    screen_name: "view_public_key_generator",
    flow: "assets",
  },
  [ROUTES.debug]: { screen_name: "debug" },
  [ROUTES.integrationTest]: { screen_name: "integration_test" },
  [ROUTES.addCollectibles]: { screen_name: "add_collectibles", flow: "assets" },
  [ROUTES.manageAssets]: { screen_name: "manage_assets", flow: "assets" },
  [ROUTES.searchAsset]: { screen_name: "search_asset", flow: "assets" },
  [ROUTES.addAsset]: { screen_name: "add_asset_manually", flow: "assets" },
  [ROUTES.swap]: { screen_name: "swap", flow: "swap" },
  [ROUTES.manageNetwork]: { screen_name: "manage_network", flow: "settings" },
  [ROUTES.addNetwork]: { screen_name: "add_network", flow: "settings" },
  [ROUTES.editNetwork]: { screen_name: "edit_network", flow: "settings" },
  [ROUTES.networkSettings]: {
    screen_name: "network_settings",
    flow: "settings",
  },
  [ROUTES.leaveFeedback]: { screen_name: "leave_feedback", flow: "settings" },
  [ROUTES.manageAssetsLists]: {
    screen_name: "manage_assets_lists",
    flow: "assets",
  },
  [ROUTES.accountMigration]: {
    screen_name: "account_migration",
    flow: "security",
  },
  [ROUTES.accountMigrationReviewMigration]: {
    screen_name: "account_migration_review_migration",
    flow: "security",
  },
  [ROUTES.accountMigrationMnemonicPhrase]: {
    screen_name: "account_migration_mnemonic_phrase",
    flow: "security",
  },
  [ROUTES.accountMigrationConfirmMigration]: {
    screen_name: "account_migration_confirm_migration",
    flow: "security",
  },
  [ROUTES.accountMigrationMigrationComplete]: {
    screen_name: "account_migration_migration_complete",
    flow: "security",
    step: "success",
  },
  [ROUTES.advancedSettings]: {
    screen_name: "advanced_settings",
    flow: "settings",
  },
  [ROUTES.autoLockTimer]: { screen_name: "auto_lock_timer", flow: "security" },
  [ROUTES.addFunds]: { screen_name: "add_fund", flow: "assets" },
  [ROUTES.wallets]: { screen_name: "wallets" },
  [ROUTES.confirmSidebarRequest]: {
    screen_name: "confirm_sidebar_request",
    flow: "signing",
  },
};

/**
 * Routes that intentionally emit NO screen-view. The send route is a container:
 * its per-step screens (send_payment_to / send_payment_amount / …) are emitted
 * by the Send flow's step effect, so tracking the bare container here would only
 * double-count. Mobile has no send_payment container either (RFC #2883, D8).
 *
 * Earn is a container for the same reason — earn_intro / earn_select_token /
 * earn_amount come from the Earn flow's own step effect, and earn_review /
 * earn_processing / earn_success from the screens that own them (the review
 * sheet and EarnSubmit).
 */
export const ROUTES_WITHOUT_SCREEN_VIEW = new Set<string>([
  ROUTES.sendPayment,
  ROUTES.earn,
  // Redirects, not screens. The design-parity restructure turned these three
  // into `<Navigate to={ROUTES.account} replace />` -- the paths survive only so
  // a popup restoring its last location lands on Home. Emitting for them would
  // report a screen nobody saw and then immediately report `account` as well,
  // double-counting every redirect. Their SCREEN_BY_ROUTE entries stay: the
  // handler `captureException`s on an uncatalogued path, and views.test.ts
  // asserts a mapping exists for every ROUTES value.
  ROUTES.manageAssets,
  ROUTES.manageConnectedApps,
  ROUTES.wallets,
  // The reveal views emit their own screens from the step they're on (the
  // warning, then the password screen, then the revealed secret after a
  // correct password).
  // Emitting the route's show_* screen on navigate would count a reveal before
  // the password was checked.
  ROUTES.revealSecretKey,
  ROUTES.revealRecoveryPhrase,
]);

/** Builds the screen.viewed props object, dropping any undefined flow/step. */
const screenProps = (
  screen: ScreenDef,
  extra: Record<string, unknown> = {},
): Record<string, unknown> => ({
  ...(screen.flow ? { flow: screen.flow } : {}),
  ...(screen.step ? { step: screen.step } : {}),
  ...extra,
});

registerHandler<AppState>(navigate, (_, a) => {
  // Awkward, but gives us types on action payload
  const action = a as ReturnType<typeof navigate>;
  const { pathname, search } = action.payload.location;

  // The modify-asset-list route historically emits a non-screen (action) event
  // rather than a screen-view. this change does not touch non-screen events, so
  // preserve it verbatim.
  if (pathname === ROUTES.manageAssetsListsModifyAssetList) {
    emitMetric(METRIC_NAMES.assetListModified);
    return;
  }

  // Intentionally-untracked routes (e.g. the send container) emit nothing.
  if (ROUTES_WITHOUT_SCREEN_VIEW.has(pathname)) {
    return;
  }

  const screen = SCREEN_BY_ROUTE[pathname as ROUTES];

  if (!screen) {
    // A path the router does not know: a retired route such as the old
    // `/account` Home path, or a URL typed or scripted by hand. The catch-all
    // redirects it to Home, which emits its own screen-view, so there is no
    // gap in the catalogue to report.
    if (!(Object.values(ROUTES) as string[]).includes(pathname)) {
      return;
    }

    // RFC #2883 (D6): an uncatalogued route is not tracked. Report to Sentry so
    // the gap is visible, but never throw inside the navigate handler — throwing
    // here risks breaking navigation for a route someone simply forgot to add.
    captureException(
      new Error(
        `No screen definition for path '${pathname}'; screen.viewed skipped`,
      ),
    );
    return;
  }

  // "/sign-transaction" and "/grant-access" require additional metrics on loaded page
  const isSidebarModeActivated = isSidebarMode();

  if (pathname === ROUTES.grantAccess || pathname === ROUTES.addToken) {
    const { url } = parsedSearchParam(search);

    emitScreenViewed(
      screen.screen_name,
      screenProps(screen, {
        domain: getUrlDomain(url),
        subdomain: getUrlHostname(url),
        sidebarMode: isSidebarModeActivated,
      }),
    );
  } else if (pathname === ROUTES.signTransaction) {
    const { url } = parsedSearchParam(search);
    const info = getTransactionInfo(search);

    const { operations, operationTypes } = info;

    emitScreenViewed(
      screen.screen_name,
      screenProps(screen, {
        domain: getUrlDomain(url),
        subdomain: getUrlHostname(url),
        sidebarMode: isSidebarModeActivated,
        number_of_operations: operations.length,
        operationTypes,
      }),
    );
  } else if (
    pathname === ROUTES.signAuthEntry ||
    pathname === ROUTES.signMessage
  ) {
    const { url } = parsedSearchParam(search);

    emitScreenViewed(
      screen.screen_name,
      screenProps(screen, {
        domain: getUrlDomain(url),
        subdomain: getUrlHostname(url),
        sidebarMode: isSidebarModeActivated,
      }),
    );
  } else {
    emitScreenViewed(screen.screen_name, screenProps(screen));
  }
});
