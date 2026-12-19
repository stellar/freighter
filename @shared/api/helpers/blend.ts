import { captureException } from "@sentry/browser";

import {
  EARN_REQUEST_TIMEOUT_MS,
  isEarnSupportedPool,
} from "@shared/constants/blend";
import { NetworkDetails } from "@shared/constants/stellar";
import { fetchBackendV2 } from "./fetchBackendV2";
import { redactErrorBody } from "./redactErrorBody";
import {
  AccountPositions,
  ApiAccountPositions,
  ApiBlendBackstopRow,
  ApiBlendBorrowRow,
  ApiBlendCatalogPool,
  ApiBlendCatalogReserve,
  ApiBlendEarnAssetOption,
  ApiBlendEarnOptionsCatalog,
  ApiBlendEarnPool,
  ApiBlendPoolsCatalog,
  ApiBlendSupplyRow,
  ApiPoolPosition,
  BlendBackstopRow,
  BlendBorrowRow,
  BlendCatalogPool,
  BlendCatalogReserve,
  BlendEarnAssetOption,
  BlendEarnPool,
  BlendSupplyRow,
  PoolPosition,
} from "../types/blend";

/**
 * Clients for freighter-backend-v2's Blend endpoints.
 *
 * Every request puts its query string in `path`, never appends it downstream:
 * `authedFetch` signs the JWT's `methodAndPath` over the server's full request
 * target (pathname + search), so a query added anywhere else yields a 401.
 *
 * `networkDetails.network` is already exactly "PUBLIC" / "TESTNET" (the NETWORKS
 * enum), which is what the handler validates against. Networks outside those two
 * are rejected with a 400 — callers should gate on `isEarnSupportedNetwork`
 * rather than relying on the error.
 *
 * Earn options and the pool catalog keep only the pool Freighter supports
 * (`isEarnSupportedPool`, the Fixed pool today), so Earn never offers a pool it
 * can't deposit into. Positions keep every pool the account supplies tokens to:
 * which of them take deposits is the screens' call.
 */

/**
 * Calls a Blend endpoint and returns its `data` payload.
 *
 * A non-200, or a 200 without `data`, throws: returning undefined would break
 * the callers' return contracts, and their try/catch only handles throws. The
 * Sentry message carries the body through `redactErrorBody`, as the other v2
 * clients' messages do; the thrown error keeps the body as it is.
 *
 * A request still unanswered after `EARN_REQUEST_TIMEOUT_MS` is aborted and
 * throws, as a failed one does, so its screen leaves its loading state.
 */
const fetchBlendData = async <T>({
  label,
  ...request
}: Parameters<typeof fetchBackendV2>[0] & {
  /** What failed, for the Sentry message ("Blend pools"). */
  label: string;
}): Promise<T> => {
  const { status, body } = await fetchBackendV2({
    timeoutMs: EARN_REQUEST_TIMEOUT_MS,
    ...request,
  });

  const parsed = body as { data?: T };
  if (status !== 200 || !parsed?.data) {
    captureException(
      `Failed to fetch ${label} - ${status}: ${redactErrorBody(body)}`,
    );
    throw new Error(JSON.stringify(body));
  }

  return parsed.data;
};

/**
 * The most decimals a token's scale can have, as wallet-backend caps a
 * token's own `decimals()`. No real token comes close: an i128 amount has at
 * most 39 digits.
 */
const MAX_TOKEN_DECIMALS = 70;

/**
 * A supplied token's decimals as its pool reports them, kept only when a
 * token can have that scale: a whole number from 0 to `MAX_TOKEN_DECIMALS`.
 * Anything else reads as unknown, as a missing value does, as on mobile.
 */
const readTokenDecimals = (decimals: unknown): number | null =>
  typeof decimals === "number" &&
  Number.isInteger(decimals) &&
  decimals >= 0 &&
  decimals <= MAX_TOKEN_DECIMALS
    ? decimals
    : null;

const mapEarnPool = (pool: ApiBlendEarnPool): BlendEarnPool => ({
  id: pool.id,
  name: pool.name,
  supplyApy: pool.supply_apy,
  emissionsSupplyApr: pool.emissions_supply_apr,
  suppliedUsd: pool.supplied_usd,
});

const mapEarnAssetOption = (
  option: ApiBlendEarnAssetOption,
): BlendEarnAssetOption => ({
  assetId: option.asset_id,
  symbol: option.symbol,
  name: option.name,
  decimals: option.decimals,
  pools: (option.pools || []).map(mapEarnPool),
});

