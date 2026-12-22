// config/jest/setupTests.tsx globally auto-mocks "helpers/metrics" (so
// unrelated component/reducer tests don't have to deal with Amplitude etc.).
// This file tests the real implementation, so opt back out of that stub.
jest.unmock("helpers/metrics");

// Shared mocks — metrics.ts couples to the store, the SDK, and selectors at
// module load, so isolate all of them here. Individual tests set behavior.
jest.mock("@amplitude/analytics-browser");
jest.mock("popup/App", () => ({
  store: {
    getState: jest.fn(() => ({})),
    subscribe: jest.fn(),
    dispatch: jest.fn(),
  },
}));
jest.mock("popup/ducks/accountServices", () => ({
  publicKeySelector: jest.fn(),
  allAccountsSelector: jest.fn(() => []),
}));
jest.mock("popup/ducks/settings", () => ({
  settingsDataSharingSelector: jest.fn(() => true),
  settingsWalletLinkedIdSelector: jest.fn(() => true),
  settingsPersonalDataSelector: jest.fn(() => true),
  settingsNetworkDetailsSelector: jest.fn(() => ({ network: "TESTNET" })),
  setDataCollectionGrants: jest.fn(() => ({ type: "grants" })),
}));
jest.mock("helpers/experimentClient", () => ({
  initExperimentClient: jest.fn(),
}));
jest.mock("constants/env", () => ({
  AMPLITUDE_KEY: "test-key",
  APP_VERSION: "9.9.9",
  METRICS_PLATFORM: "WEB",
}));
jest.mock("popup/helpers/isSidebarMode", () => ({
  isSidebarMode: jest.fn(() => false),
}));
jest.mock("webextension-polyfill", () => ({
  tabs: { getCurrent: jest.fn() },
  runtime: { getManifest: jest.fn(() => ({ version: "9.9.9" })) },
}));

import * as amplitude from "@amplitude/analytics-browser";
import {
  getAccountIdHash,
  getSurface,
  resolveSurface,
  buildCommonContext,
  deriveIdentifyTraits,
  initAmplitude,
  emitScreenViewed,
  emitMetric,
  getFundingRecord,
  getFundingRecordKey,
  saveFundingRecord,
  storeAccountMetricsData,
} from "helpers/metrics";
import { isSidebarMode } from "popup/helpers/isSidebarMode";
import browser from "webextension-polyfill";
import {
  publicKeySelector,
  allAccountsSelector,
} from "popup/ducks/accountServices";
import { settingsNetworkDetailsSelector } from "popup/ducks/settings";
import {
  ACCOUNT_FUNDING_RECORDS_ID,
  METRICS_DATA,
} from "constants/localStorageTypes";
import { AccountType } from "@shared/api/types";
import { METRIC_NAMES } from "popup/constants/metricsNames";
import { METRICS_USER_ID } from "constants/localStorageTypes";

describe("getAccountIdHash", () => {
  const PUBLIC_KEY = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";
  const EXPECTED =
    "f56f6f2c6cf1b9388e3495dfab96f0c55ec5d217f481b2ae45d11b46145c44ef";

  it("returns the lowercase hex SHA-256 of the G-address (cross-platform vector)", () => {
    expect(getAccountIdHash(PUBLIC_KEY)).toBe(EXPECTED);
  });

  it("is deterministic and 64 hex chars", () => {
    const h = getAccountIdHash(PUBLIC_KEY);
    expect(h).toBe(getAccountIdHash(PUBLIC_KEY));
    expect(h).toMatch(/^[0-9a-f]{64}$/);
  });

  it("differs for different keys", () => {
    expect(getAccountIdHash("GABC")).not.toBe(getAccountIdHash("GXYZ"));
  });
});

