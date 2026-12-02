import { useReducer, useRef } from "react";
import { useDispatch, useSelector } from "react-redux";
import { captureException } from "@sentry/browser";
import BigNumber from "bignumber.js";

import { NetworkDetails } from "@shared/constants/stellar";
import {
  ApiTokenPrices,
  AssetVisibility,
  BlockAidScanAssetResult,
} from "@shared/api/types";
import { AssetListResponse } from "@shared/constants/soroban/asset-list";
import { getCombinedAssetListData } from "@shared/api/helpers/token-list";
import { findTokenListIcon } from "@shared/api/helpers/getIconFromTokenList";
import { AssetType } from "@shared/api/types/account-balance";

import { initialState, reducer } from "helpers/request";
import { RequestState } from "constants/request";
import {
  isMainnet,
  isTestnet,
  getCanonicalFromAsset,
  truncateString,
} from "helpers/stellar";
import {
  isNativeAssetPair,
  isNativeBalance,
} from "@shared/helpers/assetIdentity";
import { ManageAssetCurrency } from "popup/components/manageAssets/ManageAssetRows";
import { BlockaidWarning, SecurityLevel } from "popup/constants/blockaid";
import { buildNativeAssetRow, searchAsset } from "popup/helpers/searchAsset";
import { getTokenDetails } from "@shared/api/internal";
import { isSacContractExecutable } from "@shared/helpers/soroban/token";
import { isNativeContract } from "@shared/helpers/assetIdentity";
import {
  getPersistedPopularTokens,
  setPersistedPopularTokens,
} from "popup/helpers/swapPopularTokensCache";
import { splitVerifiedAssetCurrency } from "popup/helpers/assetList";
import { isContractId } from "popup/helpers/soroban";
import { formatAmount, roundUsdValue } from "popup/helpers/formatters";
import { sortBalancesByValue } from "popup/helpers/balance";
import { isAssetVisible } from "popup/helpers/settings";
import { readHiddenAssets } from "popup/helpers/useHiddenAssets";
import {
  scanAssetBulk,
  MAX_ASSETS_TO_SCAN,
  isAssetMalicious,
  isAssetSuspicious,
  shouldTreatAssetAsUnableToScan,
  isBlockaidEnabled,
  extractAssetScanWarnings,
} from "popup/helpers/blockaid";
import { settingsSelector } from "popup/ducks/settings";
import {
  tokensListsSelector,
  iconsSelector,
  saveTokenLists,
  popularTokensSelector,
  savePopularTokens,
  POPULAR_TOKENS_STALE_MS,
} from "popup/ducks/cache";
import { AppDispatch, store } from "popup/App";
import {
  fetchTrendingAssets,
  TrendingAsset,
} from "popup/helpers/trendingAssets";
import { swapIdentityKey } from "popup/helpers/swapQuote";

// Re-export RequestState for consumers
export { RequestState };

export interface SwapTokenRecord extends ManageAssetCurrency {
  canonical: string;
  isHeld: boolean;
  isContract: boolean;
  requiresTrustline: boolean;
  securityLevel?: SecurityLevel;
  /** Friendly per-feature Blockaid reasons from the token's asset scan, carried
   * to the review's "Do not proceed" pane. */
  securityWarnings?: BlockaidWarning[];
  /** The scan itself, for the details sheet's reasons. */
  blockaidData?: BlockAidScanAssetResult;
  /** Formatted held-token balance (held rows only). */
  tokenAmount?: string;
  fiatValue?: string;
  percentChange24h?: string;
  /** USD spot price from the stellar.expert search result (non-held tokens),
   * used as a fallback when /token-prices has no entry. No 24h % available. */
  spotPrice?: number;
}

export interface SwapTokenLookupResult {
  sections: {
    yourTokens: SwapTokenRecord[];
    popular: SwapTokenRecord[];
    verified: SwapTokenRecord[];
    unverified: SwapTokenRecord[];
  };
  isSearch: boolean;
  isFallback: boolean;
}

export const EMPTY_RESULT: SwapTokenLookupResult = {
  sections: { yourTokens: [], popular: [], verified: [], unverified: [] },
  isSearch: false,
  isFallback: false,
};

// ---- pure helpers (exported for unit tests) ----

