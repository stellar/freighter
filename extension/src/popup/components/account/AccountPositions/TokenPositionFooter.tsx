import React from "react";
import { Button } from "@stellar/design-system";
import classnames from "classnames";
import { useTranslation } from "react-i18next";

import { EarnNotice, EarnNoticeIcon } from "popup/components/earn/EarnNotice";
import { PoolFrozenNotice } from "popup/components/earn/PoolFrozen";

/** A line about withdrawing, which takes the frozen notice's place. */
export interface TokenPositionFooterLine {
  label: string;
  onOpen: () => void;
  testId: string;
  /** Its icon; the frozen notice's alert icon when left out. */
  icon?: EarnNoticeIcon;
}

export interface TokenPositionFooterProps {
  /** Deposit is offered (flag, network, and Earn's own pool in the catalog). */
  canDeposit: boolean;
  isDepositDisabled: boolean;
  onDeposit: () => void;
  /** Today's frozen notice; null when it doesn't show (not frozen, or restricted). */
  frozenNotice: { onOpen: () => void } | null;
  /**
   * Absent: Withdraw isn't offered (the flag is off). Present whenever it is:
   * the line always, the button only with `onWithdraw`.
   */
  withdraw?: {
    onWithdraw?: () => void;
    isDisabled: boolean;
    /** Shows the button's spinner, which also disables it. */
    isLoading?: boolean;
    line: TokenPositionFooterLine | null;
  };
}

/** Whether the footer shows anything; the screen leaves its slot empty otherwise. */
export const hasTokenPositionFooter = ({
  canDeposit,
  frozenNotice,
  withdraw,
}: TokenPositionFooterProps) =>
  canDeposit ||
  Boolean(frozenNotice) ||
  Boolean(withdraw?.onWithdraw) ||
  Boolean(withdraw?.line);

/**
 * A token's position screen's pinned footer: at most one line, then Deposit
 * and Withdraw side by side, either alone across the whole width.
 *
 * The line, by precedence, is the withdraw line the screen picked, else the
 * frozen notice. The screen picks a missing trustline's line first, in any
 * pool; otherwise it passes no notice while its restricted alert says it all,
 * and a limited or unavailable line only when there is no notice.
 *
 * Withdraw is the quieter button beside an enabled Deposit, and the
 * emphasized one when Deposit is disabled or absent.
 */
export const TokenPositionFooter = (props: TokenPositionFooterProps) => {
  const { canDeposit, isDepositDisabled, onDeposit, frozenNotice, withdraw } =
    props;
  const { t } = useTranslation();

  if (!hasTokenPositionFooter(props)) {
    return null;
  }

  const getLine = () => {
    if (withdraw?.line) {
      return (
        <EarnNotice
          label={withdraw.line.label}
          onOpen={withdraw.line.onOpen}
          testId={withdraw.line.testId}
          icon={withdraw.line.icon}
        />
      );
    }
    return frozenNotice ? (
      <PoolFrozenNotice onOpen={frozenNotice.onOpen} />
    ) : null;
  };
  const line = getLine();
  const withdrawAction = withdraw?.onWithdraw
    ? {
        onClick: withdraw.onWithdraw,
        isDisabled: withdraw.isDisabled,
        isLoading: withdraw.isLoading,
      }
    : null;
  const isDepositActive = canDeposit && !isDepositDisabled;

  return (
    <div
      className={classnames("PositionScreen__footer", {
        "PositionScreen__footer--with-notice": Boolean(line),
      })}
      data-testid="token-position-footer"
    >
      {line}
      {(canDeposit || withdrawAction) && (
        <div className="PositionScreen__footer-buttons">
          {canDeposit && (
            <div className="PositionScreen__footer-button">
              <Button
                size="md"
                variant="secondary"
                isFullWidth
                isRounded
                onClick={onDeposit}
                disabled={isDepositDisabled}
                data-testid="token-position-deposit"
              >
                {t("Deposit")}
              </Button>
            </div>
          )}
          {withdrawAction && (
            <div className="PositionScreen__footer-button">
              <Button
                size="md"
                variant={isDepositActive ? "tertiary" : "secondary"}
                isFullWidth
                isRounded
                onClick={withdrawAction.onClick}
                disabled={withdrawAction.isDisabled}
                isLoading={withdrawAction.isLoading}
                data-testid="token-position-withdraw"
              >
                {t("Withdraw")}
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
