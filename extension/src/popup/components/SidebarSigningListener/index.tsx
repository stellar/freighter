import { useEffect, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import browser from "webextension-polyfill";
import { ROUTES } from "popup/constants/routes";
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
  // Read through refs: react-router recreates `navigate` on every route
  // change, and the effect below must run once, so the sidebar keeps one
  // port to the background for its whole life. A reconnect would briefly
  // leave the background thinking no sidebar is open.
  const navigate = useNavigate();
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;
  // The current route, read when window.close() is called.
  const { pathname } = useLocation();
  const pathnameRef = useRef(pathname);
  pathnameRef.current = pathname;

  useEffect(() => {
    // Open a long-lived port to the background.
    // The background uses onDisconnect to reliably clear sidebarWindowId when sidebar closes.
    const port = browser.runtime.connect({ name: SIDEBAR_PORT_NAME });

    // Send window ID so the background can register this sidebar
    browser.windows.getCurrent().then((win) => {
      port.postMessage({ windowId: win.id });
    });

    // In sidebar mode, window.close() would collapse the panel. Navigate home
    // instead. On a request screen, the user just confirmed or rejected: tell
    // the background, which closes a sidebar the hand-off opened once the
    // dApp sends nothing more (background/helpers/sidebarClose.ts).
    const originalClose = window.close.bind(window);
    // closeWindow() uses the original, for callers that must collapse the panel.
    rememberNativeWindowClose(originalClose);
    window.close = () => {
      // The "New Signing Request" screen counts: its Reject calls window.close().
      const isOnRequestRoute = SIGNING_ROUTE_PREFIXES.some((prefix) =>
        pathnameRef.current.startsWith(prefix),
      );
      navigateRef.current(ROUTES.account);
      if (isOnRequestRoute) {
        port.postMessage({ type: SIDEBAR_REQUEST_DONE });
      }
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
      if (!ALLOWED_NAV_PREFIXES.some((prefix) => route.startsWith(prefix))) {
        return;
      }

      // If the user is already reviewing a signing request, show an
      // interstitial so they consciously acknowledge the new request
      // rather than having the screen silently swap underneath them.
      // The hash, not pathnameRef: it changes as soon as navigate() runs,
      // before the next render, so two quick requests see each other.
      const currentHash = window.location.hash.replace("#", "");
      const isOnSigningRoute = SIGNING_ROUTE_PREFIXES.some((prefix) =>
        currentHash.startsWith(prefix),
      );

      if (isOnSigningRoute) {
        navigateRef.current(
          `${ROUTES.confirmSidebarRequest}?next=${encodeURIComponent(route)}`,
        );
      } else {
        navigateRef.current(route);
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