describe("getSurface", () => {
  beforeEach(() => jest.clearAllMocks());

  it("returns 'sidebar' when in sidebar mode", async () => {
    (isSidebarMode as jest.Mock).mockReturnValue(true);
    await resolveSurface();
    expect(getSurface()).toBe("sidebar");
  });

  it("returns 'fullpage' when opened in a tab", async () => {
    (isSidebarMode as jest.Mock).mockReturnValue(false);
    (browser.tabs.getCurrent as jest.Mock).mockResolvedValue({ id: 1 });
    await resolveSurface();
    expect(getSurface()).toBe("fullpage");
  });

  it("returns 'popup' when not a tab", async () => {
    (isSidebarMode as jest.Mock).mockReturnValue(false);
    (browser.tabs.getCurrent as jest.Mock).mockResolvedValue(undefined);
    await resolveSurface();
    expect(getSurface()).toBe("popup");
  });

  it("defaults to 'popup' if getCurrent throws", async () => {
    (isSidebarMode as jest.Mock).mockReturnValue(false);
    (browser.tabs.getCurrent as jest.Mock).mockRejectedValue(new Error("x"));
    await resolveSurface();
    expect(getSurface()).toBe("popup");
  });
});

describe("buildCommonContext (four-bucket property model)", () => {
  const PUBLIC_KEY = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";

  beforeEach(() => {
    jest.clearAllMocks();
    localStorage.clear();
    (settingsNetworkDetailsSelector as unknown as jest.Mock).mockReturnValue({
      network: "TESTNET",
    });
    (publicKeySelector as unknown as jest.Mock).mockReturnValue(PUBLIC_KEY);
    // account_type/is_hardware_account are resolved LIVE from the Redux
    // account list keyed on the active key — not from the localStorage cache.
    (allAccountsSelector as unknown as jest.Mock).mockReturnValue([
      { publicKey: PUBLIC_KEY, name: "Imported", imported: true },
    ]);
    // A deliberately *stale* metricsData cache (wrong type) — proves the
    // account_type resolution no longer trusts it.
    localStorage.setItem(
      METRICS_DATA,
      JSON.stringify({
        accountType: AccountType.FREIGHTER,
        hwExists: false,
        importedExists: true,
      }),
    );
  });

  it("stamps schema_version '4'", () => {
    expect(buildCommonContext({} as never).schema_version).toBe("4");
  });

  it("emits the reshaped event-level bucket", () => {
    const ctx = buildCommonContext({} as never);
    expect(ctx).toMatchObject({
      network: "TESTNET",
      account_type: "imported_secret_key",
      is_hardware_account: false,
      account_id_hash:
        "f56f6f2c6cf1b9388e3495dfab96f0c55ec5d217f481b2ae45d11b46145c44ef",
    });
    expect(ctx.surface).toBeDefined();
  });

  it("does not emit account_funded", () => {
    expect(buildCommonContext({} as never)).not.toHaveProperty(
      "account_funded",
    );
  });

  it("drops SDK-supplied and legacy fields", () => {
    const ctx = buildCommonContext({} as never);
    expect(ctx).not.toHaveProperty("platform");
    expect(ctx).not.toHaveProperty("platformVersion");
    expect(ctx).not.toHaveProperty("appVersion");
    expect(ctx).not.toHaveProperty("publicKey");
    expect(ctx).not.toHaveProperty("connectionType");
    expect(ctx).not.toHaveProperty("effectiveType");
  });

  it("omits all account fields when there is no active key (pre-unlock)", () => {
    (publicKeySelector as unknown as jest.Mock).mockReturnValue("");
    const ctx = buildCommonContext({} as never);
    expect(ctx).not.toHaveProperty("account_id_hash");
    expect(ctx).not.toHaveProperty("account_type");
    expect(ctx).not.toHaveProperty("is_hardware_account");
    // non-account context is still present
    expect(ctx).toMatchObject({ schema_version: "4", network: "TESTNET" });
    expect(ctx.surface).toBeDefined();
  });

  it("marks hardware active account", () => {
    (allAccountsSelector as unknown as jest.Mock).mockReturnValue([
      {
        publicKey: PUBLIC_KEY,
        name: "Ledger",
        imported: false,
        hardwareWalletType: "Ledger",
      },
    ]);
    expect(buildCommonContext({} as never)).toMatchObject({
      account_type: "hardware",
      is_hardware_account: true,
    });
  });

  it("resolves account_type from the live account list, ignoring a stale metricsData cache", () => {
    // The cache (set in beforeEach) says FREIGHTER, but the active account is
    // resolvable as an imported secret-key account — the live list must win.
    // This is the regression guard for the post-import mislabeling bug: an
    // account-mutation thunk switches the active account without refreshing
    // metricsData, and events emitted before the next full reload must still
    // report the correct type.
    const ctx = buildCommonContext({} as never);
    expect(ctx).toMatchObject({
      account_type: "imported_secret_key",
      is_hardware_account: false,
    });
  });

  it("omits account_type/is_hardware_account when the active key is not resolvable in allAccounts", () => {
    // Auth-store update race: the active public key is set, but the account
    // list hasn't caught up (or doesn't contain it). Fail safe by OMITTING the
    // type fields rather than guessing "freighter" — parity with mobile.
    (allAccountsSelector as unknown as jest.Mock).mockReturnValue([
      { publicKey: "GSOMEOTHERKEY", name: "Other", imported: false },
    ]);
    const ctx = buildCommonContext({} as never);
    expect(ctx).not.toHaveProperty("account_type");
    expect(ctx).not.toHaveProperty("is_hardware_account");
    // The active-key-derived fields are still emitted.
    expect(ctx).toHaveProperty("account_id_hash");
  });
});

