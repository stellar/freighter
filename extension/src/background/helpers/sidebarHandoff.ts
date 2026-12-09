import browser from "webextension-polyfill";
import { SIDEBAR_HANDOFF_TYPES } from "@shared/constants/services";

/*
  Opens the sidebar for a dApp request when the user prefers the sidebar and
  no sidebar is open (Chrome only). See extension/specs/SIDEBAR_MODE.md.

  Chrome only allows chrome.sidePanel.open() in response to a user gesture.
  By the time a dApp request reaches openSigningWindow, the background has
  awaited other work and no longer has a gesture. So:

  1. The background makes a one-time nonce for the dApp's tab and frame, and
     sends REQUEST_OPEN_SIDEBAR to that tab's content script.
  2. The content script checks navigator.userActivation.isActive. If the page
     has a recent click, it sends CONTENT_OPEN_SIDEBAR with the nonce.
  3. handleSidebarHandoffMessage checks the sender, tab, frame and nonce, then
     calls chrome.sidePanel.open() with no `await` before it.

  Without the nonce, tab and sender checks, any web page could open the
  sidebar after a click. The background only accepts CONTENT_OPEN_SIDEBAR
  for a hand-off it started.
*/

export type SidebarHandoffResult =
  | { status: "opened" }
  | { status: "open_failed"; error: string }
  | { status: "no_user_activation" }
  | { status: "no_content_script"; error: string };

interface PendingHandoff {
  tabId: number;
  frameId: number;
  resolve: (result: SidebarHandoffResult) => void;
}

const pendingHandoffs = new Map<string, PendingHandoff>();

/*
  In-memory copy of the "open sidebar by default" setting. The open listener
  must not await storage, so it reads this instead. It is loaded by
  initSidebarBehavior and updated by saveSettings. After a service worker
  restart it is false until storage has been read, so the first request in
  that short window uses the popup window.
*/
let isOpenSidebarByDefault = false;

export const setIsOpenSidebarByDefaultCache = (value: boolean) => {
  isOpenSidebarByDefault = value;
};

/** True when a dApp request should try to open the sidebar first. */
export const shouldTrySidebarHandoff = () =>
  isOpenSidebarByDefault &&
  // Firefox has no way to open the sidebar without a direct user input.
  !(browser as any)?.sidebarAction &&
  typeof globalThis.chrome?.sidePanel?.open === "function";

const settle = (nonce: string, result: SidebarHandoffResult) => {
  const pending = pendingHandoffs.get(nonce);
  if (!pending) return;
  pendingHandoffs.delete(nonce);
  pending.resolve(result);
};

/**
 * Ask the dApp tab's content script to open the sidebar, if the page has a
 * recent click. Resolves with the outcome; never rejects.
 *
 * Every outcome is an event, with no timer: the content script's reply, or
 * the failure to deliver the request to it. With a recent click, the content
 * script replies only after the background has handled its
 * CONTENT_OPEN_SIDEBAR, which settles the hand-off first.
 */
export const requestSidebarHandoff = ({
  tabId,
  frameId = 0,
}: {
  tabId: number;
  frameId?: number;
}): Promise<SidebarHandoffResult> =>
  new Promise((resolve) => {
    const nonce = crypto.randomUUID();
    pendingHandoffs.set(nonce, { tabId, frameId, resolve });

    browser.tabs
      .sendMessage(
        tabId,
        { type: SIDEBAR_HANDOFF_TYPES.REQUEST_OPEN_SIDEBAR, nonce },
        { frameId },
      )
      .then((response: unknown) => {
        const userActivation = (response as { userActivation?: unknown })
          ?.userActivation;
        if (userActivation !== true) {
          settle(nonce, { status: "no_user_activation" });
          return;
        }
        // The page had a recent click, and the content script has already
        // heard back about its CONTENT_OPEN_SIDEBAR. If the hand-off is still
        // pending, that message never reached handleSidebarHandoffMessage.
        settle(nonce, {
          status: "open_failed",
          error: "Open message not handled",
        });
      })
      .catch((e: unknown) => {
        // No content script in that tab (for example, a page that loaded
        // before the extension was installed or updated).
        settle(nonce, {
          status: "no_content_script",
          error: e instanceof Error ? e.message : String(e),
        });
      });
  });

const isFromOwnContentScript = (sender: browser.Runtime.MessageSender) => {
  if (sender.id !== browser.runtime.id) return false;
  if (typeof sender.tab?.id !== "number") return false;
  // Extension pages opened in a tab also carry sender.tab; only accept
  // messages from web pages, which is where the content script runs.
  const extensionOrigin = browser.runtime.getURL("");
  return !(
    typeof sender.url === "string" && sender.url.startsWith(extensionOrigin)
  );
};

