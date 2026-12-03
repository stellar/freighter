import { formatEarnAmount } from "popup/components/earn/helpers/formatEarnAmount";
import {
  formatAccountUsd,
  formatRatePercent,
} from "popup/components/earn/helpers/formatPoolStats";
import { NO_FIAT_VALUE } from "popup/helpers/formatters";

/**
 * A token amount with its code, "1,218.6488 USDC", or "--" when the amount is
 * unknown (a Soroban-only token whose decimals the backend didn't report).
 */
export const formatPositionTokens = (tokens: string | null, code: string) =>
  tokens === null ? NO_FIAT_VALUE : `${formatEarnAmount(tokens)} ${code}`;

/** Whether a figure, as shown, is zero: it has no digit but 0. */
const showsZero = (figure: string) => !/[1-9]/.test(figure);

/**
 * A position's gain: "+$31.75 (2.53%)", the interest in dollars, truncated to
 * cents like every account figure, and its share of principal. The Figma
 * frames drop the "$"; the screens keep it.
 *
 * Null when the interest is unknown. A known interest with no measurable
 * share (no principal left) keeps the amount and drops the percentage.
 *
 * A loss too small to show (under a cent, and under 0.005%) reads as none,
 * "+$0.00 (0.00%)": Blend rounds a deposit's pool shares down, so a fresh
 * deposit can be worth a unit or two less than went in until interest
 * catches up, and "-$0.00" would show only the sign.
 */
export const formatPositionGain = (
  interestUsd: number | null,
  gainPercent: number | null,
): string | null => {
  if (interestUsd === null) {
    return null;
  }

  const amount = formatAccountUsd(Math.abs(interestUsd));
  const share =
    gainPercent === null
      ? null
      : `${formatRatePercent(Math.abs(gainPercent))}%`;
  const isLoss =
    interestUsd < 0 &&
    !(showsZero(amount) && (share === null || showsZero(share)));
  const sign = isLoss ? "-" : "+";

  return share === null ? `${sign}${amount}` : `${sign}${amount} (${share})`;
};

/**
 * The modifier class a gain figure takes, read off the figure as shown, so
 * its colour always matches its sign: grey when unknown (null), grey for a
 * loss ("-"), so a negative figure never reads as a green gain, and none
 * (green) otherwise.
 */
export const getGainModifier = (
  block: string,
  figure: string | null,
): string => {
  if (figure === null) {
    return ` ${block}--unknown`;
  }
  return figure.startsWith("-") ? ` ${block}--loss` : "";
};

/**
 * The pool card's gain badge: "+2.53%". Null when the share is unknown. A
 * loss too small to show reads as none, "+0.00%", as in `formatPositionGain`.
 */
export const formatGainBadge = (gainPercent: number | null): string | null => {
  if (gainPercent === null) {
    return null;
  }
  const share = `${formatRatePercent(Math.abs(gainPercent))}%`;
  return `${gainPercent < 0 && !showsZero(share) ? "-" : "+"}${share}`;
};
