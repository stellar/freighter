import type { Mock } from "vitest";
import browser from "webextension-polyfill";
import { Store } from "redux";

import {
  EXTERNAL_SERVICE_TYPES,
  SIDEBAR_CLOSE,
  SIDEBAR_NAVIGATE,
  SIDEBAR_OPENED_BY_HANDOFF,
} from "@shared/constants/services";
import { ExternalRequest } from "@shared/api/types";
import { DataStorageAccess } from "background/helpers/dataStorageAccess";
import { sidebarQueueUuids } from "background/helpers/queueCleanup";
import {
  clearSidebarPort,
  setSidebarPort,
} from "background/helpers/sidebarPort";
import {
  handleSidebarRequestDone,
  resetSidebarCloseState,
  SIDEBAR_CLOSE_DELAY_MS,
} from "background/helpers/sidebarClose";
import {
  clearPendingSidebarHandoffs,
  requestSidebarHandoff,
  shouldTrySidebarHandoff,
} from "background/helpers/sidebarHandoff";
import {
  blobQueue,
  clearSidebarWindowId,
  setSidebarWindowId,
} from "background/messageListener/popupMessageListener";
import { getNetworkDetails } from "background/helpers/account";
import { freighterApiMessageListener } from "../freighterApiMessageListener";

// Tests for how openSigningWindow() routes a dApp request when the sidebar
// hand-off is tried: to the sidebar (SIDEBAR_NAVIGATE + sidebarQueueUuids)
// or to the popup window (windows.create).

vi.mock("webextension-polyfill", () => ({
  __esModule: true,
  default: {
    runtime: {
      id: "fake-id",
      getURL: (path: string) => `chrome-extension://fake-id${path}`,
    },
    windows: {
      create: vi.fn(),
      onRemoved: { addListener: vi.fn(), removeListener: vi.fn() },
    },
    tabs: { sendMessage: vi.fn() },
  },
}));

// Control the hand-off outcome; keep the real connection wait.
vi.mock("background/helpers/sidebarHandoff", async () => ({
  ...(await vi.importActual<typeof import("background/helpers/sidebarHandoff")>(
    "background/helpers/sidebarHandoff",
  )),
  shouldTrySidebarHandoff: vi.fn(),
  requestSidebarHandoff: vi.fn(),
}));

// Lets a test hold a request in preparation (requestAccess awaits these).
vi.mock("background/helpers/account", async () => {
  const actual = await vi.importActual<
    typeof import("background/helpers/account")
  >("background/helpers/account");
  return {
    ...actual,
    getNetworkDetails: vi.fn(actual.getNetworkDetails),
  };
});
vi.mock("background/helpers/allowListAuthorization", async () => ({
  ...(await vi.importActual<
    typeof import("background/helpers/allowListAuthorization")
  >("background/helpers/allowListAuthorization")),
  isSenderAllowed: vi.fn(() => false),
}));

vi.mock("@sentry/browser", () => ({
  captureException: vi.fn(),
}));

const mockShouldTry = shouldTrySidebarHandoff as Mock;
const mockGetNetworkDetails = getNetworkDetails as Mock;
const mockRequestHandoff = requestSidebarHandoff as Mock;
const mockWindowsCreate = browser.windows.create as Mock;
const mockSidePanelOpen = vi.fn();
const panelClosedListeners = new Set<(info: { windowId: number }) => void>();
(global as any).chrome = {
  sidePanel: {
    open: mockSidePanelOpen,
    onClosed: {
      addListener: (fn: (info: { windowId: number }) => void) =>
        panelClosedListeners.add(fn),
      removeListener: (fn: (info: { windowId: number }) => void) =>
        panelClosedListeners.delete(fn),
    },
  },
};
// Chrome closes a window's side panel (chrome.sidePanel.onClosed).
const closePanel = (windowId: number) =>
  [...panelClosedListeners].forEach((fn) => fn({ windowId }));

let uuidCounter = 0;
Object.defineProperty(globalThis.crypto, "randomUUID", {
  configurable: true,
  value: () => `uuid-${++uuidCounter}`,
});

const TAB_ID = 7;
const WINDOW_ID = 3;
const OTHER_WINDOW_ID = 4;

const sender = {
  id: "fake-id",
  url: "https://dapp.example/",
  frameId: 0,
  tab: { id: TAB_ID, windowId: WINDOW_ID },
} as browser.Runtime.MessageSender;

