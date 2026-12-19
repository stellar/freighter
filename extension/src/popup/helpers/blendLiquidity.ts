import { captureException } from "@sentry/browser";

import { EARN_REQUEST_TIMEOUT_MS } from "@shared/constants/blend";
import { NetworkDetails } from "@shared/constants/stellar";
import { getSdk } from "@shared/helpers/stellar";
import { simulateTransaction } from "@shared/api/internal";
import { withTimeout } from "popup/helpers/withTimeout";

/** A Blend reserve's accounting, in raw units (the rates carry 12 decimals). */
export interface BlendReserveData {
  bRate: bigint;
  bSupply: bigint;
  dRate: bigint;
  dSupply: bigint;
}

/**
 * A token's liquidity in a pool, raw units. `available` is what the app
 * offers: what the screens show and size, and what a tap or a failed Confirm
 * stores. `payable` is what the pool could pay out in this ledger, used only
 * to tell whether an amount still fits.
 */
export interface WithdrawLiquidityRead {
  available: bigint;
  payable: bigint;
}

export type WithdrawLiquidityState = "normal" | "limited" | "unavailable";

/**
 * An ScVal as v1's /simulate-tx sends it: the JSON form the backend's
 * stellar-sdk gives it. Only the arms read here are listed. The shape follows
 * the backend's SDK version, so `parseReserveRetval` still takes `unknown` and
 * checks it at runtime.
 */
export type ScValJson =
  | { map: { key: ScValJson; val: ScValJson }[] }
  | { symbol: string }
  | { i128: string };

/** The part of a /simulate-tx reply the liquidity read uses. */
interface ReserveSimulationReply {
  simulationResponse?: { result?: { retval?: ScValJson } };
}

const RATE_SCALAR = BigInt("1000000000000"); // b_rate / d_rate carry 12 decimals
const UTIL_NUMERATOR = BigInt("10000000");
const UTIL_DENOMINATOR = BigInt("9999999"); // Blend's utilization rounding
const LIQUIDITY_SLACK_UNITS = BigInt(2);
// 10 ppm of what's owed: interest lowers what the pool can pay every ledger.
const DRIFT_MARGIN_DIVISOR = BigInt(100_000);
const ZERO = BigInt(0);
const ONE = BigInt(1);
const SIMULATION_SEQUENCE = "0";
const RAW_TOKENS_PATTERN = /^\d+$/;

/** A non-negative integer string as a bigint, else null. */
export const parseRawTokens = (value: unknown): bigint | null =>
  typeof value === "string" && RAW_TOKENS_PATTERN.test(value)
    ? BigInt(value)
    : null;

/** numerator / denominator rounded up; numerator >= 0, denominator > 0. */
export const ceilDiv = (numerator: bigint, denominator: bigint): bigint =>
  (numerator + denominator - ONE) / denominator;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** The `val` of the js-xdr JSON map entry whose key is the symbol `name`. */
const findMapValue = (map: unknown, name: string): unknown => {
  if (!Array.isArray(map)) {
    return undefined;
  }
  const entry = map.find(
    (item: unknown) =>
      isRecord(item) && isRecord(item.key) && item.key.symbol === name,
  );
  return isRecord(entry) ? entry.val : undefined;
};

const readI128 = (map: unknown, name: string): bigint | null => {
  const val = findMapValue(map, name);
  return isRecord(val) ? parseRawTokens(val.i128) : null;
};

/**
 * Reads `data.b_rate`, `b_supply`, `d_rate` and `d_supply` from the js-xdr
 * JSON of a `get_reserve` result. Any other shape is null.
 */
export const parseReserveRetval = (
  retval: unknown,
): BlendReserveData | null => {
  if (!isRecord(retval)) {
    return null;
  }
  const data = findMapValue(retval.map, "data");
  if (!isRecord(data)) {
    return null;
  }
  const bRate = readI128(data.map, "b_rate");
  const bSupply = readI128(data.map, "b_supply");
  const dRate = readI128(data.map, "d_rate");
  const dSupply = readI128(data.map, "d_supply");
  if (
    bRate === null ||
    bSupply === null ||
    dRate === null ||
    dSupply === null
  ) {
    return null;
  }
  return { bRate, bSupply, dRate, dSupply };
};

