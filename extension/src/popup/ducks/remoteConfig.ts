import {
  createAsyncThunk,
  createSelector,
  createSlice,
  Store,
} from "@reduxjs/toolkit";
import type { Variant } from "@amplitude/experiment-js-client";

import { getExperimentClient } from "helpers/experimentClient";
import { BUNDLE_ID_USER_PROPERTY_KEY, getBundleId } from "helpers/analytics";
import {
  parseBannerPayload,
  parseScreenPayload,
} from "popup/helpers/maintenance/parseMaintenanceContent";
import { PROMO_BANNER_IMAGE_HOSTS } from "popup/constants/promoBanner";
import {
  readBannerFlags,
  RejectedPromoBanner,
} from "popup/helpers/promoBanner/readBannerFlags";
import { PromoBanner } from "@shared/helpers/promoBanner/types";

// ---------------------------------------------------------------------------
// Feature flag configuration
// ---------------------------------------------------------------------------

/**
 * Variant values that indicate a flag is switched "on".
 * Matching the mobile implementation for interoperability.
 */
const ON_VARIANT_VALUES = ["on", "true", "enabled", "yes"];

/**
 * Boolean flags — variant value is checked against ON_VARIANT_VALUES.
 * Add flag names here as new boolean flags are introduced.
 */
const BOOLEAN_FLAGS = [
  "use_balances_v2",
  "earn_deposit",
  "positions_enabled",
  "use_token_price_history",
] as const;

/**
 * Version flags — variant value is parsed from underscore format (1_2_3 → 1.2.3).
 * Matches the mobile implementation for interoperability.
 * Empty for now; add flag names here as new version flags are introduced.
 */
const VERSION_FLAGS = [] as const;

/**
 * Complex flags — enabled via ON_VARIANT_VALUES, raw payload is forwarded.
 * Specific flags (e.g. maintenance_banner) get parsed in their selectors.
 */
const COMPLEX_FLAGS = ["maintenance_banner", "maintenance_screen"] as const;

// ---------------------------------------------------------------------------
// Derived types (mirrors freighter-mobile/src/ducks/remoteConfig.ts)
// ---------------------------------------------------------------------------

type BooleanFeatureFlags = {
  [K in (typeof BOOLEAN_FLAGS)[number]]: boolean;
};

type VersionFeatureFlags = {
  [K in (typeof VERSION_FLAGS)[number]]: string;
};

/**
 * Parses a version string from underscore format to dot format.
 * e.g. "1_2_3" → "1.2.3"
 */
function parseVersionValue(value: string): string {
  return value.replace(/_/g, ".");
}

type ComplexFeatureFlags = {
  [K in (typeof COMPLEX_FLAGS)[number]]: {
    enabled: boolean;
    payload: unknown | undefined;
  };
};

type FeatureFlags = BooleanFeatureFlags &
  VersionFeatureFlags &
  ComplexFeatureFlags;

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

interface RemoteConfigState extends FeatureFlags {
  isInitialized: boolean;
  // Valid `promo_banner_<id>` flags, for every network.
  promoBanners: PromoBanner[];
  // Banner flags that are on and failed validation or the naming rule.
  rejectedPromoBanners: RejectedPromoBanner[];
}

const initialState: RemoteConfigState = {
  isInitialized: false,
  // Defaults to v1 while the balances-v2 work is still in progress; Amplitude
  // can flip it on to opt into the v2 account-balances endpoint without a
  // release.
  use_balances_v2: false,
  // Earn's entry point on Home. OFF in every build until Amplitude turns it on,
  // dev included, while the Blend backend is not deployed to production.
  earn_deposit: false,
  // Home's Positions tab, and the requests behind it. OFF in every build until
  // Amplitude turns it on, like `earn_deposit`.
  positions_enabled: false,
  // Token price-history chart on AssetDetail. Ships ON — a kill switch, not
  // launch choreography (§11 of the token-price-graphs design).
  use_token_price_history: true,
  maintenance_banner: { enabled: false, payload: undefined },
  maintenance_screen: { enabled: false, payload: undefined },
  promoBanners: [],
  rejectedPromoBanners: [],
};

