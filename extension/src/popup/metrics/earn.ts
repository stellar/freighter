import { emitMetric } from "helpers/metrics";
import { AssetIdentity, FailureCategory } from "helpers/usdVolume";
import {
  EarnSource,
  NotEnoughVariant,
  PoolDetailsTab,
  WithdrawInfoSheetKind,
} from "popup/constants/earn";
import { METRIC_NAMES } from "popup/constants/metricsNames";

/**
 * The protocol every `earn.*` event is about, so a dashboard can split Earn by
 * provider. Blend is the only one today; once a second provider exists this
 * comes from the pool the flow chose.
 */
export const EARN_PROTOCOL = "blend";

/** Emits an `earn.*` event, tagged with its protocol. */
const emitEarnMetric = (
  name: Parameters<typeof emitMetric>[0],
  props: Record<string, unknown>,
) => emitMetric(name, { ...props, protocol: EARN_PROTOCOL });

/**
 * Emitters for the Earn deposit and withdrawal funnels.
 *
 * Kept in one module — the way `send.ts` holds the Send flow's trackers — so the
 * property names each event carries are declared once and unit-testable, rather
 * than spelled out at every call site across the flows. Every emitter here takes
 * camelCase arguments and is the only place their snake_case wire names appear.
 *
 * The funnel steps carry no amount or fiat value. A deposit or withdrawal that
 * reached the network carries its USD volume on its outcome event, under the
 * names `payment.completed` and `payment.failed` use, so one `SUM(amount_usd)`
 * covers Earn too.
 *
 * `network`, `surface` and the account fields are stamped by buildCommonContext.
 */

/**
 * A deposit's USD volume, for an outcome that reached the network. A
 * withdrawal's is the same shape (`EarnWithdrawVolume`).
 */
export interface EarnDepositVolume {
  identity: AssetIdentity;
  /** The token amount deposited or withdrawn, whole units. */
  amount: number;
  /** The `amount_usd` family, from `buildSourceLegUsdProps`. */
  usdProps: Record<string, unknown>;
}

/** A withdrawal's USD volume: the deposit's fields, for the amount shown on screen. */
export type EarnWithdrawVolume = EarnDepositVolume;

const earnVolumeProps = (volume: EarnDepositVolume) => ({
  ...(volume.identity.issuer ? { asset_issuer: volume.identity.issuer } : {}),
  asset_type: volume.identity.type,
  amount: volume.amount,
  ...volume.usdProps,
});

/** Which remedy the user chose on the "Not enough X" sheet. */
export type EarnFundingAction = "buy" | "swap" | "transfer";

/**
 * Where a pool's details were opened from: the deposit screen's pool card, or
 * a supplied token on a pool's position screen (whose screen carries the pool's
 * Overview). Deliberately NOT `EarnSource`, which attributes deposits; opening
 * details is not one.
 */
export const POOL_DETAILS_SOURCE = {
  EARN_AMOUNT: "earn_amount",
  POSITION_ROW: "position_row",
} as const;

export type PoolDetailsSource =
  (typeof POOL_DETAILS_SOURCE)[keyof typeof POOL_DETAILS_SOURCE];

/**
 * What opened a frozen pool's sheet. An entry into Earn the pool turns away,
 * named as in `EARN_SOURCE`: Home's Earn tile, the Positions tab's Deposit
 * button, or its empty state's Start Earning. Or a position's notice: a pool's
 * screen (opened by its pool card) or a supplied token's (opened by its row,
 * as in `POOL_DETAILS_SOURCE`).
 */
export const POOL_FROZEN_INFO_SOURCE = {
  HOME: "home",
  POSITIONS_PILL: "positions_pill",
  POSITIONS_EMPTY: "positions_empty",
  POOL_CARD: "pool_card",
  POSITION_ROW: "position_row",
} as const;

export type PoolFrozenInfoSource =
  (typeof POOL_FROZEN_INFO_SOURCE)[keyof typeof POOL_FROZEN_INFO_SOURCE];

/**
 * Where a sheet explaining a withdrawal's limits opened: a pool's position
 * screen, a token's, the withdrawal's amount screen, or its Review.
 */
export const WITHDRAW_INFO_SOURCE = {
  POOL_SCREEN: "pool_screen",
  TOKEN_SCREEN: "token_screen",
  AMOUNT_SCREEN: "amount_screen",
  REVIEW: "review",
} as const;

