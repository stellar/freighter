// setupTests stubs "helpers/metrics" globally; this file tests the real module.
jest.unmock("helpers/metrics");

import {
  METRICS_ANON_USER_ID,
  METRICS_ID_MODE,
  METRICS_USER_ID,
} from "constants/localStorageTypes";

jest.mock("@amplitude/analytics-browser", () => ({
  init: jest.fn(),
  reset: jest.fn(),
  setUserId: jest.fn(),
  identify: jest.fn(),
  Identify: jest.fn().mockImplementation(() => ({ set: jest.fn() })),
  setOptOut: jest.fn(),
  track: jest.fn(),
  flush: jest.fn(),
}));
jest.mock("@sentry/browser", () => ({ setUser: jest.fn() }));
jest.mock("webextension-polyfill", () => ({
  tabs: { getCurrent: jest.fn().mockResolvedValue(undefined) },
}));
jest.mock("@shared/api/internal", () => ({ getAnalyticsUserId: jest.fn() }));
jest.mock("popup/App", () => ({
  store: {
    getState: jest.fn(() => ({})),
    subscribe: jest.fn(),
    dispatch: jest.fn(),
  },
}));
jest.mock("helpers/experimentClient", () => ({
  initExperimentClient: jest.fn(),
}));
jest.mock("popup/ducks/settings", () => ({
  settingsDataSharingSelector: jest.fn(() => true),
  settingsWalletLinkedIdSelector: jest.fn(() => false),
  settingsPersonalDataSelector: jest.fn(() => false),
  settingsNetworkDetailsSelector: jest.fn(() => ({ network: "PUBLIC" })),
  setDataCollectionGrants: jest.fn((p) => ({ type: "grants", payload: p })),
}));
jest.mock("popup/ducks/accountServices", () => ({
  publicKeySelector: jest.fn(() => ""),
  allAccountsSelector: jest.fn(() => []),
}));
jest.mock("popup/helpers/dataCollectionConsent", () => ({
  readDataCollectionGrants: jest.fn().mockResolvedValue({
    status: "supported",
    technical: true,
    personal: false,
  }),
  watchDataCollectionGrants: jest.fn(),
}));

// The seed-derived id is the 64-char lowercase hex auth public key. Chrome
// sends only an id of this form to Amplitude (see isWalletUserId).
const SEED_ID = "a1b2c3".padEnd(64, "0");
const G_ADDRESS = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";

/* eslint-disable @typescript-eslint/no-var-requires */
// A fresh module graph per load, so metrics' module-level init state resets.
const load = ({
  walletLinked,
  personal = false,
}: {
  walletLinked: boolean;
  personal?: boolean;
}) => {
  jest.resetModules();
  const settings = require("popup/ducks/settings");
  settings.settingsWalletLinkedIdSelector.mockReturnValue(walletLinked);
  settings.settingsPersonalDataSelector.mockReturnValue(personal);
  return {
    metrics: require("helpers/metrics"),
    amplitude: require("@amplitude/analytics-browser"),
    internal: require("@shared/api/internal"),
    accountServices: require("popup/ducks/accountServices"),
  };
};
/* eslint-enable @typescript-eslint/no-var-requires */