/**
 * runtime.onMessage listener for CONTENT_OPEN_SIDEBAR. It must stay
 * synchronous up to the chrome.sidePanel.open() call: any `await` before it
 * loses the user gesture. Returns undefined for every other message, so other
 * listeners handle them.
 */
export const handleSidebarHandoffMessage = (
  message: unknown,
  sender: browser.Runtime.MessageSender,
): Promise<{ opened: boolean; error?: string }> | undefined => {
  if (
    typeof message !== "object" ||
    message === null ||
    (message as { type?: unknown }).type !==
      SIDEBAR_HANDOFF_TYPES.CONTENT_OPEN_SIDEBAR
  ) {
    return undefined;
  }

  const reject = (error: string) => Promise.resolve({ opened: false, error });

  const { nonce } = message as { nonce?: unknown };
  if (typeof nonce !== "string") return reject("Invalid nonce");

  const pending = pendingHandoffs.get(nonce);
  if (!pending) return reject("Unknown or used nonce");

  // A message that fails these checks keeps the nonce, so it can't use up
  // the real one. If our content script's own message failed them, its reply
  // ends the hand-off (requestSidebarHandoff).
  if (!isFromOwnContentScript(sender)) return reject("Unauthorized sender");
  if (sender.tab?.id !== pending.tabId) return reject("Wrong tab");
  if ((sender.frameId ?? 0) !== pending.frameId) return reject("Wrong frame");

  // Use the nonce once, even if the open call below fails.
  pendingHandoffs.delete(nonce);

  const windowId = sender.tab!.windowId;
  if (typeof windowId !== "number") {
    pending.resolve({ status: "open_failed", error: "No window" });
    return reject("No window");
  }

  // No `await` before this call.
  let openPromise: Promise<void>;
  try {
    openPromise = chrome.sidePanel.open({ windowId });
  } catch (e) {
    openPromise = Promise.reject(e);
  }

  return openPromise.then(
    () => {
      pending.resolve({ status: "opened" });
      return { opened: true };
    },
    (e: unknown) => {
      const error = e instanceof Error ? e.message : String(e);
      pending.resolve({ status: "open_failed", error });
      return { opened: false, error };
    },
  );
};

/*
  After the hand-off opens the sidebar, the request waits for the sidebar page
  to load and connect. The wait ends on an event: the connection, or Chrome
  closing that window's side panel (chrome.sidePanel.onClosed, Chrome 142+),
  for example because the user closed it before it loaded. Then the request
  uses the popup window instead. A generous timer also ends it, so a panel
  whose page never connects (or a Chrome without onClosed) can't leave the
  request waiting forever.
*/
export const SIDEBAR_CONNECT_FALLBACK_TIMEOUT_MS = 10000;

// Each waiter waits for the sidebar of one window.
const connectionWaiters = new Map<(connected: boolean) => void, number>();

/** Called when a sidebar connects and sends its window ID. */
export const notifySidebarConnected = (windowId: number) => {
  connectionWaiters.forEach((expectedWindowId, resolve) => {
    if (expectedWindowId === windowId) resolve(true);
  });
};

const getSidePanelOnClosed = () =>
  (
    globalThis.chrome?.sidePanel as
      | { onClosed?: typeof chrome.sidePanel.onClosed }
      | undefined
  )?.onClosed;

/**
 * Resolves with true when the sidebar of the given window connects, or false
 * if that window's side panel closes first or the timer runs out. A sidebar that connects in
 * another window does not count. Call it in the same tick as the check that
 * this window's sidebar is not connected, so a connection cannot happen in
 * between.
 */
export const waitForSidebarConnection = (windowId: number): Promise<boolean> =>
  new Promise((resolve) => {
    const onClosed = getSidePanelOnClosed();
    const onPanelClosed = (info: { windowId: number }) => {
      if (info.windowId === windowId) waiter(false);
    };
    const timeoutId = setTimeout(
      () => waiter(false),
      SIDEBAR_CONNECT_FALLBACK_TIMEOUT_MS,
    );
    const waiter = (connected: boolean) => {
      clearTimeout(timeoutId);
      onClosed?.removeListener(onPanelClosed);
      connectionWaiters.delete(waiter);
      resolve(connected);
    };
    onClosed?.addListener(onPanelClosed);
    connectionWaiters.set(waiter, windowId);
  });

/** For tests. */
export const clearPendingSidebarHandoffs = () => {
  connectionWaiters.clear();
  pendingHandoffs.clear();
};
