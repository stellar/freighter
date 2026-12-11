import { configureStore } from "@reduxjs/toolkit";

import {
  fetchFeatureFlags,
  maintenanceBannerSelector,
  maintenanceScreenSelector,
  isRemoteConfigInitializedSelector,
  balancesV2Selector,
  earnDepositSelector,
  earnWithdrawSelector,
  positionsEnabledSelector,
  tokenPriceHistoryEnabledSelector,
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

  // DEV_EXTENSION is read when the duck loads, so load a copy built as
  // production, with its own instance of the mocked experiment client.
  const loadProductionDuck = () => {
    let duck!: typeof import("../remoteConfig");
    let experiment!: typeof import("helpers/experimentClient");
    jest.isolateModules(() => {
      jest.doMock("@shared/constants/services", () => ({
        ...jest.requireActual("@shared/constants/services"),
        DEV_EXTENSION: false,
      }));
      duck = require("../remoteConfig");
      experiment = require("helpers/experimentClient");
    });
    const store = configureStore({
      reducer: { remoteConfig: duck.reducer },
    });
    return { duck, experiment, store };
  };

  describe("earnDepositSelector in a dev build (defaults on, fails closed)", () => {
    it("is false before the flags settle, although the flag defaults to true", () => {
      const store = makeStore();
      expect(getState(store).earn_deposit).toBe(true);
      expect(earnDepositSelector(store.getState())).toBe(false);
    });

    it("is true once the flags settle with the flag omitted", async () => {
      (getExperimentClient as jest.Mock).mockReturnValue(makeClient());

      const store = makeStore();
      await store.dispatch(fetchFeatureFlags());
      expect(earnDepositSelector(store.getState())).toBe(true);
    });

    it("is false when the variant is off", async () => {
      (getExperimentClient as jest.Mock).mockReturnValue(
        makeClient({ earn_deposit: { value: "off" } }),
      );

      const store = makeStore();
      await store.dispatch(fetchFeatureFlags());
      expect(earnDepositSelector(store.getState())).toBe(false);
    });
  });

  describe("earnDepositSelector in a production build (defaults off)", () => {
    it("stays off once the flags settle with the flag omitted", async () => {
      const { duck, experiment, store } = loadProductionDuck();
      (experiment.getExperimentClient as jest.Mock).mockReturnValue(
        makeClient(),
      );

      expect(store.getState().remoteConfig.earn_deposit).toBe(false);
      await store.dispatch(duck.fetchFeatureFlags());
      expect(duck.earnDepositSelector(store.getState())).toBe(false);
    });

    it("stays off when the flag fetch rejects", async () => {
      const { duck, experiment, store } = loadProductionDuck();
      const client = makeClient();
      client.fetch.mockRejectedValue(new Error("Amplitude unreachable"));
      (experiment.getExperimentClient as jest.Mock).mockReturnValue(client);

      await store.dispatch(duck.fetchFeatureFlags());
      expect(duck.earnDepositSelector(store.getState())).toBe(false);
    });

    it("turns on when the variant is on", async () => {
      const { duck, experiment, store } = loadProductionDuck();
      (experiment.getExperimentClient as jest.Mock).mockReturnValue(
        makeClient({ earn_deposit: { value: "on" } }),
      );

      await store.dispatch(duck.fetchFeatureFlags());
      expect(duck.earnDepositSelector(store.getState())).toBe(true);
    });
  });

  // Gates the Positions tab and its requests until the backend serves
  // positions in production: the same shape as `earn_deposit`.
  describe("positionsEnabledSelector", () => {
    it("is false before the flags settle in a dev build", () => {
      const store = makeStore();
      expect(getState(store).positions_enabled).toBe(true);
      expect(positionsEnabledSelector(store.getState())).toBe(false);
    });

    it("is false when the variant is off", async () => {
      (getExperimentClient as jest.Mock).mockReturnValue(
        makeClient({ positions_enabled: { value: "off" } }),
      );

      const store = makeStore();
      await store.dispatch(fetchFeatureFlags());
      expect(positionsEnabledSelector(store.getState())).toBe(false);
    });

    it("stays off in a production build until the variant turns it on", async () => {
      let duck!: typeof import("../remoteConfig");
      let experiment!: typeof import("helpers/experimentClient");
      jest.isolateModules(() => {
        jest.doMock("@shared/constants/services", () => ({
          ...jest.requireActual("@shared/constants/services"),
          DEV_EXTENSION: false,
        }));
        duck = require("../remoteConfig");
        experiment = require("helpers/experimentClient");
      });
      const offStore = configureStore({
        reducer: { remoteConfig: duck.reducer },
      });
      (experiment.getExperimentClient as jest.Mock).mockReturnValue(
        makeClient(),
      );
      await offStore.dispatch(duck.fetchFeatureFlags());
      expect(duck.positionsEnabledSelector(offStore.getState())).toBe(false);

      const onStore = configureStore({
        reducer: { remoteConfig: duck.reducer },
      });
      (experiment.getExperimentClient as jest.Mock).mockReturnValue(
        makeClient({ positions_enabled: { value: "on" } }),
      );
      await onStore.dispatch(duck.fetchFeatureFlags());
      expect(duck.positionsEnabledSelector(onStore.getState())).toBe(true);
    });
  });

  // Gates Withdraw on Positions: the same shape as `earn_deposit`.
  describe("earnWithdrawSelector in a dev build (defaults on, fails closed)", () => {
    it("is false before the flags settle, although the flag defaults to true", () => {
      const store = makeStore();
      expect(getState(store).earn_withdraw).toBe(true);
      expect(earnWithdrawSelector(store.getState())).toBe(false);
    });

    it("is true once the flags settle with the flag omitted", async () => {
      (getExperimentClient as jest.Mock).mockReturnValue(makeClient());

      const store = makeStore();
      await store.dispatch(fetchFeatureFlags());
      expect(earnWithdrawSelector(store.getState())).toBe(true);
    });

    it("is false when the variant is off", async () => {
      (getExperimentClient as jest.Mock).mockReturnValue(
        makeClient({ earn_withdraw: { value: "off" } }),
      );

      const store = makeStore();
      await store.dispatch(fetchFeatureFlags());
      expect(earnWithdrawSelector(store.getState())).toBe(false);
    });
  });

  describe("earnWithdrawSelector in a production build (defaults off)", () => {
    it("stays off once the flags settle with the flag omitted", async () => {
      const { duck, experiment, store } = loadProductionDuck();
      (experiment.getExperimentClient as jest.Mock).mockReturnValue(
        makeClient(),
      );

      expect(store.getState().remoteConfig.earn_withdraw).toBe(false);
      await store.dispatch(duck.fetchFeatureFlags());
      expect(duck.earnWithdrawSelector(store.getState())).toBe(false);
    });

    it("turns on only when the variant is on", async () => {
      const { duck, experiment, store } = loadProductionDuck();
      (experiment.getExperimentClient as jest.Mock).mockReturnValue(
        makeClient({ earn_withdraw: { value: "on" } }),
      );

      expect(duck.earnWithdrawSelector(store.getState())).toBe(false);
      await store.dispatch(duck.fetchFeatureFlags());
      expect(duck.earnWithdrawSelector(store.getState())).toBe(true);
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