const atLeastZero = (value: bigint): bigint => (value > ZERO ? value : ZERO);

/**
 * A reserve's liquidity. What the pool can pay out now (`payable`) is what it
 * holds, less what it has lent. Each ledger's interest then lowers it, so what
 * the app offers (`available`) is that less 10 ppm of what borrowers owe:
 * about 5 minutes of that drift at 100% utilization. Both round against the
 * withdrawer and never go below zero.
 */
export const getReserveLiquidity = ({
  bRate,
  bSupply,
  dRate,
  dSupply,
}: BlendReserveData): WithdrawLiquidityRead => {
  const supplied = (bSupply * bRate) / RATE_SCALAR; // floor
  const owed = ceilDiv(dSupply * dRate, RATE_SCALAR);
  if (owed === ZERO) {
    return { available: supplied, payable: supplied };
  }
  const payable = atLeastZero(
    supplied -
      ceilDiv(owed * UTIL_NUMERATOR, UTIL_DENOMINATOR) -
      LIQUIDITY_SLACK_UNITS,
  );
  return {
    available: atLeastZero(payable - ceilDiv(owed, DRIFT_MARGIN_DIVISOR)),
    payable,
  };
};

/** What can be withdrawn: the position, capped by known liquidity. */
export const getWithdrawableTokens = (
  total: bigint,
  available: bigint | null | undefined,
): bigint =>
  available === null || available === undefined || available >= total
    ? total
    : available;

export const getWithdrawLiquidityState = (
  total: bigint,
  available: bigint | null | undefined,
): WithdrawLiquidityState => {
  if (available === null || available === undefined || available >= total) {
    return "normal";
  }
  return available === ZERO ? "unavailable" : "limited";
};

interface ReadBlendReserveLiquidityParams {
  poolId: string;
  assetId: string;
  publicKey: string;
  networkDetails: NetworkDetails;
}

/**
 * Reads how much of `assetId` the pool can pay out now, and what the app
 * offers of it (`getReserveLiquidity`), from the pool's own `get_reserve`,
 * simulated through the backend like the deposit's simulation. A simulation
 * needs no real account, so nothing is loaded from Horizon.
 *
 * Null means unknown: a failed or timed-out read stays silent, a reply of an
 * unexpected shape is reported once (message only).
 */
export const readBlendReserveLiquidity = async ({
  poolId,
  assetId,
  publicKey,
  networkDetails,
}: ReadBlendReserveLiquidityParams): Promise<WithdrawLiquidityRead | null> => {
  try {
    const Sdk = getSdk(networkDetails.networkPassphrase);
    const tx = new Sdk.TransactionBuilder(
      new Sdk.Account(publicKey, SIMULATION_SEQUENCE),
      {
        fee: Sdk.BASE_FEE,
        networkPassphrase: networkDetails.networkPassphrase,
      },
    )
      .addOperation(
        new Sdk.Contract(poolId).call(
          "get_reserve",
          new Sdk.Address(assetId).toScVal(),
        ),
      )
      // A read: nothing is signed, so the transaction never needs to expire.
      .setTimeout(Sdk.TimeoutInfinite)
      .build();

    const { ok, response } = await withTimeout(
      simulateTransaction({ xdr: tx.toXDR(), networkDetails }),
      EARN_REQUEST_TIMEOUT_MS,
      "Blend liquidity read",
    );
    if (!ok) {
      return null;
    }

    const reply = response as ReserveSimulationReply | undefined;
    const reserve = parseReserveRetval(
      reply?.simulationResponse?.result?.retval,
    );
    if (!reserve) {
      captureException(new Error("Unexpected get_reserve result shape"));
      return null;
    }
    return getReserveLiquidity(reserve);
  } catch {
    return null;
  }
};
