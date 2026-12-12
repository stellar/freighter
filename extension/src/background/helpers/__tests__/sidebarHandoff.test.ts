import { SIDEBAR_HANDOFF_TYPES } from "@shared/constants/services";
import {
  SIDEBAR_CONNECT_FALLBACK_TIMEOUT_MS,
  clearPendingSidebarHandoffs,
  handleSidebarHandoffMessage,
  notifySidebarConnected,
  requestSidebarHandoff,
  waitForSidebarConnection,
  setIsOpenSidebarByDefaultCache,
  shouldTrySidebarHandoff,
} from "background/helpers/sidebarHandoff";

const mockTabsSendMessage = jest.fn();

jest.mock("webextension-polyfill", () => ({
  __esModule: true,
  default: {
    runtime: {
      id: "fake-id",
      getURL: (path: string) => `chrome-extension://fake-id/${path}`,
    },
    tabs: {
      sendMessage: (...args: unknown[]) => mockTabsSendMessage(...args),
    },
  },
}));

const mockOpen = jest.fn();
(global as any).chrome = { sidePanel: { open: mockOpen } };

// jsdom's crypto has no randomUUID.
let nonceCounter = 0;
Object.defineProperty(globalThis.crypto, "randomUUID", {
  configurable: true,
  value: () => `nonce-${++nonceCounter}`,
});

const TAB_ID = 7;
const WINDOW_ID = 3;

const contentScriptSender = (overrides: Record<string, unknown> = {}) =>
  ({
    id: "fake-id",
    url: "https://dapp.example/",
    frameId: 0,
    tab: { id: TAB_ID, windowId: WINDOW_ID },
    ...overrides,
  }) as any;

// Start a hand-off and return the nonce sent to the content script. The
// content script replies only when the test calls reply(), as the real one
// does once its CONTENT_OPEN_SIDEBAR has been handled.
const startHandoff = () => {
  let reply: (value: unknown) => void = () => undefined;
  mockTabsSendMessage.mockReturnValueOnce(
    new Promise((resolve) => {
      reply = resolve;
    }),
  );
  const result = requestSidebarHandoff({ tabId: TAB_ID, frameId: 0 });
  const [, message] = mockTabsSendMessage.mock.calls.at(-1)!;
  return {
    result,
    nonce: (message as { nonce: string }).nonce,
    reply: (value: unknown = { userActivation: true }) => reply(value),
  };
};

const openMessage = (nonce: unknown) => ({
  type: SIDEBAR_HANDOFF_TYPES.CONTENT_OPEN_SIDEBAR,
  nonce,
});

