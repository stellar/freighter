import React, { useMemo, useRef, useState } from "react";
import { useSelector } from "react-redux";
import { Routes, useLocation } from "react-router-dom";

import { APPLICATION_STATE } from "@shared/constants/applicationState";
import { ROUTES } from "popup/constants/routes";
import {
  applicationStateSelector,
  hardwareWalletTypeSelector,
  hasPrivateKeySelector,
  publicKeySelector,
} from "popup/ducks/accountServices";
import {
  getBackgroundLocation,
  isSidebarOverlayPath,
  SheetVisibilityContext,
} from "popup/helpers/sidebarOverlay";
import { SidebarRequestOverlay } from "popup/components/SidebarRequestOverlay";

const HOME_LOCATION = { pathname: ROUTES.account, search: "", hash: "" };

/*
  In the sidebar, a dApp request is drawn over the screen the user was on
  (helpers/sidebarOverlay.ts). The request always renders in the overlay, so it
  doesn't remount when the base appears. The base renders only once the wallet
  is unlocked: until then the request sends the user to the unlock screen, and
  a base screen could redirect at the same time.
*/
export const SidebarRoutes = ({ routes }: { routes: React.ReactNode }) => {
  const location = useLocation();
  const publicKey = useSelector(publicKeySelector);
  const hasPrivateKey = useSelector(hasPrivateKeySelector);
  const applicationState = useSelector(applicationStateSelector);
  const hardwareWalletType = useSelector(hardwareWalletTypeSelector);

  const isOverlay = isSidebarOverlayPath(location.pathname);
  // With a hardware wallet, a screen left underneath could react to the
  // request's device signing, whose state is shared, so the base is a freshly
  // loaded home (stellar/freighter#3180).
  const isFreshHome = isOverlay && !!hardwareWalletType;
  const baseKeyRef = useRef(0);
  const wasFreshHomeRef = useRef(false);
  if (isFreshHome && !wasFreshHomeRef.current) {
    baseKeyRef.current += 1;
  }
  wasFreshHomeRef.current = isFreshHome;

  const baseLocation = isOverlay
    ? (!isFreshHome && getBackgroundLocation(location.state)) || HOME_LOCATION
    : location;
  const isUnlocked =
    !!publicKey &&
    hasPrivateKey &&
    applicationState === APPLICATION_STATE.MNEMONIC_PHRASE_CONFIRMED;
  const showBase = !isOverlay || isUnlocked;

  // The base shows under a request sheet and hides behind a full-page request.
  const [hasRequestSheet, setHasRequestSheet] = useState(false);
  const isBaseHidden = isOverlay && !hasRequestSheet;

  const baseVisibility = useMemo(
    () => ({ isHidden: isOverlay, isCoveringBase: true }),
    [isOverlay],
  );

  return (
    <>
      {showBase && (
        <div
          className={`SidebarBaseLayer${
            isBaseHidden ? " SidebarBaseLayer--hidden" : ""
          }`}
          key={baseKeyRef.current}
        >
          <SheetVisibilityContext.Provider value={baseVisibility}>
            <Routes location={baseLocation}>{routes}</Routes>
          </SheetVisibilityContext.Provider>
        </div>
      )}
      {isOverlay && (
        <SidebarRequestOverlay
          key={location.key}
          onHasSheetChange={setHasRequestSheet}
        >
          <Routes>{routes}</Routes>
        </SidebarRequestOverlay>
      )}
    </>
  );
};