// Send a signMessage request. The handler's promise settles only when the
// user responds, so the tests check side effects instead of awaiting it.
const sendSignMessage = () => {
  void freighterApiMessageListener(
    {
      type: EXTERNAL_SERVICE_TYPES.SUBMIT_BLOB,
      blob: "hello",
      apiVersion: "4.0.0",
    } as unknown as ExternalRequest,
    sender,
    { getState: () => ({}) } as unknown as Store,
    {} as DataStorageAccess,
  );
  return `uuid-${uuidCounter}`;
};

// Send a requestAccess request whose preparation (a network lookup) stays
// pending until the returned function is called.
const sendRequestAccessHeldInPreparation = () => {
  let finishPreparation: () => void = () => undefined;
  mockGetNetworkDetails.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finishPreparation = () => resolve({ networkName: "Test" });
      }),
  );
  void freighterApiMessageListener(
    {
      type: EXTERNAL_SERVICE_TYPES.REQUEST_ACCESS,
    } as unknown as ExternalRequest,
    sender,
    { getState: () => ({ session: { publicKey: "" } }) } as unknown as Store,
    {
      getItem: vi.fn(() => Promise.resolve(undefined)),
    } as unknown as DataStorageAccess,
  );
  return { uuid: () => `uuid-${uuidCounter}`, finishPreparation };
};

const flushPromises = async () => {
  for (let i = 0; i < 10; i += 1) {
    await Promise.resolve();
  }
};

// Mimic a sidebar page connecting: the port first, then its window ID.
const connectSidebar = (windowId: number) => {
  const port = { postMessage: vi.fn() } as unknown as browser.Runtime.Port;
  setSidebarPort(port);
  setSidebarWindowId(windowId);
  return port;
};

const expectSidebarNavigation = (port: browser.Runtime.Port) =>
  expect(port.postMessage).toHaveBeenCalledWith({
    type: SIDEBAR_NAVIGATE,
    route: expect.stringMatching(/^\/sign-message\?/),
  });

// The user confirms or rejects: the request's screen unmounts, and the
// sidebar reports it is done.
const finishRequest = (port: browser.Runtime.Port, uuid: string) => {
  sidebarQueueUuids.delete(uuid);
  handleSidebarRequestDone(port);
};

const expectClosed = (port: browser.Runtime.Port) =>
  expect(port.postMessage).toHaveBeenCalledWith({ type: SIDEBAR_CLOSE });