/**
 * Converts a held balance entry (AssetType) into a SwapTokenRecord.
 * Returns null for LiquidityPoolShareAsset entries (no code/issuer).
 */
const heldToRecord = (
  balance: AssetType,
  icons: Record<string, string | null> = {},
  // Nullable, and normalized below rather than defaulted: a default parameter
  // only fires on undefined, and the price fetch reports failure with null.
  maybeTokenPrices?: ApiTokenPrices | null,
): SwapTokenRecord | null => {
  const tokenPrices = maybeTokenPrices ?? {};
  // Liquidity-pool shares have no token to swap.
  if (!("token" in balance) || !balance.token) {
    return null;
  }
  const sorobanDecimals =
    "contractId" in balance ? Number(balance.decimals) : undefined;
  const token = balance.token as {
    code: string;
    type?: string;
    issuer?: { key: string };
  };
  const isNative = isNativeBalance(balance);
  const code = isNative ? "XLM" : token.code;
  const issuer = isNative ? "" : token.issuer?.key || "";
  const canonical = isNative ? "native" : getCanonicalFromAsset(code, issuer);

  // Held-token balance, fiat value and 24h delta (mirrors the account-home row).
  const total = new BigNumber(
    (balance as { total?: BigNumber.Value }).total ?? 0,
  ).shiftedBy(-(sorobanDecimals ?? 0));
  const tokenAmount = formatAmount(total.toFixed());
  const price = tokenPrices[canonical];
  const fiatValue = price?.currentPrice
    ? `$${formatAmount(
        roundUsdValue(
          new BigNumber(price.currentPrice).multipliedBy(total).toString(),
        ),
      )}`
    : undefined;
  const percentChange24h = price?.percentagePriceChange24h || undefined;

  return {
    code,
    issuer,
    domain: null,
    canonical,
    // Held tokens carry no icon URL of their own — pull it from the account's
    // icons map (keyed by canonical) so "Your tokens" rows show real logos.
    image: icons[canonical] || undefined,
    tokenAmount,
    fiatValue,
    percentChange24h,
    isHeld: true,
    isContract: sorobanDecimals !== undefined,
    requiresTrustline: false,
    ...(sorobanDecimals !== undefined ? { decimals: sorobanDecimals } : {}),
  };
};

/**
 * Maps an account's held balances into SwapTokenRecords for the "Your tokens"
 * list. Used directly by the Swap source picker (which shows held tokens only)
 * and indirectly via buildSwapSections for the destination picker.
 */
export const balancesToHeldRecords = ({
  balances,
  icons = {},
  tokenPrices,
}: {
  balances: AssetType[];
  icons?: Record<string, string | null>;
  tokenPrices?: ApiTokenPrices | null;
}): SwapTokenRecord[] =>
  // Sort by descending fiat value, matching the account-home balances list.
  sortBalancesByValue(balances, tokenPrices)
    .map((b) => heldToRecord(b, icons, tokenPrices))
    .filter((r): r is SwapTokenRecord => r !== null);

/**
 * Converts a ManageAssetCurrency (search/popular result) into a SwapTokenRecord.
 */
const currencyToRecord = (
  asset: ManageAssetCurrency,
  isHeld: boolean,
): SwapTokenRecord => {
  const isNative = isNativeAssetPair(asset.code, asset.issuer);
  const canonical = isNative
    ? "native"
    : getCanonicalFromAsset(asset.code || "", asset.issuer || "");
  // Soroban-only: a classic asset's own contract (SAC) is listed in its
  // classic form, which needs a trustline.
  const isContract = isContractId(asset.issuer);
  return {
    ...asset,
    canonical,
    isHeld,
    isContract,
    requiresTrustline: !isHeld && !isNative && !isContract,
    spotPrice: asset.price,
  };
};

/**
 * Builds the section data for the swap destination picker.
 *
 * Idle (no searchTerm):  yourTokens + popular (volume7d ∩ verified, held filtered out)
 * Search (searchTerm):   yourTokens + verified + unverified (mutually exclusive, deduped)
 * Fallback:              yourTokens only (held-in-memory filter), popular/verified/unverified empty
 *
 * Contract tokens are listed on every network: whether one can be swapped is
 * the quote's answer, so a route the backend adds needs no client change.
 */