describe("analytics identity under Firefox data consent", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("does not hand out the stored seed-derived id when the wallet link isn't granted", () => {
    localStorage.setItem(METRICS_USER_ID, SEED_ID);
    const { metrics } = load({ walletLinked: false });

    const id = metrics.getUserId();

    expect(id).not.toBe(SEED_ID);
    expect(metrics.getUserId()).toBe(id);
    expect(localStorage.getItem(METRICS_ANON_USER_ID)).toBe(id);
    expect(localStorage.getItem(METRICS_USER_ID)).toBe(SEED_ID);
  });

  it("creates a numeric id from the crypto RNG", () => {
    const rng = jest.spyOn(globalThis.crypto, "getRandomValues");
    const { metrics } = load({ walletLinked: false });

    expect(metrics.getUserId()).toMatch(/^\d+$/);
    expect(rng).toHaveBeenCalled();
    rng.mockRestore();
  });

  it("hands out the stored id when the wallet link is granted", () => {
    localStorage.setItem(METRICS_USER_ID, SEED_ID);
    const { metrics } = load({ walletLinked: true });
    expect(metrics.getUserId()).toBe(SEED_ID);
  });

  it("does not derive the seed id when the wallet link isn't granted", async () => {
    const { metrics, internal } = load({ walletLinked: false });
    await metrics.reconcileAnalyticsUserId();
    expect(internal.getAnalyticsUserId).not.toHaveBeenCalled();
  });

  it("omits account_id_hash when the wallet link isn't granted", () => {
    const { metrics, accountServices } = load({ walletLinked: false });
    accountServices.publicKeySelector.mockReturnValue(G_ADDRESS);
    expect(metrics.buildCommonContext({})).not.toHaveProperty(
      "account_id_hash",
    );
  });

  it("keeps account_id_hash when the wallet link is granted", () => {
    const { metrics, accountServices } = load({ walletLinked: true });
    accountServices.publicKeySelector.mockReturnValue(G_ADDRESS);
    expect(metrics.buildCommonContext({})).toHaveProperty("account_id_hash");
  });

  it("drops the Amplitude device id on the first anonymous start, so old wallet-linked history isn't joined", async () => {
    localStorage.setItem(METRICS_USER_ID, SEED_ID);
    const { metrics, amplitude } = load({ walletLinked: false });

    await metrics.initAmplitude();

    expect(amplitude.reset).toHaveBeenCalledTimes(1);
    expect(amplitude.setUserId).toHaveBeenCalledWith(
      localStorage.getItem(METRICS_ANON_USER_ID),
    );
    expect(amplitude.setUserId).not.toHaveBeenCalledWith(SEED_ID);
  });

  it("does not reset again on later anonymous starts", async () => {
    await load({ walletLinked: false }).metrics.initAmplitude();

    const { metrics, amplitude } = load({ walletLinked: false });
    await metrics.initAmplitude();

    expect(amplitude.reset).not.toHaveBeenCalled();
  });

  it("never resets when the wallet link is granted", async () => {
    localStorage.setItem(METRICS_USER_ID, SEED_ID);
    const { metrics, amplitude } = load({ walletLinked: true });

    await metrics.initAmplitude();

    expect(amplitude.reset).not.toHaveBeenCalled();
    expect(amplitude.setUserId).toHaveBeenCalledWith(SEED_ID);
    expect(localStorage.getItem(METRICS_ID_MODE)).toBeNull();
  });

  it("keeps the random id on Firefox through onboarding and reset", async () => {
    const { metrics, amplitude, internal } = load({ walletLinked: false });
    await metrics.initAmplitude();
    amplitude.setUserId.mockClear();
    internal.getAnalyticsUserId.mockResolvedValue({ analyticsUserId: SEED_ID });

    await metrics.identifyNewWalletForAnalytics();
    metrics.clearWalletUserIdForAnalytics();

    // Neither the seed-derived id nor a clear reaches the SDK: Firefox keeps
    // the random per-install id that applyAnalyticsIdentity set.
    expect(amplitude.setUserId).not.toHaveBeenCalled();
    expect(internal.getAnalyticsUserId).not.toHaveBeenCalled();
  });

  it("rotates this page's ids at wallet reset, so it can't write the erased wallet's back", async () => {
    const { metrics, amplitude } = load({ walletLinked: false });
    await metrics.initAmplitude();
    const erasedId = localStorage.getItem(METRICS_ANON_USER_ID);
    amplitude.reset.mockClear();
    amplitude.setUserId.mockClear();
    // What resetWallet clears before calling in.
    localStorage.removeItem(METRICS_ANON_USER_ID);
    localStorage.removeItem(METRICS_ID_MODE);

    metrics.rotateAnalyticsIdentityAfterReset();

    expect(amplitude.reset).toHaveBeenCalledTimes(1);
    const newId = localStorage.getItem(METRICS_ANON_USER_ID);
    expect(newId).toBeTruthy();
    expect(newId).not.toBe(erasedId);
    expect(amplitude.setUserId).toHaveBeenCalledWith(newId);
    // Set, so the Welcome tab's start keeps the device id saved here.
    expect(localStorage.getItem(METRICS_ID_MODE)).toBe("anonymous");
  });

  it("leaves the identity alone at wallet reset when the wallet link is granted", async () => {
    const { metrics, amplitude } = load({ walletLinked: true });
    await metrics.initAmplitude();
    amplitude.setUserId.mockClear();

    metrics.rotateAnalyticsIdentityAfterReset();

    expect(amplitude.reset).not.toHaveBeenCalled();
    expect(amplitude.setUserId).not.toHaveBeenCalled();
  });

  it("starts Amplitude opted out when Firefox hasn't granted diagnostics", async () => {
    const { metrics, amplitude } = load({ walletLinked: false });
    const consent = require("popup/helpers/dataCollectionConsent");
    consent.readDataCollectionGrants.mockResolvedValueOnce({
      status: "supported",
      technical: false,
      personal: false,
    });

    await metrics.initAmplitude();

    expect(amplitude.init).toHaveBeenCalledWith(
      expect.anything(),
      undefined,
      expect.objectContaining({ optOut: true }),
    );
  });

  it("leaves Amplitude's saved opt-out alone without Firefox consent (Chrome)", async () => {
    const { metrics, amplitude } = load({ walletLinked: true });
    const consent = require("popup/helpers/dataCollectionConsent");
    consent.readDataCollectionGrants.mockResolvedValueOnce({
      status: "unsupported",
      technical: false,
      personal: false,
    });

    await metrics.initAmplitude();

    expect(amplitude.init.mock.calls[0][2].optOut).toBeUndefined();
  });

  const PAYMENT_AND_SITE_PROPS = {
    amount: 20,
    from_amount: 20,
    to_amount: 19,
    to_amount_quoted: 19.5,
    amount_usd_status: "ok",
    amount_usd: 20,
    amount_usd_rate: 1,
    to_amount_usd: 19,
    url: "https://dapp.example/path",
    origin: "dapp.example",
    domain: "example",
    subdomain: "dapp.example",
    protocol_id: "Blend",
    protocol_name: "Blend",
    asset_issuer: "GISSUER",
    from_asset_issuer: "GISSUER",
    to_asset_issuer: "GISSUER",
    collection_address: "CCOLLECTION",
    token_id: "7",
    asset_code: "USDC",
  };

  it("strips amounts, dApp sites and wallet-linkable asset ids from events without the personal grant", async () => {
    const { metrics, amplitude } = load({
      walletLinked: false,
      personal: false,
    });
    await metrics.initAmplitude();

    metrics.emitMetric("payment.completed", PAYMENT_AND_SITE_PROPS);

    const [, sent] = amplitude.track.mock.calls.at(-1);
    expect(sent).toHaveProperty("asset_code", "USDC");
    for (const key of Object.keys(PAYMENT_AND_SITE_PROPS)) {
      if (key !== "asset_code") expect(sent).not.toHaveProperty(key);
    }
  });

  it("keeps amounts and dApp sites with the personal grant, even without the wallet link", async () => {
    const { metrics, amplitude } = load({
      walletLinked: false,
      personal: true,
    });
    await metrics.initAmplitude();

    metrics.emitMetric("payment.completed", PAYMENT_AND_SITE_PROPS);

    const [, sent] = amplitude.track.mock.calls.at(-1);
    expect(sent).toMatchObject(PAYMENT_AND_SITE_PROPS);
  });
});
