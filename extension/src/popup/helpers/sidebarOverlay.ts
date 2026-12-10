import { createContext } from "react";

import { ROUTES } from "popup/constants/routes";
import { parsedSearchParam } from "helpers/urls";

/*
  In the sidebar, a dApp request is drawn over Home, instead of replacing the
  screen. See extension/specs/SIDEBAR_MODE.md.

  - Router renders Home and, above it, the request route (SidebarRoutes).
  - The request sheet slides up over Home, and slides down before Home comes
    back (leaveSidebarRequest).
*/

// Routes a dApp request can open in the sidebar (defense-in-depth for
// SIDEBAR_NAVIGATE).
export const SIDEBAR_REQUEST_ROUTE_PREFIXES = [
  ROUTES.signTransaction,
  ROUTES.signAuthEntry,
  ROUTES.signMessage,
  ROUTES.grantAccess,
  ROUTES.addToken,
  ROUTES.reviewAuthorization,
];

// Every route drawn over Home: the requests, and the New Signing Request
// screen shown when one arrives during a review.
export const SIDEBAR_OVERLAY_ROUTE_PREFIXES = [
  ...SIDEBAR_REQUEST_ROUTE_PREFIXES,
  ROUTES.confirmSidebarRequest,
];

export const isSidebarOverlayPath = (pathname: string) =>
  SIDEBAR_OVERLAY_ROUTE_PREFIXES.some((prefix) => pathname.startsWith(prefix));

// The uuid a request route carries in its encoded query, or "".
export const getSidebarRequestUuid = (route: string) => {
  const query = route.split("?")[1];
  if (!query) return "";
  try {
    const { uuid } = parsedSearchParam(query) as { uuid?: unknown };
    return typeof uuid === "string" ? uuid : "";
  } catch {
    return "";
  }
};

// Whether a dialog, menu or sheet is open. Radix draws dialogs and menus in
// a portal on <body>, outside the sidebar's layers, so one open on Home would
// sit over a request and keep its focus trap. A SlideupModal sheet (Wallets,
// Connected apps) stays in Home, but would still be open after the request,
// and its Escape handler listens on the document.
export const hasOpenModal = () =>
  !!document.querySelector(
    '[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"], [role="menu"][data-state="open"], .SlideupModal.open',
  );

/*
  Home, under a request: not rendered (the wallet isn't known to be unlocked
  yet), still loading (its loading screen shows), or ready.
*/
export type SidebarHomeState = "none" | "loading" | "ready";

/*
  Set by the request layer for the screens in it.
  - `isHidden` holds a request sheet down (it slides out like a closed one):
    while it leaves, and while Home is still loading, so the sheet slides up
    once Home shows rather than over Home's loading screen.
  - `registerRequestSheet` and `registerRequestLoading` tell the layer a
    sheet or a loading screen is up, so Home shows under it.
  - `homeState`: whether Home is there to show.
*/
interface RequestSheetVisibility {
  isHidden: boolean;
  registerRequestSheet?: () => () => void;
  registerRequestLoading?: () => () => void;
  homeState?: SidebarHomeState;
}
export const SheetVisibilityContext = createContext<RequestSheetVisibility>({
  isHidden: false,
});

// Set by the layer Home renders in, under a request: a loading screen there
// registers, so the request layer knows Home is still loading.
export const SidebarBaseLoadingContext = createContext<
  (() => () => void) | null
>(null);

/*
  The user confirmed or rejected: slide the request sheet down, then call
  onLeft to show Home again. The overlay registers the handler; with no
  overlay on screen, onLeft runs at once.
*/
type LeaveHandler = (onLeft: () => void) => void;
let leaveHandler: LeaveHandler | null = null;
export const setSidebarRequestLeaveHandler = (handler: LeaveHandler | null) => {
  leaveHandler = handler;
};
export const leaveSidebarRequest = (onLeft: () => void) => {
  if (leaveHandler) {
    leaveHandler(onLeft);
  } else {
    onLeft();
  }
};
