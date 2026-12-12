import { useReducer, useRef } from "react";
import { useDispatch, useSelector, useStore } from "react-redux";
import { captureException } from "@sentry/browser";
import BigNumber from "bignumber.js";

import { ApiTokenPrices } from "@shared/api/types";
import { NetworkDetails } from "@shared/constants/stellar";
import {
  BlendCatalogPool,
  BlendEarnAssetOption,
} from "@shared/api/types/blend";
import { getCombinedAssetListData } from "@shared/api/helpers/token-list";
import { getBlendPoolId } from "@shared/constants/blend";
import { getCanonicalFromAsset } from "@shared/helpers/stellar";
import {
  getCatalogAssetIdentity,
  getCatalogIconKey,
  resolveEarnAssetIcons,
} from "popup/components/earn/helpers/earnAssetIcons";
import {
  EarnCatalog,
  getCachedEarnCatalog,
  readEarnCatalog,
} from "popup/components/earn/helpers/earnCatalog";
import { AppDispatch, AppState } from "popup/App";
import { settingsSelector } from "popup/ducks/settings";
import {
  iconsSelector,
  saveIconsForBalances,
  saveTokenLists,
  tokenPricesSelector,
  tokensListsSelector,
} from "popup/ducks/cache";
import { RequestState } from "constants/request";
import { initialState, isError, reducer } from "helpers/request";
import { isMainnet } from "helpers/stellar";
import { CLASSIC_ASSET_DECIMALS } from "popup/helpers/soroban";
import {
  AppDataType,
  NeedsReRoute,
  useGetAppData,
} from "helpers/hooks/useGetAppData";
import { AccountBalances, useGetBalances } from "helpers/hooks/useGetBalances";
import { useGetTokenPrices } from "helpers/hooks/useGetTokenPrices";
import {
  getBalanceByKey,
  getBalanceUsdValue,
  getTotalInWholeUnits,
} from "popup/helpers/balance";
import { compareByValueDesc } from "popup/helpers/compareByValue";

/** One row in the picker. */
export interface EarnTokenOption {
  /** The reserve's asset contract address (a SAC for every current reserve). */
  assetId: string;
  code: string;
  issuer?: string;
  iconUrl?: string | null;
  decimals: number;
  /** Raw total in display units, "0" when the account holds none. */
  total: string;
  /**
   * Whether the account already has a balance entry (a trustline) for it. A
   * swap into a token without one has to open it first, which locks another
   * base reserve of XLM.
   */
  hasTrustline: boolean;
  /**
   * Headline rate as a decimal fraction (0.1694 = 16.94%), or null when the
   * pool oracle has no fresh price and the rate is genuinely unknown.
   */
  apy: number | null;
  poolId: string;
}

export interface ResolvedEarnTokens {
  type: AppDataType.RESOLVED;
  publicKey: string;
  networkDetails: NetworkDetails;
  balances: AccountBalances;
  /**
   * Pool-supported assets the account has a balance of — the "In your wallet"
   * section, except XLM with none of it spendable, which the picker lists with
   * the rest.
   */
  held: EarnTokenOption[];
  /**
   * Pool-supported assets at zero — the second section, headed "Other supported
   * assets" when something is held and "Supported tokens" when nothing is.
   */
  supported: EarnTokenOption[];
  pool: BlendCatalogPool | null;
}

export type EarnTokens = NeedsReRoute | ResolvedEarnTokens;

/**
 * Splits the pool's reserves into the picker's two sections. Each row takes its
 * icon from the session's icon cache; rows still without one get it looked up
 * after the list shows.
 */
