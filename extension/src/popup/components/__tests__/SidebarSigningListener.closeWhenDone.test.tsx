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

import { SIDEBAR_NAVIGATE } from "@shared/constants/services";
import { ROUTES } from "popup/constants/routes";
import { SidebarSigningListener } from "../SidebarSigningListener";

// When the background opens the sidebar for a dApp request (Chrome sidebar
// hand-off), it sends closeWhenDone with the request. The sidebar then closes
// itself after the user confirms or rejects, instead of going home.

jest.mock("webextension-polyfill", () => ({
  runtime: {
    connect: jest.fn(),
  },
  windows: { getCurrent: jest.fn(() => Promise.resolve({ id: 1 })) },
}));

const jsdomClose = window.close;
const SIGN_MESSAGE_ROUTE = `${ROUTES.signMessage}?abc`;

let currentPath = "";
let navigateTo: NavigateFunction = () => undefined;
const LocationSpy = () => {
  currentPath = useLocation().pathname;
  navigateTo = useNavigate();
  return null;
};

let portHandler: (message: unknown) => void = () => undefined;

const renderListener = () => {
  (browser.runtime.connect as jest.Mock).mockReturnValue({
    postMessage: jest.fn(),
    disconnect: jest.fn(),
    onMessage: {
      addListener: (fn: (message: unknown) => void) => {
        portHandler = fn;
      },
      removeListener: jest.fn(),
    },
  });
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

const receiveRequest = (extra: Record<string, unknown> = {}) =>
  act(() => {
    portHandler({
      type: SIDEBAR_NAVIGATE,
      route: SIGN_MESSAGE_ROUTE,
      ...extra,
    });
  });

// What a signing screen does after Confirm or Reject.
const finishRequest = () =>
  act(() => {
    window.close();
  });

describe("SidebarSigningListener closeWhenDone", () => {
  let nativeClose: jest.SpyInstance;

  beforeEach(() => {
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

  it("closes the sidebar after a request the hand-off opened it for", () => {
    receiveRequest({ closeWhenDone: true });
    expect(currentPath).toBe(ROUTES.signMessage);

    finishRequest();

    expect(nativeClose).toHaveBeenCalledTimes(1);
  });

  it("goes home after a request when the user opened the sidebar", () => {
    receiveRequest();

    finishRequest();

    expect(nativeClose).not.toHaveBeenCalled();
    expect(currentPath).toBe(ROUTES.account);
  });

  it("closes only once, then goes home for later window.close() calls", () => {
    receiveRequest({ closeWhenDone: true });
    finishRequest();
    expect(nativeClose).toHaveBeenCalledTimes(1);

    receiveRequest();
    finishRequest();

    expect(nativeClose).toHaveBeenCalledTimes(1);
    expect(currentPath).toBe(ROUTES.account);
  });

  it("does not close when window.close() is called outside a request screen", () => {
    receiveRequest({ closeWhenDone: true });
    // The user leaves the request screen before finishing it.
    act(() => {
      navigateTo(ROUTES.settings);
    });

    finishRequest();

    expect(nativeClose).not.toHaveBeenCalled();
    expect(currentPath).toBe(ROUTES.account);
  });

  it("closes after the last request when a second one arrives during the review", () => {
    receiveRequest({ closeWhenDone: true });
    // The sidebar is showing the first request.
    window.location.hash = `#${SIGN_MESSAGE_ROUTE}`;

    // The sidebar is already open, so the second request has no closeWhenDone.
    receiveRequest();
    expect(currentPath).toBe(ROUTES.confirmSidebarRequest);

    // The user continues to the second request and finishes it.
    act(() => {
      navigateTo(SIGN_MESSAGE_ROUTE);
    });
    finishRequest();

    expect(nativeClose).toHaveBeenCalledTimes(1);
  });

  it("closes after the last request when both carry closeWhenDone", () => {
    // Two requests sent before the sidebar connected both carry closeWhenDone.
    receiveRequest({ closeWhenDone: true });
    window.location.hash = `#${SIGN_MESSAGE_ROUTE}`;

    receiveRequest({ closeWhenDone: true });
    expect(currentPath).toBe(ROUTES.confirmSidebarRequest);

    act(() => {
      navigateTo(SIGN_MESSAGE_ROUTE);
    });
    finishRequest();

    expect(nativeClose).toHaveBeenCalledTimes(1);
  });

  it("closes when the second request is rejected on the New Signing Request screen", () => {
    receiveRequest({ closeWhenDone: true });
    window.location.hash = `#${SIGN_MESSAGE_ROUTE}`;

    receiveRequest();
    expect(currentPath).toBe(ROUTES.confirmSidebarRequest);

    // Its Reject calls window.close().
    finishRequest();

    expect(nativeClose).toHaveBeenCalledTimes(1);
  });

  it("goes home after the New Signing Request screen when the user opened the sidebar", () => {
    receiveRequest();
    window.location.hash = `#${SIGN_MESSAGE_ROUTE}`;

    receiveRequest();
    expect(currentPath).toBe(ROUTES.confirmSidebarRequest);
    finishRequest();

    expect(nativeClose).not.toHaveBeenCalled();
    expect(currentPath).toBe(ROUTES.account);
  });

  it("does not close for a later request that arrives outside a review", () => {
    receiveRequest({ closeWhenDone: true });
    // The user leaves the request screen without finishing it.
    act(() => {
      navigateTo(ROUTES.settings);
    });

    // A new request arrives while the sidebar is not on a request screen.
    receiveRequest();
    finishRequest();

    expect(nativeClose).not.toHaveBeenCalled();
    expect(currentPath).toBe(ROUTES.account);
  });

  it("ignores closeWhenDone values other than true", () => {
    receiveRequest({ closeWhenDone: "yes" });

    finishRequest();

    expect(nativeClose).not.toHaveBeenCalled();
    expect(currentPath).toBe(ROUTES.account);
  });
});