export type WithdrawInfoSource =
  (typeof WITHDRAW_INFO_SOURCE)[keyof typeof WITHDRAW_INFO_SOURCE];

/** The percentage chip that is Max: the only one the Max events report. */
const MAX_PERCENT = 100;

export const trackEarnTokenSelected = ({
  assetCode,
  poolId,
  apy,
}: {
  assetCode: string;
  poolId: string;
  apy: number | null;
}) => {
  emitEarnMetric(METRIC_NAMES.earnTokenSelected, {
    asset_code: assetCode,
    pool_id: poolId,
    apy,
  });
};

/**
 * A pool-supported token the account holds none of was tapped. `variant` is the
 * set of remedies actually offered, so a drop-off can be read against what the
 * sheet made possible.
 */
export const trackEarnBalanceInsufficientShown = ({
  assetCode,
  variant,
}: {
  assetCode: string;
  variant: NotEnoughVariant;
}) => {
  emitEarnMetric(METRIC_NAMES.earnBalanceInsufficientShown, {
    asset_code: assetCode,
    variant,
  });
};

/**
 * Buy also emits `onramp.coinbase_opened` from useGetOnrampToken. That event is
 * not Earn-scoped, so the funnel needs its own step to compare the three
 * remedies against each other.
 */
export const trackEarnFundingActionSelected = ({
  assetCode,
  action,
}: {
  assetCode: string;
  action: EarnFundingAction;
}) => {
  emitEarnMetric(METRIC_NAMES.earnFundingActionSelected, {
    asset_code: assetCode,
    action,
  });
};

/**
 * A pool's details opened, and from where: the deposit screen's pool details
 * sheet, or a supplied token's screen, which holds the pool's Overview.
 */
export const trackEarnPoolDetailsOpened = ({
  poolId,
  source,
}: {
  poolId: string;
  source: PoolDetailsSource;
}) => {
  emitEarnMetric(METRIC_NAMES.earnPoolDetailsOpened, {
    pool_id: poolId,
    source,
  });
};

export const trackEarnPoolDetailsTabSelected = ({
  poolId,
  tab,
  source,
}: {
  poolId: string;
  tab: PoolDetailsTab;
  source: PoolDetailsSource;
}) => {
  emitEarnMetric(METRIC_NAMES.earnPoolDetailsTabSelected, {
    pool_id: poolId,
    tab,
    source,
  });
};

/**
 * The deposit could not cover its own network fee. Two shapes, told apart by
 * `reason`: `no_xlm` is an account with no spendable XLM at all, which gets the
 * buy/swap sheet; `fee_not_covered` is an amount that leaves less XLM than the
 * simulated resource fee, which gets an inline message asking for a smaller
 * deposit. Deliberately one event — both are the same drop-off — but the remedy
 * differs, so the funnel needs to tell them apart.
 */
export const trackEarnXlmFeeInsufficientShown = ({
  assetCode,
  reason,
}: {
  assetCode: string;
  reason: "no_xlm" | "fee_not_covered";
}) => {
  emitEarnMetric(METRIC_NAMES.earnXlmFeeInsufficientShown, {
    asset_code: assetCode,
    reason,
  });
};

export const trackEarnSimulationFailed = ({
  assetCode,
  reasonCode,
}: {
  assetCode: string;
  reasonCode: string;
}) => {
  emitEarnMetric(METRIC_NAMES.earnSimulationFailed, {
    asset_code: assetCode,
    reason_code: reasonCode,
  });
};

/**
 * A frozen pool's sheet opened, explaining why it takes no deposits.
 * `poolStatus` tells an admin freeze from a draining backstop (or a pool still
 * in setup).
 */
export const trackEarnPoolFrozenInfoOpened = ({
  poolId,
  poolStatus,
  source,
}: {
  poolId: string;
  poolStatus: string | null;
  source: PoolFrozenInfoSource;
}) => {
  emitEarnMetric(METRIC_NAMES.earnPoolFrozenInfoOpened, {
    pool_id: poolId,
    pool_status: poolStatus,
    source,
  });
};

