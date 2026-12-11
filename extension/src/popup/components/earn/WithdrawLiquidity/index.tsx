import React from "react";
import { Icon } from "@stellar/design-system";
import { TFunction } from "i18next";
import { useTranslation } from "react-i18next";

import {
  InfoBottomSheet,
  InfoSheetContent,
} from "popup/components/InfoBottomSheet";
import { WithdrawInfoSheetKind } from "popup/constants/earn";
import { NO_FIAT_VALUE } from "popup/helpers/formatters";

import "./styles.scss";

interface SheetCopy {
  title: string;
  intro: string;
  /** Set apart from `rest`, which runs on from it. */
  lead: string;
  rest: string;
}

// Each string a literal `t()` call, for the translations build to find.
const SHEET_COPY: Record<WithdrawInfoSheetKind, (t: TFunction) => SheetCopy> = {
  limited: (t) => ({
    title: t("Why is my withdrawal limited?"),
    intro: t(
      "The pool is currently experiencing high borrowing demand, limiting how much you can withdraw.",
    ),
    lead: t("Your remaining balance continues to earn interest."),
    rest: t(
      "More funds become available as borrowers repay loans or new deposits are made.",
    ),
  }),
  unavailable: (t) => ({
    title: t("Why can't I withdraw?"),
    intro: t(
      "The pool is currently experiencing high borrowing demand, leaving no liquidity available for withdrawals.",
    ),
    lead: t("Your deposited funds continue to earn interest."),
    rest: t(
      "Withdrawals become available as borrowers repay loans or others deposit into the pool.",
    ),
  }),
  restricted: (t) => ({
    title: t("Why are deposits and withdrawals restricted?"),
    intro: t("This pool is currently frozen and isn't accepting new deposits."),
    lead: t("You can still withdraw a portion of your existing deposits,"),
    rest: t("subject to available liquidity."),
  }),
  restricted_unavailable: (t) => ({
    title: t("Why can't I deposit or withdraw?"),
    intro: t("This pool is currently frozen and isn't accepting new deposits."),
    lead: t("Withdrawals are also unavailable"),
    rest: t(
      "due to insufficient liquidity. New deposits may resume once the pool is unfrozen, and withdrawals depend on available liquidity.",
    ),
  }),
};

/** A withdrawal sheet's title, which also names it where a link opens it. */
export const getWithdrawInfoSheetTitle = (
  kind: WithdrawInfoSheetKind,
  t: TFunction,
): string => SHEET_COPY[kind](t).title;

interface WithdrawInfoSheetContentProps {
  kind: WithdrawInfoSheetKind;
  /**
   * limited / unavailable only: display strings with the code, e.g.
   * "500.12 USDC". Unknown reads "--".
   */
  totalText?: string;
  availableText?: string;
  onClose: () => void;
  /** In flow, inside a host's own sheet, rather than in a SlideupModal. */
  isInline?: boolean;
}

/** The props both renderings give InfoSheetContent. */
const getSheetProps = (kind: WithdrawInfoSheetKind, t: TFunction) => ({
  title: getWithdrawInfoSheetTitle(kind, t),
  actionLabel: t("Got it"),
  actionSize: "md" as const,
  "data-testid": `withdraw-info-sheet-${kind}`,
  closeTestId: "withdraw-info-sheet-close",
  actionTestId: "withdraw-info-sheet-action",
});

const AmountRow = ({
  label,
  value,
  testId,
}: {
  label: string;
  value: string | undefined;
  testId: string;
}) => (
  <div className="WithdrawInfoSheet__row">
    <span>{label}</span>
    <span className="WithdrawInfoSheet__value" data-testid={testId}>
      {value ?? NO_FIAT_VALUE}
    </span>
  </div>
);

