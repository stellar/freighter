import browser from "webextension-polyfill";
import { ROUTES } from "popup/constants/routes";
import {
  EXTERNAL_SERVICE_TYPES,
  SERVICE_TYPES,
  SIDEBAR_HANDOFF_TYPES,
  SIDEBAR_REQUEST_DONE,
} from "@shared/constants/services";
import { ExternalRequest, Response } from "@shared/api/types";
import { buildStore, flushSessionStore } from "background/store";

import {
  popupMessageListener,
  clearSidebarWindowId,
  setSidebarWindowId,
  responseQueue,
  transactionQueue,
  blobQueue,
  authEntryQueue,
  tokenQueue,
} from "./messageListener/popupMessageListener";
import {
  setSidebarPort,
  clearSidebarPort,
  getSidebarPort,
} from "./helpers/sidebarPort";
import { freighterApiMessageListener } from "./messageListener/freighterApiMessageListener";
import { SIDEBAR_PORT_NAME } from "popup/components/SidebarSigningListener";
import {
  handleSidebarRequestDone,
  markSidebarOpenedByHandoff,
  resetSidebarCloseState,
} from "./helpers/sidebarClose";
import {
  handleSidebarHandoffMessage,
  setIsOpenSidebarByDefaultCache,
} from "./helpers/sidebarHandoff";
import {
  sidebarQueueUuids,
  SIDEBAR_DISCONNECT_DEBOUNCE_MS,
} from "./helpers/queueCleanup";
import { removeUuidFromAllQueues } from "./messageListener/handlers/rejectSigningRequest";
import { broadcastSessionState } from "./messageListener/helpers/broadcast-session-state";
import {
  SESSION_ALARM_NAME,
  SessionTimer,
  clearSession,
} from "./helpers/session";
import {
  migrateFriendBotUrlNetworkDetails,
  normalizeMigratedData,
  migrateSorobanRpcUrlNetworkDetails,
  versionedMigration,
  markRebrandAnnouncementEligibility,
  markEthenaLaunchPromoEligibility,
} from "./helpers/dataStorage";
import {
  dataStorageAccess,
  browserLocalStorage,
} from "./helpers/dataStorageAccess";
import {
  ACCOUNT_MUTATING_SERVICE_TYPES,
  withAccountMutationLock,
} from "./helpers/account-mutation-lock";
import { IS_OPEN_SIDEBAR_BY_DEFAULT_ID } from "constants/localStorageTypes";
import { ServiceMessageRequest } from "@shared/api/types/message-request";
import {
  BrowserStorageKeyStore,
  KeyManager,
  ScryptEncrypter,
} from "@stellar/typescript-wallet-sdk-km";
import { BrowserStorageConfigParams } from "@stellar/typescript-wallet-sdk-km/lib/Plugins/BrowserStorageFacade";

const sessionTimer = new SessionTimer(dataStorageAccess(browserLocalStorage));

export const initContentScriptMessageListener = () => {
  browser?.runtime?.onMessage?.addListener((message: unknown) => {
    if (message === "runContentScript") {
      browser.tabs.executeScript({
        file: "contentScript.min.js",
      });
    }
    return undefined;
  });
};

