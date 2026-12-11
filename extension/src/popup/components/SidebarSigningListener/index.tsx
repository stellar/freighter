import { useEffect, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import browser from "webextension-polyfill";
import { ROUTES } from "popup/constants/routes";
import {
  getSidebarRequestUuid,
  isSidebarOverlayPath,
  leaveSidebarRequest,
  SIDEBAR_REQUEST_ROUTE_PREFIXES,
} from "popup/helpers/sidebarOverlay";
import { rejectSigningRequest } from "@shared/api/internal";
import {
  forgetNativeWindowClose,
  rememberNativeWindowClose,
} from "popup/helpers/navigate";
import {
  SIDEBAR_CLOSE,
  SIDEBAR_NAVIGATE,
  SIDEBAR_OPENED_BY_HANDOFF,
  SIDEBAR_REQUEST_DONE,
} from "@shared/constants/services";

export const SIDEBAR_PORT_NAME = "sidebar";

export const SidebarSigningListener = () => {
  // Read through refs: react-router recreates `navigate` on every route
  // change, and the effect below must run once.
  const navigate = useNavigate();
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;
  // The current route, read when window.close() is called.
  const location = useLocation();
  const locationRef = useRef(location);
  locationRef.current = location;

  useEffect(() => {
    let isUnmounted = false;
    let port: browser.Runtime.Port;

    // The request route the user just confirmed or rejected, while its sheet
    // slides down. It is done, so a request arriving now replaces it rather
    // than asking for the New Signing Request screen.
    let leavingHash: string | null = null;
    // Requests that arrived during the slide-down. They show once it ends,
    // so the next request visibly slides up as a new one.
    let heldRoutes: string[] = [];
    // The hand-off opened this sidebar, so the background closes it after the
    // last request. Sent back on reconnect: the background forgets it when
    // the port drops or its service worker restarts.
    let isOpenedByHandoff = false;

    /*
      A long-lived port to the background, which registers this sidebar on
      it and uses onDisconnect to forget it. Chrome stops an idle background
      service worker, which ends the port; reconnect at once, so the new
      service worker knows a sidebar is open when the next request comes.
      Without this, requests go to a popup window while the sidebar is open.
    */
    const connect = () => {
      const newPort = browser.runtime.connect({ name: SIDEBAR_PORT_NAME });
      port = newPort;
      newPort.onMessage.addListener(portHandler);
      newPort.onDisconnect.addListener(onDisconnect);
      // Send window ID so the background can register this sidebar
      browser.windows.getCurrent().then((win) => {
        // Unless the port has already ended.
        if (port === newPort && !isUnmounted)
          newPort.postMessage({
            windowId: win.id,
            ...(isOpenedByHandoff ? { openedByHandoff: true } : {}),
          });
      });
    };
    const onDisconnect = () => {
      // The extension was reloaded or removed: there is nothing to reach.
      if (isUnmounted || !browser.runtime?.id) return;
      // The background turns away sidebar pages opened in a tab, so retrying
      // there would loop. A side panel is not a tab.
      browser.tabs
        .getCurrent()
        .catch(() => undefined)
        .then((tab) => {
          if (!tab && !isUnmounted) connect();
        });
    };

    // In sidebar mode, window.close() would collapse the panel. Go home
    // instead. On a request screen, the user just confirmed or rejected: the
    // request sheet slides down to Home, and the background closes a sidebar
    // the hand-off opened once the dApp sends nothing more
    // (background/helpers/sidebarClose.ts).
    const originalClose = window.close.bind(window);
    // closeWindow() uses the original, for callers that must collapse the panel.
    rememberNativeWindowClose(originalClose);
    window.close = () => {
      // The "New Signing Request" screen counts: its Reject calls window.close().
      if (!isSidebarOverlayPath(locationRef.current.pathname)) {
        navigateRef.current(ROUTES.account);
        return;
      }
      port.postMessage({ type: SIDEBAR_REQUEST_DONE });
      const leftFrom = window.location.hash;
      leavingHash = leftFrom;
      leaveSidebarRequest(() => {
        if (isUnmounted || leavingHash !== leftFrom) return;
        leavingHash = null;
        const held = heldRoutes;
        heldRoutes = [];
        // Unless something else already moved the sidebar on.
        if (window.location.hash !== leftFrom) {
          held.forEach(showRequest);
          return;
        }
        const [next, ...rest] = held;
        if (!next) {
          navigateRef.current(ROUTES.account, { replace: true });
          return;
        }
        // Replaces the request that is done, so Back doesn't return to it.
        navigateRef.current(next, { replace: true });
        // Any more wait behind it, on the New Signing Request screen.
        rest.forEach(askToReview);
      });
    };

    // Listen for messages sent directly over the port from the background,
    // scoped to this sidebar only (no broadcast to other listeners).
    function portHandler(message: unknown) {
      if (typeof message !== "object" || message === null) return;
      const { type, route } = message as Record<string, unknown>;

      if (type === SIDEBAR_CLOSE) {
        originalClose();
        return;
      }

      if (type === SIDEBAR_OPENED_BY_HANDOFF) {
        isOpenedByHandoff = true;
        return;
      }

      if (type !== SIDEBAR_NAVIGATE || typeof route !== "string") return;

      // Only allow navigation to known signing routes
      if (
        !SIDEBAR_REQUEST_ROUTE_PREFIXES.some((prefix) =>
          route.startsWith(prefix),
        )
      ) {
        return;
      }

      // The hash, not the router location: it changes as soon as navigate()
      // runs, before the next render, so two quick requests see each other.
      if (leavingHash !== null && window.location.hash === leavingHash) {
        heldRoutes.push(route);
        return;
      }
      showRequest(route);
    }

    function askToReview(route: string) {
      // The screen shows one request. One it already shows, which the user
      // hasn't opened, is rejected rather than left waiting, unseen: the
      // dApp gets an answer, and the background can close the sidebar.
      const currentHash = window.location.hash.replace("#", "");
      if (currentHash.startsWith(ROUTES.confirmSidebarRequest)) {
        const replaced = new URLSearchParams(currentHash.split("?")[1]).get(
          "next",
        );
        const uuid = replaced ? getSidebarRequestUuid(replaced) : "";
        if (uuid) {
          rejectSigningRequest({ uuid }).catch(() => undefined);
        }
      }
      navigateRef.current(
        `${ROUTES.confirmSidebarRequest}?next=${encodeURIComponent(route)}`,
      );
    }

    function showRequest(route: string) {
      // If the user is already reviewing a signing request, show an
      // interstitial so they consciously acknowledge the new request
      // rather than having the screen silently swap underneath them.
      const isReviewing = isSidebarOverlayPath(
        window.location.hash.replace("#", ""),
      );
      if (isReviewing) {
        askToReview(route);
      } else {
        navigateRef.current(route);
      }
    }

    connect();

    return () => {
      isUnmounted = true;
      window.close = originalClose;
      forgetNativeWindowClose();
      port.onMessage.removeListener(portHandler);
      port.onDisconnect.removeListener(onDisconnect);
      port.disconnect();
    };
  }, []);

  return null;
};
