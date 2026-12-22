// config/jest/setupTests.tsx globally stubs "helpers/metrics" (and
// "popup/App") for every test file so unrelated suites don't have to deal
// with Amplitude/store internals. This file resolves to the same module
// (by absolute path) via the relative "./metrics" import below, so we must
// un-mock it here to exercise the real implementation.
jest.unmock("helpers/metrics");

import * as amplitude from "@amplitude/analytics-browser";
import * as Sentry from "@sentry/browser";

import { getAnalyticsUserId } from "@shared/api/internal";
import { METRICS_USER_ID } from "constants/localStorageTypes";
import {
  clearWalletUserIdForAnalytics,
  identifyNewWalletForAnalytics,
  initAmplitude,
  isWalletUserId,
  reconcileAnalyticsUserId,
  resetAnalyticsUserIdReconciliation,
  whenAnalyticsUserIdReady,
} from "./metrics";

// The SDK's current user id. setUserId writes it and getUserId reads it, the
// same as the real SDK (which also persists it in its identity storage).
let mockSdkUserId: string | undefined;

jest.mock("@amplitude/analytics-browser", () => ({
  init: jest.fn(),
  reset: jest.fn(),
  setUserId: jest.fn((id: string | undefined) => {
    mockSdkUserId = id;
  }),
  getUserId: jest.fn(() => mockSdkUserId),
  identify: jest.fn(),
  Identify: jest.fn().mockImplementation(() => ({ set: jest.fn() })),
  setOptOut: jest.fn(),
  track: jest.fn(),
  flush: jest.fn(),
}));

jest.mock("@sentry/browser", () => ({
  setUser: jest.fn(),
}));

jest.mock("@shared/api/internal", () => ({
  getAnalyticsUserId: jest.fn(),
}));

jest.mock("popup/App", () => ({
  store: {
    getState: jest.fn().mockReturnValue({}),
    subscribe: jest.fn(),
    dispatch: jest.fn(),
  },
}));

jest.mock("helpers/experimentClient", () => ({
  initExperimentClient: jest.fn(),
}));

jest.mock("popup/ducks/settings", () => ({
  settingsDataSharingSelector: jest.fn().mockReturnValue(true),
  settingsWalletLinkedIdSelector: jest.fn().mockReturnValue(true),
  settingsPersonalDataSelector: jest.fn().mockReturnValue(true),
  setDataCollectionGrants: jest.fn(() => ({ type: "grants" })),
  settingsNetworkDetailsSelector: jest.fn().mockReturnValue({
    network: "TESTNET",
  }),
}));

jest.mock("popup/ducks/accountServices", () => ({
  publicKeySelector: jest.fn().mockReturnValue(""),
}));

const mockGetAnalyticsUserId = getAnalyticsUserId as jest.Mock;