// ---------------------------------------------------------------------------
// Thunk
// ---------------------------------------------------------------------------

/**
 * Fetches all Amplitude Experiment flags and categorises them into boolean,
 * string, and complex buckets — mirroring the mobile implementation.
 *
 * Called once per popup open from `useRemoteConfig`. When the Experiment
 * client is unavailable (e.g. no deployment key in dev), returns the initial
 * state so all flags default to disabled.
 */
export const fetchFeatureFlags = createAsyncThunk(
  "remoteConfig/fetchFeatureFlags",
  async (): Promise<RemoteConfigState> => {
    const client = getExperimentClient();

    if (!client) {
      return { ...initialState, isInitialized: true };
    }

    // Pass user_properties explicitly so flags are fetched correctly even when
    // the user has opted out of analytics (mirrors mobile implementation).
    await client.fetch({
      user_properties: {
        [BUNDLE_ID_USER_PROPERTY_KEY]: getBundleId(),
      },
    });

    const variants = client.all();
    const updates: Partial<FeatureFlags> = {};

    Object.entries(variants).forEach(([key, variant]: [string, Variant]) => {
      if (variant?.value === undefined) return;

      // Boolean flags — value checked against ON_VARIANT_VALUES
      if ((BOOLEAN_FLAGS as readonly string[]).includes(key)) {
        (updates as Record<string, unknown>)[key] = ON_VARIANT_VALUES.includes(
          variant.value,
        );
      }
      // Version flags — value parsed from underscore to dot format (1_2_3 → 1.2.3)
      else if ((VERSION_FLAGS as readonly string[]).includes(key)) {
        (updates as Record<string, unknown>)[key] = parseVersionValue(
          variant.value,
        );
      }
      // Complex flags — enabled + raw payload
      else if ((COMPLEX_FLAGS as readonly string[]).includes(key)) {
        const enabled = ON_VARIANT_VALUES.includes(variant.value);
        (updates as Record<string, unknown>)[key] = {
          enabled,
          payload: enabled ? variant.payload : undefined,
        };
      }
    });

    // Banner flags are named per campaign, so they are found by prefix
    // and not from a list.
    const bannerFlags = readBannerFlags(
      variants,
      (value) => ON_VARIANT_VALUES.includes(value),
      PROMO_BANNER_IMAGE_HOSTS,
    );

    return {
      ...initialState,
      ...updates,
      promoBanners: bannerFlags.banners,
      rejectedPromoBanners: bannerFlags.rejected,
      isInitialized: true,
    };
  },
);

// ---------------------------------------------------------------------------
// Slice
// ---------------------------------------------------------------------------

const remoteConfigSlice = createSlice({
  name: "remoteConfig",
  initialState,
  reducers: {},
  extraReducers: (builder) => {
    builder
      .addCase(fetchFeatureFlags.fulfilled, (_state, action) => {
        return action.payload;
      })
      .addCase(fetchFeatureFlags.rejected, (state) => {
        // Mark as initialized with safe defaults so we don't retry and block
        // the user if the network or SDK call fails.
        state.isInitialized = true;
      });
  },
});

export const { reducer } = remoteConfigSlice;

// ---------------------------------------------------------------------------
// Selectors
// ---------------------------------------------------------------------------

const remoteConfigSelector = (state: { remoteConfig: RemoteConfigState }) =>
  state.remoteConfig;

/**
 * A default-ON flag read fail-closed: off until `fetchFeatureFlags` settles.
 * The app renders before that, so a bare read would run the feature during
 * the first few hundred ms of exactly the incident the switch is for.
 * `isInitialized` is set on failure too, so Amplitude being down can't wedge
 * the feature off.
 */
const killSwitchSelector = (flag: (typeof BOOLEAN_FLAGS)[number]) =>
  createSelector(remoteConfigSelector, (rc) => rc.isInitialized && rc[flag]);

