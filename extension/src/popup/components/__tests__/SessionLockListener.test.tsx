import type { Mock, MockedFunction } from "vitest";
import React from "react";
import { render, act } from "@testing-library/react";
import { Provider } from "react-redux";
import { combineReducers, configureStore } from "@reduxjs/toolkit";
import { MemoryRouter, Routes, Route, useLocation } from "react-router-dom";
import browser from "webextension-polyfill";

import { loadAccount } from "@shared/api/internal";
import { SERVICE_TYPES } from "@shared/constants/services";
import { ROUTES } from "popup/constants/routes";
import { reducer as authReducer } from "popup/ducks/accountServices";
// helpers/metrics is globally auto-mocked in config/vitest/setup.tsx, so
// this import resolves to the mocked export.
import { resetAnalyticsUserIdReconciliation } from "helpers/metrics";
import { SessionLockListener } from "../SessionLockListener";

type RuntimeHandler = (message: unknown) => void | Promise<void>;

const listeners: RuntimeHandler[] = vi.hoisted(() => []);
const mockLoadAccount = loadAccount as MockedFunction<typeof loadAccount>;
const mockResetReconciliation = resetAnalyticsUserIdReconciliation as Mock;

vi.mock("webextension-polyfill", () => ({
  default: {
    runtime: {
      onMessage: {
        addListener: vi.fn((h: RuntimeHandler) => listeners.push(h)),
        removeListener: vi.fn((h: RuntimeHandler) => {
          const idx = listeners.indexOf(h);
          if (idx >= 0) listeners.splice(idx, 1);
        }),
      },
    },
  },
}));

vi.mock("@shared/api/internal", () => ({
  loadAccount: vi.fn(),
}));

const makeStore = () =>
  configureStore({
    reducer: combineReducers({ auth: authReducer }),
    preloadedState: {
      auth: {
        allAccounts: [{ publicKey: "GBTEST" } as any],
        migratedAccounts: [],
        applicationState: "MNEMONIC_PHRASE_CONFIRMED",
        hasPrivateKey: true,
        publicKey: "GBTEST",
        connectingWalletType: "NONE",
        bipPath: "m/0",
        tokenIdList: [],
        error: "",
        accountStatus: "IDLE",
        isAccountMismatch: false,
      },
    } as any,
  });

const loadedAccount = {
  allAccounts: [{ publicKey: "GBUPDATED" } as any],
  applicationState: "MNEMONIC_PHRASE_CONFIRMED",
  bipPath: "m/44'/148'/1'",
  hasPrivateKey: true,
  publicKey: "GBUPDATED",
  tokenIdList: ["token2"],
} as Awaited<ReturnType<typeof loadAccount>>;

let lastLocation: ReturnType<typeof useLocation> | null = null;
const LocationSpy = () => {
  lastLocation = useLocation();
  return null;
};

const renderListener = (initialEntry: string = "/", store = makeStore()) =>
  render(
    <Provider store={store}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <SessionLockListener />
        <LocationSpy />
        <Routes>
          <Route path="*" element={null} />
        </Routes>
      </MemoryRouter>
    </Provider>,
  );

const emitMessage = async (message: unknown) => {
  await act(async () => {
    await listeners[listeners.length - 1](message);
  });
};

const callListenerSync = (message: unknown) =>
  listeners[listeners.length - 1](message);

