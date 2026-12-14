import { createSelector, createSlice } from "@reduxjs/toolkit";
import { AccountBalancesInterface } from "@shared/api/types/backend-api";
import {
  AccountPositions,
  BlendCatalogPool,
  BlendEarnAssetOption,
} from "@shared/api/types/blend";
import { NetworkDetails } from "@shared/constants/stellar";
import { AssetListResponse } from "@shared/constants/soroban/asset-list";
import { HistoryResponse } from "helpers/hooks/useGetHistory";
import { TokenDetailsResponse } from "helpers/hooks/useTokenDetails";
import {
  ApiTokenPriceHistory,
  ApiTokenPrices,
  ApiTokenStats,
  Collection,
} from "@shared/api/types";
import { TrendingAsset } from "popup/helpers/trendingAssets";

type AssetCode = string;
type PublicKey = string;
type IconUrl = string | null;
type HomeDomain = string | null;

interface SaveBalancesPayload {
  publicKey: PublicKey;
  balances: AccountBalancesInterface;
  networkDetails: NetworkDetails;
}

interface SaveHistoryPayload {
  publicKey: PublicKey;
  history: HistoryResponse;
  networkDetails: NetworkDetails;
}

interface ClearBalancesPayload {
  publicKey: PublicKey;
  networkDetails: NetworkDetails;
}

interface SaveIconsPayload {
  icons: Record<AssetCode, IconUrl>;
}

type SaveDomainPayload = {
  homeDomains: Record<PublicKey, HomeDomain>;
  networkDetails: NetworkDetails;
};

type SaveTokenLists = AssetListResponse[];

type SaveTokenDetailsPayload = { contractId: string } & TokenDetailsResponse;

type SaveTokenPricesPayload = {
  publicKey: string;
  networkDetails: NetworkDetails;
  tokenPrices: ApiTokenPrices;
  /**
   * When the prices were fetched. Defaults to now; pass the existing stamp
   * when adding to a cached map so its older prices don't read as fresh.
   */
  updatedAt?: number;
};

type SaveCollectionsPayload = {
  publicKey: PublicKey;
  networkDetails: NetworkDetails;
  collections: Collection[];
};

type SavePositionsPayload = {
  publicKey: PublicKey;
  networkDetails: NetworkDetails;
  positions: AccountPositions;
};

type SavePopularTokensPayload = {
  networkDetails: NetworkDetails;
  tokens: TrendingAsset[];
};

type SaveEarnPoolsPayload = {
  networkDetails: NetworkDetails;
  pools: BlendCatalogPool[];
};

type SaveEarnOptionsPayload = {
  networkDetails: NetworkDetails;
  options: BlendEarnAssetOption[];
};

// ~30-min staleness window for the Popular list Redux cache.
export const POPULAR_TOKENS_STALE_MS = 30 * 60 * 1000;

// Flat 5-minute validity for every range; the store dies with the popup.
export const PRICE_HISTORY_STALE_MS = 5 * 60 * 1000;

// Same 5-minute window as the price-history cache: the Token Stats card
// mounts on every AssetDetail open, and its fields (supply, holders) move on
// the order of hours. In-memory popup-session lifetime only.
export const TOKEN_STATS_STALE_MS = 5 * 60 * 1000;

type SaveTokenStatsPayload = {
  networkDetails: NetworkDetails;
  token: string;
  stats: ApiTokenStats;
};

type SaveTokenPriceHistoryPayload = {
  networkDetails: NetworkDetails;
  token: string;
  range: string;
  history: ApiTokenPriceHistory;
};

interface InitialState {
  balanceData: {
    [network: string]: Record<
      PublicKey,
      AccountBalancesInterface & { updatedAt: number }
    >;
  };
  icons: Record<AssetCode, IconUrl>;
  homeDomains: { [network: string]: Record<PublicKey, HomeDomain> };
  tokenLists: AssetListResponse[];
  tokenDetails: {
    [contractId: string]: TokenDetailsResponse;
  };
  historyData: {
    [network: string]: Record<PublicKey, HistoryResponse>;
  };
  // Keyed by networkPassphrase, not network: custom networks all share the
  // "STANDALONE" network value, but prices are determined by the passphrase
  // (which is what getTokenPrices uses to choose PUBLIC vs TESTNET).
  tokenPrices: {
    [networkPassphrase: string]: Record<
      PublicKey,
      ApiTokenPrices & { updatedAt: number }
    >;
  };
  collections: { [network: string]: Record<PublicKey, Collection[]> };
  popularTokens: {
    [network: string]: { tokens: TrendingAsset[]; updatedAt: number };
  };
  // network passphrase → token → range, so custom networks sharing a
  // passphrase resolve consistently and mainnet data never leaks elsewhere.
  tokenPriceHistory: {
    [networkPassphrase: string]: {
      [token: string]: Record<
        string,
        ApiTokenPriceHistory & { updatedAt: number }
      >;
    };
  };
  // Session cache for the Token Stats card, keyed network → token. Keyed by
  // networkPassphrase for the same reason as tokenPriceHistory.
  tokenStats: {
    [networkPassphrase: string]: Record<
      string,
      ApiTokenStats & { updatedAt: number }
    >;
  };
  positionsData: {
    [network: string]: Record<
      PublicKey,
      AccountPositions & { updatedAt: number }
    >;
  };
  // Earn's catalog, the same for every account: Home reads it so Earn's token
  // picker can list straight away (popup/components/earn/helpers/earnCatalog).
  earnPools: {
    [network: string]: { pools: BlendCatalogPool[]; updatedAt: number };
  };
  earnOptions: {
    [network: string]: { options: BlendEarnAssetOption[]; updatedAt: number };
  };
}

