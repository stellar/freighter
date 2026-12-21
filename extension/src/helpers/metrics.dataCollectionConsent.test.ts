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

const SEED_ID = "a1b2c3seedderivedpubkeyhex";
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

  it("doesn't store the seed id if the wallet link is revoked while it is derived", async () => {
    const { metrics, internal } = load({ walletLinked: true });
    const settings = require("popup/ducks/settings");
    internal.getAnalyticsUserId.mockImplementationOnce(async () => {
      settings.settingsWalletLinkedIdSelector.mockReturnValue(false);
      return { analyticsUserId: SEED_ID };
    });

    await metrics.reconcileAnalyticsUserId();

    expect(localStorage.getItem(METRICS_USER_ID)).toBeNull();
  });

  it("applies a wallet-link revoke that lands while init is still running", async () => {
    localStorage.setItem(METRICS_USER_ID, SEED_ID);
    const { metrics, amplitude } = load({ walletLinked: true });
    const settings = require("popup/ducks/settings");
    const browser = require("webextension-polyfill");
    browser.tabs.getCurrent.mockImplementationOnce(async () => {
      settings.settingsWalletLinkedIdSelector.mockReturnValue(false);
      return undefined;
    });

    await metrics.initAmplitude();

    expect(amplitude.reset).toHaveBeenCalledTimes(1);
    expect(amplitude.setUserId).toHaveBeenLastCalledWith(
      localStorage.getItem(METRICS_ANON_USER_ID),
    );
  });

  it("drops this page's device id even after another page already went anonymous", async () => {
    const { metrics, amplitude } = load({ walletLinked: true });
    const settings = require("popup/ducks/settings");
    const { store } = require("popup/App");
    await metrics.initAmplitude();
    const onStoreChange = store.subscribe.mock.calls.at(-1)[0];

    localStorage.setItem(METRICS_ID_MODE, "anonymous");
    settings.settingsWalletLinkedIdSelector.mockReturnValue(false);
    onStoreChange();

    expect(amplitude.reset).toHaveBeenCalledTimes(1);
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
    asset_code: "USDC",
  };

  it("strips amounts and dApp sites from events without the personal grant", async () => {
    const { metrics, amplitude } = load({ walletLinked: false, personal: false });
    await metrics.initAmplitude();

    metrics.emitMetric("payment.completed", PAYMENT_AND_SITE_PROPS);

    const [, sent] = amplitude.track.mock.calls.at(-1);
    expect(sent).toHaveProperty("asset_code", "USDC");
    for (const key of Object.keys(PAYMENT_AND_SITE_PROPS)) {
      if (key !== "asset_code") expect(sent).not.toHaveProperty(key);
    }
  });

  it("keeps amounts and dApp sites with the personal grant, even without the wallet link", async () => {
    const { metrics, amplitude } = load({ walletLinked: false, personal: true });
    await metrics.initAmplitude();

    metrics.emitMetric("payment.completed", PAYMENT_AND_SITE_PROPS);

    const [, sent] = amplitude.track.mock.calls.at(-1);
    expect(sent).toMatchObject(PAYMENT_AND_SITE_PROPS);
  });
});