const buildEarnRows = ({
  earnOptions,
  pools,
  balances,
  tokenPrices,
  networkDetails,
  cachedIcons,
}: {
  earnOptions: BlendEarnAssetOption[];
  pools: BlendCatalogPool[];
  balances: AccountBalances;
  /** Null when no price could be loaded: the held tokens then rank by amount. */
  tokenPrices: ApiTokenPrices | null;
  networkDetails: NetworkDetails;
  cachedIcons: Record<string, string | null>;
}) => {
  // The Blend clients already keep only the supported pool, but pick it by
  // its id here too: the flow only ever deposits into this one pool.
  const poolId = getBlendPoolId(networkDetails);
  const pool = pools.find((p) => p.id === poolId) || null;

  const held: EarnTokenOption[] = [];
  const supported: EarnTokenOption[] = [];
  // The USD value of each held row, by asset, for ordering.
  const heldUsd = new Map<string, BigNumber | null>();

  // What the account holds, hidden tokens included. Hiding is a display
  // preference for Home: a hidden token is still held, can still be
  // deposited, and already has its trustline, so a swap into it needs no
  // new one (and no second operation or reserve).
  const heldBalances = balances.unfilteredBalances ?? balances.balances;

  earnOptions.forEach((option) => {
    const offer = option.pools.find((p) => p.id === poolId);
    if (!offer) {
      return;
    }

    const balance = getBalanceByKey(
      option.assetId,
      heldBalances,
      networkDetails,
    );
    // In whole tokens: a SEP-41 reserve's balance reports raw units.
    const total = balance ? getTotalInWholeUnits(balance) : null;
    const balanceIssuer =
      balance && "token" in balance && "issuer" in balance.token
        ? balance.token.issuer.key
        : undefined;

    // The code, issuer and nativeness the catalog itself implies.
    const catalog = getCatalogAssetIdentity({
      symbol: option.symbol,
      name: option.name,
      assetId: option.assetId,
      networkDetails,
    });

    // A zero-balance reserve has no balance to take an issuer from; the
    // catalog is the only other source (a classic asset's canonical in
    // `name`, or a contract token's own address). Without it the row can
    // build no icon key at all.
    const issuer = balanceIssuer || catalog.issuer;

    // `symbol` is null for native XLM on the live catalog (verified against
    // dev), so it cannot be the only source of the display code — taking it
    // alone renders that row with no token code at all. Fall back to the
    // held balance's code, then to a truncated contract id, which is the
    // same fallback the backend documents for unnamed pools.
    //
    // `name` is deliberately NOT a candidate: for classic assets the
    // catalog returns the canonical there ("USDC:GA5ZSEJY…"), not a
    // friendly name.
    const balanceCode = balance && "token" in balance ? balance.token.code : "";
    // Covers the two codes the catalog can imply rather than state: the code
    // half of a classic asset's canonical, and "XLM" for native, which is
    // reported with a null symbol *and* a null name and so is recognisable
    // only by its SAC. Without it an account holding no XLM had no code to
    // fall back on and the row rendered a truncated contract address.
    const code =
      option.symbol ||
      balanceCode ||
      catalog.code ||
      `${option.assetId.slice(0, 4)}…`;

    // Icons are keyed by canonical, and come from the session's icon cache:
    // Home fills it for what the account holds, and the picker's own lookup
    // for the rest. A row the cache can't place yet gets its icon after the
    // list shows. Native is the exception: keyed "native" whether or not it
    // is held, and its logo is bundled.
    const canonical = getCatalogIconKey({
      code,
      issuer,
      assetId: option.assetId,
      networkDetails,
    });

    const row: EarnTokenOption = {
      assetId: option.assetId,
      code,
      issuer,
      iconUrl: cachedIcons[canonical] || undefined,
      decimals: option.decimals ?? CLASSIC_ASSET_DECIMALS,
      total: total ? total.toFixed() : "0",
      hasTrustline: Boolean(balance),
      // Supply interest only. BLND emissions (`emissionsSupplyApr`) are left
      // out on purpose: Blend's own app shows them apart from the interest
      // rate, and not at all for v2.1 pools, whose emissions can't be claimed
      // yet. Showing them would take a component of their own. Null means no
      // fresh oracle price: unknown, not zero.
      apy: offer.supplyApy,
      poolId: offer.id,
    };

    if (total && total.gt(0)) {
      held.push(row);
      heldUsd.set(
        row.assetId,
        balance ? getBalanceUsdValue(balance, tokenPrices) : null,
      );
    } else {
      supported.push(row);
    }
  });

  // The wallet's tokens list the highest USD value first, then the ones with
  // no price, by amount (see `compareByValueDesc`), as on mobile. The other
  // section holds nothing to deposit, so it keeps the catalog's order.
  held.sort((a, b) =>
    compareByValueDesc(
      { usd: heldUsd.get(a.assetId), amount: a.total },
      { usd: heldUsd.get(b.assetId), amount: b.total },
    ),
  );

  return { held, supported, pool };
};

