import browser from "webextension-polyfill";
import { SIDEBAR_CLOSE } from "@shared/constants/services";

import { sidebarQueueUuids } from "./queueCleanup";
import { getSidebarPort } from "./sidebarPort";

/*
  Closes a sidebar the hand-off opened, once the dApp has no more requests for
  it. See extension/specs/SIDEBAR_MODE.md.

  When the user confirms or rejects, the response goes to the dApp, and dApps
  often send their next request as soon as it arrives (connect, then sign).
  Nothing tells the background that a dApp is done, so it waits a short time
  after each finished request. A request routed to the sidebar in that time
  cancels the close, and the close starts again after that request. Once the
  close has started, requests go to the popup window instead.

  A sidebar the user opened is never closed here.
*/

// Long enough for a dApp's follow-up request to arrive: the SDK sends it as
// soon as the previous response reaches the page.
export const SIDEBAR_CLOSE_DELAY_MS = 500;

let isOpenedByHandoff = false;
let isClosing = false;
let closeTimer: ReturnType<typeof setTimeout> | null = null;

/** The hand-off opened the connected sidebar. */
export const markSidebarOpenedByHandoff = () => {
  isOpenedByHandoff = true;
};

/** The close has started: requests must not go to this sidebar. */
export const isSidebarClosing = () => isClosing;

/** A request was routed to the sidebar: keep it open. */
export const cancelSidebarClose = () => {
  if (closeTimer !== null) {
    clearTimeout(closeTimer);
    closeTimer = null;
  }
};

/** The sidebar reported that the user confirmed or rejected a request. */
export const handleSidebarRequestDone = (port: browser.Runtime.Port) => {
  if (!isOpenedByHandoff || isClosing) return;
  cancelSidebarClose();
  closeTimer = setTimeout(() => {
    closeTimer = null;
    // A request is still on screen, or routed and not yet shown.
    if (sidebarQueueUuids.size > 0) return;
    if (getSidebarPort() !== port) return;
    isClosing = true;
    port.postMessage({ type: SIDEBAR_CLOSE });
  }, SIDEBAR_CLOSE_DELAY_MS);
};

/** The sidebar disconnected. */
export const resetSidebarCloseState = () => {
  cancelSidebarClose();
  isOpenedByHandoff = false;
  isClosing = false;
};
