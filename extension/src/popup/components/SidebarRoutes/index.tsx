import React, {
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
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
import {
  hasOpenModal,
  isSidebarOverlayPath,
  SidebarBaseLoadingContext,
  SidebarHomeState,
} from "popup/helpers/sidebarOverlay";
import { SidebarRequestOverlay } from "popup/components/SidebarRequestOverlay";

const HOME_LOCATION = { pathname: ROUTES.account, search: "", hash: "" };

// Tells SidebarRoutes which mount of the base layer is on screen. A sibling
// after the routes: its layout effect runs after theirs, so a loading screen
// in them has registered by then.
const BaseLayerMounted = ({
  mountKey,
  onMountChange,
}: {
  mountKey: number;
  onMountChange: (mountKey: number | null) => void;
}) => {
  useLayoutEffect(() => {
    onMountChange(mountKey);
    return () => onMountChange(null);
  }, [mountKey, onMountChange]);
  return null;
};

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

  // The screen the user was on before the request. If it was Home, Home
  // stays as it is under the request, rather than flashing its loading
  // screen. Any other screen gives way to a fresh Home, so nothing the user
  // had open there (a sheet, a menu) stays open under the request.
  const lastScreenRef = useRef(location);
  const wasOnHome = lastScreenRef.current.pathname === HOME_LOCATION.pathname;
  if (!isOverlay) lastScreenRef.current = location;

  const baseKeyRef = useRef(0);
  // Home also remounts, without the URL that opened it, if a request starts
  // while something is open on it (a token's details, a menu), which closes
  // it.
  const wasOverlayRef = useRef(isOverlay);
  const keepsHomeRef = useRef(false);
  if (isOverlay && !wasOverlayRef.current) {
    keepsHomeRef.current = wasOnHome && !hasOpenModal();
    if (wasOnHome && !keepsHomeRef.current) baseKeyRef.current += 1;
  }
  wasOverlayRef.current = isOverlay;

  // Home remounts when a request switches the active account (to the one it
  // signs with), so it doesn't keep the previous account's data.
  const lastPublicKeyRef = useRef(publicKey);
  if (
    isOverlay &&
    lastPublicKeyRef.current &&
    publicKey !== lastPublicKeyRef.current
  ) {
    baseKeyRef.current += 1;
  }
  lastPublicKeyRef.current = publicKey;

  // Not "onboarded" by applicationState alone: fetching app data sets it to
  // APPLICATION_LOADING, even from the cache, and a request screen fetches on
  // mount.
  const isUnlocked =
    !!publicKey &&
    hasPrivateKey &&
    applicationState !== APPLICATION_STATE.APPLICATION_STARTED;
  const showBase = !isOverlay || isUnlocked;

  // Home shows under a request sheet and while the request loads, and hides
  // behind a full-page request.
  const [showsHome, setShowsHome] = useState(false);
  const isBaseHidden = isOverlay && !showsHome;

  // Whether Home, under a request, is still loading. Only Home's loading
  // screen shows then: the request sheet waits for Home (one loading state,
  // not Home's then the request's).
  const [baseLoadingCount, setBaseLoadingCount] = useState(0);
  const registerBaseLoading = useCallback(() => {
    setBaseLoadingCount((count) => count + 1);
    return () => setBaseLoadingCount((count) => count - 1);
  }, []);
  // A base layer that has just mounted counts as loading until it has
  // committed, as its loading screen registers in that same commit.
  const [mountedBaseKey, setMountedBaseKey] = useState<number | null>(null);
  let homeState: SidebarHomeState = "ready";
  if (!showBase) {
    homeState = "none";
  } else if (mountedBaseKey !== baseKeyRef.current || baseLoadingCount > 0) {
    homeState = "loading";
  }

  const keepsHome = keepsHomeRef.current;
  const baseLocation = useMemo(() => {
    if (!isOverlay) return location;
    return keepsHome ? lastScreenRef.current : HOME_LOCATION;
  }, [isOverlay, location, keepsHome]);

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
          <SidebarBaseLoadingContext.Provider value={registerBaseLoading}>
            <Routes location={baseLocation}>{routes}</Routes>
          </SidebarBaseLoadingContext.Provider>
          <BaseLayerMounted
            mountKey={baseKeyRef.current}
            onMountChange={setMountedBaseKey}
          />
        </div>
      )}
      {isOverlay && (
        <SidebarRequestOverlay
          // Each request has its own uuid in the route.
          key={`${location.pathname}${location.search}`}
          onShowsHomeChange={setShowsHome}
          homeState={homeState}
        >
          <Routes>{routes}</Routes>
        </SidebarRequestOverlay>
      )}
    </>
  );
};