const mapCatalogReserve = (
  reserve: ApiBlendCatalogReserve,
): BlendCatalogReserve => ({
  assetId: reserve.asset_id,
  symbol: reserve.symbol,
  name: reserve.name,
  decimals: reserve.decimals,
  enabled: reserve.enabled,
  utilization: reserve.utilization,
  supplyApy: reserve.supply_apy,
  borrowApy: reserve.borrow_apy,
  emissionsSupplyApr: reserve.emissions_supply_apr,
  suppliedUsd: reserve.supplied_usd,
  borrowedUsd: reserve.borrowed_usd,
  priceUsd: reserve.price_usd,
});

const mapCatalogPool = (pool: ApiBlendCatalogPool): BlendCatalogPool => ({
  id: pool.id,
  name: pool.name,
  status: pool.status,
  suppliedUsd: pool.supplied_usd,
  borrowedUsd: pool.borrowed_usd,
  interestApy: pool.interest_apy,
  netApy: pool.net_apy,
  // Normalised to null while the backend still omits the field, so callers have
  // one "unavailable" case to render rather than two.
  backstopUsd: pool.backstop_usd ?? null,
  reserves: (pool.reserves || []).map(mapCatalogReserve),
});

const mapSupplyRow = (row: ApiBlendSupplyRow): BlendSupplyRow => ({
  assetId: row.asset_id,
  symbol: row.symbol,
  name: row.name,
  decimals: readTokenDecimals(row.decimals),
  suppliedTokens: row.supplied_tokens,
  collateralTokens: row.collateral_tokens,
  totalTokens: row.total_tokens,
  usdValue: row.usd_value,
  apy: row.apy,
  emissionsApr: row.emissions_apr,
  interestEarned: row.interest_earned,
  interestEarnedUsd: row.interest_earned_usd,
  claimableBlnd: row.claimable_blnd,
  claimableUsd: row.claimable_usd,
  priceUsd: row.price_usd,
});

const mapBorrowRow = (row: ApiBlendBorrowRow): BlendBorrowRow => ({
  assetId: row.asset_id,
  symbol: row.symbol,
  name: row.name,
  decimals: row.decimals,
  borrowedTokens: row.borrowed_tokens,
  usdValue: row.usd_value,
  apy: row.apy,
  emissionsApr: row.emissions_apr,
  priceUsd: row.price_usd,
});

const mapBackstopRow = (row: ApiBlendBackstopRow): BlendBackstopRow => ({
  poolId: row.pool_id,
  poolName: row.pool_name,
  shares: row.shares,
  lpTokens: row.lp_tokens,
  usdValue: row.usd_value,
  claimableBlnd: row.claimable_blnd,
  claimableUsd: row.claimable_usd,
  q4w: (row.q4w || []).map((entry) => ({
    amount: entry.amount,
    lpTokens: entry.lp_tokens,
    usdValue: entry.usd_value,
    expiration: entry.expiration,
  })),
});

const mapPoolPosition = (position: ApiPoolPosition): PoolPosition => ({
  protocol: position.protocol,
  id: position.id,
  name: position.name ?? null,
  netUsd: position.net_usd ?? null,
  suppliedUsd: position.supplied_usd ?? null,
  borrowedUsd: position.borrowed_usd ?? null,
  netApy: position.net_apy ?? null,
  // Left undefined rather than defaulted to empty arrays: absent detail is
  // unknown, while detail holding nothing is a pool the account has left
  // (see suppliesTokens).
  blend: position.blend
    ? {
        supply: (position.blend.supply || []).map(mapSupplyRow),
        borrow: (position.blend.borrow || []).map(mapBorrowRow),
      }
    : undefined,
});

/**
 * Assets that can be deposited into a Blend pool, with each pool's headline
 * rate. Only the supported pool's offers are kept, and an asset with no offer
 * left is dropped, so the Choose Token screen and the Positions empty state's
 * "Earn up to" only count rates Freighter can deposit at.
 *
 * The Choose Token screen's badge shows `supply_apy` alone, without BLND
 * emissions.
 */
export const getBlendEarnOptions = async ({
  networkDetails,
}: {
  networkDetails: NetworkDetails;
}): Promise<BlendEarnAssetOption[]> => {
  const data = await fetchBlendData<ApiBlendEarnOptionsCatalog>({
    method: "GET",
    path: `/protocols/blend/earn-options?network=${networkDetails.network}`,
    label: "Blend earn options",
  });

  return (data.options || [])
    .map(mapEarnAssetOption)
    .map((option) => ({
      ...option,
      pools: option.pools.filter((pool) =>
        isEarnSupportedPool(pool.id, networkDetails),
      ),
    }))
    .filter((option) => option.pools.length > 0);
};

/**
 * The pool catalog, narrowed to the supported pool. Used for the pool details
 * sheet's Supplied / Borrowed / Backstop rows, and for the pool's status,
 * which says whether it takes deposits.
 */