describe("deriveIdentifyTraits", () => {
  it("counts accounts and detects hardware/imported presence", () => {
    const accounts = [
      { publicKey: "G1", hardwareWalletType: "ledger", imported: false },
      { publicKey: "G2", hardwareWalletType: "", imported: true },
      { publicKey: "G3", hardwareWalletType: "", imported: false },
    ] as never;
    expect(deriveIdentifyTraits(accounts)).toEqual({
      wallet_count: 3,
      has_hardware_wallet: true,
      has_imported_account: true,
    });
  });

  it("reports zero/false for an empty account list", () => {
    expect(deriveIdentifyTraits([])).toEqual({
      wallet_count: 0,
      has_hardware_wallet: false,
      has_imported_account: false,
    });
  });

  it("does not cache the fingerprint when called before Amplitude init, so an identical call after init still sends Identify", async () => {
    // syncIdentifyTraits guards on module-level `hasInitialized`/`AMPLITUDE_KEY`
    // state, so isolate the module here to get a fresh, uninitialized instance
    // independent of init having already run in another describe block.
    const accounts = [
      { publicKey: "G1", hardwareWalletType: "ledger", imported: false },
    ] as never;

    let mod: typeof import("helpers/metrics");
    jest.isolateModules(() => {
      mod = require("helpers/metrics");
    });
    const identify = (
      require("@amplitude/analytics-browser") as typeof amplitude
    ).identify as jest.Mock;
    identify.mockClear();

    // Pre-init call: the init/consent guard short-circuits before any Identify
    // is sent. The fingerprint must NOT be cached here (the hardening fix).
    mod!.syncIdentifyTraits(accounts);
    expect(identify).not.toHaveBeenCalled();

    await mod!.initAmplitude();
    // initAmplitude sends its own Identify (bundle id property); clear that
    // call so it doesn't get confused with the assertion below.
    identify.mockClear();

    // Same accounts as the pre-init call: if the fingerprint had been cached
    // pre-init, this would be a no-op dirty-check short-circuit and Identify
    // would never fire. Post-fix, it must fire because nothing was cached.
    mod!.syncIdentifyTraits(accounts);
    expect(identify).toHaveBeenCalled();
  });
});