describe("reconcileAnalyticsUserId (auth id migration)", () => {
  beforeAll(async () => {
    // Flip the module-level `hasInitialized` flag once so the
    // `hasInitialized && AMPLITUDE_KEY` guard in reconcileAnalyticsUserId
    // can be exercised. AMPLITUDE_KEY is stubbed truthy in the jest env
    // (see config/jest/setupTests.tsx).
    await initAmplitude();
  });

  beforeEach(() => {
    jest.clearAllMocks();
    localStorage.clear();
    mockSdkUserId = undefined;
    // Clear the once-per-session guard so each case starts from an
    // un-reconciled session (mirrors a fresh unlock).
    resetAnalyticsUserIdReconciliation();
  });

  it("overwrites a random persisted id with the auth id and re-identifies", async () => {
    localStorage.setItem(METRICS_USER_ID, "4873921"); // existing random id
    mockGetAnalyticsUserId.mockResolvedValue({
      analyticsUserId: "a".repeat(64),
    });

    await reconcileAnalyticsUserId();

    expect(localStorage.getItem(METRICS_USER_ID)).toBe("a".repeat(64));
    expect(amplitude.setUserId).toHaveBeenCalledWith("a".repeat(64));
    expect(Sentry.setUser).toHaveBeenCalledWith({ id: "a".repeat(64) });
  });

  it("is a no-op when the persisted id already equals the auth id", async () => {
    localStorage.setItem(METRICS_USER_ID, "a".repeat(64));
    mockSdkUserId = "a".repeat(64);
    mockGetAnalyticsUserId.mockResolvedValue({
      analyticsUserId: "a".repeat(64),
    });

    await reconcileAnalyticsUserId();

    // The SDK gets the same id again (a no-op in the SDK), but storage and
    // Sentry are not touched.
    expect((amplitude.setUserId as jest.Mock).mock.calls).toEqual([
      ["a".repeat(64)],
    ]);
    expect(localStorage.getItem(METRICS_USER_ID)).toBe("a".repeat(64));
    expect(Sentry.setUser).not.toHaveBeenCalled();
  });

  it("is a no-op when locked (null auth id) — keeps the bootstrap id", async () => {
    localStorage.setItem(METRICS_USER_ID, "4873921");
    mockGetAnalyticsUserId.mockResolvedValue({ analyticsUserId: null });

    await reconcileAnalyticsUserId();

    expect(localStorage.getItem(METRICS_USER_ID)).toBe("4873921");
    expect(amplitude.setUserId).not.toHaveBeenCalled();
    expect(Sentry.setUser).not.toHaveBeenCalled();
  });

  it("never throws into callers when the background message fails", async () => {
    localStorage.setItem(METRICS_USER_ID, "4873921");
    mockGetAnalyticsUserId.mockRejectedValue(new Error("no background"));

    await expect(reconcileAnalyticsUserId()).resolves.toBeUndefined();
    expect(localStorage.getItem(METRICS_USER_ID)).toBe("4873921");
    expect(amplitude.setUserId).not.toHaveBeenCalled();
  });

  it("with data-sharing off, persists the id but sends it to neither Sentry nor Amplitude", async () => {
    const { settingsDataSharingSelector } = jest.requireMock(
      "popup/ducks/settings",
    ) as {
      settingsDataSharingSelector: jest.Mock;
    };
    settingsDataSharingSelector.mockReturnValue(false);

    localStorage.setItem(METRICS_USER_ID, "4873921");
    mockGetAnalyticsUserId.mockResolvedValue({
      analyticsUserId: "b".repeat(64),
    });

    await reconcileAnalyticsUserId();

    expect(localStorage.getItem(METRICS_USER_ID)).toBe("b".repeat(64));
    // The Experiment client reads the SDK user id and sends it with each
    // flag fetch, so the SDK must not hold the wallet id without consent.
    expect(amplitude.setUserId).not.toHaveBeenCalledWith("b".repeat(64));
    expect(amplitude.setUserId).toHaveBeenCalledWith(undefined);
    expect(Sentry.setUser).not.toHaveBeenCalled();
  });

  it("calls Sentry.setUser when data-sharing is on", async () => {
    const { settingsDataSharingSelector } = jest.requireMock(
      "popup/ducks/settings",
    ) as {
      settingsDataSharingSelector: jest.Mock;
    };
    settingsDataSharingSelector.mockReturnValue(true);

    localStorage.setItem(METRICS_USER_ID, "4873921");
    mockGetAnalyticsUserId.mockResolvedValue({
      analyticsUserId: "c".repeat(64),
    });

    await reconcileAnalyticsUserId();

    expect(Sentry.setUser).toHaveBeenCalledWith({ id: "c".repeat(64) });
  });

  it("reconciles once per session: skips the background round-trip on repeat calls", async () => {
    localStorage.setItem(METRICS_USER_ID, "4873921");
    mockGetAnalyticsUserId.mockResolvedValue({
      analyticsUserId: "d".repeat(64),
    });

    await reconcileAnalyticsUserId();
    await reconcileAnalyticsUserId();
    await reconcileAnalyticsUserId();

    // Only the first call hits the (expensive) background handler.
    expect(mockGetAnalyticsUserId).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem(METRICS_USER_ID)).toBe("d".repeat(64));
  });

  it("does not latch the guard while locked, so a later unlock still reconciles", async () => {
    localStorage.setItem(METRICS_USER_ID, "4873921");
    // Locked: background returns a null auth id.
    mockGetAnalyticsUserId.mockResolvedValueOnce({ analyticsUserId: null });
    await reconcileAnalyticsUserId();
    expect(localStorage.getItem(METRICS_USER_ID)).toBe("4873921");

    // Now unlocked: the auth id resolves and reconciliation proceeds.
    mockGetAnalyticsUserId.mockResolvedValue({
      analyticsUserId: "e".repeat(64),
    });
    await reconcileAnalyticsUserId();

    expect(mockGetAnalyticsUserId).toHaveBeenCalledTimes(2);
    expect(localStorage.getItem(METRICS_USER_ID)).toBe("e".repeat(64));
  });

  it("re-reconciles after the guard is reset on lock", async () => {
    mockGetAnalyticsUserId.mockResolvedValue({
      analyticsUserId: "f".repeat(64),
    });

    await reconcileAnalyticsUserId();
    expect(mockGetAnalyticsUserId).toHaveBeenCalledTimes(1);

    // Simulate a lock transition (SessionLockListener → SESSION_LOCKED).
    resetAnalyticsUserIdReconciliation();

    await reconcileAnalyticsUserId();
    expect(mockGetAnalyticsUserId).toHaveBeenCalledTimes(2);
  });

  it("sets the SDK user id when storage already holds the auth id but the SDK does not", async () => {
    localStorage.setItem(METRICS_USER_ID, "a".repeat(64));
    mockGetAnalyticsUserId.mockResolvedValue({
      analyticsUserId: "a".repeat(64),
    });

    await reconcileAnalyticsUserId();

    expect(amplitude.setUserId).toHaveBeenCalledWith("a".repeat(64));
    expect(Sentry.setUser).not.toHaveBeenCalled();
  });

  it("force re-reconciles after the session already reconciled (new wallet)", async () => {
    mockGetAnalyticsUserId.mockResolvedValue({
      analyticsUserId: "1".repeat(64),
    });
    await reconcileAnalyticsUserId();

    mockGetAnalyticsUserId.mockResolvedValue({
      analyticsUserId: "2".repeat(64),
    });
    await reconcileAnalyticsUserId();
    expect(mockSdkUserId).toBe("1".repeat(64));

    await reconcileAnalyticsUserId({ force: true });
    expect(mockSdkUserId).toBe("2".repeat(64));
    expect(localStorage.getItem(METRICS_USER_ID)).toBe("2".repeat(64));
  });
});

