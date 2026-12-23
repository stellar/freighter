import type { Mock } from "vitest";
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

vi.mock("constants/env", () => ({
  BUILD_TYPE: "development",
}));

vi.mock("helpers/metrics", () => ({
  initAmplitude: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("helpers/experimentClient", () => ({
  getExperimentClient: vi.fn(),
}));

vi.mock("popup/helpers/maintenance/parseMaintenanceContent", () => ({
  parseBannerPayload: vi.fn(),
  parseScreenPayload: vi.fn(),
}));

// Typed references to the mocked functions
const { getExperimentClient } = await import("helpers/experimentClient");

const { parseBannerPayload, parseScreenPayload } =
  await import("popup/helpers/maintenance/parseMaintenanceContent");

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
    fetch: vi.fn().mockResolvedValue(undefined),
    all: vi.fn().mockReturnValue(variants),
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
    (getExperimentClient as Mock).mockReturnValue(null);
  });

  afterEach(() => vi.clearAllMocks());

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
    (parseBannerPayload as Mock).mockReturnValue(null);
    (parseScreenPayload as Mock).mockReturnValue(null);
  });

  afterEach(() => vi.clearAllMocks());

  it("calls client.fetch() with user_properties and client.all()", async () => {
    const client = makeClient();
    (getExperimentClient as Mock).mockReturnValue(client);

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
    (getExperimentClient as Mock).mockReturnValue(makeClient());

    const store = makeStore();
    await store.dispatch(fetchFeatureFlags());
    expect(getState(store).isInitialized).toBe(true);
  });

  it("enables maintenance_banner when variant is 'on'", async () => {
    (getExperimentClient as Mock).mockReturnValue(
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
    (getExperimentClient as Mock).mockReturnValue(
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
      (getExperimentClient as Mock).mockReturnValue(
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
    (getExperimentClient as Mock).mockReturnValue(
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
    (getExperimentClient as Mock).mockReturnValue(
      makeClient({
        maintenance_banner: { value: "off", payload: bannerPayload },
      }),
    );

    const store = makeStore();
    await store.dispatch(fetchFeatureFlags());
    expect(getState(store).maintenance_banner.payload).toBeUndefined();
  });

  it("enables both flags simultaneously", async () => {
    (getExperimentClient as Mock).mockReturnValue(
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
  afterEach(() => vi.clearAllMocks());

  it("sets isInitialized: true and keeps safe defaults on rejection", async () => {
    (getExperimentClient as Mock).mockReturnValue({
      fetch: vi.fn().mockRejectedValue(new Error("Network error")),
      all: vi.fn().mockReturnValue({}),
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

  afterEach(() => vi.clearAllMocks());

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
    (parseBannerPayload as Mock).mockReturnValue(bannerContent);
    (getExperimentClient as Mock).mockReturnValue(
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
    (parseScreenPayload as Mock).mockReturnValue(screenContent);
    (getExperimentClient as Mock).mockReturnValue(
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
    (parseBannerPayload as Mock).mockReturnValue(null);
    (getExperimentClient as Mock).mockReturnValue(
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
    (parseBannerPayload as Mock).mockImplementation(() => {
      throw new Error("unexpected payload shape");
    });
    (getExperimentClient as Mock).mockReturnValue(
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
    (parseScreenPayload as Mock).mockImplementation(() => {
      throw new Error("bad screen payload");
    });
    (getExperimentClient as Mock).mockReturnValue(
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
    (getExperimentClient as Mock).mockReturnValue(
      makeClient({
        use_balances_v2: { value: "on" },
      }),
    );

    const store = makeStore();
    await store.dispatch(fetchFeatureFlags());
    expect(balancesV2Selector(store.getState())).toBe(true);
  });

  it("balancesV2Selector stays false when the variant is off", async () => {
    (getExperimentClient as Mock).mockReturnValue(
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
      (getExperimentClient as Mock).mockReturnValue(makeClient());

      const store = makeStore();
      await store.dispatch(fetchFeatureFlags());
      expect(earnDepositSelector(store.getState())).toBe(false);
    });

    it("stays off when the flag fetch rejects", async () => {
      const client = makeClient();
      client.fetch.mockRejectedValue(new Error("Amplitude unreachable"));
      (getExperimentClient as Mock).mockReturnValue(client);

      const store = makeStore();
      await store.dispatch(fetchFeatureFlags());
      expect(earnDepositSelector(store.getState())).toBe(false);
    });

    it("turns on when the variant is on", async () => {
      (getExperimentClient as Mock).mockReturnValue(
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
      (getExperimentClient as Mock).mockReturnValue(makeClient());

      const store = makeStore();
      await store.dispatch(fetchFeatureFlags());
      expect(positionsEnabledSelector(store.getState())).toBe(false);
    });

    it("stays off when the flag fetch rejects", async () => {
      const client = makeClient();
      client.fetch.mockRejectedValue(new Error("Amplitude unreachable"));
      (getExperimentClient as Mock).mockReturnValue(client);

      const store = makeStore();
      await store.dispatch(fetchFeatureFlags());
      expect(positionsEnabledSelector(store.getState())).toBe(false);
    });

    it("turns on when the variant is on", async () => {
      (getExperimentClient as Mock).mockReturnValue(
        makeClient({ positions_enabled: { value: "on" } }),
      );

      const store = makeStore();
      await store.dispatch(fetchFeatureFlags());
      expect(positionsEnabledSelector(store.getState())).toBe(true);
    });
  });

  describe("earnWithdrawSelector (defaults off, fails closed)", () => {
    it("defaults to false before the flags settle", () => {
      const store = makeStore();
      expect(getState(store).earn_withdraw).toBe(false);
      expect(earnWithdrawSelector(store.getState())).toBe(false);
    });

    it("stays off once the flags settle with the flag omitted", async () => {
      (getExperimentClient as Mock).mockReturnValue(makeClient());

      const store = makeStore();
      await store.dispatch(fetchFeatureFlags());
      expect(earnWithdrawSelector(store.getState())).toBe(false);
    });

    it("stays off when the flag fetch rejects", async () => {
      const client = makeClient();
      client.fetch.mockRejectedValue(new Error("Amplitude unreachable"));
      (getExperimentClient as Mock).mockReturnValue(client);

      const store = makeStore();
      await store.dispatch(fetchFeatureFlags());
      expect(earnWithdrawSelector(store.getState())).toBe(false);
    });

    it("turns on when the variant is on", async () => {
      (getExperimentClient as Mock).mockReturnValue(
        makeClient({ earn_withdraw: { value: "on" } }),
      );

      const store = makeStore();
      await store.dispatch(fetchFeatureFlags());
      expect(earnWithdrawSelector(store.getState())).toBe(true);
    });
  });

  describe("tokenPriceHistoryEnabledSelector (kill switch, fails closed)", () => {
    it("is false before the flags settle, although the flag defaults to true", () => {
      const store = makeStore();
      expect(getState(store).use_token_price_history).toBe(true);
      expect(tokenPriceHistoryEnabledSelector(store.getState())).toBe(false);
    });

    it("is true once the flags settle with the flag omitted", async () => {
      (getExperimentClient as Mock).mockReturnValue(makeClient());

      const store = makeStore();
      await store.dispatch(fetchFeatureFlags());
      expect(tokenPriceHistoryEnabledSelector(store.getState())).toBe(true);
    });

    it("is false when the variant is off", async () => {
      (getExperimentClient as Mock).mockReturnValue(
        makeClient({ use_token_price_history: { value: "off" } }),
      );

      const store = makeStore();
      await store.dispatch(fetchFeatureFlags());
      expect(tokenPriceHistoryEnabledSelector(store.getState())).toBe(false);
    });

    it("is true when the flag fetch rejects — an unreachable Amplitude cannot wedge it off", async () => {
      (getExperimentClient as Mock).mockReturnValue({
        fetch: vi.fn().mockRejectedValue(new Error("Network error")),
        all: vi.fn().mockReturnValue({}),
      });

      const store = makeStore();
      await store.dispatch(fetchFeatureFlags());
      expect(getState(store).isInitialized).toBe(true);
      expect(tokenPriceHistoryEnabledSelector(store.getState())).toBe(true);
    });
  });
});

describe("remoteConfig duck — fetchFeatureFlags before analytics has started", () => {
  afterEach(() => vi.clearAllMocks());

  it("waits for the Experiment client instead of settling on defaults", async () => {
    const client = makeClient();
    (getExperimentClient as Mock).mockReturnValue(null);
    const { initAmplitude } = await import("helpers/metrics");
    vi.mocked(initAmplitude).mockImplementationOnce(async () => {
      (getExperimentClient as Mock).mockReturnValue(client);
    });

    const store = makeStore();
    await store.dispatch(fetchFeatureFlags());

    expect(client.fetch).toHaveBeenCalledTimes(1);
  });
});

describe("remoteConfig duck — fetchFeatureFlags when analytics start stalls", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  it("settles on defaults instead of waiting forever", async () => {
    vi.useFakeTimers();
    (getExperimentClient as Mock).mockReturnValue(null);
    const { initAmplitude } = await import("helpers/metrics");
    vi.mocked(initAmplitude).mockReturnValueOnce(new Promise(() => {}));

    const store = makeStore();
    const fetching = store.dispatch(fetchFeatureFlags());
    await vi.advanceTimersByTimeAsync(5000);
    await fetching;

    expect(getState(store).isInitialized).toBe(true);
  });
});

describe("remoteConfig duck — identity on the flag fetch under Firefox consent", () => {
  afterEach(() => vi.clearAllMocks());

  const fetchWith = async (dataCollectionGrants: {
    status: "unknown" | "unsupported" | "supported";
    technical: boolean;
    personal: boolean;
  }) => {
    const client = makeClient();
    (getExperimentClient as Mock).mockReturnValue(client);
    const store = configureStore({
      reducer: {
        remoteConfig: reducer,
        settings: () => ({ dataCollectionGrants }),
      },
    });
    await store.dispatch(fetchFeatureFlags());
    return client.fetch.mock.calls[0][0];
  };
  const IDENTIFIERS = ["user_id", "device_id", "first_seen"];
  const stripped = (user: Record<string, unknown>) =>
    IDENTIFIERS.every((key) => key in user && user[key] === undefined);

  it("strips the ids when Firefox hasn't granted diagnostics", async () => {
    const user = await fetchWith({
      status: "supported",
      technical: false,
      personal: false,
    });
    expect(stripped(user)).toBe(true);
    expect(user.user_properties).toBeDefined();
  });

  it("keeps the ids when Firefox has granted diagnostics", async () => {
    const user = await fetchWith({
      status: "supported",
      technical: true,
      personal: false,
    });
    expect(IDENTIFIERS.some((key) => key in user)).toBe(false);
  });

  it("keeps the ids without Firefox consent (Chrome)", async () => {
    const user = await fetchWith({
      status: "unsupported",
      technical: false,
      personal: false,
    });
    expect(IDENTIFIERS.some((key) => key in user)).toBe(false);
  });
});

describe("remoteConfig duck — what the real Experiment SDK sends without Firefox consent", () => {
  afterEach(() => vi.clearAllMocks());

  const sentUser = async (dataCollectionGrants: {
    status: "unknown" | "unsupported" | "supported";
    technical: boolean;
    personal: boolean;
  }) => {
    const { Experiment } = await vi.importActual<
      typeof import("@amplitude/experiment-js-client")
    >("@amplitude/experiment-js-client");
    const client = Experiment.initialize(
      `consent-test-${dataCollectionGrants.status}-${dataCollectionGrants.technical}`,
    );
    const getVariants = vi.fn().mockResolvedValue({});
    (
      client as unknown as { evaluationApi: { getVariants: Mock } }
    ).evaluationApi.getVariants = getVariants;
    (getExperimentClient as Mock).mockReturnValue(client);
    const store = configureStore({
      reducer: {
        remoteConfig: reducer,
        settings: () => ({ dataCollectionGrants }),
      },
    });
    await store.dispatch(fetchFeatureFlags());
    return getVariants.mock.calls[0][0] as Record<string, unknown>;
  };

  it("sends no device or browser data when Firefox hasn't granted diagnostics", async () => {
    const user = await sentUser({
      status: "supported",
      technical: false,
      personal: false,
    });
    const defined = Object.keys(user).filter((key) => user[key] !== undefined);
    expect(defined.sort()).toEqual(["library", "user_properties"]);
  });

  it("sends device data but no page URLs once diagnostics are granted", async () => {
    const user = await sentUser({
      status: "supported",
      technical: true,
      personal: true,
    });
    expect(user.user_agent).toBeDefined();
    expect(user.landing_url).toBeUndefined();
    expect(user.referring_url).toBeUndefined();
    expect(user.url_param).toBeUndefined();
  });

  it("leaves page URLs alone elsewhere (Chrome)", async () => {
    const user = await sentUser({
      status: "unsupported",
      technical: false,
      personal: false,
    });
    expect(user.landing_url).toBeDefined();
  });
});