export const initSidebarConnectionListener = () => {
  // Pending cleanup scheduled when a sidebar port disconnects.
  // Cancelled if a new port connects before it fires (sidebar reloaded
  // rather than closed, e.g. from chrome.sidePanel.open()).
  let pendingCleanup: ReturnType<typeof setTimeout> | null = null;

  browser.runtime.onConnect.addListener((port) => {
    if (port.name !== SIDEBAR_PORT_NAME) return;

    // Reject connections from content scripts; only extension pages are trusted.
    // Extension pages have no associated tab and load from the extension origin.
    const isExtensionPage =
      !port.sender?.tab &&
      port.sender?.id === browser.runtime.id &&
      port.sender?.url?.startsWith(browser.runtime.getURL(""));
    if (!isExtensionPage) {
      port.disconnect();
      return;
    }

    // A new sidebar connected — cancel any pending cleanup from a
    // previous port disconnect so in-flight requests stay alive.
    if (pendingCleanup !== null) {
      clearTimeout(pendingCleanup);
      pendingCleanup = null;
    }

    // Store port reference so openSigningWindow can send messages directly
    setSidebarPort(port);

    // Sidebar sends its window ID as first message, then SIDEBAR_REQUEST_DONE
    // each time the user confirms or rejects a request.
    port.onMessage.addListener((msg: unknown) => {
      if (typeof msg !== "object" || msg === null) return;
      if (
        "windowId" in msg &&
        typeof (msg as { windowId?: unknown }).windowId === "number"
      ) {
        setSidebarWindowId((msg as { windowId: number }).windowId);
        // A sidebar the hand-off opened, reconnecting (the port dropped, or
        // the service worker restarted): it is still the hand-off's to close.
        if ((msg as { openedByHandoff?: unknown }).openedByHandoff === true) {
          markSidebarOpenedByHandoff();
        }
        return;
      }
      if ((msg as { type?: unknown }).type === SIDEBAR_REQUEST_DONE) {
        handleSidebarRequestDone(port);
      }
    });

    // When sidebar closes, clear port state and schedule cleanup.
    // The cleanup is deferred because chrome.sidePanel.open() can
    // reload the sidebar page, causing a brief disconnect/reconnect.
    // Only schedule cleanup when the disconnecting port is the currently
    // active sidebar port — a stale port disconnecting should not trigger
    // cleanup while a newer port is still connected.
    port.onDisconnect.addListener(() => {
      if (getSidebarPort() !== port) {
        return;
      }

      clearSidebarPort();
      clearSidebarWindowId();
      resetSidebarCloseState();

      pendingCleanup = setTimeout(() => {
        pendingCleanup = null;

        // Reject only the signing requests that were routed to the sidebar.
        // Requests handled by standalone popup windows have their own
        // onWindowRemoved listeners and must not be cancelled here.
        for (const uuid of sidebarQueueUuids) {
          removeUuidFromAllQueues(uuid, {
            responseQueue,
            transactionQueue,
            blobQueue,
            authEntryQueue,
            tokenQueue,
          });
        }
        sidebarQueueUuids.clear();
      }, SIDEBAR_DISCONNECT_DEBOUNCE_MS);
    });
  });
};

/*
  Opens the sidebar for a dApp request (Chrome only). This listener must stay
  synchronous up to chrome.sidePanel.open(); see helpers/sidebarHandoff.ts.
*/
export const initSidebarHandoffListener = () => {
  browser?.runtime?.onMessage?.addListener(
    (request: unknown, sender: browser.Runtime.MessageSender) =>
      handleSidebarHandoffMessage(request, sender),
  );
};

const isSidebarHandoffMessage = (request: unknown) =>
  typeof request === "object" &&
  request !== null &&
  Object.values(SIDEBAR_HANDOFF_TYPES).includes(
    (request as { type?: unknown }).type as SIDEBAR_HANDOFF_TYPES,
  );

export const initExtensionMessageListener = () => {
  browser?.runtime?.onMessage?.addListener(
    (request: unknown, sender: browser.Runtime.MessageSender) => {
      // initSidebarHandoffListener answers these. Return undefined (not a
      // promise) so this listener does not send its own empty response first.
      if (isSidebarHandoffMessage(request)) {
        return undefined;
      }
      const type = (request as { type?: unknown } | null)?.type;
      if (
        typeof type === "string" &&
        ACCOUNT_MUTATING_SERVICE_TYPES.has(type)
      ) {
        // The lock covers building the store too: a store loaded before the
        // previous holder finished would flush its stale state over that
        // holder's writes.
        return withAccountMutationLock(() =>
          handleExtensionMessage(request, sender, true),
        );
      }
      return handleExtensionMessage(request, sender, false);
    },
  );
};