/**
 * Returns the maintenance banner flag state (enabled + resolved content).
 * Payload parsing happens here so the Redux store stays generic.
 */
export const maintenanceBannerSelector = createSelector(
  remoteConfigSelector,
  (rc) => {
    const flag = rc.maintenance_banner;
    if (!flag.enabled) {
      return { enabled: false as const, content: null };
    }
    try {
      const content = parseBannerPayload(flag.payload);
      return { enabled: !!content, content };
    } catch {
      return { enabled: false as const, content: null };
    }
  },
);

/**
 * Returns the maintenance screen flag state (enabled + resolved content).
 * Payload parsing happens here so the Redux store stays generic.
 */
export const maintenanceScreenSelector = createSelector(
  remoteConfigSelector,
  (rc) => {
    const flag = rc.maintenance_screen;
    if (!flag.enabled) {
      return { enabled: false as const, content: null };
    }
    try {
      const content = parseScreenPayload(flag.payload);
      return { enabled: !!content, content };
    } catch {
      return { enabled: false as const, content: null };
    }
  },
);

/**
 * Returns whether the v2 account-balances endpoint should be used. Defaults
 * to false while the balances-v2 work is in progress; Amplitude can flip the
 * flag on to opt into the v2 endpoint.
 */
export const balancesV2Selector = createSelector(
  remoteConfigSelector,
  (rc) => rc.use_balances_v2,
);

/** Kill switch for the AssetDetail chart/stats/about section. Defaults to true. */
export const tokenPriceHistoryEnabledSelector = killSwitchSelector(
  "use_token_price_history",
);

/**
 * Whether the Earn deposit flow is exposed: off in every build (dev included)
 * until Amplitude turns it on. Read fail-closed, so the Home tile stays
 * hidden until the flags settle rather than flashing in before Amplitude has
 * answered.
 */
export const earnDepositSelector = killSwitchSelector("earn_deposit");

const NO_PROMO_BANNERS: PromoBanner[] = [];
const NO_REJECTED_PROMO_BANNERS: RejectedPromoBanner[] = [];

/**
 * Whether Home shows the Positions tab and fetches what backs it: off in every
 * build (dev included) until Amplitude turns it on, like `earn_deposit`. Read
 * fail-closed too, so the tab never flashes in before the flags settle.
 */
export const positionsEnabledSelector = killSwitchSelector("positions_enabled");

/**
 * Every valid remote banner, whatever its networks. Read banners through
 * `promoBannersSelector` in `popup/helpers/promoBanner/selectors`, which
 * keeps the ones for the active network and sorts them.
 */
export const allPromoBannersSelector = createSelector(
  remoteConfigSelector,
  // Falls back for a store that was preloaded without the banner fields.
  (rc) => rc.promoBanners ?? NO_PROMO_BANNERS,
);

/** Banner flags that are switched on and were rejected. */
export const rejectedPromoBannersSelector = createSelector(
  remoteConfigSelector,
  (rc) => rc.rejectedPromoBanners ?? NO_REJECTED_PROMO_BANNERS,
);

/**
 * Returns true once the Experiment flags have been fetched (or failed).
 */
export const isRemoteConfigInitializedSelector = createSelector(
  remoteConfigSelector,
  (rc) => rc.isInitialized,
);

/**
 * Resolves once the Experiment flags have been fetched (or failed). Await it
 * before reading a flag that picks a backend, since every popup, tab, and
 * sidebar starts with the flags unloaded.
 */
export const waitForRemoteConfig = (
  store: Store<{ remoteConfig: RemoteConfigState }>,
): Promise<void> =>
  new Promise((resolve) => {
    if (isRemoteConfigInitializedSelector(store.getState())) {
      resolve();
      return;
    }
    const unsubscribe = store.subscribe(() => {
      if (isRemoteConfigInitializedSelector(store.getState())) {
        unsubscribe();
        resolve();
      }
    });
  });