export const buildSwapSections = ({
  searchTerm,
  balances,
  popular = [],
  verifiedAssets = [],
  unverifiedAssets = [],
  isFallback = false,
  icons = {},
  tokenPrices,
}: {
  searchTerm: string;
  balances: AssetType[];
  networkDetails: NetworkDetails;
  popular?: TrendingAsset[];
  verifiedAssets?: ManageAssetCurrency[];
  unverifiedAssets?: ManageAssetCurrency[];
  isFallback?: boolean;
  icons?: Record<string, string | null>;
  tokenPrices?: ApiTokenPrices | null;
}): SwapTokenLookupResult => {
  const term = searchTerm.trim().toLowerCase();
  const isSearch = term.length > 0;

  const heldRecords = balancesToHeldRecords({ balances, icons, tokenPrices });
  const heldKeys = new Set(
    heldRecords.map((r) => swapIdentityKey(r.canonical)),
  );

  if (!isSearch) {
    // IDLE mode
    const verifiedKeys = new Set(
      verifiedAssets.map((a) =>
        swapIdentityKey(getCanonicalFromAsset(a.code || "", a.issuer || "")),
      ),
    );
    const popularRecords = popular
      .map(
        (p): ManageAssetCurrency => ({
          code: p.code,
          issuer: p.issuer,
          contract: p.contract,
          domain: p.domain,
          image: p.icon,
          decimals: p.decimals,
        }),
      )
      .map((a) => currencyToRecord(a, false))
      .filter((r) => {
        const key = swapIdentityKey(r.canonical);
        return !heldKeys.has(key) && verifiedKeys.has(key);
      });

    return {
      sections: {
        yourTokens: heldRecords,
        popular: isFallback ? [] : popularRecords,
        verified: [],
        unverified: [],
      },
      isSearch: false,
      isFallback,
    };
  }

  // SEARCH mode
  const matchesTerm = (r: SwapTokenRecord): boolean =>
    (r.code || "").toLowerCase().includes(term) ||
    (r.issuer || "").toLowerCase().includes(term) ||
    (r.domain || "").toLowerCase().includes(term);

  const yourTokens = heldRecords.filter(matchesTerm);

  if (isFallback) {
    return {
      sections: { yourTokens, popular: [], verified: [], unverified: [] },
      isSearch: true,
      isFallback: true,
    };
  }

  const heldSearchKeys = new Set(
    yourTokens.map((r) => swapIdentityKey(r.canonical)),
  );

  // Dedupe by identity against the held rows the term matched. A held
  // contract searched by a code its balance doesn't carry is only reachable
  // through its search row, which lists flagged as held.
  const dedupe = (assets: ManageAssetCurrency[]): SwapTokenRecord[] => {
    const seen = new Set<string>();
    return assets
      .map((a) => {
        const { canonical } = currencyToRecord(a, false);
        return currencyToRecord(a, heldKeys.has(swapIdentityKey(canonical)));
      })
      .filter((r) => {
        const key = swapIdentityKey(r.canonical);
        if (heldSearchKeys.has(key) || seen.has(key)) {
          return false;
        }
        seen.add(key);
        return true;
      });
  };

  return {
    sections: {
      yourTokens,
      popular: [],
      verified: dedupe(verifiedAssets),
      unverified: dedupe(unverifiedAssets),
    },
    isSearch: true,
    isFallback: false,
  };
};

/**
 * Stamps a securityLevel onto each SwapTokenRecord based on the bulk-scan result map.
 * The map is keyed by "CODE-ISSUER" (matching how scanAssetBulk IDs are built).
 * Native XLM (no issuer) is always trusted and left unmodified.
 */
/**
 * The result with the hidden tokens left out of Popular and the search
 * buckets. Applied to every result the hook serves, cached ones included:
 * `balances` already leaves hidden tokens out, so a hidden token the account
 * holds would otherwise look new and picking it would offer a trustline the
 * account already has. Your tokens is untouched; it comes from `balances`.
 * The user unhides a token from Add token to swap into it.
 */