/**
 * The Max tap on the amount screen. Called for every percentage shortcut, but
 * only 100 emits: a 25/50/75 tap is not a set-max, and an event named
 * `max_amount_selected` that also fires for partials makes anything keyed on
 * the name alone (dashboards, funnels, alerting) count partials as Max usage.
 *
 * Send and Swap gate identically (RFC #2883, D5) and so does mobile — the
 * max-amount action fires on the max tap only, on send, swap and earn alike.
 * If Earn ever needs partial-shortcut usage, add a separately named event
 * rather than widening this one.
 */
export const trackEarnPercentAmountSelected = ({
  assetCode,
  percent,
}: {
  assetCode: string;
  percent: number;
}) => {
  if (percent !== MAX_PERCENT) {
    return;
  }

  emitEarnMetric(METRIC_NAMES.earnMaxAmountSelected, {
    asset_code: assetCode,
    percent,
  });
};

/**
 * Close pressed while the deposit was still in flight — the user stopped
 * watching, not the deposit. By the time that button renders the envelope is
 * already being signed and submitted, and nothing cancels it; the submit hook's
 * continuation outlives the screen, so `deposit_completed` or `deposit_failed`
 * for the same attempt normally follows this event.
 *
 * A UX signal, then, not an outcome: how often the wait outlasts the user's
 * patience. The outcome is genuinely missing only when the popup itself is
 * closed, which kills the page before either event can be emitted.
 */
export const trackEarnDepositDismissed = ({
  assetCode,
  poolId,
}: {
  assetCode: string;
  poolId: string;
}) => {
  emitEarnMetric(METRIC_NAMES.earnDepositDismissed, {
    asset_code: assetCode,
    pool_id: poolId,
  });
};

export const trackEarnDepositCompleted = ({
  assetCode,
  poolId,
  apy,
  viaSwap,
  source,
  volume,
}: {
  assetCode: string;
  poolId: string;
  apy: number | null;
  /** The deposited balance was created by the swap branch in this same flow. */
  viaSwap: boolean;
  /** Where the flow began — Home's Earn button or a Positions tab entry. */
  source: EarnSource;
  volume?: EarnDepositVolume;
}) => {
  emitEarnMetric(METRIC_NAMES.earnDepositCompleted, {
    asset_code: assetCode,
    pool_id: poolId,
    apy,
    via_swap: viaSwap,
    source,
    ...(volume ? earnVolumeProps(volume) : {}),
  });
};

/**
 * Two emitters, split by where the failure happened: the submit hook owns its
 * own sign/submit rejections — its closure outlives the in-flight screen, so the
 * failure is still reported after the user closes it — and the Earn view owns
 * everything that fails earlier, a device-rejected signature at review being the
 * one that matters. Neither can see the other's failures, so they cannot double
 * count. Only a failure the network returned carries volume.
 */
export const trackEarnDepositFailed = ({
  assetCode,
  poolId,
  reasonCode,
  source,
  volume,
}: {
  assetCode: string;
  poolId: string;
  reasonCode: string;
  /** Where the flow began — Home's Earn button or a Positions tab entry. */
  source: EarnSource;
  volume?: EarnDepositVolume & { failureCategory: FailureCategory };
}) => {
  emitEarnMetric(METRIC_NAMES.earnDepositFailed, {
    asset_code: assetCode,
    pool_id: poolId,
    reason_code: reasonCode,
    source,
    ...(volume
      ? {
          ...earnVolumeProps(volume),
          failure_category: volume.failureCategory,
        }
      : {}),
  });
};

// -- Withdrawal ---------------------------------------------------------------
// The same events mobile sends, under the same names. A withdrawal's events
// carry the position's pool; none ties it to a rate, a swap or an entry point,
// which describe a deposit.

/**
 * The withdrawal landed. Its volume is the amount Review showed: for
 * "withdraw everything", the position, never the larger amount requested.
 */
export const trackEarnWithdrawCompleted = ({
  assetCode,
  poolId,
  volume,
}: {
  assetCode: string;
  poolId: string;
  volume?: EarnWithdrawVolume;
}) => {
  emitEarnMetric(METRIC_NAMES.earnWithdrawCompleted, {
    asset_code: assetCode,
    pool_id: poolId,
    ...(volume ? earnVolumeProps(volume) : {}),
  });
};

