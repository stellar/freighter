/**
 * Types for freighter-backend-v2's Blend endpoints.
 *
 * The `Api*` types mirror the Go structs in freighter-backend-v2
 * `internal/types/{blend_catalog,positions}.go` exactly, including snake_case
 * keys. The unprefixed types are the camelCase shapes the extension consumes.
 *
 * Number convention, inherited from wallet-backend and load-bearing throughout:
 * a nullable USD/APY value is `null` when it is *unavailable* — the pool oracle
 * has no fresh price (older than 24h counts as none, since the pool contract
 * itself rejects it). A genuine zero is `0`. Never coalesce `null` to `0`; the
 * UI must render it as unknown.
 *
 * On-chain token amounts are full-precision integer strings in the asset's
 * smallest unit — scale by `decimals` for display, never parse to Number.
 */

/* -------------------------------------------------------------------------- */
/* GET /protocols/blend/earn-options                                          */
/* -------------------------------------------------------------------------- */

export interface ApiBlendEarnPool {
  id: string;
  name: string | null;
  supply_apy: number | null;
  emissions_supply_apr: number | null;
  supplied_usd: number | null;
}

export interface ApiBlendEarnAssetOption {
  asset_id: string;
  symbol: string | null;
  name: string | null;
  decimals: number | null;
  /** Ordered by supplied USD descending (unpriced last). */
  pools: ApiBlendEarnPool[];
}

export interface ApiBlendEarnOptionsCatalog {
  options: ApiBlendEarnAssetOption[];
}

export interface BlendEarnPool {
  id: string;
  name: string | null;
  supplyApy: number | null;
  emissionsSupplyApr: number | null;
  suppliedUsd: number | null;
}

export interface BlendEarnAssetOption {
  /** The reserve's asset contract address — a SAC for every current reserve. */
  assetId: string;
  symbol: string | null;
  name: string | null;
  decimals: number | null;
  pools: BlendEarnPool[];
}

/* -------------------------------------------------------------------------- */
/* GET /protocols/blend/pools                                                 */
/* -------------------------------------------------------------------------- */

export interface ApiBlendCatalogReserve {
  asset_id: string;
  symbol: string | null;
  name: string | null;
  decimals: number | null;
  enabled: boolean;
  utilization: number | null;
  supply_apy: number | null;
  borrow_apy: number | null;
  emissions_supply_apr: number | null;
  supplied_usd: number | null;
  borrowed_usd: number | null;
  price_usd: number | null;
}

export interface ApiBlendCatalogPool {
  id: string;
  name: string | null;
  status: string | null;
  supplied_usd: number | null;
  borrowed_usd: number | null;
  interest_apy: number | null;
  net_apy: number | null;
  /**
   * Optional, unlike its siblings: the backend does not serve this field yet.
   * wallet-backend's GraphQL has it (`BlendPool.backstopUsd`) but the v2
   * backend's pool mapper drops it, so it arrives absent rather than null.
   * Absent and null both mean "unavailable" to the UI.
   */
  backstop_usd?: number | null;
  reserves: ApiBlendCatalogReserve[];
}

export interface ApiBlendPoolsCatalog {
  pools: ApiBlendCatalogPool[];
}

export interface BlendCatalogReserve {
  assetId: string;
  symbol: string | null;
  name: string | null;
  decimals: number | null;
  /** The reserve's own on/off flag, independent of pool status. */
  enabled: boolean;
  utilization: number | null;
  supplyApy: number | null;
  borrowApy: number | null;
  emissionsSupplyApr: number | null;
  suppliedUsd: number | null;
  borrowedUsd: number | null;
  priceUsd: number | null;
}

export interface BlendCatalogPool {
  id: string;
  name: string | null;
  /**
   * Upstream enum name: ADMIN_ACTIVE, ACTIVE, ADMIN_ON_ICE, ON_ICE,
   * ADMIN_FROZEN, FROZEN, SETUP. The first four accept deposits. Null until the
   * pool's config has been ingested.
   */
  status: string | null;
  suppliedUsd: number | null;
  borrowedUsd: number | null;
  /** Supplied-USD-weighted supply rate, interest only. */
  interestApy: number | null;
  /** As `interestApy`, plus BLND emissions. Supply-side, not netted against borrow. */
  netApy: number | null;
  /**
   * USD value of this pool's own backstop deposit — its share of the Comet
   * BLND:USDC LP, priced at the LP rate — not the backstop module's total, and
   * not the account's own backstop position (see `ApiBlendBackstopRow`).
   *
   * Null while the field is unserved or unpriceable; `0` is a real zero, for a
   * pool with no backstop deposits.
   */
  backstopUsd: number | null;
  reserves: BlendCatalogReserve[];
}