export const omitHiddenFromSections = (
  result: SwapTokenLookupResult,
  hiddenAssets: Record<string, AssetVisibility>,
): SwapTokenLookupResult => {
  if (!Object.keys(hiddenAssets).length) {
    return result;
  }
  const hiddenByKey = Object.fromEntries(
    Object.entries(hiddenAssets).map(([canonical, visibility]) => [
      swapIdentityKey(canonical),
      visibility,
    ]),
  );
  const visible = (rows: SwapTokenRecord[]) =>
    rows.filter((r) =>
      isAssetVisible(hiddenByKey, swapIdentityKey(r.canonical)),
    );
  return {
    ...result,
    sections: {
      ...result.sections,
      popular: visible(result.sections.popular),
      verified: visible(result.sections.verified),
      unverified: visible(result.sections.unverified),
    },
  };
};

/**
 * Discover rows' icons, in the order of spec §6: the icon the wallet already
 * cached for the token (so it looks the same everywhere), then the user's
 * asset lists, then the issuer's stellar.toml image that stellar.expert
 * returned with the record.
 */
export const withRowIcons = (
  result: SwapTokenLookupResult,
  cachedIcons: Record<string, string | null>,
  assetsListsData: AssetListResponse[],
): SwapTokenLookupResult => {
  const cachedByKey = Object.fromEntries(
    Object.entries(cachedIcons).map(([canonical, icon]) => [
      swapIdentityKey(canonical),
      icon,
    ]),
  );
  const withIcon = (r: SwapTokenRecord): SwapTokenRecord => {
    if (!r.issuer) {
      return r;
    }
    const image =
      cachedByKey[swapIdentityKey(r.canonical)] ||
      findTokenListIcon({
        issuerId: r.isContract ? undefined : r.issuer,
        contractId: r.isContract ? r.issuer : r.contract,
        code: r.code ?? "",
        assetsListsData,
      }).icon ||
      r.image;
    return image === r.image ? r : { ...r, image };
  };
  return {
    ...result,
    sections: {
      ...result.sections,
      popular: result.sections.popular.map(withIcon),
      verified: result.sections.verified.map(withIcon),
      unverified: result.sections.unverified.map(withIcon),
    },
  };
};

export const mergeScanResults = ({
  rows,
  scanResults,
  networkDetails,
  skipUnscanned = false,
}: {
  rows: SwapTokenRecord[];
  scanResults: Record<string, BlockAidScanAssetResult>;
  networkDetails: NetworkDetails;
  // When true, rows without a scan entry are left UNDECORATED (securityLevel
  // stays undefined) instead of defaulting to SAFE/unable-to-scan. Used for the
  // first paint when only some verdicts are in the in-session cache, so
  // not-yet-scanned rows don't flash a premature badge.
  skipUnscanned?: boolean;
}): SwapTokenRecord[] =>
  rows.map((row) => {
    if (!row.issuer) {
      // Native XLM — always trusted
      return row;
    }
    const scan = scanResults[`${row.code}-${row.issuer}`];
    if (skipUnscanned && !scan) {
      return row;
    }
    let securityLevel: SecurityLevel;
    if (shouldTreatAssetAsUnableToScan(scan, null, networkDetails)) {
      securityLevel = SecurityLevel.UNABLE_TO_SCAN;
    } else if (isAssetMalicious(scan)) {
      securityLevel = SecurityLevel.MALICIOUS;
    } else if (isAssetSuspicious(scan)) {
      securityLevel = SecurityLevel.SUSPICIOUS;
    } else {
      securityLevel = SecurityLevel.SAFE;
    }
    // Keep the friendly per-feature reasons so the review can show them
    // alongside the transaction-scan reasons.
    const securityWarnings = extractAssetScanWarnings(scan);
    return {
      ...row,
      securityLevel,
      ...(securityWarnings.length ? { securityWarnings } : {}),
      ...(scan ? { blockaidData: scan } : {}),
    };
  });

// ---- helper to convert a Stellar Expert search record to ManageAssetCurrency ----

interface AssetSearchRecord {
  asset: string;
  domain?: string;
  code?: string;
  token_name?: string;
  decimals?: number;
  /** USD spot price (stellar.expert). */
  price?: number;
  tomlInfo?: {
    image?: string;
    code?: string;
    issuer?: string;
    name?: string;
  };
}

