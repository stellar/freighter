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
  SIDEBAR_REQUEST_DONE,
} from "@shared/constants/services";
import { ROUTES } from "popup/constants/routes";
import {
  getBackgroundLocation,
  setSidebarRequestLeaveHandler,
} from "popup/helpers/sidebarOverlay";
import { SidebarSigningListener } from "../SidebarSigningListener";

// The sidebar keeps one port to the background. When the user confirms or
// rejects a request, it goes home and reports SIDEBAR_REQUEST_DONE; the
// background decides whether to close it (background/helpers/sidebarClose.ts)
// and sends SIDEBAR_CLOSE.

jest.mock("webextension-polyfill", () => ({
  runtime: {
    connect: jest.fn(),
  },
  windows: { getCurrent: jest.fn(() => Promise.resolve({ id: 1 })) },
}));

const jsdomClose = window.close;
const SIGN_MESSAGE_ROUTE = `${ROUTES.signMessage}?abc`;

let currentPath = "";
let currentState: unknown = null;
let navigateTo: NavigateFunction = () => undefined;
const LocationSpy = () => {
  const location = useLocation();
  currentPath = location.pathname;
  currentState = location.state;
  navigateTo = useNavigate();
  return null;
};

let portHandler: (message: unknown) => void = () => undefined;
const port = {
  postMessage: jest.fn(),
  disconnect: jest.fn(),
  onMessage: {
    addListener: (fn: (message: unknown) => void) => {
      portHandler = fn;
    },
    removeListener: jest.fn(),
  },
};

const renderListener = () => {
  (browser.runtime.connect as jest.Mock).mockReturnValue(port);
  render(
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
  let nativeClose: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();
    window.location.hash = "";
    nativeClose = jest
      .spyOn(window, "close")
      .mockImplementation(() => undefined);
    renderListener();
  });

  afterEach(() => {
    cleanup();
    jest.restoreAllMocks();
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

describe("SidebarSigningListener drawing a request over the current screen", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    window.location.hash = "";
    jest.spyOn(window, "close").mockImplementation(() => undefined);
    renderListener();
    act(() => {
      navigateTo(`${ROUTES.settings}?tab=1`, { state: { from: "test" } });
    });
  });

  afterEach(() => {
    cleanup();
    setSidebarRequestLeaveHandler(null);
    jest.restoreAllMocks();
    window.close = jsdomClose;
    window.location.hash = "";
  });

  it("draws the request over the screen the user was on", () => {
    receiveRequest();

    expect(getBackgroundLocation(currentState)).toEqual({
      pathname: ROUTES.settings,
      search: "?tab=1",
      hash: "",
      state: { from: "test" },
    });
  });

  it("returns to that screen after the request", () => {
    receiveRequest();

    finishRequest();

    expect(currentPath).toBe(ROUTES.settings);
    expect(currentState).toEqual({ from: "test" });
  });

  it("keeps the same screen underneath when a second request arrives", () => {
    receiveRequest();
    window.location.hash = `#${SIGN_MESSAGE_ROUTE}`;
    receiveRequest();
    expect(currentPath).toBe(ROUTES.confirmSidebarRequest);
    expect(getBackgroundLocation(currentState)?.pathname).toBe(ROUTES.settings);

    finishRequest();

    expect(currentPath).toBe(ROUTES.settings);
  });

  it("returns only once the request sheet has slid down", () => {
    let onLeft = () => undefined as void;
    setSidebarRequestLeaveHandler((callback) => {
      onLeft = callback;
    });
    receiveRequest();

    finishRequest();
    expect(currentPath).toBe(ROUTES.signMessage);
    expect(doneMessages()).toHaveLength(1);

    act(() => onLeft());
    expect(currentPath).toBe(ROUTES.settings);
  });

  it("stays on a request that arrives while the sheet slides down", () => {
    let onLeft = () => undefined as void;
    setSidebarRequestLeaveHandler((callback) => {
      onLeft = callback;
    });
    receiveRequest();
    window.location.hash = `#${SIGN_MESSAGE_ROUTE}`;
    finishRequest();

    receiveRequest();
    window.location.hash = `#${ROUTES.confirmSidebarRequest}`;
    act(() => onLeft());

    expect(currentPath).toBe(ROUTES.confirmSidebarRequest);
  });
});
