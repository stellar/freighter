import { useEffect, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import browser from "webextension-polyfill";
import { ROUTES } from "popup/constants/routes";
import {
  getBackgroundLocation,
  isSidebarOverlayPath,
  leaveSidebarRequest,
  SIDEBAR_REQUEST_ROUTE_PREFIXES,
  SidebarOverlayState,
} from "popup/helpers/sidebarOverlay";
import {
  forgetNativeWindowClose,
  rememberNativeWindowClose,
} from "popup/helpers/navigate";
import {
  SIDEBAR_CLOSE,
  SIDEBAR_NAVIGATE,
  SIDEBAR_REQUEST_DONE,
} from "@shared/constants/services";

export const SIDEBAR_PORT_NAME = "sidebar";

export const SidebarSigningListener = () => {
  // Read through refs: react-router recreates `navigate` on every route
  // change, and the effect below must run once, so the sidebar keeps one
  // port to the background for its whole life. A reconnect would briefly
  // leave the background thinking no sidebar is open.
  const navigate = useNavigate();
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;
  // The current route, read when window.close() is called.
  const location = useLocation();
  const locationRef = useRef(location);
  locationRef.current = location;

  // The screen a request is drawn over (helpers/sidebarOverlay.ts): the one
  // the user was on, or, from a request or the New Signing Request screen,
  // the one under that. The ref may still hold the screen from before a
  // request that has just been navigated to, which is the right base too.
  const getBase = (): SidebarOverlayState["backgroundLocation"] | null => {
    const { pathname, search, hash, state } = locationRef.current;
    return isSidebarOverlayPath(pathname)
      ? getBackgroundLocation(state)
      : { pathname, search, hash, state };
  };
  const getBaseRef = useRef(getBase);
  getBaseRef.current = getBase;

  useEffect(() => {
    // Open a long-lived port to the background.
    // The background uses onDisconnect to reliably clear sidebarWindowId when sidebar closes.
    const port = browser.runtime.connect({ name: SIDEBAR_PORT_NAME });

    // Send window ID so the background can register this sidebar
    browser.windows.getCurrent().then((win) => {
      port.postMessage({ windowId: win.id });
    });

    // In sidebar mode, window.close() would collapse the panel. Navigate home
    // instead. On a request screen, the user just confirmed or rejected: the
    // request sheet slides down to the screen under it, and the background
    // closes a sidebar the hand-off opened once the dApp sends nothing more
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
      const base = getBaseRef.current();
      const leftFrom = window.location.hash;
      leaveSidebarRequest(() => {
        // A new request arrived while the sheet slid down: stay on it.
        if (window.location.hash !== leftFrom) return;
        const { pathname, search, hash, state } = base ?? {
          pathname: ROUTES.account,
        };
        navigateRef.current(
          { pathname, search, hash },
          { replace: true, state },
        );
      });
    };

    // Listen for messages sent directly over the port from the background,
    // scoped to this sidebar only (no broadcast to other listeners).
    const portHandler = (message: unknown) => {
      if (typeof message !== "object" || message === null) return;
      const { type, route } = message as Record<string, unknown>;

      if (type === SIDEBAR_CLOSE) {
        originalClose();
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

      // If the user is already reviewing a signing request, show an
      // interstitial so they consciously acknowledge the new request
      // rather than having the screen silently swap underneath them.
      // The hash, not locationRef: it changes as soon as navigate() runs,
      // before the next render, so two quick requests see each other.
      const currentHash = window.location.hash.replace("#", "");
      const isOnSigningRoute = isSidebarOverlayPath(currentHash);
      // Drawn over the screen the user was on.
      const state: SidebarOverlayState = {
        backgroundLocation: getBaseRef.current() ?? undefined,
      };

      if (isOnSigningRoute) {
        navigateRef.current(
          `${ROUTES.confirmSidebarRequest}?next=${encodeURIComponent(route)}`,
          { state },
        );
      } else {
        navigateRef.current(route, { state });
      }
    };

    port.onMessage.addListener(portHandler);

    return () => {
      window.close = originalClose;
      forgetNativeWindowClose();
      port.onMessage.removeListener(portHandler);
      port.disconnect();
    };
  }, []);

  return null;
};