export const getBlendPools = async ({
  networkDetails,
}: {
  networkDetails: NetworkDetails;
}): Promise<BlendCatalogPool[]> => {
  const data = await fetchBlendData<ApiBlendPoolsCatalog>({
    method: "GET",
    path: `/protocols/blend/pools?network=${networkDetails.network}`,
    label: "Blend pools",
  });

  return (data.pools || [])
    .map(mapCatalogPool)
    .filter((pool) => isEarnSupportedPool(pool.id, networkDetails));
};

/** An account with no positions: what a missing entry, or a gated read, returns. */
export const emptyAccountPositions = (address: string): AccountPositions => ({
  address,
  totalValueUsd: null,
  netApy: null,
  positions: [],
  backstop: [],
});

/**
 * Whether the account supplies any token to a pool. Positions show supplied
 * tokens only, so a pool it supplies nothing to has nothing to show, as on
 * mobile: one it only borrows from, or one it has fully left (the indexer
 * keeps such a pool, and the backend drops its emptied rows but not the
 * pool). A pool with no detail at all is kept: what it holds is unknown, not
 * nothing.
 */
const suppliesTokens = (position: PoolPosition) =>
  !position.blend || position.blend.supply.length > 0;

/**
 * The account's Blend positions in every pool, leaving out the pools the
 * account supplies nothing to. Rows from any other protocol are left out too:
 * the screens show every row as a Blend pool. Backstop rows are kept as they
 * come. Which pools take deposits is the screens' call (`isEarnSupportedPool`),
 * not this client's.
 * The account-level `totalValueUsd` and `netApy` cover every pool the indexer
 * tracks; nothing reads them.
 *
 * Powers the Home Positions tab, and the deposit screen's "before" balance
 * through `getBlendSuppliedTokens` below. This is the one client for the
 * endpoint.
 *
 * The endpoint is a batch keyed by address; we always ask for one and unwrap it.
 * An account unknown to the indexer still gets an entry with empty `positions`,
 * so an empty result is a legitimate answer rather than an error.
 */
export const getBlendPositions = async ({
  publicKey,
  networkDetails,
}: {
  publicKey: string;
  networkDetails: NetworkDetails;
}): Promise<AccountPositions> => {
  const byAddress = await getBlendPositionsBatch({
    publicKeys: [publicKey],
    networkDetails,
  });
  return byAddress[publicKey];
};

/**
 * Several accounts' positions in one request, keyed by address, each read as
 * `getBlendPositions` reads one. An address the reply leaves out gets no
 * positions, as an account unknown to the indexer does.
 */
export const getBlendPositionsBatch = async ({
  publicKeys,
  networkDetails,
}: {
  publicKeys: string[];
  networkDetails: NetworkDetails;
}): Promise<Record<string, AccountPositions>> => {
  const data = await fetchBlendData<ApiAccountPositions[]>({
    method: "POST",
    path: `/accounts/positions?network=${networkDetails.network}`,
    body: JSON.stringify({ addresses: publicKeys }),
    label: "Blend positions",
  });

  const entries = new Map(data.map((entry) => [entry.address, entry]));
  return Object.fromEntries(
    publicKeys.map((publicKey) => {
      const entry = entries.get(publicKey);
      if (!entry) {
        return [publicKey, emptyAccountPositions(publicKey)];
      }
      return [
        publicKey,
        {
          address: entry.address,
          totalValueUsd: entry.total_value_usd ?? null,
          netApy: entry.net_apy ?? null,
          positions: (entry.positions || [])
            .filter((position) => position.protocol === "blend")
            .map(mapPoolPosition)
            .filter(suppliesTokens),
          backstop: (entry.backstop || []).map(mapBackstopRow),
        },
      ];
    }),
  );
};

/**
 * The account's existing supplied balance for one (pool, asset), in raw token
 * units. This is the "before" side of the Review screen's `0.00 -> 500.00`.
 *
 * A fresh read through `getBlendPositions`, never the Home cache: the deposit
 * screen has to show the balance as it is now.
 *
 * Reads `totalTokens` — the sum of the plain-supply and collateral buckets.
 * Deposits use SupplyCollateral, so the balance lands in `collateralTokens` and
 * reading `suppliedTokens` would always report zero.
 *
 * Returns "0" for an account with no position, which is indistinguishable by
 * design from an account unknown to the indexer.
 *
 * Callers should treat a rejection as non-fatal and render the "after" value
 * alone — a stale before-value must never block a deposit.
 */
export const getBlendSuppliedTokens = async ({
  publicKey,
  poolId,
  assetId,
  networkDetails,
}: {
  publicKey: string;
  poolId: string;
  assetId: string;
  networkDetails: NetworkDetails;
}): Promise<string> => {
  const { positions } = await getBlendPositions({ publicKey, networkDetails });

  const supplyRow = positions
    .find((position) => position.id === poolId)
    ?.blend?.supply.find((row) => row.assetId === assetId);

  return supplyRow?.totalTokens || "0";
};
