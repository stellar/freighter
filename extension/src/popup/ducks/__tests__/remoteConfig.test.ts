import { configureStore } from "@reduxjs/toolkit";

import {
  fetchFeatureFlags,
  maintenanceBannerSelector,
  maintenanceScreenSelector,
  isRemoteConfigInitializedSelector,
  balancesV2Selector,
  earnDepositSelector,
  positionsEnabledSelector,
  tokenPriceHistoryEnabledSelector,
  allPromoBannersSelector,
  rejectedPromoBannersSelector,
  reducer,
} from "../remoteConfig";
import {
  BannerTheme,
  type MaintenanceBannerContent,
  type MaintenanceScreenContent,
} from "popup/helpers/maintenance/types";

// ---------------------------------------------------------------------------
// Mocks
// ---------------------------------------------------------------------------

jest.mock("constants/env", () => ({
  BUILD_TYPE: "development",
}));

jest.mock("helpers/experimentClient", () => ({
  getExperimentClient: jest.fn(),
}));

jest.mock("popup/helpers/maintenance/parseMaintenanceContent", () => ({
  parseBannerPayload: jest.fn(),
  parseScreenPayload: jest.fn(),
}));

// Typed references to the mocked functions
const { getExperimentClient } = jest.requireMock<
  typeof import("helpers/experimentClient")
>("helpers/experimentClient");

const { parseBannerPayload, parseScreenPayload } = jest.requireMock<
  typeof import("popup/helpers/maintenance/parseMaintenanceContent")
>("popup/helpers/maintenance/parseMaintenanceContent");

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeStore() {
  return configureStore({ reducer: { remoteConfig: reducer } });
}

type TestStore = ReturnType<typeof makeStore>;

function getState(store: TestStore) {
  return store.getState().remoteConfig;
}