const initialState: InitialState = {
  balanceData: {},
  icons: {},
  homeDomains: {},
  tokenLists: [],
  tokenDetails: {},
  historyData: {},
  tokenPrices: {},
  collections: {},
  popularTokens: {},
  tokenPriceHistory: {},
  tokenStats: {},
  positionsData: {},
  earnPools: {},
  earnOptions: {},
};

const cacheSlice = createSlice({
  name: "balances",
  initialState,
  reducers: {
    clearAll(state) {
      state.balanceData = {};
      state.icons = {};
      state.homeDomains = {};
      state.tokenLists = [];
      state.tokenDetails = {};
      state.historyData = {};
      state.tokenPrices = {};
      state.popularTokens = {};
      state.tokenPriceHistory = {};
      state.tokenStats = {};
      state.positionsData = {};
      state.earnPools = {};
      state.earnOptions = {};
    },
    saveBalancesForAccount(state, action: { payload: SaveBalancesPayload }) {
      state.balanceData = {
        ...state.balanceData,
        [action.payload.networkDetails.network]: {
          ...state.balanceData[action.payload.networkDetails.network],
          [action.payload.publicKey]: {
            ...action.payload.balances,
            updatedAt: Date.now(),
          },
        },
      };
    },
    saveHistoryForAccount(state, action: { payload: SaveHistoryPayload }) {
      state.historyData = {
        ...state.historyData,
        [action.payload.networkDetails.network]: {
          ...state.historyData[action.payload.networkDetails.network],
          [action.payload.publicKey]: action.payload.history,
        },
      };
    },
    clearBalancesForAccount(state, action: { payload: ClearBalancesPayload }) {
      if (state.balanceData[action.payload.networkDetails.network]) {
        delete state.balanceData[action.payload.networkDetails.network][
          action.payload.publicKey
        ];
      }
      if (state.tokenPrices[action.payload.networkDetails.networkPassphrase]) {
        delete state.tokenPrices[
          action.payload.networkDetails.networkPassphrase
        ][action.payload.publicKey];
      }
    },
    saveIconsForBalances(state, action: { payload: SaveIconsPayload }) {
      state.icons = {
        ...state.icons,
        ...action.payload.icons,
      };
    },
    saveDomainForIssuer(state, action: { payload: SaveDomainPayload }) {
      state.homeDomains = {
        ...state.homeDomains,
        [action.payload.networkDetails.network]: {
          ...state.homeDomains[action.payload.networkDetails.network],
          ...action.payload.homeDomains,
        },
      };
    },
    saveTokenLists(state, action: { payload: SaveTokenLists }) {
      state.tokenLists = action.payload;
    },
    saveTokenDetails(state, action: { payload: SaveTokenDetailsPayload }) {
      state.tokenDetails = {
        ...state.tokenDetails,
        [action.payload.contractId]: action.payload,
      };
    },
    saveTokenPrices(state, action: { payload: SaveTokenPricesPayload }) {
      const { networkPassphrase } = action.payload.networkDetails;
      state.tokenPrices = {
        ...state.tokenPrices,
        [networkPassphrase]: {
          ...state.tokenPrices[networkPassphrase],
          [action.payload.publicKey]: {
            ...action.payload.tokenPrices,
            updatedAt: action.payload.updatedAt ?? Date.now(),
          } as ApiTokenPrices & { updatedAt: number },
        },
      };
    },
    saveCollections(state, action: { payload: SaveCollectionsPayload }) {
      state.collections = {
        ...state.collections,
        [action.payload.networkDetails.network]: {
          ...(state.collections[action.payload.networkDetails.network] || {}),
          [action.payload.publicKey]: action.payload.collections,
        },
      };
    },
    savePositions(state, action: { payload: SavePositionsPayload }) {
      state.positionsData = {
        ...state.positionsData,
        [action.payload.networkDetails.network]: {
          ...(state.positionsData[action.payload.networkDetails.network] || {}),
          [action.payload.publicKey]: {
            ...action.payload.positions,
            updatedAt: Date.now(),
          },
        },
      };
    },
    clearCollectiblesForAccount(
      state,
      action: { payload: ClearBalancesPayload },
    ) {
      if (state.collections[action.payload.networkDetails.network]) {
        delete state.collections[action.payload.networkDetails.network][
          action.payload.publicKey
        ];
      }
    },
    saveTokenPriceHistory(
      state,
      action: { payload: SaveTokenPriceHistoryPayload },
    ) {
      const { networkPassphrase } = action.payload.networkDetails;
      const { token, range, history } = action.payload;
      // `|| {}` guards partially-preloaded test stores; production always has
      // the full initial state.
      const allHistory = state.tokenPriceHistory || {};
      const forNetwork = allHistory[networkPassphrase] || {};
      state.tokenPriceHistory = {
        ...allHistory,
        [networkPassphrase]: {
          ...forNetwork,
          [token]: {
            ...forNetwork[token],
            [range]: {
              ...history,
              updatedAt: Date.now(),
            },
          },
        },
      };
    },
    saveTokenStats(state, action: { payload: SaveTokenStatsPayload }) {
      const { networkPassphrase } = action.payload.networkDetails;
      const { token, stats } = action.payload;
      // `|| {}` guards partially-preloaded test stores; production always has
      // the full initial state.
      const allStats = state.tokenStats || {};
      state.tokenStats = {
        ...allStats,
        [networkPassphrase]: {
          ...allStats[networkPassphrase],
          [token]: { ...stats, updatedAt: Date.now() },
        },
      };
    },
    savePopularTokens(state, action: { payload: SavePopularTokensPayload }) {
      state.popularTokens = {
        ...state.popularTokens,
        [action.payload.networkDetails.network]: {
          tokens: action.payload.tokens,
          updatedAt: Date.now(),
        },
      };
    },
    saveEarnPools(state, action: { payload: SaveEarnPoolsPayload }) {
      state.earnPools[action.payload.networkDetails.network] = {
        pools: action.payload.pools,
        updatedAt: Date.now(),
      };
    },
    saveEarnOptions(state, action: { payload: SaveEarnOptionsPayload }) {
      state.earnOptions[action.payload.networkDetails.network] = {
        options: action.payload.options,
        updatedAt: Date.now(),
      };
    },
  },
  extraReducers: (builder) => {
    // tokenLists is network-specific but stored as a flat array (not
    // network-keyed like balanceData/popularTokens), so clear it on network
    // change to force a refetch. Without this, verified-list consumers show
    // the previous network's results until the in-memory store is reset.
    builder.addCase("settings/changeNetwork/fulfilled", (state) => {
      state.tokenLists = [];
      // Balances and history are network-keyed, so switching away and back
      // would otherwise re-serve whatever was cached for that network. The
      // header's network switcher used to force a refresh on every change
      // (`shouldForceBalancesRefresh`); it is gone, and switching now happens
      // in Settings, so the guarantee moves here where every entry point gets
      // it.
      state.balanceData = {};
      state.historyData = {};
    });
  },
});