/**
 * The one row a pasted contract ID resolves to: the token the backend
 * describes, or a SAC as its classic asset (which needs the trustline).
 * Empty when the contract is not a token; throws when the read fails.
 */
const lookupContractRow = async (
  contractId: string,
  publicKey: string,
  networkDetails: NetworkDetails,
  signal: AbortSignal,
): Promise<ManageAssetCurrency[]> => {
  if (isNativeContract(contractId, networkDetails.networkPassphrase)) {
    return [buildNativeAssetRow(networkDetails)];
  }
  const details = await getTokenDetails({
    contractId,
    publicKey,
    networkDetails,
    signal,
    throwOnFailure: true,
  });
  if (!details) {
    return [];
  }
  const isSac = await isSacContractExecutable(
    contractId,
    networkDetails,
    signal,
  );
  const issuer = isSac ? details.name.split(":")[1] || "" : contractId;
  return [
    {
      code: details.symbol,
      issuer,
      contract: isSac ? undefined : contractId,
      domain: "",
      name: details.name,
      decimals: details.decimals,
    },
  ];
};

const recordFromSearchResult = (
  record: AssetSearchRecord,
): ManageAssetCurrency => {
  if (isContractId(record.asset)) {
    return {
      code:
        record.code || record.tomlInfo?.code || truncateString(record.asset),
      issuer: record.asset,
      contract: record.asset,
      domain: record.domain ?? null,
      image: record.tomlInfo?.image,
      price: record.price,
      decimals: record.decimals,
    };
  }
  return {
    code: record.asset.split("-")[0],
    issuer: record.asset.split("-")[1],
    domain: record.domain ?? null,
    image: record.tomlInfo?.image,
    price: record.price,
  };
};

// Module-scoped cache of the last successful IDLE (no search term) lookup per
// network. It survives component remounts within a popup session, so
// re-entering the picker repaints instantly instead of flashing a spinner, and
// is served as a fallback when a fresh idle fetch fails rather than dropping
// Popular to held-only. In-memory only — dies on popup close; disk persistence
// across sessions is a separate concern handled by swapPopularTokensCache.
const swapIdleResultCacheByNetwork = new Map<string, SwapTokenLookupResult>();

// Module-scoped cache of the last successful SEARCH result per network, keyed
// by the normalized search term. Same lifetime as the idle cache (in-memory,
// dies on popup close): re-running a search already performed this session
// repaints instantly and revalidates silently, instead of re-hitting
// stellar.expert + the Blockaid bulk scan from scratch.
const swapSearchResultCacheByNetwork = new Map<
  string,
  Map<string, SwapTokenLookupResult>
>();

const getCachedSearchResult = (network: string, term: string) =>
  swapSearchResultCacheByNetwork.get(network)?.get(term);

const setCachedSearchResult = (
  network: string,
  term: string,
  result: SwapTokenLookupResult,
) => {
  let byTerm = swapSearchResultCacheByNetwork.get(network);
  if (!byTerm) {
    byTerm = new Map();
    swapSearchResultCacheByNetwork.set(network, byTerm);
  }
  byTerm.set(term, result);
};

// In-session per-asset Blockaid scan cache, keyed by network -> "CODE-ISSUER".
// Bulk scans are slow (serial-ish network round-trips), so caching each asset's
// verdict means re-entering the picker, or overlapping searches ("usd" then
// "usdc"), reuse verdicts instead of re-scanning — badges then paint instantly
// on the first dispatch. It also lets a destination token picked before its
// scan finished resolve its verdict via getCachedAssetScan.
const swapAssetScanCacheByNetwork = new Map<
  string,
  Map<string, BlockAidScanAssetResult>
>();

const getAssetScanCacheForNetwork = (network: string) => {
  let byId = swapAssetScanCacheByNetwork.get(network);
  if (!byId) {
    byId = new Map();
    swapAssetScanCacheByNetwork.set(network, byId);
  }
  return byId;
};

/**
 * Look up a single asset's cached Blockaid scan (this session) by code+issuer.
 * Used so a destination token picked before the bulk scan finished can still
 * recover its verdict without a fresh network call when it's already cached.
 */
export const getCachedAssetScan = (
  network: string,
  code: string,
  issuer: string,
): BlockAidScanAssetResult | undefined =>
  swapAssetScanCacheByNetwork.get(network)?.get(`${code}-${issuer}`);