describe("funding records", () => {
  const KEY_A = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";

  beforeEach(() => {
    jest.clearAllMocks();
    localStorage.clear();
  });

  it("keys a record by network and account_id_hash, without the G address", () => {
    saveFundingRecord("PUBLIC", KEY_A, { status: "unfunded" });
    const raw = localStorage.getItem(ACCOUNT_FUNDING_RECORDS_ID)!;
    expect(raw).not.toContain(KEY_A);
    expect(raw).not.toContain(KEY_A.slice(0, 10));
    expect(JSON.parse(raw)).toEqual({
      [`PUBLIC:${getAccountIdHash(KEY_A)}`]: {
        status: "unfunded",
      },
    });
    expect(getFundingRecordKey("PUBLIC", KEY_A)).toBe(
      `PUBLIC:${getAccountIdHash(KEY_A)}`,
    );
    expect(getFundingRecord("PUBLIC", KEY_A)).toEqual({
      status: "unfunded",
    });
    expect(getFundingRecord("TESTNET", KEY_A)).toBeUndefined();
  });

  it("drops fields that the code no longer uses on the next metricsData write (VT-17)", () => {
    // Fields of the removed account.first_funded detector. No code names
    // them. storeAccountMetricsData writes a new object, so they go away.
    localStorage.setItem(
      METRICS_DATA,
      JSON.stringify({
        accountType: AccountType.FREIGHTER,
        hwExists: false,
        importedExists: false,
        hwFunded: true,
        importedFunded: false,
        freighterFunded: true,
        unfundedFreighterAccounts: ["GAAA…AWHF"],
      }),
    );
    storeAccountMetricsData(KEY_A, [
      { publicKey: KEY_A, name: "A", imported: false },
    ] as never);
    expect(JSON.parse(localStorage.getItem(METRICS_DATA)!)).toEqual({
      accountType: AccountType.FREIGHTER,
      hwExists: false,
      importedExists: false,
    });
  });

  it("keeps the funding records when metricsData is written", () => {
    saveFundingRecord("PUBLIC", KEY_A, { status: "funded" });
    storeAccountMetricsData(KEY_A, [
      { publicKey: KEY_A, name: "A", imported: false },
    ] as never);
    expect(getFundingRecord("PUBLIC", KEY_A)).toEqual({ status: "funded" });
  });
});

describe("emitMetric return value", () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    await initAmplitude();
  });

  it("returns true when it sends the event", () => {
    const { settingsDataSharingSelector } = jest.requireMock(
      "popup/ducks/settings",
    );
    settingsDataSharingSelector.mockReturnValue(true);
    expect(emitMetric(METRIC_NAMES.accountFunded)).toBe(true);
    expect(amplitude.track).toHaveBeenCalledWith(
      "account.funded",
      expect.any(Object),
    );
  });

  it("returns false when data sharing is off", () => {
    const { settingsDataSharingSelector } = jest.requireMock(
      "popup/ducks/settings",
    );
    settingsDataSharingSelector.mockReturnValue(false);
    expect(emitMetric(METRIC_NAMES.accountFunded)).toBe(false);
    expect(amplitude.track).not.toHaveBeenCalled();
    settingsDataSharingSelector.mockReturnValue(true);
  });
});

describe("initAmplitude SDK config", () => {
  beforeEach(() => jest.clearAllMocks());

  it("passes appVersion so the SDK attaches app_version, with autocapture off", async () => {
    // initAmplitude guards on a module-level `hasInitialized` flag, so isolate
    // the module here to ensure this test is independent of init having
    // already run in another describe block.
    let mod: typeof import("helpers/metrics");
    jest.isolateModules(() => {
      mod = require("helpers/metrics");
    });
    await mod!.initAmplitude();
    expect(
      (require("@amplitude/analytics-browser") as typeof amplitude).init,
    ).toHaveBeenCalledWith(
      "test-key",
      undefined,
      expect.objectContaining({ appVersion: "9.9.9", autocapture: false }),
    );
  });
});