const handleExtensionMessage = async (
  request: unknown,
  sender: browser.Runtime.MessageSender,
  flushBeforeRelease: boolean,
) => {
  const sessionStore = await buildStore();
  const localStore = dataStorageAccess(browserLocalStorage);
  const localKeyStore = new BrowserStorageKeyStore();
  localKeyStore.configure({
    storage: browserLocalStorage as BrowserStorageConfigParams["storage"],
  });
  const keyManager = new KeyManager({
    keyStore: localKeyStore,
  });
  keyManager.registerEncrypter(ScryptEncrypter);
  // todo this is kinda ugly
  const req = request as ExternalRequest | Response;
  let res;

  try {
    if (Object.values(SERVICE_TYPES).includes(req.type as SERVICE_TYPES)) {
      res = await popupMessageListener(
        req as ServiceMessageRequest,
        sessionStore,
        localStore,
        keyManager,
        sessionTimer,
        sender,
      );
    }
    if (
      Object.values(EXTERNAL_SERVICE_TYPES).includes(
        req.type as EXTERNAL_SERVICE_TYPES,
      )
    ) {
      res = await freighterApiMessageListener(
        req as ExternalRequest,
        sender,
        sessionStore,
        localStore,
      );
    }
  } finally {
    if (flushBeforeRelease) {
      // The store's subscribe flush is fire-and-forget. Wait for the final
      // state to land before the lock passes to the next holder, which
      // loads the store from it. Also on a throw: a handler can dispatch
      // before it fails. flushSessionStore swallows its own errors, so the
      // handler's error still reaches the caller.
      await flushSessionStore(sessionStore);
    }
  }

  return res;
};

export const initInstalledListener = () => {
  browser?.runtime?.onInstalled.addListener(async ({ reason, temporary }) => {
    if (temporary) {
      return; // skip during development
    }
    switch (reason) {
      case "install":
        await browser.tabs.create({
          url: browser.runtime.getURL(`index.html#${ROUTES.welcome}`),
        });
        break;
      // TODO: case "update":
      // TODO: case "browser_update":
      default:
    }
  });
  browser?.runtime?.onInstalled.addListener(normalizeMigratedData);
  browser?.runtime?.onInstalled.addListener(migrateFriendBotUrlNetworkDetails);
  browser?.runtime?.onInstalled.addListener(migrateSorobanRpcUrlNetworkDetails);
  browser?.runtime?.onInstalled.addListener(versionedMigration);
  browser?.runtime?.onInstalled.addListener(markRebrandAnnouncementEligibility);
  browser?.runtime?.onInstalled.addListener(markEthenaLaunchPromoEligibility);
};

export const initSidebarBehavior = async () => {
  const localStore = dataStorageAccess(browserLocalStorage);
  const val =
    ((await localStore.getItem(IS_OPEN_SIDEBAR_BY_DEFAULT_ID)) as boolean) ??
    false;
  // The sidebar hand-off listener cannot await storage, so keep a copy.
  setIsOpenSidebarByDefaultCache(val);
  if (chrome.sidePanel?.setPanelBehavior) {
    // Chrome: delegate action-click to the side panel when enabled
    chrome.sidePanel
      .setPanelBehavior({ openPanelOnActionClick: val })
      .catch((e) => console.error("Failed to set panel behavior:", e));
  }
  // Firefox does not support "open sidebar by default" — sidebarAction.open()
  // requires a synchronous user gesture and there is no setPanelBehavior equivalent.
  // Users can still open the sidebar manually via the AccountHeader menu.
};

export const initAlarmListener = () => {
  browser?.alarms?.onAlarm.addListener(async ({ name }: { name: string }) => {
    if (name !== SESSION_ALARM_NAME) {
      return;
    }

    // Locking mid-import must not be undone by the import's later flush.
    const cleared = await withAccountMutationLock(async () => {
      // A fired alarm is gone, so a pending one means resetSession or
      // startSession rearmed the timer while this one waited for the lock.
      // The session it would clear has a new deadline.
      if (await browser.alarms.get(SESSION_ALARM_NAME)) {
        return false;
      }
      const sessionStore = await buildStore();
      const localStore = dataStorageAccess(browserLocalStorage);
      await clearSession({ sessionStore, localStore });
      await flushSessionStore(sessionStore);
      return true;
    });
    if (cleared) {
      await broadcastSessionState(SERVICE_TYPES.SESSION_LOCKED);
    }
  });
};