describe("new-wallet identification (onboarding)", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    localStorage.clear();
    mockSdkUserId = undefined;
    resetAnalyticsUserIdReconciliation();
  });

  it("runs the callback after the wallet id is set", async () => {
    let resolveBackground: (v: { analyticsUserId: string }) => void = () => {};
    mockGetAnalyticsUserId.mockReturnValue(
      new Promise((resolve) => {
        resolveBackground = resolve;
      }),
    );
    const userIdAtCallback: Array<string | undefined> = [];

    const pending = identifyNewWalletForAnalytics();
    whenAnalyticsUserIdReady(() => userIdAtCallback.push(mockSdkUserId));
    expect(userIdAtCallback).toEqual([]);

    resolveBackground({ analyticsUserId: "9".repeat(64) });
    await pending;
    await Promise.resolve();

    expect(userIdAtCallback).toEqual(["9".repeat(64)]);
  });

  it("still runs the callback when the wallet id cannot be resolved", async () => {
    mockGetAnalyticsUserId.mockRejectedValue(new Error("no background"));
    const callback = jest.fn();

    const pending = identifyNewWalletForAnalytics();
    whenAnalyticsUserIdReady(callback);
    await pending;
    await Promise.resolve();

    expect(callback).toHaveBeenCalledTimes(1);
    // Only the clear: no id was set.
    expect(amplitude.setUserId).toHaveBeenCalledTimes(1);
    expect(amplitude.setUserId).toHaveBeenCalledWith(undefined);
  });

  it("clears a previous wallet's id first, so a failed lookup leaves the event anonymous", async () => {
    mockSdkUserId = "7".repeat(64); // previous wallet
    mockGetAnalyticsUserId.mockResolvedValue({ analyticsUserId: null });
    const userIdAtCallback: Array<string | undefined> = [];

    const pending = identifyNewWalletForAnalytics();
    whenAnalyticsUserIdReady(() => userIdAtCallback.push(mockSdkUserId));
    await pending;
    await Promise.resolve();

    expect(userIdAtCallback).toEqual([undefined]);
  });

  it("clearWalletUserIdForAnalytics clears the SDK id and lets the next unlock reconcile", async () => {
    mockGetAnalyticsUserId.mockResolvedValue({
      analyticsUserId: "3".repeat(64),
    });
    await reconcileAnalyticsUserId();
    expect(mockSdkUserId).toBe("3".repeat(64));

    clearWalletUserIdForAnalytics();
    expect(mockSdkUserId).toBeUndefined();

    await reconcileAnalyticsUserId();
    expect(mockGetAnalyticsUserId).toHaveBeenCalledTimes(2);
    expect(mockSdkUserId).toBe("3".repeat(64));
  });

  it("runs the callback synchronously when nothing is in flight", () => {
    const callback = jest.fn();
    whenAnalyticsUserIdReady(callback);
    expect(callback).toHaveBeenCalledTimes(1);
  });
});