describe("initAmplitude user id (identity split)", () => {
  const WALLET_ID = "ab".repeat(32);

  const initIsolated = async (sdkUserId?: string) => {
    let mod: typeof import("helpers/metrics");
    jest.isolateModules(() => {
      mod = require("helpers/metrics");
    });
    const sdk = require("@amplitude/analytics-browser") as typeof amplitude;
    (sdk.getUserId as jest.Mock).mockReturnValue(sdkUserId);
    await mod!.initAmplitude();
    return sdk;
  };

  beforeEach(() => {
    jest.clearAllMocks();
    localStorage.clear();
  });

  it("leaves a fresh install anonymous (no user id before the wallet exists)", async () => {
    const sdk = await initIsolated();
    expect(sdk.setUserId).toHaveBeenCalledTimes(1);
    expect(sdk.setUserId).toHaveBeenCalledWith(undefined);
    // A fresh install must not get a placeholder id persisted for Amplitude.
    expect(localStorage.getItem(METRICS_USER_ID)).toBeNull();
  });

  it("never sends a numeric placeholder id, and clears one the SDK kept", async () => {
    localStorage.setItem(METRICS_USER_ID, "5731829350482309");
    const sdk = await initIsolated("5731829350482309");
    expect(sdk.setUserId).toHaveBeenCalledTimes(1);
    expect(sdk.setUserId).toHaveBeenCalledWith(undefined);
  });

  it("sets the stored wallet id", async () => {
    localStorage.setItem(METRICS_USER_ID, WALLET_ID);
    const sdk = await initIsolated();
    expect(sdk.setUserId).toHaveBeenCalledWith(WALLET_ID);
  });

  it("queues the clear even when the SDK getter is not ready yet", async () => {
    // amplitude.init() is async: before it ends, getUserId() is undefined,
    // and init later restores a saved numeric id. The clear must still go.
    localStorage.setItem(METRICS_USER_ID, "5731829350482309");
    const sdk = await initIsolated(undefined);
    expect(sdk.setUserId).toHaveBeenCalledWith(undefined);
  });

  it("does not set the stored wallet id without data-sharing consent", async () => {
    localStorage.setItem(METRICS_USER_ID, WALLET_ID);
    const settings = require("popup/ducks/settings");
    (settings.settingsDataSharingSelector as jest.Mock).mockReturnValue(false);
    try {
      const sdk = await initIsolated();
      expect(sdk.setUserId).toHaveBeenCalledTimes(1);
      expect(sdk.setUserId).toHaveBeenCalledWith(undefined);
    } finally {
      (settings.settingsDataSharingSelector as jest.Mock).mockReturnValue(true);
    }
  });

  it("sets the wallet id when consent is given, and clears it when consent is withdrawn", async () => {
    localStorage.setItem(METRICS_USER_ID, WALLET_ID);
    let mod: typeof import("helpers/metrics");
    let settings: { settingsDataSharingSelector: jest.Mock };
    let appStore: { subscribe: jest.Mock };
    jest.isolateModules(() => {
      mod = require("helpers/metrics");
      settings = require("popup/ducks/settings");
      appStore = require("popup/App").store;
    });
    const sdk = require("@amplitude/analytics-browser") as typeof amplitude;
    settings!.settingsDataSharingSelector.mockReturnValue(false);
    appStore!.subscribe.mockClear();
    try {
      await mod!.initAmplitude();
      expect(sdk.setUserId).toHaveBeenLastCalledWith(undefined);
      const onStoreChange =
        appStore!.subscribe.mock.calls[
          appStore!.subscribe.mock.calls.length - 1
        ][0];

      // The consent hydrates (or the user turns data sharing on).
      settings!.settingsDataSharingSelector.mockReturnValue(true);
      onStoreChange();
      expect(sdk.setUserId).toHaveBeenLastCalledWith(WALLET_ID);

      // The user turns data sharing off.
      settings!.settingsDataSharingSelector.mockReturnValue(false);
      onStoreChange();
      expect(sdk.setUserId).toHaveBeenLastCalledWith(undefined);
    } finally {
      settings!.settingsDataSharingSelector.mockReturnValue(true);
    }
  });

  it("finishes init when the storage read throws", async () => {
    const getItem = jest
      .spyOn(Storage.prototype, "getItem")
      .mockImplementation(() => {
        throw new Error("storage unavailable");
      });
    try {
      const sdk = await initIsolated();
      expect(sdk.setUserId).toHaveBeenCalledWith(undefined);
      // Init went past the user id step: the bundle id Identify was sent.
      expect(sdk.identify).toHaveBeenCalled();
    } finally {
      getItem.mockRestore();
    }
  });
});

describe("privacy guard", () => {
  it("buildCommonContext never includes a raw or truncated public key", () => {
    (publicKeySelector as unknown as jest.Mock).mockReturnValue(
      "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF",
    );
    const ctx = buildCommonContext({} as never);
    const serialized = JSON.stringify(ctx);
    expect(serialized).not.toContain("GAAAAAAAAAAAAAAAAAAAAAAAAA");
    expect(ctx).not.toHaveProperty("publicKey");
  });
});