describe("SessionLockListener", () => {
  beforeEach(() => {
    listeners.length = 0;
    lastLocation = null;
    vi.clearAllMocks();
    mockLoadAccount.mockResolvedValue(loadedAccount);
  });

  it("registers a runtime.onMessage listener on mount and removes it on unmount", () => {
    const { unmount } = renderListener();

    expect(browser.runtime.onMessage.addListener).toHaveBeenCalled();
    expect(listeners.length).toBeGreaterThanOrEqual(1);

    unmount();
    expect(browser.runtime.onMessage.removeListener).toHaveBeenCalled();
    expect(listeners).toHaveLength(0);
  });

  it("dispatches lockAccount and navigates to unlockAccount on SESSION_LOCKED", async () => {
    const store = makeStore();
    renderListener("/", store);

    await emitMessage({ type: SERVICE_TYPES.SESSION_LOCKED });

    const { auth } = store.getState();
    expect(auth.hasPrivateKey).toBe(false);
    expect(auth.publicKey).toBe("");
    expect(auth.allAccounts).toEqual([]);
    expect(lastLocation?.pathname).toBe(ROUTES.unlockAccount);
  });

  it("resets the analytics-user-id reconciliation guard on SESSION_LOCKED", async () => {
    renderListener("/");

    await emitMessage({ type: SERVICE_TYPES.SESSION_LOCKED });

    expect(mockResetReconciliation).toHaveBeenCalledTimes(1);
  });

  it("does NOT reset the reconciliation guard on SESSION_UNLOCKED", async () => {
    renderListener(ROUTES.unlockAccount);

    await emitMessage({ type: SERVICE_TYPES.SESSION_UNLOCKED });

    expect(mockResetReconciliation).not.toHaveBeenCalled();
  });

  it("preserves the originating route as state.from and forwards location.search", async () => {
    const store = makeStore();
    const originalEntry = `${ROUTES.grantAccess}?domain=example.com&public=GA1`;
    renderListener(originalEntry, store);

    await emitMessage({ type: SERVICE_TYPES.SESSION_LOCKED });

    expect(lastLocation?.pathname).toBe(ROUTES.unlockAccount);
    expect(lastLocation?.search).toBe("?domain=example.com&public=GA1");
    const state = lastLocation?.state as { from?: { pathname?: string } };
    expect(state?.from?.pathname).toBe(ROUTES.grantAccess);
  });

  it("dispatches lockAccount but does NOT re-navigate when already on the unlock screen", async () => {
    const store = makeStore();
    renderListener(ROUTES.unlockAccount, store);
    const initialState = lastLocation?.state;

    await emitMessage({ type: SERVICE_TYPES.SESSION_LOCKED });

    // Redux is still flipped to locked so passive surfaces and any
    // mounted <ActivityTracker> see the correct auth state — only the
    // navigate is suppressed (to avoid clobbering an existing
    // `state.from` set by an earlier reroute).
    expect(store.getState().auth.hasPrivateKey).toBe(false);
    expect(lastLocation?.pathname).toBe(ROUTES.unlockAccount);
    expect(lastLocation?.state).toBe(initialState);
  });

  it("loads and saves account data on SESSION_UNLOCKED", async () => {
    const store = makeStore();
    renderListener("/", store);

    await emitMessage({ type: SERVICE_TYPES.SESSION_UNLOCKED });

    expect(mockLoadAccount).toHaveBeenCalledTimes(1);
    const { auth } = store.getState();
    expect(auth.hasPrivateKey).toBe(true);
    expect(auth.publicKey).toBe("GBUPDATED");
    expect(auth.allAccounts).toEqual([{ publicKey: "GBUPDATED" }]);
  });

  it("does not navigate from any route on SESSION_UNLOCKED (unlock views navigate themselves via redux state)", async () => {
    renderListener(ROUTES.unlockAccount);

    await emitMessage({ type: SERVICE_TYPES.SESSION_UNLOCKED });

    expect(lastLocation?.pathname).toBe(ROUTES.unlockAccount);
  });

  it("does not navigate from a non-lock route on SESSION_UNLOCKED", async () => {
    renderListener(ROUTES.settings);

    await emitMessage({ type: SERVICE_TYPES.SESSION_UNLOCKED });

    expect(lastLocation?.pathname).toBe(ROUTES.settings);
  });

  it("ignores unrelated messages", async () => {
    const store = makeStore();
    renderListener("/", store);

    await emitMessage({ type: SERVICE_TYPES.LOAD_ACCOUNT });
    await emitMessage("not an object");
    await emitMessage(null);

    const { auth } = store.getState();
    expect(auth.hasPrivateKey).toBe(true);
    expect(auth.publicKey).toBe("GBTEST");
    expect(lastLocation?.pathname).toBe("/");
  });

  // Regression: a flaky background or a transient MV3 service-worker
  // restart can make `loadAccount()` resolve with `undefined`.
  // Dispatching that into `saveAccount` previously hit the
  // destructuring reducer and threw `TypeError: Cannot destructure
  // property 'hasPrivateKey' of 'undefined'`, crashing the surface.
  it("treats an undefined loadAccount result as a no-op on SESSION_UNLOCKED", async () => {
    const store = makeStore();
    mockLoadAccount.mockResolvedValueOnce(
      undefined as unknown as Awaited<ReturnType<typeof loadAccount>>,
    );
    renderListener("/", store);

    await emitMessage({ type: SERVICE_TYPES.SESSION_UNLOCKED });

    const { auth } = store.getState();
    // State is unchanged from the preloaded value — no crash, no
    // partial application of the response.
    expect(auth.publicKey).toBe("GBTEST");
    expect(auth.hasPrivateKey).toBe(true);
  });

  // Regression: an uncaught rejection inside the fire-and-forget
  // SESSION_UNLOCKED handler became an unhandled promise rejection
  // that could crash the surface in production.
  it("does not throw when loadAccount rejects on SESSION_UNLOCKED", async () => {
    const store = makeStore();
    const consoleSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    mockLoadAccount.mockRejectedValueOnce(new Error("network down"));
    renderListener("/", store);

    await expect(
      emitMessage({ type: SERVICE_TYPES.SESSION_UNLOCKED }),
    ).resolves.not.toThrow();
    expect(store.getState().auth.publicKey).toBe("GBTEST");
    consoleSpy.mockRestore();
  });

  // Regression: when multiple Freighter surfaces are open, the background
  // and every popup-side SessionLockListener share `runtime.onMessage`.
  // Returning a Promise (e.g. from an `async` handler) tells Chrome
  // "this listener will respond" and can win the race against the
  // background handler for unrelated requests, leaking `undefined` to
  // the sender. The handler must therefore return `undefined`
  // synchronously for messages it does not own.
  it("returns undefined synchronously for unrelated messages so it does not claim the response slot", () => {
    renderListener();

    expect(
      callListenerSync({ type: SERVICE_TYPES.LOAD_ACCOUNT }),
    ).toBeUndefined();
    expect(
      callListenerSync({ type: SERVICE_TYPES.GET_IS_ACCOUNT_MISMATCH }),
    ).toBeUndefined();
    expect(callListenerSync("not an object")).toBeUndefined();
    expect(callListenerSync(null)).toBeUndefined();
  });

  it("returns undefined synchronously for SESSION_LOCKED / SESSION_UNLOCKED too (background broadcast doesn't await a reply)", () => {
    renderListener("/", makeStore());

    let lockedResult: unknown;
    let unlockedResult: unknown;
    act(() => {
      lockedResult = callListenerSync({ type: SERVICE_TYPES.SESSION_LOCKED });
      unlockedResult = callListenerSync({
        type: SERVICE_TYPES.SESSION_UNLOCKED,
      });
    });
    expect(lockedResult).toBeUndefined();
    expect(unlockedResult).toBeUndefined();
  });
});