describe("wallet changes during identification", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    localStorage.clear();
    mockSdkUserId = undefined;
    resetAnalyticsUserIdReconciliation();
  });

  const deferred = () => {
    let resolve: (v: { analyticsUserId: string | null }) => void = () => {};
    const promise = new Promise<{ analyticsUserId: string | null }>((r) => {
      resolve = r;
    });
    return { promise, resolve };
  };

  it("drops a pending lookup when another extension page changes the wallet id", async () => {
    const oldLookup = deferred();
    mockGetAnalyticsUserId.mockReturnValueOnce(oldLookup.promise);
    const staleReconcile = reconcileAnalyticsUserId();

    // Another page (e.g. fullpage onboarding) stores the new wallet's id.
    localStorage.setItem(METRICS_USER_ID, "8".repeat(64));
    window.dispatchEvent(
      new StorageEvent("storage", {
        key: METRICS_USER_ID,
        oldValue: null,
        newValue: "8".repeat(64),
      }),
    );
    expect(mockSdkUserId).toBe("8".repeat(64));

    oldLookup.resolve({ analyticsUserId: "7".repeat(64) }); // previous wallet
    await staleReconcile;

    expect(localStorage.getItem(METRICS_USER_ID)).toBe("8".repeat(64));
    expect(mockSdkUserId).toBe("8".repeat(64));
  });

  it("clears the Amplitude user id when another extension page resets the wallet", () => {
    localStorage.setItem(METRICS_USER_ID, "7".repeat(64));
    mockSdkUserId = "7".repeat(64);

    localStorage.removeItem(METRICS_USER_ID);
    window.dispatchEvent(
      new StorageEvent("storage", {
        key: METRICS_USER_ID,
        oldValue: "7".repeat(64),
        newValue: null,
      }),
    );

    expect(mockSdkUserId).toBeUndefined();
  });

  it("drops a pending lookup when the session locks", async () => {
    const lookup = deferred();
    mockGetAnalyticsUserId.mockReturnValueOnce(lookup.promise);
    const pendingReconcile = reconcileAnalyticsUserId();

    resetAnalyticsUserIdReconciliation(); // SessionLockListener on lock
    lookup.resolve({ analyticsUserId: "7".repeat(64) });
    await pendingReconcile;

    expect(localStorage.getItem(METRICS_USER_ID)).toBeNull();
    expect(amplitude.setUserId).not.toHaveBeenCalledWith("7".repeat(64));
  });

  it("forgets the previous wallet's stored id, so a failed lookup cannot restore it on the next page load", async () => {
    // isOverwritingAccount recover: no resetWallet, so the old id is stored.
    localStorage.setItem(METRICS_USER_ID, "7".repeat(64));
    mockSdkUserId = "7".repeat(64);
    mockGetAnalyticsUserId.mockResolvedValue({ analyticsUserId: null });

    await identifyNewWalletForAnalytics();

    expect(localStorage.getItem(METRICS_USER_ID)).toBeNull();
    expect(mockSdkUserId).toBeUndefined();
  });

  it("drops an in-flight reconcile result after a new wallet is identified", async () => {
    const oldLookup = deferred();
    mockGetAnalyticsUserId.mockReturnValueOnce(oldLookup.promise);
    const staleReconcile = reconcileAnalyticsUserId(); // e.g. app-data load

    mockGetAnalyticsUserId.mockResolvedValueOnce({
      analyticsUserId: "8".repeat(64),
    });
    await identifyNewWalletForAnalytics();
    expect(mockSdkUserId).toBe("8".repeat(64));

    oldLookup.resolve({ analyticsUserId: "7".repeat(64) }); // previous wallet
    await staleReconcile;

    expect(mockSdkUserId).toBe("8".repeat(64));
    expect(localStorage.getItem(METRICS_USER_ID)).toBe("8".repeat(64));
  });

  it("drops an in-flight reconcile result after a wallet reset", async () => {
    const oldLookup = deferred();
    mockGetAnalyticsUserId.mockReturnValueOnce(oldLookup.promise);
    const staleReconcile = reconcileAnalyticsUserId();

    clearWalletUserIdForAnalytics();
    oldLookup.resolve({ analyticsUserId: "7".repeat(64) });
    await staleReconcile;

    expect(mockSdkUserId).toBeUndefined();
    expect(localStorage.getItem(METRICS_USER_ID)).toBeNull();
    expect(Sentry.setUser).not.toHaveBeenCalled();
  });
});

describe("isWalletUserId", () => {
  it("accepts only a 64-char lowercase hex id", () => {
    expect(isWalletUserId("a".repeat(64))).toBe(true);
    expect(isWalletUserId("5731829350482309")).toBe(false);
    expect(isWalletUserId("A".repeat(64))).toBe(false);
    expect(isWalletUserId("a".repeat(63))).toBe(false);
    expect(isWalletUserId(null)).toBe(false);
    expect(isWalletUserId(undefined)).toBe(false);
  });
});