describe("openSigningWindow with the sidebar hand-off", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    clearSidebarPort();
    clearSidebarWindowId();
    clearPendingSidebarHandoffs();
    resetSidebarCloseState();
    panelClosedListeners.clear();
    sidebarQueueUuids.clear();
    blobQueue.length = 0;
    mockShouldTry.mockReturnValue(true);
    mockWindowsCreate.mockResolvedValue({ id: 99 });
    mockSidePanelOpen.mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
    clearSidebarPort();
    clearSidebarWindowId();
    sidebarQueueUuids.clear();
    blobQueue.length = 0;
  });

  it("asks the dApp tab and frame for the hand-off", async () => {
    mockRequestHandoff.mockResolvedValue({ status: "no_user_activation" });
    sendSignMessage();
    await flushPromises();

    expect(mockRequestHandoff).toHaveBeenCalledWith({
      tabId: TAB_ID,
      frameId: 0,
    });
  });

  it("routes to the sidebar when it opens and connects", async () => {
    mockRequestHandoff.mockResolvedValue({ status: "opened" });
    const uuid = sendSignMessage();
    await flushPromises();

    // Waiting for the sidebar: nothing is routed yet.
    expect(mockWindowsCreate).not.toHaveBeenCalled();

    const port = connectSidebar(WINDOW_ID);
    await flushPromises();

    expectSidebarNavigation(port);
    expect(sidebarQueueUuids.has(uuid)).toBe(true);
    expect(mockWindowsCreate).not.toHaveBeenCalled();
    // The sidebar keeps this, for a background that restarts.
    expect(port.postMessage).toHaveBeenCalledWith({
      type: SIDEBAR_OPENED_BY_HANDOFF,
    });
  });

  it("opens the popup when the side panel closes before the sidebar connects, and ignores a later connection", async () => {
    mockRequestHandoff.mockResolvedValue({ status: "opened" });
    const uuid = sendSignMessage();
    await flushPromises();

    closePanel(WINDOW_ID);
    await flushPromises();

    expect(mockWindowsCreate).toHaveBeenCalledTimes(1);
    expect(mockWindowsCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        url: expect.stringContaining("/index.html#/sign-message?"),
      }),
    );
    expect(sidebarQueueUuids.has(uuid)).toBe(false);

    // A sidebar connects later: the request must not show there too.
    const port = connectSidebar(WINDOW_ID);
    await flushPromises();

    expect(port.postMessage).not.toHaveBeenCalled();
    expect(sidebarQueueUuids.has(uuid)).toBe(false);
  });

  it.each([
    ["the sidebar fails to open", { status: "open_failed", error: "nope" }],
    ["the page has no recent click", { status: "no_user_activation" }],
    ["the tab has no content script", { status: "no_content_script" }],
  ])("opens the popup at once when %s", async (_label, result) => {
    mockRequestHandoff.mockResolvedValue(result);
    const uuid = sendSignMessage();
    await flushPromises();

    expect(mockWindowsCreate).toHaveBeenCalledTimes(1);
    expect(sidebarQueueUuids.has(uuid)).toBe(false);
  });

  it("opens the popup when a sidebar connects only in another window", async () => {
    mockRequestHandoff.mockResolvedValue({ status: "opened" });
    const uuid = sendSignMessage();
    await flushPromises();

    const otherPort = connectSidebar(OTHER_WINDOW_ID);
    await flushPromises();
    // Still waiting for this window's sidebar.
    expect(mockWindowsCreate).not.toHaveBeenCalled();

    closePanel(WINDOW_ID);
    await flushPromises();

    expect(mockWindowsCreate).toHaveBeenCalledTimes(1);
    expect(otherPort.postMessage).not.toHaveBeenCalled();
    expect(sidebarQueueUuids.has(uuid)).toBe(false);
  });

  it.each([
    ["the page has no recent click", { status: "no_user_activation" }],
    ["the sidebar fails to open", { status: "open_failed", error: "nope" }],
  ])(
    "opens the popup when %s and another window's sidebar connects meanwhile",
    async (_label, result) => {
      let settleHandoff: (value: unknown) => void = () => undefined;
      mockRequestHandoff.mockReturnValue(
        new Promise((resolve) => {
          settleHandoff = resolve;
        }),
      );
      const uuid = sendSignMessage();
      await flushPromises();

      // A sidebar connects in another window while the hand-off runs.
      const otherPort = connectSidebar(OTHER_WINDOW_ID);
      settleHandoff(result);
      await flushPromises();

      expect(mockWindowsCreate).toHaveBeenCalledTimes(1);
      expect(otherPort.postMessage).not.toHaveBeenCalled();
      expect(sidebarQueueUuids.has(uuid)).toBe(false);
    },
  );

  it("uses this window's sidebar if it connects while a failed hand-off runs", async () => {
    let settleHandoff: (value: unknown) => void = () => undefined;
    mockRequestHandoff.mockReturnValue(
      new Promise((resolve) => {
        settleHandoff = resolve;
      }),
    );
    const uuid = sendSignMessage();
    await flushPromises();

    // The user opens the sidebar in the dApp's window themselves.
    const port = connectSidebar(WINDOW_ID);
    settleHandoff({ status: "no_user_activation" });
    await flushPromises();

    expectSidebarNavigation(port);
    expect(sidebarQueueUuids.has(uuid)).toBe(true);
    expect(mockWindowsCreate).not.toHaveBeenCalled();

    expect(port.postMessage).not.toHaveBeenCalledWith({
      type: SIDEBAR_OPENED_BY_HANDOFF,
    });
    // The user opened it, so it stays open after the request.
    finishRequest(port, uuid);
    vi.advanceTimersByTime(SIDEBAR_CLOSE_DELAY_MS);
    expect(port.postMessage).not.toHaveBeenCalledWith({ type: SIDEBAR_CLOSE });
  });

  it("skips the hand-off and uses a sidebar that is already connected", async () => {
    const port = connectSidebar(WINDOW_ID);
    const uuid = sendSignMessage();
    await flushPromises();

    expect(mockRequestHandoff).not.toHaveBeenCalled();
    expectSidebarNavigation(port);
    expect(sidebarQueueUuids.has(uuid)).toBe(true);
    expect(mockWindowsCreate).not.toHaveBeenCalled();
  });

  it("skips the hand-off when the setting is off", async () => {
    mockShouldTry.mockReturnValue(false);
    sendSignMessage();
    await flushPromises();

    expect(mockRequestHandoff).not.toHaveBeenCalled();
    expect(mockWindowsCreate).toHaveBeenCalledTimes(1);
  });
  it("skips the hand-off when a sidebar port is connected but has not reported its window yet", async () => {
    const port = { postMessage: vi.fn() } as unknown as browser.Runtime.Port;
    setSidebarPort(port);
    sendSignMessage();
    await flushPromises();

    // A connected port is an open sidebar: the hand-off would act on it.
    expect(mockRequestHandoff).not.toHaveBeenCalled();
    expect(mockWindowsCreate).toHaveBeenCalledTimes(1);
  });

  describe("closing a sidebar the hand-off opened", () => {
    const openByHandoff = async () => {
      mockRequestHandoff.mockResolvedValue({ status: "opened" });
      const uuid = sendSignMessage();
      await flushPromises();
      const port = connectSidebar(WINDOW_ID);
      await flushPromises();
      return { port, uuid };
    };

    it("closes after the request when nothing more arrives", async () => {
      const { port, uuid } = await openByHandoff();

      finishRequest(port, uuid);
      vi.advanceTimersByTime(SIDEBAR_CLOSE_DELAY_MS - 1);
      expect(port.postMessage).not.toHaveBeenCalledWith({
        type: SIDEBAR_CLOSE,
      });
      vi.advanceTimersByTime(1);
      expectClosed(port);
    });

    it("stays open for a follow-up request, then closes after it", async () => {
      const { port, uuid } = await openByHandoff();

      finishRequest(port, uuid);
      // The dApp sends its next request (connect, then sign).
      const nextUuid = sendSignMessage();
      await flushPromises();
      vi.advanceTimersByTime(SIDEBAR_CLOSE_DELAY_MS);

      expect(mockRequestHandoff).toHaveBeenCalledTimes(1);
      expect(sidebarQueueUuids.has(nextUuid)).toBe(true);
      expect(port.postMessage).not.toHaveBeenCalledWith({
        type: SIDEBAR_CLOSE,
      });

      finishRequest(port, nextUuid);
      vi.advanceTimersByTime(SIDEBAR_CLOSE_DELAY_MS);
      expectClosed(port);
    });

    it("stays open for a follow-up still being prepared when the delay runs out", async () => {
      const { port, uuid } = await openByHandoff();

      finishRequest(port, uuid);
      // The next request has arrived, but the background is still preparing
      // it when the delay runs out.
      const next = sendRequestAccessHeldInPreparation();
      vi.advanceTimersByTime(SIDEBAR_CLOSE_DELAY_MS);
      expect(port.postMessage).not.toHaveBeenCalledWith({
        type: SIDEBAR_CLOSE,
      });

      next.finishPreparation();
      await flushPromises();

      expect(sidebarQueueUuids.has(next.uuid())).toBe(true);
      expect(mockWindowsCreate).not.toHaveBeenCalled();
      expect(port.postMessage).not.toHaveBeenCalledWith({
        type: SIDEBAR_CLOSE,
      });
    });

    it("does not close while a request is still routed to it", async () => {
      const { port, uuid } = await openByHandoff();

      // A stale "done" while the request is still on screen.
      handleSidebarRequestDone(port);
      vi.advanceTimersByTime(SIDEBAR_CLOSE_DELAY_MS);

      expect(sidebarQueueUuids.has(uuid)).toBe(true);
      expect(port.postMessage).not.toHaveBeenCalledWith({
        type: SIDEBAR_CLOSE,
      });
    });

    it("sends a request that arrives once closing has started to the popup", async () => {
      const { port, uuid } = await openByHandoff();
      finishRequest(port, uuid);
      vi.advanceTimersByTime(SIDEBAR_CLOSE_DELAY_MS);
      expectClosed(port);
      (port.postMessage as Mock).mockClear();

      const lateUuid = sendSignMessage();
      await flushPromises();

      expect(mockWindowsCreate).toHaveBeenCalledTimes(1);
      expect(port.postMessage).not.toHaveBeenCalled();
      expect(sidebarQueueUuids.has(lateUuid)).toBe(false);
      // No second hand-off on a sidebar that is closing.
      expect(mockRequestHandoff).toHaveBeenCalledTimes(1);
    });
  });
});
