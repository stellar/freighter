import BigNumber from "bignumber.js";
import { TFunction } from "i18next";

import {
  SimulatedStateChange,
  SimulatedToken,
  StateChangeVariant,
} from "@shared/api/types/state-changes";
import { truncatedPublicKey } from "helpers/stellar";
import { TX_SEND_MAX } from "popup/constants/transaction";
import { CLASSIC_ASSET_DECIMALS } from "popup/helpers/soroban";

import {
  OwnAccount,
  StateChangeGroup,
  StateChangeRow,
  StateChangeRowLayout,
  StateChangeTone,
  StateChangeValue,
  TokenLegitimacy,
} from "../types";
import { formatTokenForDisplay, toWholeUnits } from "./format";
import { getTokenDisplayCode, makeAddressLabel } from "./labels";

export interface ProcessRawStateChangesParams {
  /** The rows to show, as the hook returns them. */
  changes: SimulatedStateChange[];
  tokens: Map<string, SimulatedToken>;
  /** The wallet's accounts, shown by name instead of by address. */
  ownAccounts: OwnAccount[];
  t: TFunction;
  /** The fiat value of an amount of a token, when a price is known. */
  getFiatValue?: (token: SimulatedToken, amount: BigNumber) => string | null;
  /** The mark on a token's icon, when it has one. */
  getLegitimacy?: (token: SimulatedToken) => TokenLegitimacy | undefined;
}

const ARROW = "→";

const DEBIT_REASONS = new Set(["DEBIT", "BURN"]);
const CREDIT_REASONS = new Set(["CREDIT", "MINT"]);
const SET_REASON = "SET";
const CLEAR_REASON = "CLEAR";

/** The name of an account flag, or undefined for one the app does not know. */
const flagLabel = (flag: string, t: TFunction): string | undefined => {
  switch (flag) {
    case "AUTH_REQUIRED":
      return t("Auth required");
    case "AUTH_REVOCABLE":
      return t("Auth revocable");
    case "AUTH_IMMUTABLE":
      return t("Auth immutable");
    case "AUTH_CLAWBACK_ENABLED":
      return t("Clawback enabled");
    default:
      return undefined;
  }
};

const thresholdLabel = (level: string, t: TFunction): string | undefined => {
  switch (level) {
    case "LOW":
      return t("Low", { context: "threshold" });
    case "MEDIUM":
      return t("Medium", { context: "threshold" });
    case "HIGH":
      return t("High", { context: "threshold" });
    default:
      return undefined;
  }
};

const AUTHORIZED_FLAGS = new Set([
  "AUTHORIZED",
  "AUTHORIZED_TO_MAINTAIN_LIABILITIES",
]);

/** The order of the sections, most serious first. */
enum Section {
  ACCOUNT_MERGED,
  SIGNERS,
  THRESHOLDS,
  FLAGS,
  SENT,
  RECEIVED,
  ALLOWANCES,
  TRUSTLINES,
  BALANCE_AUTHORIZATIONS,
  HOME_DOMAIN,
  DATA_ENTRIES,
}

/** Sections up to this one share the first group. The rest get a group each. */
const LAST_SHARED_SECTION = Section.RECEIVED;

interface BuiltRow {
  section: Section;
  rows: StateChangeRow[];
}

/** Text of a data entry value, which arrives as base64. */
const decodeDataValue = (value: string): string => {
  try {
    const text = Buffer.from(value, "base64").toString("utf8");
    // Bytes that are not readable text are shown as they arrived.
    // eslint-disable-next-line no-control-regex
    return /[\u0000-\u0008\u000e-\u001f�]/.test(text) ? value : text;
  } catch {
    return value;
  }
};

const valuesRow = (
  label: string,
  values: StateChangeValue[],
): StateChangeRow => ({
  layout: StateChangeRowLayout.VALUES,
  label,
  values,
});

/**
 * Turns simulated state changes into the groups a sign view shows. A row with
 * nothing to show for it is left out.
 */
