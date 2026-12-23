import type { Mock } from "vitest";
import browser from "webextension-polyfill";

import { SIDEBAR_CLOSE } from "@shared/constants/services";
import {
  beginRequestPreparation,
  cancelSidebarClose,
  handleSidebarRequestDone,
  markSidebarOpenedByHandoff,
  resetSidebarCloseState,
  SIDEBAR_CLOSE_DELAY_MS,
} from "../sidebarClose";
import { sidebarQueueUuids } from "../queueCleanup";
import { clearSidebarPort, setSidebarPort } from "../sidebarPort";

// A sidebar the hand-off opened closes once the dApp has no more requests
// for it, including ones the background is still preparing when the delay
// runs out (a memo check, say).

const makePort = () =>
  ({ postMessage: vi.fn() }) as unknown as browser.Runtime.Port & {
    postMessage: Mock;
  };

const closeMessages = (port: ReturnType<typeof makePort>) =>
  port.postMessage.mock.calls.filter(
    ([message]) => message?.type === SIDEBAR_CLOSE,
  );

describe("sidebarClose with requests still being prepared", () => {
  let port: ReturnType<typeof makePort>;

  beforeEach(() => {
    vi.useFakeTimers();
    port = makePort();
    setSidebarPort(port);
    markSidebarOpenedByHandoff();
  });

  afterEach(() => {
    resetSidebarCloseState();
    clearSidebarPort();
    sidebarQueueUuids.clear();
    vi.useRealTimers();
  });

  it("closes after the delay when nothing is on its way", () => {
    handleSidebarRequestDone(port);
    vi.advanceTimersByTime(SIDEBAR_CLOSE_DELAY_MS);

    expect(closeMessages(port)).toHaveLength(1);
  });

  it("waits for a request being prepared, then closes if it didn't come here", () => {
    const release = beginRequestPreparation();
    handleSidebarRequestDone(port);
    vi.advanceTimersByTime(SIDEBAR_CLOSE_DELAY_MS);
    expect(closeMessages(port)).toHaveLength(0);

    // It ended without a window, or opened a popup.
    release();

    expect(closeMessages(port)).toHaveLength(1);
  });

  it("stays open when the prepared request is routed here", () => {
    const release = beginRequestPreparation();
    handleSidebarRequestDone(port);
    vi.advanceTimersByTime(SIDEBAR_CLOSE_DELAY_MS);

    // What openSigningWindow does for the sidebar, before the release.
    cancelSidebarClose();
    sidebarQueueUuids.add("next");
    release();

    expect(closeMessages(port)).toHaveLength(0);
  });

  it("releases each request once", () => {
    const first = beginRequestPreparation();
    const second = beginRequestPreparation();
    handleSidebarRequestDone(port);
    vi.advanceTimersByTime(SIDEBAR_CLOSE_DELAY_MS);

    first();
    first();
    expect(closeMessages(port)).toHaveLength(0);

    second();
    expect(closeMessages(port)).toHaveLength(1);
  });

  it("doesn't close a sidebar that disconnected meanwhile", () => {
    const release = beginRequestPreparation();
    handleSidebarRequestDone(port);
    vi.advanceTimersByTime(SIDEBAR_CLOSE_DELAY_MS);

    resetSidebarCloseState();
    clearSidebarPort();
    release();

    expect(closeMessages(port)).toHaveLength(0);
  });
});