/**
 * The prices the session holds for the account, or null with none. They only
 * order the wallet's tokens, so a copy past the cache's few minutes still
 * serves until the fresh prices land.
 */
const getSessionPrices = (
  state: AppState,
  networkDetails: NetworkDetails,
  publicKey: string,
): ApiTokenPrices | null => {
  const cached =
    tokenPricesSelector(state)[networkDetails.networkPassphrase]?.[publicKey];
  if (!cached) {
    return null;
  }
  const prices: ApiTokenPrices & { updatedAt?: number } = { ...cached };
  delete prices.updatedAt;
  return prices;
};

/**
 * Loads the picker's rows: the pool's reserves, split by what the account
 * holds.
 *
 * Shaped like mobile's picker so it shows its spinner only while there is
 * nothing to list:
 * - `useCache` reads the account, settings, balances and token lists Home
 *   already loaded, as Swap's and Send's pickers do. A refresh after a swap
 *   passes `false` for fresh balances.
 * - The Blend catalog comes from the session cache Home fills
 *   (`earnCatalog`), so the list shows without waiting for it, and is read
 *   again once it shows: the rows update in place with the latest rates, and
 *   a failed read leaves them. With nothing cached, it is read alongside the
 *   balances, not after them, joining Home's read if one is running.
 * - No price request holds it up either: prices only order the wallet's
 *   tokens, so the list shows in the order the session's prices give (by
 *   amount with none), and the wallet's tokens move into place when the
 *   fetched ones land. A failed fetch leaves that order.
 * - No icon lookup holds up the list: rows show the icons the session has
 *   already resolved, and the rest are looked up after the list shows and
 *   fill in when they arrive. The lookup can take seconds: for a token no
 *   list has an icon for, it asks Horizon for the issuer's home domain and
 *   then fetches that domain's stellar.toml.
 * - A refresh keeps the current list on screen until the new one is ready,
 *   and a failed refresh keeps it.
 */