export const balancesSelector = (state: { cache: InitialState }) =>
  state.cache.balanceData;
export const historySelector = (state: { cache: InitialState }) =>
  state.cache.historyData;
export const iconsSelector = (state: { cache: InitialState }) =>
  state.cache.icons;
export const homeDomainsSelector = (state: { cache: InitialState }) =>
  state.cache.homeDomains;
export const tokensListsSelector = (state: { cache: InitialState }) =>
  state.cache.tokenLists;
export const tokenDetailsSelector = (state: { cache: InitialState }) =>
  state.cache.tokenDetails;
export const tokenPricesSelector = (state: { cache: InitialState }) =>
  state.cache.tokenPrices;
export const selectBalancesByPublicKey = (publicKey: string) =>
  createSelector(balancesSelector, (balances) => balances[publicKey]);
export const collectionsSelector = (state: { cache: InitialState }) =>
  state.cache.collections;
export const popularTokensSelector = (state: { cache: InitialState }) =>
  state.cache.popularTokens;
export const tokenPriceHistorySelector = (state: { cache: InitialState }) =>
  state.cache.tokenPriceHistory;
export const tokenStatsSelector = (state: { cache: InitialState }) =>
  state.cache.tokenStats;
export const positionsSelector = (state: { cache: InitialState }) =>
  state.cache.positionsData;
export const earnPoolsSelector = (state: { cache: InitialState }) =>
  state.cache.earnPools;
export const earnOptionsSelector = (state: { cache: InitialState }) =>
  state.cache.earnOptions;

export const { reducer } = cacheSlice;
export const {
  clearAll,
  saveBalancesForAccount,
  saveHistoryForAccount,
  saveIconsForBalances,
  saveDomainForIssuer,
  saveTokenLists,
  saveTokenDetails,
  saveTokenPrices,
  saveCollections,
  clearBalancesForAccount,
  clearCollectiblesForAccount,
  savePopularTokens,
  saveTokenPriceHistory,
  saveTokenStats,
  savePositions,
  saveEarnPools,
  saveEarnOptions,
} = cacheSlice.actions;
