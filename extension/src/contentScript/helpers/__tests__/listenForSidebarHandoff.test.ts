import type { Mock } from "vitest";
import browser from "webextension-polyfill";

import { SIDEBAR_HANDOFF_TYPES } from "@shared/constants/services";
import { listenForSidebarHandoff } from "../listenForSidebarHandoff";

vi.mock("webextension-polyfill", () => ({
  default: {
    runtime: {
      id: "fake-id",
      onMessage: { addListener: vi.fn() },
      sendMessage: vi.fn(),
    },
  },
}));

type Listener = (message: unknown, sender: unknown) => unknown;

const setUserActivation = (isActive: boolean) =>
  Object.defineProperty(navigator, "userActivation", {
    configurable: true,
    value: { isActive },
  });

const request = (nonce: unknown = "nonce-1") => ({
  type: SIDEBAR_HANDOFF_TYPES.REQUEST_OPEN_SIDEBAR,
  nonce,
});
const fromExtension = { id: "fake-id" };

describe("listenForSidebarHandoff", () => {
  let listener: Listener;

  beforeEach(() => {
    vi.clearAllMocks();
    listenForSidebarHandoff();
    listener = (browser.runtime.onMessage.addListener as Mock).mock.calls[0][0];
  });

  it("replies at once, without asking to open, when the page has no recent click", async () => {
    setUserActivation(false);

    await expect(listener(request(), fromExtension)).resolves.toEqual({
      userActivation: false,
    });
    expect(browser.runtime.sendMessage).not.toHaveBeenCalled();
  });

  it("asks to open, and replies only once the background has handled it", async () => {
    setUserActivation(true);
    let handled: (value: unknown) => void = () => undefined;
    (browser.runtime.sendMessage as Mock).mockReturnValue(
      new Promise((resolve) => {
        handled = resolve;
      }),
    );

    let replied = false;
    const reply = (listener(request(), fromExtension) as Promise<unknown>).then(
      (value) => {
        replied = true;
        return value;
      },
    );
    expect(browser.runtime.sendMessage).toHaveBeenCalledWith({
      type: SIDEBAR_HANDOFF_TYPES.CONTENT_OPEN_SIDEBAR,
      nonce: "nonce-1",
    });
    await Promise.resolve();
    expect(replied).toBe(false);

    handled({ opened: true });
    await expect(reply).resolves.toEqual({ userActivation: true });
  });

  it("still replies when the open message fails", async () => {
    setUserActivation(true);
    (browser.runtime.sendMessage as Mock).mockRejectedValue(
      new Error("Receiving end does not exist."),
    );

    await expect(listener(request(), fromExtension)).resolves.toEqual({
      userActivation: true,
    });
  });

  it("ignores other messages, senders and invalid nonces", () => {
    expect(listener({ type: "OTHER" }, fromExtension)).toBeUndefined();
    expect(listener(request(), { id: "other" })).toBeUndefined();
    expect(listener(request(42), fromExtension)).toBeUndefined();
  });
});
