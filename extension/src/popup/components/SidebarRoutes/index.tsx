import React, { useEffect, useMemo, useRef, useState } from "react";
import { useSelector } from "react-redux";
import classNames from "classnames";
import { Routes, useLocation, useNavigate } from "react-router-dom";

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
  getOpenBaseRadixSheetCount,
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

  const navigate = useNavigate();
  const isOverlay = isSidebarOverlayPath(location.pathname);

  /*
    The base is a freshly loaded home, not the screen the user was on, when
    that screen could be hurt by the request (stellar/freighter#3180):
    - With a hardware wallet, a screen could react to the request's device
      signing, whose redux state is shared.
    - Add Token's trustline flow resets the Send and Swap draft
      (transactionSubmission) when it's done.
    - An open Radix sheet (Earn, asset details) can't be hidden without
      remounting its content, which could restart what it was doing, such as
      submitting a swap.
    Decided when a request starts, and kept until the requests end.
  */
  const discardRef = useRef(false);
  const wasOverlayRef = useRef(false);
  if (isOverlay && !wasOverlayRef.current) {
    discardRef.current = getOpenBaseRadixSheetCount() > 0;
  }
  if (!isOverlay) {
    discardRef.current = false;
  }
  if (
    isOverlay &&
    (!!hardwareWalletType || location.pathname.startsWith(ROUTES.addToken))
  ) {
    discardRef.current = true;
  }
  wasOverlayRef.current = isOverlay;
  const isFreshHome = isOverlay && discardRef.current;

  // Remount the base when it's discarded, even if it was home already, and
  // when a request switches the active account (to the one it signs with),
  // so the base doesn't keep the previous account's data.
  const baseKeyRef = useRef(0);
  const wasFreshHomeRef = useRef(false);
  const lastPublicKeyRef = useRef(publicKey);
  if (isFreshHome && !wasFreshHomeRef.current) {
    baseKeyRef.current += 1;
  }
  if (
    isOverlay &&
    lastPublicKeyRef.current &&
    publicKey !== lastPublicKeyRef.current
  ) {
    baseKeyRef.current += 1;
  }
  wasFreshHomeRef.current = isFreshHome;
  lastPublicKeyRef.current = publicKey;

  const backgroundLocation = getBackgroundLocation(location.state);
  const baseLocation = isOverlay
    ? (!isFreshHome && backgroundLocation) || HOME_LOCATION
    : location;

  // Record the discard in the navigation state, so a replacing request and
  // the return after the request use home too.
  const needsHomeState =
    isFreshHome && backgroundLocation?.pathname !== ROUTES.account;
  useEffect(() => {
    if (!needsHomeState) return;
    const { pathname, search, hash, state } = location;
    navigate(
      { pathname, search, hash },
      {
        replace: true,
        state: {
          ...(state as object | null),
          backgroundLocation: HOME_LOCATION,
        },
      },
    );
  }, [needsHomeState, location, navigate]);

  // Not "onboarded" by applicationState alone: fetching app data sets it to
  // APPLICATION_LOADING, even from the cache, and a request screen fetches on
  // mount.
  const isUnlocked =
    !!publicKey &&
    hasPrivateKey &&
    applicationState !== APPLICATION_STATE.APPLICATION_STARTED;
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
          className={classNames("SidebarBaseLayer", {
            "SidebarBaseLayer--covered": isOverlay,
            "SidebarBaseLayer--hidden": isBaseHidden,
          })}
          // Under a request, the base can't take focus or clicks, so Tab
          // can't leave the request for a screen behind it.
          inert={isOverlay}
          key={baseKeyRef.current}
        >
          <SheetVisibilityContext.Provider value={baseVisibility}>
            <Routes location={baseLocation}>{routes}</Routes>
          </SheetVisibilityContext.Provider>
        </div>
      )}
      {isOverlay && (
        <SidebarRequestOverlay
          // Not location.key: recording a discard replaces the location, and
          // the request mustn't remount. Each request has its own uuid.
          key={`${location.pathname}${location.search}`}
          onHasSheetChange={setHasRequestSheet}
        >
          <Routes>{routes}</Routes>
        </SidebarRequestOverlay>
      )}
    </>
  );
};
