import { createContext, useContext } from "react";
import { Location } from "react-router-dom";

import { ROUTES } from "popup/constants/routes";

/*
  In the sidebar, a dApp request is drawn over the screen the user was on (the
  "base"), instead of replacing it. See extension/specs/SIDEBAR_MODE.md.

  - Router renders the base route and, above it, the request route.
  - Open sheets on the base slide down while a request covers it, and back up
    afterwards (SheetVisibilityContext).
  - The request sheet slides up after them, and slides down before the base
    comes back (leaveSidebarRequest).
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

// Every route drawn over the base: the requests, and the New Signing Request
// screen shown when one arrives during a review.
export const SIDEBAR_OVERLAY_ROUTE_PREFIXES = [
  ...SIDEBAR_REQUEST_ROUTE_PREFIXES,
  ROUTES.confirmSidebarRequest,
];

export const isSidebarOverlayPath = (pathname: string) =>
  SIDEBAR_OVERLAY_ROUTE_PREFIXES.some((prefix) => pathname.startsWith(prefix));

// Navigation state on an overlay route: the screen to draw under it.
export interface SidebarOverlayState {
  backgroundLocation?: Pick<Location, "pathname" | "search" | "hash" | "state">;
}

export const getBackgroundLocation = (state: unknown) =>
  (state as SidebarOverlayState | null)?.backgroundLocation ?? null;

/*
  Hides sheets without closing them: a hidden sheet slides down but keeps its
  contents and tells its screen nothing, and slides back up once shown.
  `isCoveringBase` marks the base layer, whose open sheets the request sheet
  waits for. In the request layer, `registerRequestSheet` tells the overlay a
  sheet is on screen, so the base shows under its backdrop.
*/
interface SheetVisibility {
  isHidden: boolean;
  isCoveringBase: boolean;
  registerRequestSheet?: () => () => void;
}
export const SheetVisibilityContext = createContext<SheetVisibility>({
  isHidden: false,
  isCoveringBase: false,
});

/*
  Popovers and menus portal outside their screen, so `inert` on a covered
  screen doesn't reach them, and they would sit over the request. While its
  screen is covered, a popover passes `open={false}` (it comes back after, as
  sheets do).
*/
export const useIsCoveredBySidebarRequest = () => {
  const { isHidden, isCoveringBase } = useContext(SheetVisibilityContext);
  return isCoveringBase && isHidden;
};

// Base sheets that were open when a request covered them, with how long each
// takes to slide down.
const coveredOpenSheets = new Set<{ exitMs: number }>();
export const registerCoveredOpenSheet = (exitMs: number) => {
  const entry = { exitMs };
  coveredOpenSheets.add(entry);
  return () => {
    coveredOpenSheets.delete(entry);
  };
};
// How long the request sheet waits for the covered sheets to slide down.
export const getCoveredSheetsExitMs = () =>
  Math.max(0, ...[...coveredOpenSheets].map(({ exitMs }) => exitMs));

// Radix sheets open on the screen the user is on. A request that arrives
// while one is open replaces that screen with home (SidebarRoutes).
let openBaseRadixSheets = 0;
export const registerOpenBaseRadixSheet = () => {
  openBaseRadixSheets += 1;
  return () => {
    openBaseRadixSheets -= 1;
  };
};
export const getOpenBaseRadixSheetCount = () => openBaseRadixSheets;

/*
  The user confirmed or rejected: slide the request sheet down, then call
  onLeft to show the base again. The overlay registers the handler; with no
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