describe("consent hydration (startup)", () => {
  it("defers app.opened while data-sharing is disallowed, then emits exactly once when it becomes allowed", async () => {
    let mod: typeof import("helpers/metrics");
    let store: { subscribe: jest.Mock };
    let settingsMod: { settingsDataSharingSelector: jest.Mock };
    let track: jest.Mock;
    jest.isolateModules(() => {
      mod = require("helpers/metrics");
      store = require("popup/App").store;
      settingsMod = require("popup/ducks/settings");
      track = (require("@amplitude/analytics-browser") as typeof amplitude)
        .track as jest.Mock;
    });

    // Persisted preference hasn't hydrated yet → disallowed at init.
    settingsMod!.settingsDataSharingSelector.mockReturnValue(false);
    track!.mockClear();
    store!.subscribe.mockClear();

    await mod!.initAmplitude();

    // Nothing emitted while consent is disallowed.
    expect(
      track!.mock.calls.find((c) => c[0] === "app.opened"),
    ).toBeUndefined();

    // Consent now resolves to allowed; the store subscription fires.
    settingsMod!.settingsDataSharingSelector.mockReturnValue(true);
    const subCb =
      store!.subscribe.mock.calls[store!.subscribe.mock.calls.length - 1][0];
    subCb();

    expect(track!.mock.calls.filter((c) => c[0] === "app.opened")).toHaveLength(
      1,
    );

    // Idempotent: further store changes don't re-emit.
    subCb();
    expect(track!.mock.calls.filter((c) => c[0] === "app.opened")).toHaveLength(
      1,
    );
  });

  it("sends preferred_extension_theme once consent hydrates to allowed", async () => {
    let mod: typeof import("helpers/metrics");
    let store: { subscribe: jest.Mock };
    let settingsMod: { settingsDataSharingSelector: jest.Mock };
    let sdk: typeof amplitude;
    jest.isolateModules(() => {
      mod = require("helpers/metrics");
      store = require("popup/App").store;
      settingsMod = require("popup/ducks/settings");
      sdk = require("@amplitude/analytics-browser");
    });
    const set = jest.fn();
    (sdk!.Identify as unknown as jest.Mock).mockImplementation(() => ({ set }));

    settingsMod!.settingsDataSharingSelector.mockReturnValue(false);
    store!.subscribe.mockClear();
    await mod!.initAmplitude();
    expect(set).not.toHaveBeenCalledWith(
      "preferred_extension_theme",
      expect.anything(),
    );

    settingsMod!.settingsDataSharingSelector.mockReturnValue(true);
    const subCb =
      store!.subscribe.mock.calls[store!.subscribe.mock.calls.length - 1][0];
    subCb();

    expect(set).toHaveBeenCalledWith("preferred_extension_theme", "system");
  });

  it("does not send or cache Identify while data-sharing is disallowed, then sends once allowed", async () => {
    let mod: typeof import("helpers/metrics");
    let settingsMod: { settingsDataSharingSelector: jest.Mock };
    let identify: jest.Mock;
    jest.isolateModules(() => {
      mod = require("helpers/metrics");
      settingsMod = require("popup/ducks/settings");
      identify = (require("@amplitude/analytics-browser") as typeof amplitude)
        .identify as jest.Mock;
    });
    const accounts = [
      { publicKey: "G1", hardwareWalletType: "", imported: false },
    ] as never;

    settingsMod!.settingsDataSharingSelector.mockReturnValue(true);
    await mod!.initAmplitude();
    identify!.mockClear();

    // Opted out: no Identify, and (critically) the fingerprint is NOT cached.
    settingsMod!.settingsDataSharingSelector.mockReturnValue(false);
    mod!.syncIdentifyTraits(accounts);
    expect(identify!).not.toHaveBeenCalled();

    // Opt in: the same traits must now reach Amplitude (proving nothing was
    // cached while opted out — otherwise the dirty-check would suppress it).
    settingsMod!.settingsDataSharingSelector.mockReturnValue(true);
    mod!.syncIdentifyTraits(accounts);
    expect(identify!).toHaveBeenCalled();
  });

  it("does not cache the fingerprint if identify() throws, so the next call retries", async () => {
    let mod: typeof import("helpers/metrics");
    let settingsMod: { settingsDataSharingSelector: jest.Mock };
    let identify: jest.Mock;
    jest.isolateModules(() => {
      mod = require("helpers/metrics");
      settingsMod = require("popup/ducks/settings");
      identify = (require("@amplitude/analytics-browser") as typeof amplitude)
        .identify as jest.Mock;
    });
    const accounts = [
      { publicKey: "G1", hardwareWalletType: "", imported: false },
    ] as never;

    settingsMod!.settingsDataSharingSelector.mockReturnValue(true);
    await mod!.initAmplitude();
    identify!.mockClear();

    // First sync throws mid-dispatch — the fingerprint must NOT be cached.
    identify!.mockImplementationOnce(() => {
      throw new Error("boom");
    });
    expect(() => mod!.syncIdentifyTraits(accounts)).not.toThrow();
    expect(identify!).toHaveBeenCalledTimes(1);

    // Same traits again: because the throw left nothing cached, the dirty-check
    // does not short-circuit and the Identify retries.
    mod!.syncIdentifyTraits(accounts);
    expect(identify!).toHaveBeenCalledTimes(2);
  });
});

