import type { Mock, MockInstance } from "vitest";
import React from "react";
import { act, cleanup, render } from "@testing-library/react";
import {
  MemoryRouter,
  NavigateFunction,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from "react-router-dom";
import browser from "webextension-polyfill";

import {
  SIDEBAR_CLOSE,
  SIDEBAR_NAVIGATE,
  SIDEBAR_OPENED_BY_HANDOFF,
  SIDEBAR_REQUEST_DONE,
} from "@shared/constants/services";
import { rejectSigningRequest } from "@shared/api/internal";
import { encodeObject } from "helpers/urls";
import { ROUTES } from "popup/constants/routes";
import { setSidebarRequestLeaveHandler } from "popup/helpers/sidebarOverlay";
import { SidebarSigningListener } from "../SidebarSigningListener";

// The sidebar keeps one port to the background. When the user confirms or
// rejects a request, it goes home and reports SIDEBAR_REQUEST_DONE; the
// background decides whether to close it (background/helpers/sidebarClose.ts)
// and sends SIDEBAR_CLOSE.

vi.mock("webextension-polyfill", () => ({
  default: {
    runtime: {
      id: "freighter",
      connect: vi.fn(),
    },
    windows: { getCurrent: vi.fn(() => Promise.resolve({ id: 1 })) },
    // A side panel is not a tab.
    tabs: { getCurrent: vi.fn(() => Promise.resolve(undefined)) },
  },
}));

vi.mock("@shared/api/internal", () => ({
  rejectSigningRequest: vi.fn(() => Promise.resolve({})),
}));

const jsdomClose = window.close;
const SIGN_MESSAGE_ROUTE = `${ROUTES.signMessage}?abc`;

let currentPath = "";
let currentSearch = "";
let navigateTo: NavigateFunction = () => undefined;
const LocationSpy = () => {
  const location = useLocation();
  currentPath = location.pathname;
  currentSearch = location.search;
  navigateTo = useNavigate();
  return null;
};

const makePort = () => {
  const p = {
    postMessage: vi.fn(),
    disconnect: vi.fn(),
    onMessage: {
      handler: (() => undefined) as (message: unknown) => void,
      addListener: (fn: (message: unknown) => void) => {
        p.onMessage.handler = fn;
      },
      removeListener: vi.fn(),
    },
    onDisconnect: {
      handler: () => undefined as void,
      addListener: (fn: () => void) => {
        p.onDisconnect.handler = fn;
      },
      removeListener: vi.fn(),
    },
  };
  return p;
};
let port = makePort();
const portHandler = (message: unknown) => port.onMessage.handler(message);

const renderListener = () => {
  port = makePort();
  (browser.runtime.connect as Mock).mockImplementation(() => port);
  return render(
    <MemoryRouter initialEntries={[ROUTES.account]}>
      <SidebarSigningListener />
      <LocationSpy />
      <Routes>
        <Route path="*" element={null} />
      </Routes>
    </MemoryRouter>,
  );
};

const receive = (message: Record<string, unknown>) =>
  act(() => {
    portHandler(message);
  });
const receiveRequest = () =>
  receive({ type: SIDEBAR_NAVIGATE, route: SIGN_MESSAGE_ROUTE });

// What a request screen does after Confirm or Reject.
const finishRequest = () =>
  act(() => {
    window.close();
  });

const doneMessages = () =>
  port.postMessage.mock.calls.filter(
    ([message]) => message?.type === SIDEBAR_REQUEST_DONE,
  );

describe("SidebarSigningListener request done", () => {
  let nativeClose: MockInstance;

  beforeEach(() => {
    vi.clearAllMocks();
    window.location.hash = "";
    nativeClose = vi.spyOn(window, "close").mockImplementation(() => undefined);
    renderListener();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    window.close = jsdomClose;
    window.location.hash = "";
  });

  it("keeps one port across screen changes", () => {
    receiveRequest();
    act(() => {
      navigateTo(ROUTES.settings);
    });
    act(() => {
      navigateTo(ROUTES.account);
    });

    expect(browser.runtime.connect).toHaveBeenCalledTimes(1);
    expect(port.disconnect).not.toHaveBeenCalled();
  });

  it("goes home and reports done after a request", () => {
    receiveRequest();
    expect(currentPath).toBe(ROUTES.signMessage);

    finishRequest();

    expect(currentPath).toBe(ROUTES.account);
    expect(doneMessages()).toHaveLength(1);
    expect(nativeClose).not.toHaveBeenCalled();
  });

  it("reports done after Reject on the New Signing Request screen", () => {
    receiveRequest();
    window.location.hash = `#${SIGN_MESSAGE_ROUTE}`;
    receiveRequest();
    expect(currentPath).toBe(ROUTES.confirmSidebarRequest);

    finishRequest();

    expect(currentPath).toBe(ROUTES.account);
    expect(doneMessages()).toHaveLength(1);
  });

  it("goes home without reporting done outside a request screen", () => {
    act(() => {
      navigateTo(ROUTES.settings);
    });

    finishRequest();

    expect(currentPath).toBe(ROUTES.account);
    expect(doneMessages()).toHaveLength(0);
  });

  it("closes the panel when the background says so", () => {
    receive({ type: SIDEBAR_CLOSE });

    expect(nativeClose).toHaveBeenCalledTimes(1);
  });
});

const flushPromises = async () => {
  for (let i = 0; i < 5; i += 1) await Promise.resolve();
};

describe("SidebarSigningListener port", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
    window.close = jsdomClose;
  });

  it("reconnects when the background ends the port", async () => {
    renderListener();
    const firstPort = port;
    const secondPort = makePort();
    (browser.runtime.connect as Mock).mockImplementation(() => {
      port = secondPort;
      return secondPort;
    });

    // Chrome stopped the idle service worker.
    act(() => firstPort.onDisconnect.handler());
    await act(flushPromises);

    expect(browser.runtime.connect).toHaveBeenCalledTimes(2);
    // The new service worker learns which window the sidebar is in.
    expect(secondPort.postMessage).toHaveBeenCalledWith({ windowId: 1 });

    // Requests now arrive on the new port.
    receiveRequest();
    expect(currentPath).toBe(ROUTES.signMessage);
  });

  it("tells a new background that the hand-off opened it", async () => {
    renderListener();
    const firstPort = port;
    receive({ type: SIDEBAR_OPENED_BY_HANDOFF });
    const secondPort = makePort();
    (browser.runtime.connect as Mock).mockImplementation(() => {
      port = secondPort;
      return secondPort;
    });

    act(() => firstPort.onDisconnect.handler());
    await act(flushPromises);

    // So the background still closes it after the last request.
    expect(secondPort.postMessage).toHaveBeenCalledWith({
      windowId: 1,
      openedByHandoff: true,
    });
  });

  it("doesn't reconnect in a tab, where the background turns it away", async () => {
    (browser.tabs.getCurrent as Mock).mockResolvedValueOnce({ id: 7 });
    renderListener();

    act(() => port.onDisconnect.handler());
    await act(flushPromises);

    expect(browser.runtime.connect).toHaveBeenCalledTimes(1);
  });

  it("doesn't reconnect once unmounted", () => {
    const { unmount } = renderListener();
    const firstPort = port;

    unmount();
    firstPort.onDisconnect.handler();

    expect(browser.runtime.connect).toHaveBeenCalledTimes(1);
  });
});

