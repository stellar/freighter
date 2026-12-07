import browser from "webextension-polyfill";
import { Store } from "redux";

import {
  EXTERNAL_SERVICE_TYPES,
  SIDEBAR_NAVIGATE,
} from "@shared/constants/services";
import { ExternalRequest } from "@shared/api/types";
import { DataStorageAccess } from "background/helpers/dataStorageAccess";
import { sidebarQueueUuids } from "background/helpers/queueCleanup";
import {
  clearSidebarPort,
  setSidebarPort,
} from "background/helpers/sidebarPort";
import {
  SIDEBAR_CONNECT_TIMEOUT_MS,
  clearPendingSidebarHandoffs,
  requestSidebarHandoff,
  shouldTrySidebarHandoff,
} from "background/helpers/sidebarHandoff";
import {
  blobQueue,
  clearSidebarWindowId,
  setSidebarWindowId,
} from "background/messageListener/popupMessageListener";
import { freighterApiMessageListener } from "../freighterApiMessageListener";

// Tests for how openSigningWindow() routes a dApp request when the sidebar
// hand-off is tried: to the sidebar (SIDEBAR_NAVIGATE + sidebarQueueUuids)
// or to the popup window (windows.create).

jest.mock("webextension-polyfill", () => ({
  __esModule: true,
  default: {
    runtime: {
      id: "fake-id",
      getURL: (path: string) => `chrome-extension://fake-id${path}`,
    },
    windows: {
      create: jest.fn(),
      onRemoved: { addListener: jest.fn(), removeListener: jest.fn() },
    },
    tabs: { sendMessage: jest.fn() },
  },
}));

// Control the hand-off outcome; keep the real connection wait.
jest.mock("background/helpers/sidebarHandoff", () => ({
  ...jest.requireActual("background/helpers/sidebarHandoff"),
  shouldTrySidebarHandoff: jest.fn(),
  requestSidebarHandoff: jest.fn(),
}));

jest.mock("@sentry/browser", () => ({
  captureException: jest.fn(),
}));

const mockShouldTry = shouldTrySidebarHandoff as jest.Mock;
const mockRequestHandoff = requestSidebarHandoff as jest.Mock;
const mockWindowsCreate = browser.windows.create as jest.Mock;
const mockSidePanelOpen = jest.fn();
(global as any).chrome = { sidePanel: { open: mockSidePanelOpen } };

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

const flushPromises = async () => {
  for (let i = 0; i < 10; i += 1) {
    await Promise.resolve();
  }
};

// Mimic a sidebar page connecting: the port first, then its window ID.
const connectSidebar = (windowId: number) => {
  const port = { postMessage: jest.fn() } as unknown as browser.Runtime.Port;
  setSidebarPort(port);
  setSidebarWindowId(windowId);
  return port;
};

// closeWhenDone tells the sidebar to close itself after the request, and is
// sent only when the hand-off opened the sidebar for it.
const expectSidebarNavigation = (
  port: browser.Runtime.Port,
  { closeWhenDone }: { closeWhenDone: boolean },
) =>
  expect(port.postMessage).toHaveBeenCalledWith({
    type: SIDEBAR_NAVIGATE,
    route: expect.stringMatching(/^\/sign-message\?/),
    ...(closeWhenDone ? { closeWhenDone: true } : {}),
  });

describe("openSigningWindow with the sidebar hand-off", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    clearSidebarPort();
    clearSidebarWindowId();
    clearPendingSidebarHandoffs();
    sidebarQueueUuids.clear();
    blobQueue.length = 0;
    mockShouldTry.mockReturnValue(true);
    mockWindowsCreate.mockResolvedValue({ id: 99 });
    mockSidePanelOpen.mockResolvedValue(undefined);
  });

  afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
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

  it("routes to the sidebar when it opens and connects in time", async () => {
    mockRequestHandoff.mockResolvedValue({ status: "opened" });
    const uuid = sendSignMessage();
    await flushPromises();

    // Waiting for the sidebar: nothing is routed yet.
    expect(mockWindowsCreate).not.toHaveBeenCalled();

    const port = connectSidebar(WINDOW_ID);
    await flushPromises();

    expectSidebarNavigation(port, { closeWhenDone: true });
    expect(sidebarQueueUuids.has(uuid)).toBe(true);
    expect(mockWindowsCreate).not.toHaveBeenCalled();
  });

  it("opens the popup when the sidebar does not connect in time, and ignores a late connection", async () => {
    mockRequestHandoff.mockResolvedValue({ status: "opened" });
    const uuid = sendSignMessage();
    await flushPromises();

    jest.advanceTimersByTime(SIDEBAR_CONNECT_TIMEOUT_MS);
    await flushPromises();

    expect(mockWindowsCreate).toHaveBeenCalledTimes(1);
    expect(mockWindowsCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        url: expect.stringContaining("/index.html#/sign-message?"),
      }),
    );
    expect(sidebarQueueUuids.has(uuid)).toBe(false);

    // The sidebar connects late: the request must not show there too.
    const port = connectSidebar(WINDOW_ID);
    await flushPromises();

    expect(port.postMessage).not.toHaveBeenCalled();
    expect(sidebarQueueUuids.has(uuid)).toBe(false);
  });

  it.each([
    ["the sidebar fails to open", { status: "open_failed", error: "nope" }],
    ["the page has no recent click", { status: "no_user_activation" }],
    ["the tab has no content script", { status: "no_content_script" }],
    ["the content script does not reply", { status: "timeout" }],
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

    jest.advanceTimersByTime(SIDEBAR_CONNECT_TIMEOUT_MS);
    await flushPromises();

    expect(mockWindowsCreate).toHaveBeenCalledTimes(1);
    expect(otherPort.postMessage).not.toHaveBeenCalled();
    expect(sidebarQueueUuids.has(uuid)).toBe(false);
  });

  it.each([
    ["the hand-off fails", { status: "no_user_activation" }],
    ["the hand-off times out", { status: "timeout" }],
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

    expectSidebarNavigation(port, { closeWhenDone: false });
    expect(sidebarQueueUuids.has(uuid)).toBe(true);
    expect(mockWindowsCreate).not.toHaveBeenCalled();
  });

  it("skips the hand-off and uses a sidebar that is already connected", async () => {
    const port = connectSidebar(WINDOW_ID);
    const uuid = sendSignMessage();
    await flushPromises();

    expect(mockRequestHandoff).not.toHaveBeenCalled();
    expectSidebarNavigation(port, { closeWhenDone: false });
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
});
