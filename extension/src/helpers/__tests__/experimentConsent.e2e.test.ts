/**
 * End-to-end check of the data-sharing gate on the feature-flag fetch: the
 * real analytics and Experiment SDKs, the real initAmplitude and
 * fetchFeatureFlags, and a stubbed global fetch that records what would have
 * left the extension.
 */
jest.unmock("helpers/metrics");
jest.unmock("@amplitude/analytics-browser");

jest.mock("constants/env", () => ({
  AMPLITUDE_KEY: "test-analytics-key",
  AMPLITUDE_EXPERIMENT_DEPLOYMENT_KEY: "test-deployment-key",
  APP_VERSION: "9.9.9",
  BUILD_TYPE: "development",
  METRICS_PLATFORM: "WEB",
}));
jest.mock("popup/App", () => ({
  store: { getState: jest.fn(() => ({})), subscribe: jest.fn() },
}));
jest.mock("popup/ducks/accountServices", () => ({
  publicKeySelector: jest.fn(),
  allAccountsSelector: jest.fn(() => []),
}));
jest.mock("popup/ducks/settings", () => ({
  settingsDataSharingSelector: (state: {
    settings: { isDataSharingAllowed: boolean };
  }) => state.settings.isDataSharingAllowed,
  settingsNetworkDetailsSelector: jest.fn(() => ({ network: "TESTNET" })),
}));
jest.mock("popup/ducks/cache", () => ({
  balancesSelector: jest.fn(() => ({})),
}));
jest.mock("popup/helpers/isSidebarMode", () => ({
  isSidebarMode: jest.fn(() => false),
}));
jest.mock("webextension-polyfill", () => ({
  tabs: { getCurrent: jest.fn() },
  runtime: { getManifest: jest.fn(() => ({ version: "9.9.9" })) },
}));

import { configureStore } from "@reduxjs/toolkit";
import { METRICS_USER_ID } from "constants/localStorageTypes";

const SEED_DERIVED_ID = "ab".repeat(32);
// The sign popup's href carries the dApp url and the transaction XDR.
const SIGN_POPUP_PATH = `/index.html#/sign-transaction?${btoa(
  JSON.stringify({ url: "https://dapp.example", transactionXdr: "AAAA" }),
)}`;
const originalFetch = global.fetch;

type RecordedRequest = { url: string; headers: Record<string, string> };

const decodeExpUser = (request: RecordedRequest | undefined) => {
  const header = request?.headers["X-Amp-Exp-User"];
  if (!header) {
    throw new Error("no X-Amp-Exp-User header");
  }
  return JSON.parse(Buffer.from(header, "base64url").toString("utf8"));
};

const runFlagFetch = async (isDataSharingAllowed: boolean) => {
  const requests: RecordedRequest[] = [];
  global.fetch = jest.fn(async (url: string, init?: RequestInit) => {
    requests.push({
      url: String(url),
      headers: (init?.headers as Record<string, string>) || {},
    });
    return {
      ok: true,
      status: 200,
      text: async () => "{}",
      json: async () => ({}),
      headers: new Headers(),
    } as Response;
  }) as unknown as typeof fetch;
  localStorage.setItem(METRICS_USER_ID, SEED_DERIVED_ID);
  window.history.replaceState(null, "", SIGN_POPUP_PATH);

  // Fresh module registry per run: initAmplitude and the Experiment factory
  // are both once-only singletons.
  let metrics: typeof import("helpers/metrics");
  let remoteConfig: typeof import("popup/ducks/remoteConfig");
  let amplitude: typeof import("@amplitude/analytics-browser");
  jest.isolateModules(() => {
    const appStore = require("popup/App").store as { getState: jest.Mock };
    appStore.getState.mockReturnValue({ settings: { isDataSharingAllowed } });
    metrics = require("helpers/metrics");
    remoteConfig = require("popup/ducks/remoteConfig");
    amplitude = require("@amplitude/analytics-browser");
  });

  await metrics!.initAmplitude();
  // The analytics SDK assigns its device id asynchronously after init.
  for (let i = 0; i < 50 && !amplitude!.getDeviceId(); i += 1) {
    await new Promise((r) => setTimeout(r, 20));
  }

  const store = configureStore({
    reducer: { remoteConfig: remoteConfig!.reducer },
  });
  await store.dispatch(
    remoteConfig!.fetchFeatureFlags({ isDataSharingAllowed }),
  );

  const flagRequest = requests.find(
    (r) =>
      URL.canParse(r.url) &&
      new URL(r.url).hostname === "api.lab.amplitude.com",
  );
  return { user: decodeExpUser(flagRequest), amplitude: amplitude! };
};

describe("feature-flag fetch identity vs data-sharing consent", () => {
  afterEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    window.history.replaceState(null, "", "/");
    global.fetch = originalFetch;
  });

  it("sends no ids and no page or browser context when data sharing is off", async () => {
    const { user, amplitude } = await runFlagFetch(false);

    expect(amplitude.getOptOut()).toBe(true);
    // Nothing beyond the SDK version and the bundle id: no ids, and none of
    // the page or browser context (landing_url is the popup's href).
    expect(Object.keys(user).sort()).toEqual(["library", "user_properties"]);
    expect(user.user_properties).toEqual(
      expect.objectContaining({ "Bundle Id": "extension.development" }),
    );
  });

  it("sends the analytics user_id and device_id when data sharing is on", async () => {
    const { user, amplitude } = await runFlagFetch(true);

    expect(amplitude.getOptOut()).toBe(false);
    expect(user.user_id).toBe(SEED_DERIVED_ID);
    expect(user.device_id).toBe(amplitude.getDeviceId());
    expect(Object.keys(user).sort()).toEqual([
      "device_id",
      "library",
      "user_id",
      "user_properties",
    ]);
  });
});
