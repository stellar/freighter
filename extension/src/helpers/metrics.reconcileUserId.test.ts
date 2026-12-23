// config/vitest/setup.tsx globally stubs "helpers/metrics" (and
// "popup/App") for every test file so unrelated suites don't have to deal
// with Amplitude/store internals. This file resolves to the same module
// (by absolute path) via the relative "./metrics" import below, so we must
// un-mock it here to exercise the real implementation.
import type { Mock } from "vitest";
vi.unmock("helpers/metrics");

import * as amplitude from "@amplitude/analytics-browser";
import * as Sentry from "@sentry/browser";

import { getAnalyticsUserId } from "@shared/api/internal";
import { METRICS_USER_ID } from "constants/localStorageTypes";
import {
  initAmplitude,
  reconcileAnalyticsUserId,
  resetAnalyticsUserIdReconciliation,
} from "./metrics";

vi.mock("@amplitude/analytics-browser", () => ({
  init: vi.fn(),
  reset: vi.fn(),
  setUserId: vi.fn(),
  identify: vi.fn(),
  Identify: vi.fn(function () {
    return { set: vi.fn() };
  }),
  setOptOut: vi.fn(),
  track: vi.fn(),
  flush: vi.fn(),
}));

vi.mock("@sentry/browser", () => ({
  setUser: vi.fn(),
}));

vi.mock("@shared/api/internal", () => ({
  getAnalyticsUserId: vi.fn(),
}));

vi.mock("popup/App", () => ({
  store: {
    getState: vi.fn().mockReturnValue({}),
    subscribe: vi.fn(),
    dispatch: vi.fn(),
  },
}));

vi.mock("helpers/experimentClient", () => ({
  initExperimentClient: vi.fn(),
}));

vi.mock("popup/ducks/settings", () => ({
  settingsDataSharingSelector: vi.fn().mockReturnValue(true),
  settingsWalletLinkedIdSelector: vi.fn().mockReturnValue(true),
  setDataCollectionGrants: vi.fn(() => ({ type: "grants" })),
  settingsNetworkDetailsSelector: vi.fn().mockReturnValue({
    network: "TESTNET",
  }),
}));

vi.mock("popup/ducks/accountServices", () => ({
  publicKeySelector: vi.fn().mockReturnValue(""),
}));

const mockGetAnalyticsUserId = getAnalyticsUserId as Mock;

describe("reconcileAnalyticsUserId (auth id migration)", () => {
  beforeAll(async () => {
    // Flip the module-level `hasInitialized` flag once so the
    // `hasInitialized && AMPLITUDE_KEY` guard in reconcileAnalyticsUserId
    // can be exercised. AMPLITUDE_KEY is stubbed truthy in the test env
    // (see config/vitest/setup.tsx).
    await initAmplitude();
  });

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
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
    mockGetAnalyticsUserId.mockResolvedValue({
      analyticsUserId: "a".repeat(64),
    });

    await reconcileAnalyticsUserId();

    expect(amplitude.setUserId).not.toHaveBeenCalled();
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

  it("does NOT call Sentry.setUser when data-sharing is off, but still persists + re-identifies amplitude", async () => {
    const { settingsDataSharingSelector } =
      (await import("popup/ducks/settings")) as unknown as {
        settingsDataSharingSelector: Mock;
      };
    settingsDataSharingSelector.mockReturnValue(false);

    localStorage.setItem(METRICS_USER_ID, "4873921");
    mockGetAnalyticsUserId.mockResolvedValue({
      analyticsUserId: "b".repeat(64),
    });

    await reconcileAnalyticsUserId();

    expect(localStorage.getItem(METRICS_USER_ID)).toBe("b".repeat(64));
    expect(amplitude.setUserId).toHaveBeenCalledWith("b".repeat(64));
    expect(Sentry.setUser).not.toHaveBeenCalled();
  });

  it("calls Sentry.setUser when data-sharing is on", async () => {
    const { settingsDataSharingSelector } =
      (await import("popup/ducks/settings")) as unknown as {
        settingsDataSharingSelector: Mock;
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
});