const WithdrawInfoSheetBody = ({
  kind,
  totalText,
  availableText,
}: Pick<
  WithdrawInfoSheetContentProps,
  "kind" | "totalText" | "availableText"
>) => {
  const { t } = useTranslation();
  const { intro, lead, rest } = SHEET_COPY[kind](t);
  // The restricted sheets are about the pool, not one token's figures.
  const hasAmounts = kind === "limited" || kind === "unavailable";

  return (
    <div className="WithdrawInfoSheet">
      <div>{intro}</div>
      {hasAmounts && (
        <div className="WithdrawInfoSheet__amounts">
          <AmountRow
            label={t("Total position")}
            value={totalText}
            testId="withdraw-info-sheet-total"
          />
          <AmountRow
            label={t("Available to withdraw")}
            value={availableText}
            testId="withdraw-info-sheet-available"
          />
        </div>
      )}
      <div>
        <span className="InfoSheet__emphasis">{lead}</span> {rest}
      </div>
    </div>
  );
};

/**
 * Why a token can be withdrawn only in part, or not at all, alone or in a
 * frozen pool, and what that means for the funds that stay. The limited and
 * unavailable sheets also show the position and what can be withdrawn of it
 * now. Its one button, Got it, only closes it. A "Learn more" link is left
 * out until it has somewhere to go, as on the frozen-pool sheet.
 */
export const WithdrawInfoSheetContent = ({
  kind,
  totalText,
  availableText,
  onClose,
  isInline,
}: WithdrawInfoSheetContentProps) => {
  const { t } = useTranslation();

  return (
    <InfoSheetContent
      {...getSheetProps(kind, t)}
      onClose={onClose}
      isInline={isInline}
    >
      <WithdrawInfoSheetBody
        kind={kind}
        totalText={totalText}
        availableText={availableText}
      />
    </InfoSheetContent>
  );
};

/** {@link WithdrawInfoSheetContent} in its own slide-up sheet. */
export const WithdrawInfoSheet = ({
  isOpen,
  kind,
  totalText,
  availableText,
  onClose,
  isInline,
}: WithdrawInfoSheetContentProps & { isOpen: boolean }) => {
  const { t } = useTranslation();

  return (
    <InfoBottomSheet
      {...getSheetProps(kind, t)}
      isOpen={isOpen}
      onClose={onClose}
      isInline={isInline}
    >
      <WithdrawInfoSheetBody
        kind={kind}
        totalText={totalText}
        availableText={availableText}
      />
    </InfoBottomSheet>
  );
};

interface WithdrawAlertProps {
  title: string;
  body: string;
  /** What a tap opens, e.g. "View details"; the whole alert takes the tap. */
  linkLabel?: string;
  onOpen: () => void;
  /** On the alert; its title takes `-title`, its body `-body`, its link `-link`. */
  testId: string;
  /** The Review's link sits on its own line under the body; the token alerts' "View details" is inline. */
  isLinkBelow?: boolean;
}

/**
 * A position's warning: an amber card with the warning icon and an amber
 * title on one row, the body under them across the card's width, and an
 * optional link, run on from the body in blue or on a line of its own in
 * amber. The whole alert is one button, so a tap anywhere on it opens what
 * the link names, e.g. the sheet that explains a restricted pool.
 */
export const WithdrawAlert = ({
  title,
  body,
  linkLabel,
  onOpen,
  testId,
  isLinkBelow = false,
}: WithdrawAlertProps) => {
  const link = linkLabel ? (
    <span
      className={`WithdrawAlert__link${
        isLinkBelow ? " WithdrawAlert__link--below" : ""
      }`}
      data-testid={`${testId}-link`}
    >
      {linkLabel}
    </span>
  ) : null;

  return (
    <button
      type="button"
      className="WithdrawAlert"
      onClick={onOpen}
      data-testid={testId}
    >
      <span className="WithdrawAlert__content">
        <span className="WithdrawAlert__title" data-testid={`${testId}-title`}>
          <span className="WithdrawAlert__icon">
            <Icon.AlertCircle />
          </span>
          {title}
        </span>
        <span className="WithdrawAlert__body" data-testid={`${testId}-body`}>
          {body}
          {link && !isLinkBelow && <> {link}</>}
        </span>
      </span>
      {isLinkBelow && link}
    </button>
  );
};