export const processRawStateChanges = ({
  changes,
  tokens,
  ownAccounts,
  t,
  getFiatValue,
  getLegitimacy,
}: ProcessRawStateChangesParams): StateChangeGroup[] => {
  const addressLabel = makeAddressLabel(ownAccounts);

  const tokenCode = (token: SimulatedToken): string =>
    getTokenDisplayCode(token) || truncatedPublicKey(token.token_id);

  const resolveToken = (tokenId: string): SimulatedToken =>
    tokens.get(tokenId) ?? { token_id: tokenId, decimals: 0 };

  const addressValue = (
    address: string,
    secondary?: string,
  ): StateChangeValue => {
    const { text, isOwnAccount } = addressLabel(address);

    return {
      text,
      tone: StateChangeTone.DEFAULT,
      secondary,
      ownAccountAddress: isOwnAccount ? address : undefined,
    };
  };

  const trustlineKey = (change: {
    token_id?: string;
    liquidity_pool_id?: string;
  }): string | undefined => change.token_id ?? change.liquidity_pool_id;

  // A new trustline comes with its starting authorization, which is not a
  // change worth a row of its own.
  const addedTrustlines = new Set(
    changes.flatMap((change) =>
      change.variant === StateChangeVariant.TRUSTLINE_ADDED
        ? [trustlineKey(change)]
        : [],
    ),
  );

  /** The token of a trustline or balance authorization row. */
  const trustlineValue = (
    change: { token_id?: string; liquidity_pool_id?: string },
    secondary?: string,
  ): StateChangeValue => {
    if (!change.token_id) {
      return {
        text: t("Liquidity pool"),
        tone: StateChangeTone.DEFAULT,
        secondary,
      };
    }

    const token = resolveToken(change.token_id);

    return {
      text: tokenCode(token),
      tone: StateChangeTone.DEFAULT,
      secondary,
      token,
      legitimacy: getLegitimacy?.(token),
    };
  };

  const formatLimit = (limit: string): string => {
    const whole = toWholeUnits(limit, CLASSIC_ASSET_DECIMALS);

    return whole.isEqualTo(TX_SEND_MAX)
      ? t("Unlimited")
      : formatTokenForDisplay(whole);
  };

  const buildRow = (change: SimulatedStateChange): BuiltRow | null => {
    switch (change.variant) {
      case StateChangeVariant.BALANCE: {
        const isDebit = DEBIT_REASONS.has(change.reason);
        if (!isDebit && !CREDIT_REASONS.has(change.reason)) return null;

        const token = resolveToken(change.token_id);
        const amount = toWholeUnits(change.amount, token.decimals).abs();

        return {
          section: isDebit ? Section.SENT : Section.RECEIVED,
          rows: [
            valuesRow(isDebit ? t("You send") : t("You receive"), [
              {
                text: `${isDebit ? "-" : "+"}${formatTokenForDisplay(
                  amount,
                  tokenCode(token),
                )}`,
                tone: isDebit
                  ? StateChangeTone.NEGATIVE
                  : StateChangeTone.POSITIVE,
                secondary: getFiatValue?.(token, amount) ?? undefined,
                token,
                legitimacy: getLegitimacy?.(token),
              },
            ]),
          ],
        };
      }

      case StateChangeVariant.ACCOUNT_MERGED:
        return {
          section: Section.ACCOUNT_MERGED,
          rows: [
            valuesRow(t("Account merged"), [
              addressValue(change.destination_address, t("Destination")),
            ]),
          ],
        };

      case StateChangeVariant.SIGNER_ADDED:
        return {
          section: Section.SIGNERS,
          rows: [
            valuesRow(t("Signer added"), [
              addressValue(
                change.signer_address,
                t("Weight: {{weight}}", { weight: `${change.new_weight}` }),
              ),
            ]),
          ],
        };

      case StateChangeVariant.SIGNER_UPDATED:
        return {
          section: Section.SIGNERS,
          rows: [
            valuesRow(t("Signer updated"), [
              addressValue(
                change.signer_address,
                t("Weight: {{weight}}", {
                  weight: `${change.old_weight} ${ARROW} ${change.new_weight}`,
                }),
              ),
            ]),
          ],
        };

      case StateChangeVariant.SIGNER_REMOVED:
        return {
          section: Section.SIGNERS,
          rows: [
            valuesRow(t("Signer removed"), [
              addressValue(
                change.signer_address,
                t("Previous weight: {{weight}}", {
                  weight: `${change.old_weight}`,
                }),
              ),
            ]),
          ],
        };

      case StateChangeVariant.THRESHOLD: {
        return {
          section: Section.THRESHOLDS,
          rows: [
            valuesRow(t("Threshold updated"), [
              {
                text: `${change.old_threshold} ${ARROW} ${change.new_threshold}`,
                tone: StateChangeTone.DEFAULT,
                secondary: thresholdLabel(change.threshold, t),
              },
            ]),
          ],
        };
      }

      case StateChangeVariant.ACCOUNT_FLAGS: {
        const isSet = change.reason === SET_REASON;
        if (!isSet && change.reason !== CLEAR_REASON) return null;

        const values = change.flags
          .map((flag) => flagLabel(flag, t))
          .filter((label): label is string => label !== undefined)
          .map((text) => ({ text, tone: StateChangeTone.DEFAULT }));
        if (values.length === 0) return null;

        return {
          section: Section.FLAGS,
          rows: [
            valuesRow(isSet ? t("Flags set") : t("Flags cleared"), values),
          ],
        };
      }

      case StateChangeVariant.HOME_DOMAIN_SET:
        return {
          section: Section.HOME_DOMAIN,
          rows: [
            {
              layout: StateChangeRowLayout.STACKED,
              label: t("Home domain set"),
              text: change.home_domain,
            },
          ],
        };

      case StateChangeVariant.HOME_DOMAIN_UPDATED:
        return {
          section: Section.HOME_DOMAIN,
          rows: [
            {
              layout: StateChangeRowLayout.STACKED,
              label: t("Home domain updated"),
              text: change.new_home_domain,
            },
          ],
        };

      case StateChangeVariant.HOME_DOMAIN_CLEARED:
        return {
          section: Section.HOME_DOMAIN,
          rows: [
            {
              layout: StateChangeRowLayout.STACKED,
              label: t("Home domain removed"),
              text: change.old_home_domain,
            },
          ],
        };

      case StateChangeVariant.DATA_ENTRY_ADDED:
      case StateChangeVariant.DATA_ENTRY_UPDATED:
      case StateChangeVariant.DATA_ENTRY_REMOVED: {
        let label = t("Data entry removed");
        let value = "";
        if (change.variant === StateChangeVariant.DATA_ENTRY_ADDED) {
          label = t("Data entry added");
          value = decodeDataValue(change.value);
        } else if (change.variant === StateChangeVariant.DATA_ENTRY_UPDATED) {
          label = t("Data entry updated");
          value = `${decodeDataValue(change.old_value)} ${ARROW} ${decodeDataValue(change.new_value)}`;
        } else {
          value = decodeDataValue(change.old_value);
        }

        return {
          section: Section.DATA_ENTRIES,
          rows: [
            {
              layout: StateChangeRowLayout.DETAILS,
              label,
              pairs: [
                { label: t("Key"), text: change.name },
                { label: t("Value"), text: value },
              ],
            },
          ],
        };
      }

      case StateChangeVariant.ALLOWANCE: {
        const token = resolveToken(change.token_id);
        const amount = toWholeUnits(change.amount, token.decimals).abs();
        const spender = valuesRow(t("Spender"), [addressValue(change.spender)]);

        const allowance = amount.isZero()
          ? valuesRow(t("Allowance revoked"), [
              {
                text: tokenCode(token),
                tone: StateChangeTone.DEFAULT,
                token,
                legitimacy: getLegitimacy?.(token),
              },
            ])
          : valuesRow(t("You approve"), [
              {
                text: formatTokenForDisplay(amount, tokenCode(token)),
                tone: StateChangeTone.DEFAULT,
                secondary: getFiatValue?.(token, amount) ?? undefined,
                token,
                legitimacy: getLegitimacy?.(token),
              },
            ]);

        return { section: Section.ALLOWANCES, rows: [allowance, spender] };
      }

      case StateChangeVariant.TRUSTLINE_ADDED:
        return {
          section: Section.TRUSTLINES,
          rows: [
            valuesRow(t("Trustline added"), [
              trustlineValue(
                change,
                t("Limit: {{limit}}", { limit: formatLimit(change.limit) }),
              ),
            ]),
          ],
        };

      case StateChangeVariant.TRUSTLINE_UPDATED:
        return {
          section: Section.TRUSTLINES,
          rows: [
            valuesRow(t("Trustline updated"), [
              trustlineValue(
                change,
                t("Limit: {{limit}}", {
                  limit: `${formatLimit(change.old_limit)} ${ARROW} ${formatLimit(change.new_limit)}`,
                }),
              ),
            ]),
          ],
        };

      case StateChangeVariant.TRUSTLINE_REMOVED:
        return {
          section: Section.TRUSTLINES,
          rows: [valuesRow(t("Trustline removed"), [trustlineValue(change)])],
        };

      case StateChangeVariant.BALANCE_AUTHORIZATION: {
        const isSet = change.reason === SET_REASON;
        if (!isSet && change.reason !== CLEAR_REASON) return null;
        if (isSet && addedTrustlines.has(trustlineKey(change))) return null;
        if (
          change.flags?.length &&
          !change.flags.some((flag) => AUTHORIZED_FLAGS.has(flag))
        ) {
          return null;
        }

        return {
          section: Section.BALANCE_AUTHORIZATIONS,
          rows: [
            valuesRow(
              isSet ? t("Balance authorized") : t("Balance unauthorized"),
              [trustlineValue(change)],
            ),
          ],
        };
      }

      default:
        return null;
    }
  };

  const built = changes
    .map(buildRow)
    .filter((row): row is BuiltRow => row !== null)
    // Array.prototype.sort is stable, so rows of a section keep their order.
    .sort((a, b) => a.section - b.section);

  const groups: StateChangeGroup[] = [];
  const sharedRows: StateChangeRow[] = [];

  built.forEach(({ section, rows }) => {
    if (section > LAST_SHARED_SECTION) {
      groups.push({ key: `group-${groups.length + 1}`, rows });
      return;
    }

    rows.forEach((row) => {
      const previous = sharedRows[sharedRows.length - 1];
      // Changes of one kind are listed under one label.
      if (
        row.layout === StateChangeRowLayout.VALUES &&
        previous?.layout === StateChangeRowLayout.VALUES &&
        previous.label === row.label
      ) {
        previous.values.push(...row.values);
      } else {
        sharedRows.push(row);
      }
    });
  });

  return sharedRows.length > 0
    ? [{ key: "group-0", rows: sharedRows }, ...groups]
    : groups;
};
