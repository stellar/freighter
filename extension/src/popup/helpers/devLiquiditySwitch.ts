import { isDev } from "@shared/helpers/dev";

import type { WithdrawLiquidityRead } from "popup/helpers/blendLiquidity";
import { BLEND_ERROR_INVALID_UTIL_RATE } from "popup/helpers/blendWithdraw";

/*
 * Dev builds only: the Debug page's switch for the pool liquidity Withdraw
 * reads, so every Withdraw state can be tested without a pool that is
 * actually short. Elsewhere it's inert: the mode reads "off", the setter does
 * nothing, and every read is the real one.
 *
 * To use it in an unpacked dev build, open
 * `chrome-extension://<id>/index.html#/debug` in a tab, pick a mode, then set
 * the same tab's hash to `#/`. A hash change keeps the page, and with it the
 * mode. A popup opened from the toolbar is another page and starts "off".
 */

/**
 * - off: the real read.
 * - limited: half the position, at every stage.
 * - zero: nothing, at every stage.
 * - drops_at_review: the real read on the screens; half the amount once a
 *   read knows it.
 * - refused_at_review: the real read on the screens; once a read knows the
 *   amount, it's unknown, and the withdraw simulation fails as the pool's
 *   #1207 without anything being built.
 */
export const DEV_LIQUIDITY_MODES = [
  "off",
  "limited",
  "zero",
  "drops_at_review",
  "refused_at_review",
] as const;

export type DevLiquidityMode = (typeof DEV_LIQUIDITY_MODES)[number];

/** The pool's utilization cap refusing a withdrawal, as a simulation reports it. */
export const DEV_REFUSED_SIMULATION_ERROR = `HostError: Error(Contract, #${BLEND_ERROR_INVALID_UTIL_RATE})`;

const HALF_DIVISOR = BigInt(2);
const ZERO = BigInt(0);

// Module state, never persisted: a reload turns it off.
let devLiquidityMode: DevLiquidityMode = "off";

/** The switch's mode: "off" unless `isDev`. */
export const getDevLiquidityMode = (): DevLiquidityMode =>
  isDev ? devLiquidityMode : "off";

/** Sets the switch's mode; does nothing unless `isDev`. */
export const setDevLiquidityMode = (mode: DevLiquidityMode) => {
  if (isDev) {
    devLiquidityMode = mode;
  }
};

/**
 * A liquidity read, raw units, with what the switch needs to shape it. The
 * screen stage is a screen's own read. The submit stage is any read that
 * knows the amount: the Review tap's, the re-read after #1207, and the read
 * after a failed Confirm.
 */
export type DevLiquidityRead =
  | { stage: "screen"; read: WithdrawLiquidityRead | null; total: bigint }
  | {
      stage: "submit";
      read: WithdrawLiquidityRead | null;
      total: bigint;
      amount: bigint;
    };

/** A switch value: what the app offers and what the pool can pay alike. */
const devRead = (raw: bigint): WithdrawLiquidityRead => ({
  available: raw,
  payable: raw,
});

/** The read as the switch shapes it; the read itself while the switch is off. */
export const applyDevLiquidity = (
  liquidity: DevLiquidityRead,
): WithdrawLiquidityRead | null => {
  switch (getDevLiquidityMode()) {
    case "limited":
      return devRead(liquidity.total / HALF_DIVISOR);
    case "zero":
      return devRead(ZERO);
    case "drops_at_review":
      return liquidity.stage === "submit"
        ? devRead(liquidity.amount / HALF_DIVISOR)
        : liquidity.read;
    case "refused_at_review":
      return liquidity.stage === "submit" ? null : liquidity.read;
    default:
      return liquidity.read;
  }
};

/** refused_at_review: the withdraw simulation is skipped and treated as the pool's #1207. */
export const isDevWithdrawSimulationRefused = () =>
  getDevLiquidityMode() === "refused_at_review";