function makeClient(
  variants: Record<string, { value: string; payload?: unknown }> = {},
) {
  return {
    fetch: jest.fn().mockResolvedValue(undefined),
    all: jest.fn().mockReturnValue(variants),
  };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("remoteConfig duck — initial state", () => {
  it("has isInitialized: false by default", () => {
    const store = makeStore();
    expect(getState(store).isInitialized).toBe(false);
  });

  it("defaults use_balances_v2 to false", () => {
    const store = makeStore();
    expect(getState(store).use_balances_v2).toBe(false);
  });

  it("has both maintenance flags disabled with no payload by default", () => {
    const store = makeStore();
    const state = getState(store);
    expect(state.maintenance_banner).toEqual({
      enabled: false,
      payload: undefined,
    });
    expect(state.maintenance_screen).toEqual({
      enabled: false,
      payload: undefined,
    });
  });
});

describe("remoteConfig duck — fetchFeatureFlags when experiment client is null", () => {
  beforeEach(() => {
    (getExperimentClient as jest.Mock).mockReturnValue(null);
  });

  afterEach(() => jest.clearAllMocks());

  it("sets isInitialized: true and keeps flags disabled", async () => {
    const store = makeStore();
    await store.dispatch(fetchFeatureFlags());
    const state = getState(store);
    expect(state.isInitialized).toBe(true);
    expect(state.maintenance_banner.enabled).toBe(false);
    expect(state.maintenance_screen.enabled).toBe(false);
  });
});

describe("remoteConfig duck — fetchFeatureFlags with live client", () => {
  const bannerPayload = {
    theme: "warning",
    banner: { title: { en: "Services degraded" } },
  };
  const screenPayload = {
    content: {
      title: { en: "Under Maintenance" },
      body: { en: ["We'll be back soon."] },
    },
  };

  beforeEach(() => {
    (parseBannerPayload as jest.Mock).mockReturnValue(null);
    (parseScreenPayload as jest.Mock).mockReturnValue(null);
  });

  afterEach(() => jest.clearAllMocks());

  it("calls client.fetch() with user_properties and client.all()", async () => {
    const client = makeClient();
    (getExperimentClient as jest.Mock).mockReturnValue(client);

    const store = makeStore();
    await store.dispatch(fetchFeatureFlags());
    expect(client.fetch).toHaveBeenCalledTimes(1);
    expect(client.fetch).toHaveBeenCalledWith({
      user_properties: {
        "Bundle Id": "extension.development",
      },
    });
    expect(client.all).toHaveBeenCalledTimes(1);
  });

  it("marks as initialized after a successful fetch", async () => {
    (getExperimentClient as jest.Mock).mockReturnValue(makeClient());

    const store = makeStore();
    await store.dispatch(fetchFeatureFlags());
    expect(getState(store).isInitialized).toBe(true);
  });

  it("enables maintenance_banner when variant is 'on'", async () => {
    (getExperimentClient as jest.Mock).mockReturnValue(
      makeClient({
        maintenance_banner: { value: "on", payload: bannerPayload },
      }),
    );

    const store = makeStore();
    await store.dispatch(fetchFeatureFlags());
    const flag = getState(store).maintenance_banner;
    expect(flag.enabled).toBe(true);
    expect(flag.payload).toEqual(bannerPayload);
  });

  it("enables maintenance_screen when variant is 'on'", async () => {
    (getExperimentClient as jest.Mock).mockReturnValue(
      makeClient({
        maintenance_screen: { value: "on", payload: screenPayload },
      }),
    );

    const store = makeStore();
    await store.dispatch(fetchFeatureFlags());
    const flag = getState(store).maintenance_screen;
    expect(flag.enabled).toBe(true);
    expect(flag.payload).toEqual(screenPayload);
  });

  it.each(["on", "true", "enabled", "yes"])(
    "recognizes '%s' as an on-variant value",
    async (value) => {
      (getExperimentClient as jest.Mock).mockReturnValue(
        makeClient({
          maintenance_banner: { value, payload: bannerPayload },
        }),
      );

      const store = makeStore();
      await store.dispatch(fetchFeatureFlags());
      expect(getState(store).maintenance_banner.enabled).toBe(true);
    },
  );

  it("disables banner when variant value is off", async () => {
    (getExperimentClient as jest.Mock).mockReturnValue(
      makeClient({
        maintenance_banner: { value: "off", payload: bannerPayload },
      }),
    );

    const store = makeStore();
    await store.dispatch(fetchFeatureFlags());
    expect(getState(store).maintenance_banner.enabled).toBe(false);
    expect(getState(store).maintenance_banner.payload).toBeUndefined();
  });

  it("stores payload as undefined when variant is off", async () => {
    (getExperimentClient as jest.Mock).mockReturnValue(
      makeClient({
        maintenance_banner: { value: "off", payload: bannerPayload },
      }),
    );

    const store = makeStore();
    await store.dispatch(fetchFeatureFlags());
    expect(getState(store).maintenance_banner.payload).toBeUndefined();
  });

  it("enables both flags simultaneously", async () => {
    (getExperimentClient as jest.Mock).mockReturnValue(
      makeClient({
        maintenance_banner: { value: "on", payload: bannerPayload },
        maintenance_screen: { value: "on", payload: screenPayload },
      }),
    );

    const store = makeStore();
    await store.dispatch(fetchFeatureFlags());
    const state = getState(store);
    expect(state.maintenance_banner.enabled).toBe(true);
    expect(state.maintenance_screen.enabled).toBe(true);
  });
});

describe("remoteConfig duck — error handling", () => {
  afterEach(() => jest.clearAllMocks());

  it("sets isInitialized: true and keeps safe defaults on rejection", async () => {
    (getExperimentClient as jest.Mock).mockReturnValue({
      fetch: jest.fn().mockRejectedValue(new Error("Network error")),
      all: jest.fn().mockReturnValue({}),
    });

    const store = makeStore();
    await store.dispatch(fetchFeatureFlags());
    const state = getState(store);
    expect(state.isInitialized).toBe(true);
    expect(state.maintenance_banner.enabled).toBe(false);
    expect(state.maintenance_screen.enabled).toBe(false);
  });
});

describe("remoteConfig selectors", () => {
  const bannerContent: MaintenanceBannerContent = {
    theme: BannerTheme.Warning,
    bannerTitle: "Services degraded",
    url: "https://status.stellar.org",
  };
  const screenContent: MaintenanceScreenContent = {
    title: "Under Maintenance",
    body: ["We'll be back soon."],
  };

  afterEach(() => jest.clearAllMocks());

  it("maintenanceBannerSelector returns disabled when flag is off", () => {
    const store = makeStore();
    expect(maintenanceBannerSelector(store.getState())).toEqual({
      enabled: false,
      content: null,
    });
  });

  it("maintenanceScreenSelector returns disabled when flag is off", () => {
    const store = makeStore();
    expect(maintenanceScreenSelector(store.getState())).toEqual({
      enabled: false,
      content: null,
    });
  });

  it("maintenanceBannerSelector parses payload when enabled", async () => {
    (parseBannerPayload as jest.Mock).mockReturnValue(bannerContent);
    (getExperimentClient as jest.Mock).mockReturnValue(
      makeClient({
        maintenance_banner: { value: "on", payload: { raw: true } },
      }),
    );

    const store = makeStore();
    await store.dispatch(fetchFeatureFlags());

    const result = maintenanceBannerSelector(store.getState());
    expect(parseBannerPayload).toHaveBeenCalledWith({ raw: true });
    expect(result).toEqual({ enabled: true, content: bannerContent });
  });

  it("maintenanceScreenSelector parses payload when enabled", async () => {
    (parseScreenPayload as jest.Mock).mockReturnValue(screenContent);
    (getExperimentClient as jest.Mock).mockReturnValue(
      makeClient({
        maintenance_screen: { value: "on", payload: { raw: true } },
      }),
    );

    const store = makeStore();
    await store.dispatch(fetchFeatureFlags());

    const result = maintenanceScreenSelector(store.getState());
    expect(parseScreenPayload).toHaveBeenCalledWith({ raw: true });
    expect(result).toEqual({ enabled: true, content: screenContent });
  });

  it("maintenanceBannerSelector returns disabled when parser returns null", async () => {
    (parseBannerPayload as jest.Mock).mockReturnValue(null);
    (getExperimentClient as jest.Mock).mockReturnValue(
      makeClient({
        maintenance_banner: { value: "on", payload: { bad: true } },
      }),
    );

    const store = makeStore();
    await store.dispatch(fetchFeatureFlags());

    const result = maintenanceBannerSelector(store.getState());
    expect(result).toEqual({ enabled: false, content: null });
  });

  it("maintenanceBannerSelector degrades gracefully when parser throws", async () => {
    (parseBannerPayload as jest.Mock).mockImplementation(() => {
      throw new Error("unexpected payload shape");
    });
    (getExperimentClient as jest.Mock).mockReturnValue(
      makeClient({
        maintenance_banner: { value: "on", payload: { corrupt: true } },
      }),
    );

    const store = makeStore();
    await store.dispatch(fetchFeatureFlags());

    // The selector catches the throw and returns safe defaults.
    const result = maintenanceBannerSelector(store.getState());
    expect(result).toEqual({ enabled: false, content: null });
  });

  it("maintenanceScreenSelector degrades gracefully when parser throws", async () => {
    (parseScreenPayload as jest.Mock).mockImplementation(() => {
      throw new Error("bad screen payload");
    });
    (getExperimentClient as jest.Mock).mockReturnValue(
      makeClient({
        maintenance_screen: { value: "on", payload: { corrupt: true } },
      }),
    );

    const store = makeStore();
    await store.dispatch(fetchFeatureFlags());

    // The selector catches the throw and returns safe defaults.
    const result = maintenanceScreenSelector(store.getState());
    expect(result).toEqual({ enabled: false, content: null });
  });

  it("isRemoteConfigInitializedSelector returns false initially", () => {
    const store = makeStore();
    expect(isRemoteConfigInitializedSelector(store.getState())).toBe(false);
  });

  it("balancesV2Selector turns true when the variant is on", async () => {
    (getExperimentClient as jest.Mock).mockReturnValue(
      makeClient({
        use_balances_v2: { value: "on" },
      }),
    );

    const store = makeStore();
    await store.dispatch(fetchFeatureFlags());
    expect(balancesV2Selector(store.getState())).toBe(true);
  });

  it("balancesV2Selector stays false when the variant is off", async () => {
    (getExperimentClient as jest.Mock).mockReturnValue(
      makeClient({
        use_balances_v2: { value: "off" },
      }),
    );

    const store = makeStore();
    await store.dispatch(fetchFeatureFlags());
    expect(balancesV2Selector(store.getState())).toBe(false);
  });

  describe("earnDepositSelector (defaults off, fails closed)", () => {
    it("defaults to false before the flags settle", () => {
      const store = makeStore();
      expect(getState(store).earn_deposit).toBe(false);
      expect(earnDepositSelector(store.getState())).toBe(false);
    });

    it("stays off once the flags settle with the flag omitted", async () => {
      (getExperimentClient as jest.Mock).mockReturnValue(makeClient());

      const store = makeStore();
      await store.dispatch(fetchFeatureFlags());
      expect(earnDepositSelector(store.getState())).toBe(false);
    });

    it("stays off when the flag fetch rejects", async () => {
      const client = makeClient();
      client.fetch.mockRejectedValue(new Error("Amplitude unreachable"));
      (getExperimentClient as jest.Mock).mockReturnValue(client);

      const store = makeStore();
      await store.dispatch(fetchFeatureFlags());
      expect(earnDepositSelector(store.getState())).toBe(false);
    });

    it("turns on when the variant is on", async () => {
      (getExperimentClient as jest.Mock).mockReturnValue(
        makeClient({ earn_deposit: { value: "on" } }),
      );

      const store = makeStore();
      await store.dispatch(fetchFeatureFlags());
      expect(earnDepositSelector(store.getState())).toBe(true);
    });
  });

  describe("positionsEnabledSelector (defaults off, fails closed)", () => {
    it("defaults to false before the flags settle", () => {
      const store = makeStore();
      expect(getState(store).positions_enabled).toBe(false);
      expect(positionsEnabledSelector(store.getState())).toBe(false);
    });

    it("stays off once the flags settle with the flag omitted", async () => {
      (getExperimentClient as jest.Mock).mockReturnValue(makeClient());

      const store = makeStore();
      await store.dispatch(fetchFeatureFlags());
      expect(positionsEnabledSelector(store.getState())).toBe(false);
    });

    it("stays off when the flag fetch rejects", async () => {
      const client = makeClient();
      client.fetch.mockRejectedValue(new Error("Amplitude unreachable"));
      (getExperimentClient as jest.Mock).mockReturnValue(client);

      const store = makeStore();
      await store.dispatch(fetchFeatureFlags());
      expect(positionsEnabledSelector(store.getState())).toBe(false);
    });

    it("turns on when the variant is on", async () => {
      (getExperimentClient as jest.Mock).mockReturnValue(
        makeClient({ positions_enabled: { value: "on" } }),
      );

      const store = makeStore();
      await store.dispatch(fetchFeatureFlags());
      expect(positionsEnabledSelector(store.getState())).toBe(true);
    });
  });

  describe("tokenPriceHistoryEnabledSelector (kill switch, fails closed)", () => {
    it("is false before the flags settle, although the flag defaults to true", () => {
      const store = makeStore();
      expect(getState(store).use_token_price_history).toBe(true);
      expect(tokenPriceHistoryEnabledSelector(store.getState())).toBe(false);
    });

    it("is true once the flags settle with the flag omitted", async () => {
      (getExperimentClient as jest.Mock).mockReturnValue(makeClient());

      const store = makeStore();
      await store.dispatch(fetchFeatureFlags());
      expect(tokenPriceHistoryEnabledSelector(store.getState())).toBe(true);
    });

    it("is false when the variant is off", async () => {
      (getExperimentClient as jest.Mock).mockReturnValue(
        makeClient({ use_token_price_history: { value: "off" } }),
      );

      const store = makeStore();
      await store.dispatch(fetchFeatureFlags());
      expect(tokenPriceHistoryEnabledSelector(store.getState())).toBe(false);
    });

    it("is true when the flag fetch rejects — an unreachable Amplitude cannot wedge it off", async () => {
      (getExperimentClient as jest.Mock).mockReturnValue({
        fetch: jest.fn().mockRejectedValue(new Error("Network error")),
        all: jest.fn().mockReturnValue({}),
      });

      const store = makeStore();
      await store.dispatch(fetchFeatureFlags());
      expect(getState(store).isInitialized).toBe(true);
      expect(tokenPriceHistoryEnabledSelector(store.getState())).toBe(true);
    });
  });
});

describe("remoteConfig duck: promo banner flags", () => {
  // No image, so the payload passes with no approved image host.
  const payload = {
    schema_version: 1,
    card: { title: "Hello" },
    action: { type: "url", url: "https://stellar.org" },
  };

  afterEach(() => jest.clearAllMocks());

  it("stores valid banners and keeps rejected ones for the report", async () => {
    (getExperimentClient as jest.Mock).mockReturnValue(
      makeClient({
        promo_banner_hello: { value: "on", payload },
        promo_banner_off: { value: "off", payload },
        promo_banner_broken: { value: "on", payload: { schema_version: 1 } },
        maintenance_banner: { value: "off" },
      }),
    );
    const store = makeStore();
    await store.dispatch(fetchFeatureFlags());

    const banners = allPromoBannersSelector(store.getState());
    expect(banners.map((banner) => banner.id)).toEqual(["hello"]);
    expect(banners[0].networks).toEqual(["PUBLIC"]);

    const rejected = rejectedPromoBannersSelector(store.getState());
    expect(rejected.map((flag) => flag.bannerId)).toEqual(["broken"]);
  });

  it("has no banners when the fetch fails", async () => {
    (getExperimentClient as jest.Mock).mockReturnValue({
      fetch: jest.fn().mockRejectedValue(new Error("offline")),
      all: jest.fn(),
    });
    const store = makeStore();
    await store.dispatch(fetchFeatureFlags());
    expect(getState(store).isInitialized).toBe(true);
    expect(allPromoBannersSelector(store.getState())).toEqual([]);
    expect(rejectedPromoBannersSelector(store.getState())).toEqual([]);
  });
});
