import React, { JSX, useEffect } from "react";
import {
  HashRouter,
  Routes,
  Navigate,
  Route,
  useLocation,
  Outlet,
} from "react-router-dom";
import { useSelector, useDispatch } from "react-redux";

import { APPLICATION_STATE } from "@shared/constants/applicationState";

import { ROUTES } from "popup/constants/routes";
import {
  applicationStateSelector,
  hasPrivateKeySelector,
  authErrorSelector,
} from "popup/ducks/accountServices";
import { settingsStateSelector } from "popup/ducks/settings";
import { navigate } from "popup/ducks/views";

import { AppError } from "popup/components/AppError";

import { ActiveTabProvider } from "popup/views/Account/contexts/activeTabContext";
import { Account } from "popup/views/Account";
import { AccountHistory } from "popup/views/AccountHistory";
import { AccountCreator } from "popup/views/AccountCreator";
import { AddWallet } from "popup/views/AddWallet";
import { CreateWallet } from "popup/views/CreateWallet";
import { ImportRecoveryPhrase } from "popup/views/ImportRecoveryPhrase";
import { ManageAssetsLists } from "popup/views/ManageAssetsLists";
import { ImportAccount } from "popup/views/AddAccount/ImportAccount";
import { SelectHardwareWallet } from "popup/views/AddAccount/connect/SelectHardwareWallet";
import { PluginWallet } from "popup/views/AddAccount/connect/PluginWallet";
import { DeviceConnect } from "popup/views/AddAccount/connect/DeviceConnect";
import { GrantAccess } from "popup/views/GrantAccess";
import { MnemonicPhrase } from "popup/views/MnemonicPhrase";
import { OnboardingStatus } from "popup/components/OnboardingStatus";
import { RecoverAccount } from "popup/views/RecoverAccount";
import { AddToken } from "popup/views/AddToken";
import { SignTransaction } from "popup/views/SignTransaction";
import { SignAuthEntry } from "popup/views/SignAuthEntry";
import { UnlockAccount } from "popup/views/UnlockAccount";
import { RebrandAnnouncement } from "popup/views/RebrandAnnouncement";
import { Welcome } from "popup/views/Welcome";
import { DisplayBackupPhrase } from "popup/views/DisplayBackupPhrase";
import {
  RevealRecoveryPhrase,
  RevealSecretKey,
} from "popup/views/RevealSecretKey";
import { EditAccount } from "popup/views/EditAccount";
import { AccountsRecovery } from "popup/views/AccountsRecovery";
import { Debug } from "popup/views/Debug";
import { IntegrationTest } from "popup/views/IntegrationTest";
import { ViewPublicKey } from "popup/views/ViewPublicKey";
import { Settings } from "popup/views/Settings";
import { Preferences } from "popup/views/Preferences";
import { Security } from "popup/views/Security";
import { AdvancedSettings } from "popup/views/AdvancedSettings";
import { AutoLockTimer } from "popup/views/AutoLockTimer";
import { About } from "popup/views/About";
import { Send } from "popup/views/Send";
import { ManageAssets } from "popup/views/ManageAssets";
import { Discover } from "popup/views/Discover";
import { TabBar } from "popup/components/TabBar";
import { shouldShowTabBar } from "popup/constants/tabBar";
import { AddCollectibles } from "popup/views/AddCollectibles";
import { VerifyAccount } from "popup/views/VerifyAccount";
import { Swap } from "popup/views/Swap";
import { Earn } from "popup/views/Earn";
import { EarnRoute } from "popup/views/Earn/EarnRoute";
import { ManageNetwork } from "popup/views/ManageNetwork";
import { LeaveFeedback } from "popup/views/LeaveFeedback";
import { AccountMigration } from "popup/views/AccountMigration";
import { AddFunds } from "popup/views/AddFunds";
import { ConfirmSidebarRequest } from "popup/views/ConfirmSidebarRequest";

import { DEV_SERVER } from "@shared/constants/services";
import { isSidebarMode } from "popup/helpers/isSidebarMode";
import { SidebarSigningListener } from "popup/components/SidebarSigningListener";
import { SessionLockListener } from "popup/components/SessionLockListener";
import { SettingsState } from "@shared/api/types";

import { SignMessage } from "./views/SignMessage";

import { View } from "./basics/layout/View";
import { AppDispatch } from "./App";

import "popup/metrics/views";

/*
We don't know if the user is missing their public key because
a) it’s in the keystore in localstorage and it needs to be extracted or b) the account doesn’t exist at all.
We are checking for applicationState here to find out if the account doesn’t exist
If an account doesn't exist, go to the <Welcome /> page; otherwise, go to <UnlockAccount/>
*/