describe("emitScreenViewed (screen.viewed consolidation)", () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    // emitMetric only reaches amplitude.track once the SDK has initialized.
    await initAmplitude();
    (amplitude.track as jest.Mock).mockClear();
  });

  it("exposes the canonical screenViewed event name", () => {
    expect(METRIC_NAMES.screenViewed).toBe("screen.viewed");
  });

  it("emits the single canonical event with screen_name, flow, and surface", () => {
    emitScreenViewed("send_payment_amount", { flow: "send" });

    expect(amplitude.track).toHaveBeenCalledTimes(1);
    const [name, body] = (amplitude.track as jest.Mock).mock.calls[0];
    expect(name).toBe("screen.viewed");
    expect(body).toMatchObject({
      screen_name: "send_payment_amount",
      flow: "send",
      schema_version: "4",
    });
    // surface comes from the Slice-A common context (getSurface()).
    expect(body.surface).toBeDefined();
  });

  it("passes through preserved extra props (domain / operations) and step", () => {
    emitScreenViewed("sign_transaction", {
      flow: "signing",
      domain: "example",
      subdomain: "example.org",
      number_of_operations: 3,
      operationTypes: ["payment"],
    });

    const [, body] = (amplitude.track as jest.Mock).mock.calls[0];
    expect(body).toMatchObject({
      screen_name: "sign_transaction",
      flow: "signing",
      domain: "example",
      subdomain: "example.org",
      number_of_operations: 3,
      operationTypes: ["payment"],
    });
  });

  it("emits a step property for completion/success screens", () => {
    emitScreenViewed("recover_account_success", {
      flow: "onboarding",
      step: "success",
    });

    const [, body] = (amplitude.track as jest.Mock).mock.calls[0];
    expect(body).toMatchObject({
      screen_name: "recover_account_success",
      step: "success",
    });
  });

  it("omits flow and step when not provided", () => {
    emitScreenViewed("account");

    const [, body] = (amplitude.track as jest.Mock).mock.calls[0];
    expect(body.screen_name).toBe("account");
    expect(body).not.toHaveProperty("flow");
    expect(body).not.toHaveProperty("step");
  });

  it("never emits a legacy 'loaded screen:' event name", () => {
    emitScreenViewed("welcome", { flow: "onboarding" });

    const names = (amplitude.track as jest.Mock).mock.calls.map((c) => c[0]);
    expect(names).not.toHaveLength(0);
    expect(names.every((n: string) => !n.startsWith("loaded screen:"))).toBe(
      true,
    );
  });
});

describe("app.opened", () => {
  it("exposes the appOpened event name", () => {
    expect(METRIC_NAMES.appOpened).toBe("app.opened");
  });

  it("emits app.opened once during init with the connectivity snapshot", async () => {
    (Object.defineProperty as typeof Object.defineProperty)(
      global.navigator,
      "connection",
      { value: { type: "wifi", effectiveType: "4g" }, configurable: true },
    );
    let mod: typeof import("helpers/metrics");
    jest.isolateModules(() => {
      mod = require("helpers/metrics");
    });
    const track = (
      require("@amplitude/analytics-browser") as typeof import("@amplitude/analytics-browser")
    ).track as jest.Mock;
    track.mockClear();

    await mod!.initAmplitude();

    const call = track.mock.calls.find((c) => c[0] === "app.opened");
    expect(call).toBeDefined();
    expect(call![1]).toMatchObject({
      connection_type: "wifi",
      effective_type: "4g",
      schema_version: "4",
    });
    expect(call![1].surface).toBeDefined();
  });
});