/**
 * The withdrawal failed, once per submission. `isLiquidityFailure`: the pool's
 * liquidity explains the refusal, as the submit hook classified it. Only a
 * failure the network returned carries volume and a category.
 */
export const trackEarnWithdrawFailed = ({
  assetCode,
  poolId,
  reasonCode,
  isLiquidityFailure,
  volume,
}: {
  assetCode: string;
  poolId: string;
  reasonCode: string;
  isLiquidityFailure: boolean;
  volume?: EarnWithdrawVolume & { failureCategory: FailureCategory };
}) => {
  emitEarnMetric(METRIC_NAMES.earnWithdrawFailed, {
    asset_code: assetCode,
    pool_id: poolId,
    reason_code: reasonCode,
    liquidity_failure: isLiquidityFailure,
    ...(volume
      ? {
          ...earnVolumeProps(volume),
          failure_category: volume.failureCategory,
        }
      : {}),
  });
};

/**
 * Close pressed while the withdrawal was in flight. As with the deposit, the
 * withdrawal goes on, and its completed or failed event normally follows.
 */
export const trackEarnWithdrawDismissed = ({
  assetCode,
  poolId,
}: {
  assetCode: string;
  poolId: string;
}) => {
  emitEarnMetric(METRIC_NAMES.earnWithdrawDismissed, {
    asset_code: assetCode,
    pool_id: poolId,
  });
};

/**
 * Called for every percentage chip, like trackEarnPercentAmountSelected; only
 * Max (MAX_PERCENT = 100) emits. `isLimited`: the pool's liquidity, not the
 * position, set what Max filled in.
 */
export const trackEarnWithdrawPercentSelected = ({
  assetCode,
  poolId,
  percent,
  isLimited,
}: {
  assetCode: string;
  poolId: string;
  percent: number;
  isLimited: boolean;
}) => {
  if (percent !== MAX_PERCENT) {
    return;
  }

  emitEarnMetric(METRIC_NAMES.earnWithdrawMaxSelected, {
    asset_code: assetCode,
    pool_id: poolId,
    limited: isLimited,
  });
};

/**
 * A sheet explaining a withdrawal's limits opened. `assetCode` is null for the
 * pool screen's alert, which speaks for all of the pool's tokens.
 */
export const trackEarnWithdrawLimitedInfoOpened = ({
  assetCode,
  poolId,
  sheet,
  source,
}: {
  assetCode: string | null;
  poolId: string;
  sheet: WithdrawInfoSheetKind;
  source: WithdrawInfoSource;
}) => {
  emitEarnMetric(METRIC_NAMES.earnWithdrawLimitedInfoOpened, {
    asset_code: assetCode,
    pool_id: poolId,
    sheet,
    source,
  });
};

/** Review opened on a warning: the pool can pay out less than the amount. */
export const trackEarnWithdrawLiquidityChangedShown = ({
  assetCode,
  poolId,
}: {
  assetCode: string;
  poolId: string;
}) => {
  emitEarnMetric(METRIC_NAMES.earnWithdrawLiquidityChangedShown, {
    asset_code: assetCode,
    pool_id: poolId,
  });
};

/**
 * A Review tap's simulation failed, whatever the tap then showed. Never sent
 * for the re-simulation that classifies a refused withdrawal.
 */
export const trackEarnWithdrawSimulationFailed = ({
  assetCode,
  poolId,
  reasonCode,
}: {
  assetCode: string;
  poolId: string;
  reasonCode: string;
}) => {
  emitEarnMetric(METRIC_NAMES.earnWithdrawSimulationFailed, {
    asset_code: assetCode,
    pool_id: poolId,
    reason_code: reasonCode,
  });
};

/**
 * The withdrawal could not cover its own network fee, told apart as the
 * deposit's is: `no_xlm` (no spendable XLM for the fee) or `fee_not_covered`
 * (spendable XLM short of the simulated fee).
 */
export const trackEarnWithdrawXlmFeeInsufficientShown = ({
  assetCode,
  poolId,
  reason,
}: {
  assetCode: string;
  poolId: string;
  reason: "no_xlm" | "fee_not_covered";
}) => {
  emitEarnMetric(METRIC_NAMES.earnWithdrawXlmFeeInsufficientShown, {
    asset_code: assetCode,
    pool_id: poolId,
    reason,
  });
};
