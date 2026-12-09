import React, { useMemo, useRef, useState } from "react";
import { useSelector } from "react-redux";
import classNames from "classnames";
import { Routes, useLocation } from "react-router-dom";

import { APPLICATION_STATE } from "@shared/constants/applicationState";
import { ROUTES } from "popup/constants/routes";
import {
  applicationStateSelector,
  hasPrivateKeySelector,
  publicKeySelector,
} from "popup/ducks/accountServices";
import { isSidebarOverlayPath } from "popup/helpers/sidebarOverlay";
import { SidebarRequestOverlay } from "popup/components/SidebarRequestOverlay";

const HOME_LOCATION = { pathname: ROUTES.account, search: "", hash: "" };

/*
  In the sidebar, a dApp request is drawn over Home (helpers/sidebarOverlay.ts),
  whatever screen the user was on. The request always renders in the overlay,
  so it doesn't remount when Home appears. Home renders only once the wallet
  is unlocked: until then the request sends the user to the unlock screen, and
  Home could redirect at the same time.
*/
export const SidebarRoutes = ({ routes }: { routes: React.ReactNode }) => {
  const location = useLocation();
  const publicKey = useSelector(publicKeySelector);
  const hasPrivateKey = useSelector(hasPrivateKeySelector);
  const applicationState = useSelector(applicationStateSelector);

  const isOverlay = isSidebarOverlayPath(location.pathname);

  /*
    Home remounts when a request starts, so nothing the user had open on it
    (a sheet, a menu) stays open under the request. It reads its data from
    the cache. It also remounts when a request switches the active account
    (to the one it signs with), so it doesn't keep the previous account's
    data.
  */
  const baseKeyRef = useRef(0);
  const wasOverlayRef = useRef(false);
  const lastPublicKeyRef = useRef(publicKey);
  if (isOverlay && !wasOverlayRef.current) {
    baseKeyRef.current += 1;
  } else if (
    isOverlay &&
    lastPublicKeyRef.current &&
    publicKey !== lastPublicKeyRef.current
  ) {
    baseKeyRef.current += 1;
  }
  wasOverlayRef.current = isOverlay;
  lastPublicKeyRef.current = publicKey;

  // Not "onboarded" by applicationState alone: fetching app data sets it to
  // APPLICATION_LOADING, even from the cache, and a request screen fetches on
  // mount.
  const isUnlocked =
    !!publicKey &&
    hasPrivateKey &&
    applicationState !== APPLICATION_STATE.APPLICATION_STARTED;
  const showBase = !isOverlay || isUnlocked;

  // Home shows under a request sheet and hides behind a full-page request.
  const [hasRequestSheet, setHasRequestSheet] = useState(false);
  const isBaseHidden = isOverlay && !hasRequestSheet;

  const baseLocation = useMemo(
    () => (isOverlay ? HOME_LOCATION : location),
    [isOverlay, location],
  );

  return (
    <>
      {showBase && (
        <div
          className={classNames("SidebarBaseLayer", {
            "SidebarBaseLayer--covered": isOverlay,
            "SidebarBaseLayer--hidden": isBaseHidden,
          })}
          // Under a request, Home can't take focus or clicks, so Tab can't
          // leave the request for the screen behind it.
          inert={isOverlay}
          key={baseKeyRef.current}
        >
          <Routes location={baseLocation}>{routes}</Routes>
        </div>
      )}
      {isOverlay && (
        <SidebarRequestOverlay
          // Each request has its own uuid in the route.
          key={`${location.pathname}${location.search}`}
          onHasSheetChange={setHasRequestSheet}
        >
          <Routes>{routes}</Routes>
        </SidebarRequestOverlay>
      )}
    </>
  );
};
