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

// How long a nonce stays valid. Chrome counts a click as a user gesture for
// about 5 seconds, so a later reply cannot open the sidebar anyway.
export const SIDEBAR_HANDOFF_NONCE_TTL_MS = 5000;

export type SidebarHandoffResult =
  | { status: "opened" }
  | { status: "open_failed"; error: string }
  | { status: "no_user_activation" }
  | { status: "no_content_script"; error: string }
  | { status: "timeout" };

interface PendingHandoff {
  tabId: number;
  frameId: number;
  expiresAt: number;
  timeoutId: ReturnType<typeof setTimeout>;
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
  clearTimeout(pending.timeoutId);
  pending.resolve(result);
};

/**
 * Ask the dApp tab's content script to open the sidebar, if the page has a
 * recent click. Resolves with the outcome; never rejects.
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
    const timeoutId = setTimeout(
      () => settle(nonce, { status: "timeout" }),
      SIDEBAR_HANDOFF_NONCE_TTL_MS,
    );
    pendingHandoffs.set(nonce, {
      tabId,
      frameId,
      expiresAt: Date.now() + SIDEBAR_HANDOFF_NONCE_TTL_MS,
      timeoutId,
      resolve,
    });

    browser.tabs
      .sendMessage(
        tabId,
        { type: SIDEBAR_HANDOFF_TYPES.REQUEST_OPEN_SIDEBAR, nonce },
        { frameId },
      )
      .then((response: unknown) => {
        // The content script replies at once with whether the page had a
        // recent click. If it did, the CONTENT_OPEN_SIDEBAR message settles
        // the hand-off; if not, settle now instead of waiting for the timeout.
        const userActivation = (response as { userActivation?: unknown })
          ?.userActivation;
        if (userActivation !== true) {
          settle(nonce, { status: "no_user_activation" });
        }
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

  if (!isFromOwnContentScript(sender)) return reject("Unauthorized sender");
  if (sender.tab?.id !== pending.tabId) return reject("Wrong tab");
  if ((sender.frameId ?? 0) !== pending.frameId) return reject("Wrong frame");

  // Use the nonce once, even if the open call below fails.
  pendingHandoffs.delete(nonce);
  clearTimeout(pending.timeoutId);

  if (Date.now() > pending.expiresAt) {
    pending.resolve({ status: "timeout" });
    return reject("Expired nonce");
  }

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

// How long to wait for a newly opened sidebar to load and connect before
// using the popup window instead.
export const SIDEBAR_CONNECT_TIMEOUT_MS = 2000;

// Each waiter waits for the sidebar of one window.
const connectionWaiters = new Map<(connected: boolean) => void, number>();

/** Called when a sidebar connects and sends its window ID. */
export const notifySidebarConnected = (windowId: number) => {
  connectionWaiters.forEach((expectedWindowId, resolve) => {
    if (expectedWindowId === windowId) resolve(true);
  });
};

/**
 * Resolves with true when the sidebar of the given window connects, or false
 * if it does not connect in time. A sidebar that connects in another window
 * does not count. Call it in the same tick as the check that this window's
 * sidebar is not connected, so a connection cannot happen in between.
 */
export const waitForSidebarConnection = (
  windowId: number,
  timeoutMs: number = SIDEBAR_CONNECT_TIMEOUT_MS,
): Promise<boolean> =>
  new Promise((resolve) => {
    const waiter = (connected: boolean) => {
      clearTimeout(timeoutId);
      connectionWaiters.delete(waiter);
      resolve(connected);
    };
    const timeoutId = setTimeout(() => waiter(false), timeoutMs);
    connectionWaiters.set(waiter, windowId);
  });

/** For tests. */
export const clearPendingSidebarHandoffs = () => {
  connectionWaiters.clear();
  pendingHandoffs.forEach(({ timeoutId }) => clearTimeout(timeoutId));
  pendingHandoffs.clear();
};