describe("SidebarSigningListener leaving a request", () => {
  let onLeft = () => undefined as void;

  beforeEach(() => {
    vi.clearAllMocks();
    window.location.hash = "";
    vi.spyOn(window, "close").mockImplementation(() => undefined);
    setSidebarRequestLeaveHandler((callback) => {
      onLeft = callback;
    });
    renderListener();
    act(() => {
      navigateTo(ROUTES.settings);
    });
  });

  afterEach(() => {
    cleanup();
    setSidebarRequestLeaveHandler(null);
    vi.restoreAllMocks();
    window.close = jsdomClose;
    window.location.hash = "";
  });

  it("goes home once the request sheet has slid down", () => {
    receiveRequest();

    finishRequest();
    expect(currentPath).toBe(ROUTES.signMessage);
    expect(doneMessages()).toHaveLength(1);

    act(() => onLeft());
    expect(currentPath).toBe(ROUTES.account);
  });

  it("holds a request that arrives during the slide-down, then shows it without the New Signing Request screen", () => {
    receiveRequest();
    window.location.hash = `#${SIGN_MESSAGE_ROUTE}`;
    finishRequest();

    receive({ type: SIDEBAR_NAVIGATE, route: `${ROUTES.signMessage}?def` });
    // The done request is still sliding down.
    expect(currentSearch).toBe("?abc");

    act(() => onLeft());
    expect(currentPath).toBe(ROUTES.signMessage);
    expect(currentSearch).toBe("?def");
  });

  it("shows further held requests through the New Signing Request screen", () => {
    receiveRequest();
    window.location.hash = `#${SIGN_MESSAGE_ROUTE}`;
    finishRequest();
    receive({ type: SIDEBAR_NAVIGATE, route: `${ROUTES.signMessage}?def` });
    receive({ type: SIDEBAR_NAVIGATE, route: `${ROUTES.signMessage}?ghi` });

    act(() => onLeft());

    expect(currentPath).toBe(ROUTES.confirmSidebarRequest);
    expect(currentSearch).toContain(encodeURIComponent("?ghi"));
  });

  it("asks with the New Signing Request screen once the next request is on screen", () => {
    receiveRequest();
    window.location.hash = `#${SIGN_MESSAGE_ROUTE}`;
    finishRequest();
    receive({ type: SIDEBAR_NAVIGATE, route: `${ROUTES.signMessage}?def` });
    act(() => onLeft());
    window.location.hash = `#${ROUTES.signMessage}?def`;

    receive({ type: SIDEBAR_NAVIGATE, route: `${ROUTES.signMessage}?ghi` });

    expect(currentPath).toBe(ROUTES.confirmSidebarRequest);
  });
});

describe("SidebarSigningListener New Signing Request screen", () => {
  const route = (uuid: string) =>
    `${ROUTES.signMessage}?${encodeObject({ uuid })}`;

  beforeEach(() => {
    vi.clearAllMocks();
    renderListener();
  });

  afterEach(() => {
    cleanup();
    window.close = jsdomClose;
    window.location.hash = "";
  });

  it("rejects a request a newer one replaces there, unseen", () => {
    // A is on screen; B waits on the New Signing Request screen.
    window.location.hash = `#${route("a")}`;
    receive({ type: SIDEBAR_NAVIGATE, route: route("b") });
    expect(currentPath).toBe(ROUTES.confirmSidebarRequest);
    expect(rejectSigningRequest).not.toHaveBeenCalled();
    window.location.hash = `#${ROUTES.confirmSidebarRequest}${currentSearch}`;

    // C replaces B there.
    receive({ type: SIDEBAR_NAVIGATE, route: route("c") });

    expect(rejectSigningRequest).toHaveBeenCalledTimes(1);
    expect(rejectSigningRequest).toHaveBeenCalledWith({ uuid: "b" });
    expect(currentSearch).toContain(encodeURIComponent(route("c")));
  });
});
