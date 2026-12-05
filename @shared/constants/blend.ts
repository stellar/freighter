import { NETWORKS, NetworkDetails } from "@shared/constants/stellar";

/**
 * The Blend v2.1 Fixed pool contract per network ("Fixed v2.1" on mainnet,
 * "Testnet v2.1" on testnet), on the v2.1 deployment's backstop.
 *
 * This is the client's pool allowlist: the Blend clients in
 * `@shared/api/helpers/blend` drop every other pool from earn options and the
 * pool catalog, whatever the backend returns, so Earn deposits only into this
 * one. The account's positions keep every pool; the screens use
 * `isEarnSupportedPool` to decide which of them take deposits. It mirrors the
 * allowlist in freighter-backend-v2 `configs/earn-pools.json`; keep the two in
 * sync.
 *
 * Networks absent from this map do not support Earn — see `isEarnSupportedNetwork`.
 */
export const BLEND_FIXED_POOL_IDS: Partial<Record<NETWORKS, string>> = {
  [NETWORKS.PUBLIC]: "CBAKAZUEJBAFA2DCGBRS2WKJT3FNIMJBHTFL76AY7XMAVEINQNNIQWAO",
  [NETWORKS.TESTNET]:
    "CB3447A446DY3USGWPIDXTNQHF5EX24XDQA2EN6TAZP62JTPBTNOA52Q",
};

export const getBlendPoolId = (networkDetails: NetworkDetails) =>
  BLEND_FIXED_POOL_IDS[networkDetails.network as NETWORKS];

/**
 * Earn is only available where we have an allowlisted pool. The backend's Blend
 * routes also reject any `?network=` outside PUBLIC/TESTNET, so gating here keeps
 * the flow to a single code path with no custom-network fallback.
 */
export const isEarnSupportedNetwork = (networkDetails: NetworkDetails) =>
  Boolean(getBlendPoolId(networkDetails));

/**
 * How long Earn waits on any one of its reads (the Blend backend routes,
 * Horizon, a simulation, a Blockaid scan) before treating it as failed, so a
 * request that never answers can't leave a screen loading forever. Mobile's
 * backend client gives up after the same 15 seconds.
 */
export const EARN_REQUEST_TIMEOUT_MS = 15_000;

/**
 * Whether a pool is one Freighter supports on this network: the allowlist
 * above. Only a supported pool takes deposits or gets the pool's Overview; the
 * account's positions in other pools are still listed.
 */
export const isEarnSupportedPool = (
  poolId: string,
  networkDetails: NetworkDetails,
) => poolId === getBlendPoolId(networkDetails);