const SidebarOnlyRoute = ({ children }: { children: JSX.Element }) => {
  if (!isSidebarMode()) {
    return <Navigate to={ROUTES.account} replace />;
  }
  return children;
};

const UnlockAccountRoute = ({ children }: { children: JSX.Element }) => {
  const applicationState = useSelector(applicationStateSelector);

  if (applicationState === APPLICATION_STATE.APPLICATION_STARTED) {
    return (
      <Navigate
        to={{
          pathname: "/",
        }}
      />
    );
  }
  return children;
};

export const VerifiedAccountRoute = ({
  children,
}: {
  children: JSX.Element;
}) => {
  const location = useLocation();
  const hasPrivateKey = useSelector(hasPrivateKeySelector);

  if (!hasPrivateKey) {
    return (
      <Navigate to={ROUTES.verifyAccount} state={{ from: location }} replace />
    );
  }
  return children;
};

// Broadcast to Redux when the route changes. We don't store location state, but
// we do use the actions for metrics.
const RouteListener = () => {
  const dispatch = useDispatch<AppDispatch>();
  const location = useLocation();
  const settingsState = useSelector(settingsStateSelector);

  useEffect(() => {
    if (settingsState === SettingsState.SUCCESS) {
      dispatch(navigate(location));
    }
  }, [dispatch, location, settingsState]);

  return null;
};

const NO_APP_LAYOUT_ROUTES = [
  ROUTES.mnemonicPhrase,
  ROUTES.mnemonicPhraseConfirmed,
  ROUTES.accountCreator,
  ROUTES.accountMigration,
  ROUTES.recoverAccount,
  ROUTES.welcome,
];

const Layout = () => {
  const location = useLocation();

  const applicationState = useSelector(applicationStateSelector);
  const error = useSelector(authErrorSelector);

  const isAppLayout = NO_APP_LAYOUT_ROUTES.every(
    (route) => route !== location.pathname,
  );

  if (applicationState === APPLICATION_STATE.APPLICATION_ERROR) {
    return <AppError>{error}</AppError>;
  }

  // No window-mode check is needed: the bar is wanted in popup, sidebar and
  // fullscreen alike, and standalone dApp signing popups open directly onto
  // signing routes, which the allow-list already excludes. If a mode ever does
  // need to opt out, that predicate belongs here rather than in
  // shouldShowTabBar, which stays pure and unit-testable.
  const hasTabBar = shouldShowTabBar(location.pathname);

  return (
    <View
      isAppLayout={isAppLayout}
      isScrollableView={location.pathname === "/"}
      hasTabBar={hasTabBar}
    >
      <Outlet />
      {hasTabBar && <TabBar />}
    </View>
  );
};