describe("color_scheme common property (#18)", () => {
  afterEach(() => {
    document.body.className = "";
  });

  it("stamps the rendered scheme from the body class", () => {
    document.body.className = "sds-theme-light";
    expect(buildCommonContext({} as never).color_scheme).toBe("light");

    document.body.className = "sds-theme-dark";
    expect(buildCommonContext({} as never).color_scheme).toBe("dark");
  });

  it("defaults to light when no theme class is applied yet", () => {
    document.body.className = "";
    expect(buildCommonContext({} as never).color_scheme).toBe("light");
  });
});

describe("syncPreferredThemeTrait", () => {
  const load = () => {
    let mod: typeof import("helpers/metrics");
    let settingsMod: { settingsDataSharingSelector: jest.Mock };
    let sdk: typeof amplitude;
    jest.isolateModules(() => {
      mod = require("helpers/metrics");
      settingsMod = require("popup/ducks/settings");
      sdk = require("@amplitude/analytics-browser");
    });
    return { mod: mod!, settingsMod: settingsMod!, sdk: sdk! };
  };

  it("sets preferred_extension_theme once per change", async () => {
    const { mod, settingsMod, sdk } = load();
    settingsMod.settingsDataSharingSelector.mockReturnValue(true);
    await mod.initAmplitude();
    (sdk.identify as jest.Mock).mockClear();
    const set = jest.fn();
    (sdk.Identify as unknown as jest.Mock).mockImplementation(() => ({ set }));

    mod.syncPreferredThemeTrait("dark");
    mod.syncPreferredThemeTrait("dark");
    expect(sdk.identify).toHaveBeenCalledTimes(1);
    expect(set).toHaveBeenCalledWith("preferred_extension_theme", "dark");

    mod.syncPreferredThemeTrait("system");
    expect(sdk.identify).toHaveBeenCalledTimes(2);
  });

  it("re-sends a value this page already sent when forced, since another page may have changed the shared profile", async () => {
    const { mod, settingsMod, sdk } = load();
    settingsMod.settingsDataSharingSelector.mockReturnValue(true);
    await mod.initAmplitude();
    (sdk.identify as jest.Mock).mockClear();
    const set = jest.fn();
    (sdk.Identify as unknown as jest.Mock).mockImplementation(() => ({ set }));

    // initAmplitude already sent "system". Suppose another page then sent
    // "dark", which this page can't see: an unforced repeat is skipped...
    mod.syncPreferredThemeTrait("system");
    expect(sdk.identify).not.toHaveBeenCalled();

    // ...while a forced one restores the profile.
    mod.syncPreferredThemeTrait("system", { force: true });
    expect(sdk.identify).toHaveBeenCalledTimes(1);
    expect(set).toHaveBeenCalledWith("preferred_extension_theme", "system");
  });

  it("still respects consent when forced", async () => {
    const { mod, settingsMod, sdk } = load();
    settingsMod.settingsDataSharingSelector.mockReturnValue(true);
    await mod.initAmplitude();
    (sdk.identify as jest.Mock).mockClear();

    settingsMod.settingsDataSharingSelector.mockReturnValue(false);
    mod.syncPreferredThemeTrait("dark", { force: true });
    expect(sdk.identify).not.toHaveBeenCalled();
  });

  it("sends nothing while data sharing is off, then sends once allowed", async () => {
    const { mod, settingsMod, sdk } = load();
    settingsMod.settingsDataSharingSelector.mockReturnValue(true);
    await mod.initAmplitude();
    (sdk.identify as jest.Mock).mockClear();

    settingsMod.settingsDataSharingSelector.mockReturnValue(false);
    mod.syncPreferredThemeTrait("light");
    expect(sdk.identify).not.toHaveBeenCalled();

    settingsMod.settingsDataSharingSelector.mockReturnValue(true);
    mod.syncPreferredThemeTrait("light");
    expect(sdk.identify).toHaveBeenCalledTimes(1);
  });
});