describe("sidebarHandoff", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    clearPendingSidebarHandoffs();
    mockOpen.mockResolvedValue(undefined);
  });

  describe("shouldTrySidebarHandoff", () => {
    it("follows the cached setting on Chrome", () => {
      setIsOpenSidebarByDefaultCache(false);
      expect(shouldTrySidebarHandoff()).toBe(false);
      setIsOpenSidebarByDefaultCache(true);
      expect(shouldTrySidebarHandoff()).toBe(true);
    });
  });

  it("sends the request to the dApp tab and frame", () => {
    startHandoff();
    expect(mockTabsSendMessage).toHaveBeenCalledWith(
      TAB_ID,
      {
        type: SIDEBAR_HANDOFF_TYPES.REQUEST_OPEN_SIDEBAR,
        nonce: expect.any(String),
      },
      { frameId: 0 },
    );
  });

  it("opens the sidebar synchronously for a valid nonce", async () => {
    const { result, nonce } = startHandoff();

    const response = handleSidebarHandoffMessage(
      openMessage(nonce),
      contentScriptSender(),
    );

    // Called before any await, so Chrome still sees the user gesture.
    expect(mockOpen).toHaveBeenCalledWith({ windowId: WINDOW_ID });
    await expect(response).resolves.toEqual({ opened: true });
    await expect(result).resolves.toEqual({ status: "opened" });
  });

  it("reports an open failure", async () => {
    mockOpen.mockRejectedValueOnce(
      new Error("may only be called in response to a user gesture"),
    );
    const { result, nonce } = startHandoff();

    await expect(
      handleSidebarHandoffMessage(openMessage(nonce), contentScriptSender()),
    ).resolves.toEqual({
      opened: false,
      error: "may only be called in response to a user gesture",
    });
    await expect(result).resolves.toEqual({
      status: "open_failed",
      error: "may only be called in response to a user gesture",
    });
  });

  it("accepts a nonce only once", async () => {
    const { nonce } = startHandoff();
    await handleSidebarHandoffMessage(
      openMessage(nonce),
      contentScriptSender(),
    );

    await expect(
      handleSidebarHandoffMessage(openMessage(nonce), contentScriptSender()),
    ).resolves.toEqual({ opened: false, error: "Unknown or used nonce" });
    expect(mockOpen).toHaveBeenCalledTimes(1);
  });

  it.each([
    [
      "an unknown nonce",
      openMessage("not-a-real-nonce"),
      {},
      "Unknown or used nonce",
    ],
    ["a missing nonce", openMessage(undefined), {}, "Invalid nonce"],
  ])("rejects %s", async (_label, message, senderOverrides, error) => {
    startHandoff();
    await expect(
      handleSidebarHandoffMessage(
        message,
        contentScriptSender(senderOverrides),
      ),
    ).resolves.toEqual({ opened: false, error });
    expect(mockOpen).not.toHaveBeenCalled();
  });

  it.each([
    ["another tab", { tab: { id: 99, windowId: WINDOW_ID } }, "Wrong tab"],
    ["another frame", { frameId: 2 }, "Wrong frame"],
    ["another extension", { id: "other-extension" }, "Unauthorized sender"],
    [
      "an extension page in a tab",
      { url: "chrome-extension://fake-id/index.html" },
      "Unauthorized sender",
    ],
    ["a sender with no tab", { tab: undefined }, "Unauthorized sender"],
  ])(
    "rejects a message from %s and keeps the nonce",
    async (_label, overrides, error) => {
      const { result, nonce } = startHandoff();

      await expect(
        handleSidebarHandoffMessage(
          openMessage(nonce),
          contentScriptSender(overrides),
        ),
      ).resolves.toEqual({ opened: false, error });
      expect(mockOpen).not.toHaveBeenCalled();

      // A rejected sender must not be able to use up the real nonce.
      await expect(
        handleSidebarHandoffMessage(openMessage(nonce), contentScriptSender()),
      ).resolves.toEqual({ opened: true });
      await expect(result).resolves.toEqual({ status: "opened" });
    },
  );

  it("ignores other messages", () => {
    expect(
      handleSidebarHandoffMessage(
        { type: "SOMETHING_ELSE" },
        contentScriptSender(),
      ),
    ).toBeUndefined();
    expect(
      handleSidebarHandoffMessage(null, contentScriptSender()),
    ).toBeUndefined();
  });

  it("settles at once when the page has no recent click", async () => {
    const { result, reply } = startHandoff();
    reply({ userActivation: false });
    await expect(result).resolves.toEqual({ status: "no_user_activation" });
  });

  it("settles when the tab has no content script", async () => {
    mockTabsSendMessage.mockRejectedValueOnce(
      new Error(
        "Could not establish connection. Receiving end does not exist.",
      ),
    );
    const result = requestSidebarHandoff({ tabId: TAB_ID });
    await expect(result).resolves.toEqual({
      status: "no_content_script",
      error: "Could not establish connection. Receiving end does not exist.",
    });
  });

  it("ends a hand-off whose open message never arrived", async () => {
    // The content script saw a click, but its CONTENT_OPEN_SIDEBAR never
    // reached the background before it replied.
    const { result, nonce, reply } = startHandoff();
    reply();

    await expect(result).resolves.toEqual({
      status: "open_failed",
      error: "Open message not handled",
    });
    // The nonce is used up: a late message can't open the sidebar.
    await expect(
      handleSidebarHandoffMessage(openMessage(nonce), contentScriptSender()),
    ).resolves.toEqual({ opened: false, error: "Unknown or used nonce" });
    expect(mockOpen).not.toHaveBeenCalled();
  });

  it("ends a hand-off whose open message failed the checks", async () => {
    const { result, nonce, reply } = startHandoff();

    await handleSidebarHandoffMessage(
      openMessage(nonce),
      contentScriptSender({ frameId: 2 }),
    );
    reply();

    await expect(result).resolves.toEqual({
      status: "open_failed",
      error: "Open message not handled",
    });
    expect(mockOpen).not.toHaveBeenCalled();
  });

  it("keeps the result of a handled open message when the reply arrives", async () => {
    const { result, nonce, reply } = startHandoff();

    await handleSidebarHandoffMessage(
      openMessage(nonce),
      contentScriptSender(),
    );
    reply();

    await expect(result).resolves.toEqual({ status: "opened" });
  });

  describe("waitForSidebarConnection", () => {
    const listeners = new Set<(info: { windowId: number }) => void>();
    const onClosed = {
      addListener: (fn: (info: { windowId: number }) => void) =>
        listeners.add(fn),
      removeListener: (fn: (info: { windowId: number }) => void) =>
        listeners.delete(fn),
    };
    const closePanel = (windowId: number) =>
      [...listeners].forEach((fn) => fn({ windowId }));

    beforeEach(() => {
      listeners.clear();
      (global as any).chrome.sidePanel.onClosed = onClosed;
    });
    afterEach(() => {
      delete (global as any).chrome.sidePanel.onClosed;
    });

    it("resolves with true when the window's sidebar connects", async () => {
      const connected = waitForSidebarConnection(WINDOW_ID);
      notifySidebarConnected(WINDOW_ID);
      await expect(connected).resolves.toBe(true);
      expect(listeners.size).toBe(0);
    });

    it("resolves with false when the window's side panel closes", async () => {
      const connected = waitForSidebarConnection(WINDOW_ID);
      closePanel(WINDOW_ID);
      await expect(connected).resolves.toBe(false);
      expect(listeners.size).toBe(0);
    });

    it("ignores another window's side panel and sidebar", async () => {
      let settled = false;
      const connected = waitForSidebarConnection(WINDOW_ID).then((value) => {
        settled = true;
        return value;
      });
      closePanel(WINDOW_ID + 1);
      notifySidebarConnected(WINDOW_ID + 1);
      await Promise.resolve();
      expect(settled).toBe(false);

      notifySidebarConnected(WINDOW_ID);
      await expect(connected).resolves.toBe(true);
    });

    it("resolves each waiter with its own window's sidebar", async () => {
      const first = waitForSidebarConnection(WINDOW_ID);
      const second = waitForSidebarConnection(WINDOW_ID + 1);
      notifySidebarConnected(WINDOW_ID + 1);
      await expect(second).resolves.toBe(true);
      notifySidebarConnected(WINDOW_ID);
      await expect(first).resolves.toBe(true);
    });

    it("does not give a later connection to a request whose panel closed", async () => {
      const closed = waitForSidebarConnection(WINDOW_ID);
      closePanel(WINDOW_ID);
      await expect(closed).resolves.toBe(false);

      const next = waitForSidebarConnection(WINDOW_ID);
      notifySidebarConnected(WINDOW_ID);
      await expect(next).resolves.toBe(true);
    });

    it("gives up when the page never connects, even with onClosed", async () => {
      jest.useFakeTimers();
      try {
        const connected = waitForSidebarConnection(WINDOW_ID);
        jest.advanceTimersByTime(SIDEBAR_CONNECT_FALLBACK_TIMEOUT_MS);
        await expect(connected).resolves.toBe(false);
        expect(listeners.size).toBe(0);
      } finally {
        jest.useRealTimers();
      }
    });

    describe("without chrome.sidePanel.onClosed", () => {
      beforeEach(() => {
        delete (global as any).chrome.sidePanel.onClosed;
        jest.useFakeTimers();
      });
      afterEach(() => jest.useRealTimers());

      it("falls back to a timer", async () => {
        const connected = waitForSidebarConnection(WINDOW_ID);
        jest.advanceTimersByTime(SIDEBAR_CONNECT_FALLBACK_TIMEOUT_MS);
        await expect(connected).resolves.toBe(false);
      });
    });
  });
});