export const Router = () => (
  <HashRouter>
    <RouteListener />
    <SessionLockListener />
    {isSidebarMode() && <SidebarSigningListener />}
    <Routes>
      <Route path="/" element={<Layout />}>
        <Route
          index
          element={
            <ActiveTabProvider>
              <Account />
            </ActiveTabProvider>
          }
        ></Route>
        <Route path={ROUTES.discover} element={<Discover />}></Route>
        <Route
          path={ROUTES.accountHistory}
          element={<AccountHistory />}
        ></Route>
        <Route path={ROUTES.addWallet} element={<AddWallet />}></Route>
        <Route path={ROUTES.createWallet} element={<CreateWallet />}></Route>
        <Route
          path={ROUTES.importRecoveryPhrase}
          element={<ImportRecoveryPhrase />}
        ></Route>
        <Route path={ROUTES.addToken} element={<AddToken />}></Route>
        <Route path={ROUTES.importAccount} element={<ImportAccount />}></Route>
        <Route
          path={ROUTES.connectWallet}
          element={<SelectHardwareWallet />}
        ></Route>
        <Route
          path={ROUTES.connectWalletPlugin}
          element={<PluginWallet />}
        ></Route>
        <Route path={ROUTES.connectDevice} element={<DeviceConnect />}></Route>
        <Route path={ROUTES.viewPublicKey} element={<ViewPublicKey />}></Route>
        <Route
          path={ROUTES.signTransaction}
          element={<SignTransaction />}
        ></Route>
        <Route path={ROUTES.signAuthEntry} element={<SignAuthEntry />}></Route>
        <Route path={ROUTES.signMessage} element={<SignMessage />}></Route>
        <Route
          path={ROUTES.displayBackupPhrase}
          element={<DisplayBackupPhrase />}
        ></Route>
        <Route
          path={ROUTES.revealSecretKey}
          element={<RevealSecretKey />}
        ></Route>
        <Route
          path={ROUTES.revealRecoveryPhrase}
          element={<RevealRecoveryPhrase />}
        ></Route>
        <Route path={ROUTES.editAccount} element={<EditAccount />}></Route>
        <Route
          path={ROUTES.accountsRecovery}
          element={<AccountsRecovery />}
        ></Route>
        <Route path={ROUTES.grantAccess} element={<GrantAccess />}></Route>
        <Route
          path={ROUTES.confirmSidebarRequest}
          element={
            <SidebarOnlyRoute>
              <ConfirmSidebarRequest />
            </SidebarOnlyRoute>
          }
        ></Route>
        <Route
          path={ROUTES.mnemonicPhrase}
          element={<MnemonicPhrase mnemonicPhrase="" />}
        ></Route>
        <Route path={ROUTES.settings} element={<Settings />}></Route>
        <Route path={ROUTES.preferences} element={<Preferences />}></Route>
        <Route path={ROUTES.security} element={<Security />}></Route>
        <Route path={ROUTES.about} element={<About />}></Route>
        <Route path={ROUTES.leaveFeedback} element={<LeaveFeedback />}></Route>
        <Route
          path={ROUTES.unlockAccount}
          element={
            <UnlockAccountRoute>
              <UnlockAccount />
            </UnlockAccountRoute>
          }
        ></Route>
        <Route
          path={ROUTES.rebrandAnnouncement}
          element={
            <VerifiedAccountRoute>
              <RebrandAnnouncement />
            </VerifiedAccountRoute>
          }
        ></Route>
        <Route
          path={ROUTES.mnemonicPhraseConfirmed}
          element={<OnboardingStatus status="ready" />}
        ></Route>
        <Route
          path={ROUTES.accountCreator}
          element={<AccountCreator />}
        ></Route>
        <Route
          path={ROUTES.recoverAccount}
          element={<RecoverAccount />}
        ></Route>
        <Route path={ROUTES.verifyAccount} element={<VerifyAccount />}></Route>
        <Route
          path={`${ROUTES.sendPayment}/*`}
          element={
            <ActiveTabProvider>
              <Send />
            </ActiveTabProvider>
          }
        ></Route>
        <Route
          path={`${ROUTES.manageAssets}/*`}
          element={<ManageAssets />}
        ></Route>
        <Route
          path={ROUTES.addCollectibles}
          element={<AddCollectibles />}
        ></Route>
        <Route path={ROUTES.swap} element={<Swap />}></Route>
        <Route path={`${ROUTES.swap}/*`} element={<Swap />}></Route>
        <Route
          path={ROUTES.earn}
          element={
            <EarnRoute>
              <Earn />
            </EarnRoute>
          }
        ></Route>
        <Route
          path={`${ROUTES.earn}/*`}
          element={
            <EarnRoute>
              <Earn />
            </EarnRoute>
          }
        ></Route>
        <Route
          path={`${ROUTES.manageNetwork}/*`}
          element={<ManageNetwork />}
        ></Route>
        {/* Both of these are sheets on Home now. The route strings stay so a
            popup restoring its last location lands on Home rather than a blank
            screen. */}
        <Route
          path={ROUTES.manageConnectedApps}
          element={<Navigate to={ROUTES.account} replace />}
        ></Route>
        <Route
          path={`${ROUTES.manageAssetsLists}/*`}
          element={<ManageAssetsLists />}
        ></Route>
        <Route
          path={`${ROUTES.accountMigration}/*`}
          element={<AccountMigration />}
        ></Route>
        <Route
          path={ROUTES.advancedSettings}
          element={<AdvancedSettings />}
        ></Route>
        <Route path={ROUTES.autoLockTimer} element={<AutoLockTimer />}></Route>
        <Route path={ROUTES.addFunds} element={<AddFunds />} />
        <Route
          path={ROUTES.wallets}
          element={<Navigate to={ROUTES.account} replace />}
        />

        {DEV_SERVER && (
          <>
            <Route path={ROUTES.debug} element={<Debug />}></Route>
            <Route
              path={ROUTES.integrationTest}
              element={<IntegrationTest />}
            ></Route>
          </>
        )}
        <Route path={ROUTES.welcome} element={<Welcome />} />

        {/* Last, so it only catches what nothing above claimed. Retiring a
            route deletes its ROUTES entry and its <Route>, but a fullscreen
            tab or a bookmark can still be sitting on the old hash when the
            extension updates and reloads its pages -- and with no catch-all
            those rendered nothing at all. `/mnemonic-phrase/confirm`, retired
            in this release, was a blank screen for exactly that reason.
            Redirect to Home instead; `metrics/views.ts` keeps these paths out
            of screen-view tracking. */}
        <Route path="*" element={<Navigate to={ROUTES.account} replace />} />
      </Route>
    </Routes>
  </HashRouter>
);