/* -------------------------------------------------------------------------- */
/* POST /accounts/positions                                                   */
/* -------------------------------------------------------------------------- */

export interface ApiBlendSupplyRow {
  asset_id: string;
  symbol: string | null;
  name: string | null;
  decimals: number | null;
  /** Plain-supply portion, collateral portion, and their sum. All raw units. */
  supplied_tokens: string;
  collateral_tokens: string;
  total_tokens: string;
  usd_value: number | null;
  apy: number | null;
  emissions_apr: number | null;
  interest_earned: string;
  interest_earned_usd: number | null;
  claimable_blnd: string;
  claimable_usd: number | null;
  price_usd: number | null;
}

export interface ApiBlendBorrowRow {
  asset_id: string;
  symbol: string | null;
  name: string | null;
  decimals: number | null;
  borrowed_tokens: string;
  usd_value: number | null;
  apy: number | null;
  emissions_apr: number | null;
  price_usd: number | null;
}

export interface ApiBlendQ4WRow {
  amount: string;
  lp_tokens: string;
  usd_value: number | null;
  /** Unix seconds. */
  expiration: number;
}

export interface ApiBlendBackstopRow {
  pool_id: string;
  pool_name: string | null;
  shares: string;
  lp_tokens: string;
  usd_value: number | null;
  claimable_blnd: string;
  claimable_usd: number | null;
  q4w: ApiBlendQ4WRow[];
}

export interface ApiBlendPositionDetail {
  supply: ApiBlendSupplyRow[];
  borrow: ApiBlendBorrowRow[];
}

export interface ApiPoolPosition {
  protocol: string;
  /** The pool's contract address. */
  id: string;
  name: string | null;
  net_usd: number | null;
  supplied_usd: number | null;
  borrowed_usd: number | null;
  net_apy: number | null;
  blend?: ApiBlendPositionDetail;
}

export interface ApiAccountPositions {
  address: string;
  total_value_usd: number | null;
  net_apy: number | null;
  /** Always non-nil; empty for accounts with no positions or unknown upstream. */
  positions: ApiPoolPosition[];
  backstop: ApiBlendBackstopRow[];
}

export interface BlendSupplyRow {
  assetId: string;
  symbol: string | null;
  name: string | null;
  decimals: number | null;
  /** Plain-supply portion, collateral portion, and their sum. All raw units. */
  suppliedTokens: string;
  collateralTokens: string;
  totalTokens: string;
  usdValue: number | null;
  apy: number | null;
  /** 0 means no emissions stream; null means an active stream that cannot be priced. */
  emissionsApr: number | null;
  /**
   * Interest held in what is still supplied, raw token units. A withdrawal
   * takes its share with it; a full withdrawal resets it to 0.
   */
  interestEarned: string;
  interestEarnedUsd: number | null;
  claimableBlnd: string;
  claimableUsd: number | null;
  priceUsd: number | null;
}

export interface BlendBorrowRow {
  assetId: string;
  symbol: string | null;
  name: string | null;
  decimals: number | null;
  borrowedTokens: string;
  usdValue: number | null;
  apy: number | null;
  emissionsApr: number | null;
  priceUsd: number | null;
}

export interface BlendQ4WRow {
  amount: string;
  lpTokens: string;
  usdValue: number | null;
  /** Unix seconds. */
  expiration: number;
}

export interface BlendBackstopRow {
  poolId: string;
  poolName: string | null;
  /** Active (non-queued) shares, raw units. */
  shares: string;
  /** The whole deposit including queued withdrawals, raw units. */
  lpTokens: string;
  usdValue: number | null;
  claimableBlnd: string;
  claimableUsd: number | null;
  q4w: BlendQ4WRow[];
}

export interface BlendPositionDetail {
  supply: BlendSupplyRow[];
  borrow: BlendBorrowRow[];
}

export interface PoolPosition {
  /** "blend" for every pool today; the field exists so more protocols are additive. */
  protocol: string;
  /** The pool's contract address. */
  id: string;
  name: string | null;
  /** Supplied minus borrowed. */
  netUsd: number | null;
  suppliedUsd: number | null;
  borrowedUsd: number | null;
  netApy: number | null;
  /** Absent for a protocol other than Blend, or before the detail is ingested. */
  blend?: BlendPositionDetail;
}

export interface AccountPositions {
  address: string;
  /**
   * Sum of every pool's netUsd, including pools left out of `positions` —
   * null if ANY pool is null.
   */
  totalValueUsd: number | null;
  /** Supplied-USD-weighted mean across every pool, as above. */
  netApy: number | null;
  positions: PoolPosition[];
  backstop: BlendBackstopRow[];
}
