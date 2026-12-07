import { useEffect, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import browser from "webextension-polyfill";
import { ROUTES } from "popup/constants/routes";
import {
  forgetNativeWindowClose,
  rememberNativeWindowClose,
} from "popup/helpers/navigate";
import { SIDEBAR_NAVIGATE } from "@shared/constants/services";

export const SIDEBAR_PORT_NAME = "sidebar";

// Only allow navigation to known signing-related routes (defense-in-depth).
const ALLOWED_NAV_PREFIXES = [
  ROUTES.signTransaction,
  ROUTES.signAuthEntry,
  ROUTES.signMessage,
  ROUTES.grantAccess,
  ROUTES.addToken,
  ROUTES.reviewAuthorization,
];

// Routes that represent active signing/approval flows.
// When a new SIDEBAR_NAVIGATE arrives while the user is already on one of
// these, we show an interstitial instead of silently swapping the screen.
const SIGNING_ROUTE_PREFIXES = [
  ...ALLOWED_NAV_PREFIXES,
  ROUTES.confirmSidebarRequest,
];

export const SidebarSigningListener = () => {
  const navigate = useNavigate();
  // The current route, read when window.close() is called.
  const { pathname } = useLocation();
  const pathnameRef = useRef(pathname);
  pathnameRef.current = pathname;
  // True while the request on screen came with closeWhenDone: the background
  // opened this sidebar for it (Chrome sidebar hand-off). A ref, because the
  // effect below re-runs on every route change (`navigate` changes).
  const closeWhenDoneRef = useRef(false);

  useEffect(() => {
    // Open a long-lived port to the background.
    // The background uses onDisconnect to reliably clear sidebarWindowId when sidebar closes.
    const port = browser.runtime.connect({ name: SIDEBAR_PORT_NAME });

    // Send window ID so the background can register this sidebar
    browser.windows.getCurrent().then((win) => {
      port.postMessage({ windowId: win.id });
    });

    // In sidebar mode, window.close() would collapse the panel. Navigate home
    // instead, unless the sidebar was opened for the request on screen: then
    // close it after the user confirms or rejects, as the popup window would.
    const originalClose = window.close.bind(window);
    // closeWindow() uses the original, for callers that must collapse the panel.
    rememberNativeWindowClose(originalClose);
    window.close = () => {
      const isOnRequestRoute = ALLOWED_NAV_PREFIXES.some((prefix) =>
        pathnameRef.current.startsWith(prefix),
      );
      if (closeWhenDoneRef.current && isOnRequestRoute) {
        closeWhenDoneRef.current = false;
        originalClose();
        return;
      }
      navigate(ROUTES.account);
    };

    // Listen for navigation messages sent directly over the port from the
    // background, scoped to this sidebar only (no broadcast to other listeners).
    const portHandler = (message: unknown) => {
      if (typeof message !== "object" || message === null) return;
      const {
        type,
        route,
        closeWhenDone: closeAfter,
      } = message as Record<string, unknown>;
      if (type !== SIDEBAR_NAVIGATE || typeof route !== "string") return;

      // Only allow navigation to known signing routes
      if (!ALLOWED_NAV_PREFIXES.some((prefix) => route.startsWith(prefix))) {
        return;
      }

      // If the user is already reviewing a signing request, show an
      // interstitial so they consciously acknowledge the new request
      // rather than having the screen silently swap underneath them.
      const currentHash = window.location.hash.replace("#", "");
      const isOnSigningRoute = SIGNING_ROUTE_PREFIXES.some((prefix) =>
        currentHash.startsWith(prefix),
      );

      // Each request replaces the flag. A request that arrives during a
      // review never closes the sidebar, even with closeWhenDone: two requests
      // sent before a new sidebar connects both carry it. Closing would reject
      // the request left pending behind the interstitial.
      closeWhenDoneRef.current = closeAfter === true && !isOnSigningRoute;

      if (isOnSigningRoute) {
        navigate(
          `${ROUTES.confirmSidebarRequest}?next=${encodeURIComponent(route)}`,
        );
      } else {
        navigate(route);
      }
    };

    port.onMessage.addListener(portHandler);

    return () => {
      window.close = originalClose;
      forgetNativeWindowClose();
      port.onMessage.removeListener(portHandler);
      port.disconnect();
    };
  }, [navigate]);

  return null;
};