/** Test-only: clear the module-scoped idle + search + scan caches. */
export const resetSwapIdleCacheForTests = () => {
  swapIdleResultCacheByNetwork.clear();
  swapSearchResultCacheByNetwork.clear();
  swapAssetScanCacheByNetwork.clear();
};

// ---- the hook ----

export const useSwapTokenLookup = () => {
  const abortControllerRef = useRef<AbortController | null>(null);
  const reduxDispatch = useDispatch<AppDispatch>();
  const { assetsLists } = useSelector(settingsSelector);

  const [state, dispatch] = useReducer(
    reducer<SwapTokenLookupResult, unknown>,
    initialState,
  );

  const fetchData = async ({
    searchTerm,
    balances,
    publicKey,
    networkDetails,
    icons = {},
    tokenPrices = {},
  }: {
    searchTerm: string;
    balances: AssetType[];
    publicKey: string;
    networkDetails: NetworkDetails;
    icons?: Record<string, string | null>;
    tokenPrices?: ApiTokenPrices | null;
  }): Promise<void> => {
    // Cancel any in-flight request
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;
    const { signal } = controller;

    // On idle re-entry — or a repeated search the user already ran this session
    // — repaint instantly from the last cached result and revalidate silently
    // (no spinner); otherwise show the spinner while it loads.
    const isIdle = !searchTerm.trim();
    const normalizedTerm = searchTerm.trim().toLowerCase();
    const cachedIdleResult = isIdle
      ? swapIdleResultCacheByNetwork.get(networkDetails.network)
      : undefined;
    const cachedResult =
      cachedIdleResult ||
      (isIdle
        ? undefined
        : getCachedSearchResult(networkDetails.network, normalizedTerm));
    if (!cachedResult) {
      dispatch({ type: "FETCH_DATA_START" });
    }

    // Read on every lookup, before anything is served (the cached repaint
    // included), so a token hidden or unhidden since the last lookup is
    // reflected straight away. The caches hold unfiltered results.
    const hiddenAssets = await readHiddenAssets(
      publicKey,
      networkDetails.network,
    );
    if (signal.aborted) {
      return;
    }
    const serve = (result: SwapTokenLookupResult) =>
      dispatch({
        type: "FETCH_DATA_SUCCESS",
        payload: omitHiddenFromSections(result, hiddenAssets),
      });

    // Held rows come from the caller's balances, never from a cache another
    // caller or account filled. Only the idle entry is shared across callers;
    // a search entry's yourTokens is term-filtered, so it is served as cached.
    // Popular excludes held tokens, so it is re-filtered against them too.
    const serveCached = (result: SwapTokenLookupResult) => {
      if (!isIdle) {
        serve(result);
        return;
      }
      const yourTokens = balancesToHeldRecords({
        balances,
        icons,
        tokenPrices,
      });
      const heldKeys = new Set(
        yourTokens.map((r) => swapIdentityKey(r.canonical)),
      );
      serve({
        ...result,
        sections: {
          ...result.sections,
          yourTokens,
          popular: result.sections.popular.filter(
            (r) => !heldKeys.has(swapIdentityKey(r.canonical)),
          ),
        },
      });
    };

    if (cachedResult) {
      serveCached(cachedResult);
    }

    // Token discovery (Popular + search) only exists on Mainnet / Testnet.
    // Custom / Futurenet networks degrade to held-only (permanent fallback).
    const supportsDiscovery =
      isMainnet(networkDetails) || isTestnet(networkDetails);

    if (!supportsDiscovery) {
      serve(
        buildSwapSections({
          searchTerm,
          balances,
          networkDetails,
          icons,
          tokenPrices,
          isFallback: true,
        }),
      );
      return;
    }

    // Read the verified token-list cache from the Redux store (mirrors useAssetLookup).
    let assetsListsData: AssetListResponse[] = tokensListsSelector(
      store.getState(),
    );
    if (!assetsListsData?.length) {
      assetsListsData = await getCombinedAssetListData({
        networkDetails,
        assetsLists,
        cachedAssetLists: [],
      });
      if (assetsListsData.length) {
        reduxDispatch(saveTokenLists(assetsListsData));
      }
    }

    try {
      let verifiedAssets: ManageAssetCurrency[] = [];
      let unverifiedAssets: ManageAssetCurrency[] = [];
      let popular: TrendingAsset[] = [];

      if (searchTerm.trim()) {
        // SEARCH path. A pasted contract ID is read from the backend, so any
        // token contract resolves, indexed by stellar.expert or not; a failed
        // read throws into the fallback below, unlike "not a token" (null).
        // Anything else is a stellar.expert search.
        const term = searchTerm.trim();
        const searchResults = isContractId(term)
          ? await lookupContractRow(term, publicKey, networkDetails, signal)
          : (
              ((
                await searchAsset({
                  asset: term,
                  networkDetails,
                  signal,
                })
              )?._embedded?.records as AssetSearchRecord[]) ?? []
            ).map(recordFromSearchResult);

        const split = await splitVerifiedAssetCurrency({
          networkDetails,
          assets: searchResults,
          assetsListsDetails: assetsLists,
          cachedAssetLists: assetsListsData,
        });
        verifiedAssets = split.verifiedAssets;
        unverifiedAssets = split.unverifiedAssets;
      } else {
        // IDLE path: popular tokens. Cache layering (fastest first):
        //   Redux (in-session) → chrome.storage.local (cross-session) →
        //   stellar.expert trending request.
        const cachedByNetwork = popularTokensSelector(store.getState());
        const cached = cachedByNetwork[networkDetails.network];
        const isFresh =
          cached && Date.now() - cached.updatedAt < POPULAR_TOKENS_STALE_MS;

        if (isFresh) {
          popular = cached.tokens;
        } else {
          // Disk-persisted trending survives popup close, avoiding the slow
          // trending request on reopen. Falls through to the network when the
          // persisted copy is absent or stale.
          const persisted = await getPersistedPopularTokens(
            networkDetails.network,
          );
          if (persisted) {
            popular = persisted;
          } else {
            popular = await fetchTrendingAssets({ networkDetails, signal });
            if (popular.length) {
              reduxDispatch(
                savePopularTokens({ networkDetails, tokens: popular }),
              );
              await setPersistedPopularTokens(networkDetails.network, popular);
            }
          }
        }

        // Intersect popular with verified lists to compute the verified canonical set.
        // We only need the verified set here — the intersection happens inside
        // buildSwapSections which checks verifiedKeys by canonical.
        const popularAsCurrency: ManageAssetCurrency[] = popular.map((p) => ({
          code: p.code,
          issuer: p.issuer,
          contract: p.contract,
          domain: p.domain,
        }));
        const split = await splitVerifiedAssetCurrency({
          networkDetails,
          assets: popularAsCurrency,
          assetsListsDetails: assetsLists,
          cachedAssetLists: assetsListsData,
        });
        verifiedAssets = split.verifiedAssets;
      }

      let payload = withRowIcons(
        buildSwapSections({
          searchTerm,
          balances,
          networkDetails,
          icons,
          tokenPrices,
          popular,
          verifiedAssets,
          unverifiedAssets,
        }),
        iconsSelector(store.getState()),
        assetsListsData,
      );

      // A newer lookup (the user typed again or cleared the box) may have
      // superseded this one. Some awaits above don't honor the AbortSignal
      // (splitVerifiedAssetCurrency), so a superseded call can still reach here
      // and commit its stale sections over the current render — the "Your
      // tokens" flash. The guard below drops it before dispatch.
      // Non-held candidates to scan with Blockaid (mainnet only; testnet has
      // no Blockaid).
      const scanCandidates = isBlockaidEnabled(networkDetails)
        ? [
            ...payload.sections.popular,
            ...payload.sections.verified,
            ...payload.sections.unverified,
          ].filter((r) => r.issuer)
        : [];

      // Decorate the given payload's scannable sections from a scan map.
      const decorateSections = (
        p: SwapTokenLookupResult,
        scanResults: Record<string, BlockAidScanAssetResult>,
        skipUnscanned: boolean,
      ): SwapTokenLookupResult => ({
        ...p,
        sections: {
          yourTokens: p.sections.yourTokens,
          popular: mergeScanResults({
            rows: p.sections.popular,
            scanResults,
            networkDetails,
            skipUnscanned,
          }),
          verified: mergeScanResults({
            rows: p.sections.verified,
            scanResults,
            networkDetails,
            skipUnscanned,
          }),
          unverified: mergeScanResults({
            rows: p.sections.unverified,
            scanResults,
            networkDetails,
            skipUnscanned,
          }),
        },
      });

      const assetScanCache = getAssetScanCacheForNetwork(
        networkDetails.network,
      );

      // First paint: decorate from any already-cached verdicts so re-entry and
      // overlapping searches show badges immediately instead of flashing
      // undecorated. Only rows present in the cache are stamped (skipUnscanned).
      if (scanCandidates.length) {
        const cachedSeed: Record<string, BlockAidScanAssetResult> = {};
        for (const row of scanCandidates) {
          const cached = assetScanCache.get(`${row.code}-${row.issuer}`);
          if (cached) {
            cachedSeed[`${row.code}-${row.issuer}`] = cached;
          }
        }
        if (Object.keys(cachedSeed).length) {
          payload = decorateSections(payload, cachedSeed, true);
        }
      }

      if (signal.aborted) {
        return;
      }

      serve(payload);

      // Bulk-scan only the candidates not already cached this session, in
      // parallel chunks. Cached verdicts seed the result map so the full
      // decoration below is complete even when nothing needs re-scanning.
      if (scanCandidates.length) {
        const scanResults: Record<string, BlockAidScanAssetResult> = {};
        const toScan: SwapTokenRecord[] = [];
        for (const row of scanCandidates) {
          const id = `${row.code}-${row.issuer}`;
          const cached = assetScanCache.get(id);
          if (cached) {
            scanResults[id] = cached;
          } else {
            toScan.push(row);
          }
        }

        const chunks: SwapTokenRecord[][] = [];
        for (let i = 0; i < toScan.length; i += MAX_ASSETS_TO_SCAN) {
          chunks.push(toScan.slice(i, i + MAX_ASSETS_TO_SCAN));
        }
        const bulks = await Promise.all(
          chunks.map((chunk) =>
            scanAssetBulk(
              chunk.map((r) => `${r.code}-${r.issuer}`),
              networkDetails,
              signal,
            ),
          ),
        );
        for (const bulk of bulks) {
          if (bulk?.results) {
            Object.assign(scanResults, bulk.results);
            // Populate the per-asset cache for instant warm re-entry + pick-time
            // verdict recovery. Skip entries with no result_type (transiently
            // unscannable) so they're retried on re-entry rather than frozen.
            for (const [id, scan] of Object.entries(bulk.results)) {
              if (scan && "result_type" in scan && scan.result_type) {
                assetScanCache.set(id, scan);
              }
            }
          }
        }

        if (Object.keys(scanResults).length) {
          payload = decorateSections(payload, scanResults, false);
          // Same guard as the first dispatch: don't repaint a superseded
          // lookup's Blockaid-decorated sections over the current one.
          if (signal.aborted) {
            return;
          }
          serve(payload);
        }
      }

      // Cache the fully-decorated result for instant repaint + stale-serve:
      // idle keyed by network, search keyed by network + normalized term.
      if (isIdle) {
        swapIdleResultCacheByNetwork.set(networkDetails.network, payload);
      } else {
        setCachedSearchResult(networkDetails.network, normalizedTerm, payload);
      }
    } catch (e) {
      if (signal.aborted) {
        // Cancelled — silently ignore (another call is already in flight)
        return;
      }
      // The Error itself, not an interpolated string — see the note in
      // useAssetLookup.
      captureException(e, {
        tags: { operation: "swapTokenLookup" },
        extra: {
          network: networkDetails.network,
          lookup: isIdle ? "popular" : "search",
        },
      });
      // Serve the last good cached result (idle or this search term) on a
      // transient failure instead of dropping Popular to held-only; fall back
      // to held-only only when there's nothing cached.
      if (cachedResult) {
        serveCached(cachedResult);
        return;
      }
      // Graceful fallback: stellar.expert or Blockaid unreachable → held-only
      serve(
        buildSwapSections({
          searchTerm,
          balances,
          networkDetails,
          icons,
          tokenPrices,
          isFallback: true,
        }),
      );
    }
  };

  return { fetchData, state };
};