export function useGetEarnTokensData() {
  const [state, dispatch] = useReducer(
    reducer<EarnTokens, unknown>,
    initialState,
  );
  const { fetchData: fetchAppData } = useGetAppData();
  const { fetchData: fetchTokenPrices } = useGetTokenPrices();
  const { fetchData: fetchBalances } = useGetBalances({
    showHidden: false,
    // Icons come from the session's cache and the lookup after the list
    // shows (see above), never from inside the balances fetch.
    includeIcons: false,
  });
  const reduxDispatch = useDispatch<AppDispatch>();
  const store = useStore<AppState>();
  const { assetsLists } = useSelector(settingsSelector);
  const cachedIcons = useSelector(iconsSelector);
  const cachedTokenLists = useSelector(tokensListsSelector);
  // Numbers each fetch, so a slow icon lookup, price fetch or catalog re-read
  // from an earlier one cannot put back the list a newer fetch replaced.
  const latestFetch = useRef(0);
  // The rows on screen. Icons, prices and the catalog's re-read land on their
  // own, in any order, so each goes onto what the others left rather than
  // onto the rows it started from.
  const shownRows = useRef<ResolvedEarnTokens | null>(null);
  // The catalog and prices the rows on screen were built from, so a rebuild
  // for one keeps the latest of the other.
  const shownSources = useRef<{
    catalog: EarnCatalog;
    tokenPrices: ApiTokenPrices | null;
  } | null>(null);

  const hasRows =
    state.state === RequestState.SUCCESS &&
    state.data?.type === AppDataType.RESOLVED;

  const showRows = (payload: ResolvedEarnTokens) => {
    shownRows.current = payload;
    dispatch({ type: "FETCH_DATA_SUCCESS", payload });
  };

  /**
   * Icons for the rows that have none yet: token lists, then the issuer's
   * TOML, through the path balances use. Results land in the session's icon
   * cache too, so the next open lists them straight away. Bounded work: a pool
   * has a handful of reserves. Icons are cosmetic, so a failure leaves the
   * placeholders.
   */
  const fillMissingIcons = async (
    fetchId: number,
    payload: ResolvedEarnTokens,
  ) => {
    const rowsMissingIcons = [...payload.held, ...payload.supported].filter(
      (row) => !row.iconUrl && row.issuer,
    );
    if (!rowsMissingIcons.length) {
      return;
    }

    try {
      let assetsListsData = cachedTokenLists;
      if (!assetsListsData.length) {
        assetsListsData = await getCombinedAssetListData({
          networkDetails: payload.networkDetails,
          assetsLists,
        });
        reduxDispatch(saveTokenLists(assetsListsData));
      }
      const fetchedIcons = await resolveEarnAssetIcons({
        assets: rowsMissingIcons,
        networkDetails: payload.networkDetails,
        cachedIcons,
        assetsListsData,
      });
      reduxDispatch(saveIconsForBalances({ icons: fetchedIcons }));

      const shown = shownRows.current;
      if (fetchId !== latestFetch.current || !shown) {
        return;
      }
      const withIcon = (row: EarnTokenOption) =>
        row.iconUrl || !row.issuer
          ? row
          : {
              ...row,
              iconUrl:
                fetchedIcons[getCanonicalFromAsset(row.code, row.issuer)] ||
                undefined,
            };
      showRows({
        ...shown,
        held: shown.held.map(withIcon),
        supported: shown.supported.map(withIcon),
      });
    } catch (error) {
      captureException(`Failed to look up Earn token icons - ${error}`);
    }
  };

  /**
   * Rebuilds the rows on screen with a newer catalog or newer prices, keeping
   * the latest of the other. Returns the new rows, or null when a newer fetch
   * has replaced the list.
   */
  const rebuildRows = (
    fetchId: number,
    update: { catalog: EarnCatalog } | { tokenPrices: ApiTokenPrices },
  ) => {
    const shown = shownRows.current;
    const sources = shownSources.current;
    if (fetchId !== latestFetch.current || !shown || !sources) {
      return null;
    }
    const { catalog, tokenPrices } = { ...sources, ...update };
    shownSources.current = { catalog, tokenPrices };
    const rebuilt: ResolvedEarnTokens = {
      ...shown,
      ...buildEarnRows({
        earnOptions: catalog.earnOptions,
        pools: catalog.pools,
        balances: shown.balances,
        tokenPrices,
        networkDetails: shown.networkDetails,
        // The session's icons as they are now, with any the lookup has added.
        cachedIcons: iconsSelector(store.getState()),
      }),
    };
    showRows(rebuilt);
    return rebuilt;
  };

  /**
   * Reads the catalog again after the list showed from the cached copy, and
   * rebuilds the rows on screen with it: the latest rates, in place. A failed
   * read leaves the rows, and one that lands after a newer fetch is dropped.
   */
  const refreshCatalog = async (
    fetchId: number,
    networkDetails: NetworkDetails,
  ) => {
    let catalog: EarnCatalog;
    try {
      catalog = await readEarnCatalog({ store, networkDetails });
    } catch (error) {
      captureException(`Failed to refresh Earn's catalog - ${error}`);
      return;
    }
    const refreshed = rebuildRows(fetchId, { catalog });
    if (refreshed) {
      // A reserve the cached copy didn't have may need its icon.
      void fillMissingIcons(fetchId, refreshed);
    }
  };

  /**
   * Fetches the prices of what the account holds after the list showed, and
   * moves the wallet's tokens into value order when they land. The session's
   * copy answers at once while it is fresh and covers every token held; a
   * token it has never priced, such as a hidden one, or a copy past its few
   * minutes, takes a request. A failed fetch leaves the order, and one that
   * lands after a newer fetch is dropped.
   */
  const refreshPrices = async (
    fetchId: number,
    payload: ResolvedEarnTokens,
  ) => {
    try {
      const { tokenPrices } = await fetchTokenPrices({
        publicKey: payload.publicKey,
        balances:
          payload.balances.unfilteredBalances ?? payload.balances.balances,
        networkDetails: payload.networkDetails,
        useCache: true,
      });
      if (tokenPrices) {
        rebuildRows(fetchId, { tokenPrices });
      }
    } catch (error) {
      captureException(`Failed to fetch Earn token prices - ${error}`);
    }
  };

  const fetchData = async (useCache = false): Promise<EarnTokens | Error> => {
    latestFetch.current += 1;
    const fetchId = latestFetch.current;
    if (!hasRows) {
      dispatch({ type: "FETCH_DATA_START" });
    }
    try {
      // Unlocked, the popup already holds the account and settings; a
      // refresh is about balances, not them.
      const appData = await fetchAppData(true);
      if (isError(appData)) {
        throw new Error(appData.message);
      }

      if (appData.type === AppDataType.REROUTE) {
        dispatch({ type: "FETCH_DATA_SUCCESS", payload: appData });
        return appData;
      }

      const publicKey = appData.account.publicKey;
      const networkDetails = appData.settings.networkDetails;

      // The copy Home read lists straight away, and the re-read below brings
      // the latest rates. With none, the list waits on a read.
      const isCatalogCached = Boolean(
        getCachedEarnCatalog(store.getState(), networkDetails),
      );
      const [balances, fetchedCatalog] = await Promise.all([
        fetchBalances(
          publicKey,
          isMainnet(networkDetails),
          networkDetails,
          useCache,
        ),
        isCatalogCached ? null : readEarnCatalog({ store, networkDetails }),
      ]);
      if (isError<AccountBalances>(balances)) {
        throw new Error(balances.message);
      }

      // The cached copy as it is now, which a read that landed while the
      // balances loaded has brought up to date. Read again only if the cache
      // was cleared meanwhile.
      const catalog =
        fetchedCatalog ??
        getCachedEarnCatalog(store.getState(), networkDetails) ??
        (await readEarnCatalog({ store, networkDetails }));
      // Only for ordering the wallet's tokens: whatever the session holds
      // now, with the fetched prices landing after the list shows.
      const tokenPrices = getSessionPrices(
        store.getState(),
        networkDetails,
        publicKey,
      );

      const payload: ResolvedEarnTokens = {
        type: AppDataType.RESOLVED,
        publicKey,
        networkDetails,
        balances,
        ...buildEarnRows({
          earnOptions: catalog.earnOptions,
          pools: catalog.pools,
          balances,
          tokenPrices,
          networkDetails,
          cachedIcons,
        }),
      };

      if (fetchId !== latestFetch.current) {
        return payload;
      }
      shownSources.current = { catalog, tokenPrices };
      showRows(payload);
      void fillMissingIcons(fetchId, payload);
      void refreshPrices(fetchId, payload);
      if (!fetchedCatalog) {
        void refreshCatalog(fetchId, networkDetails);
      }
      return payload;
    } catch (error) {
      // A refresh that fails leaves the list it was refreshing.
      if (!hasRows && fetchId === latestFetch.current) {
        dispatch({ type: "FETCH_DATA_ERROR", payload: error });
      }
      throw new Error(`Failed to fetch earn tokens - ${error}`);
    }
  };

  return { state, fetchData };
}
