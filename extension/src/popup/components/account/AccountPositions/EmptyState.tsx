import React from "react";
import BigNumber from "bignumber.js";
import { Button } from "@stellar/design-system";
import { useNavigate } from "react-router-dom";
import { useSelector } from "react-redux";
import { useTranslation } from "react-i18next";

import { isEarnSupportedNetwork } from "@shared/constants/blend";
import { ROUTES } from "popup/constants/routes";
import { EARN_SOURCE, EARN_SOURCE_KEY } from "popup/constants/earn";
import { earnDepositSelector } from "popup/ducks/remoteConfig";
import { settingsNetworkDetailsSelector } from "popup/ducks/settings";
import { navigateTo } from "popup/helpers/navigate";
import { HomeEmptyState } from "popup/components/account/HomeEmptyState";
import { formatRate } from "popup/components/earn/helpers/formatPoolStats";
import { formatAmount } from "popup/helpers/formatters";

interface EmptyStateProps {
  /** Annual projection in USD, or null when there is nothing to total. */
  projectedUsd: string | null;
  /** Best rate on offer — the fallback figure, and null when even that is unknown. */
  bestApy: number | null;
  /** Fired when the CTA is pressed, before it opens Earn (or says why not). */
  onStartEarning: () => void;
  /**
   * Set while Earn's pool is frozen: the CTA runs it, to say why, instead of
   * opening Earn.
   */
  onDepositUnavailable?: () => void;
}

/**
 * The Positions tab with nothing supplied (Figma Varial 4464:110306): Home's
 * empty card, as Tokens and Collectibles show theirs, with an "Earn up to" row.
 *
 * "Earn up to" is what the account's own depositable tokens would earn in a
 * year at each token's best rate (`projectAnnualEarnings`, already rounded to
 * cents), shown when that figure is $1.00 or more. Under $1.00, or with
 * nothing depositable held, it shows the best rate on offer instead; a figure
 * under $1.00 still shows when that rate is unknown. With neither figure known
 * the row is left out.
 *
 * The CTA follows the same flag and network gate as every entry into Earn.
 * With it off the card stays: it is informational, not an offer.
 */
export const EmptyState = ({
  projectedUsd,
  bestApy,
  onStartEarning,
  onDepositUnavailable,
}: EmptyStateProps) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const isEarnDepositEnabled = useSelector(earnDepositSelector);
  const networkDetails = useSelector(settingsNetworkDetailsSelector);
  const canDeposit =
    isEarnDepositEnabled && isEarnSupportedNetwork(networkDetails);
  const hasProjection = projectedUsd !== null || bestApy !== null;
  // "$0.00 / year" says nothing, so a figure under $1 gives way to the rate.
  const isShowingUsd =
    projectedUsd !== null &&
    (bestApy === null || new BigNumber(projectedUsd).isGreaterThanOrEqualTo(1));

  return (
    <HomeEmptyState
      title={t("Start earning")}
      description={t(
        "Put your tokens to work and earn rewards while keeping track of your positions.",
      )}
      isWide
      details={
        hasProjection && (
          <div
            className="PositionsEmpty__projection"
            data-testid="account-positions-projection"
          >
            <div className="PositionsEmpty__projection__label">
              {t("Earn up to")}
            </div>
            <div className="PositionsEmpty__projection__value">
              <span className="PositionsEmpty__projection__figure">
                {`${
                  isShowingUsd
                    ? `$${formatAmount(projectedUsd)}`
                    : formatRate(bestApy)
                } /`}
              </span>
              <span className="PositionsEmpty__projection__unit">
                {t("year on your tokens")}
              </span>
            </div>
          </div>
        )
      }
      data-testid="account-positions-empty"
    >
      {canDeposit && (
        <Button
          type="button"
          variant="secondary"
          size="lg"
          isRounded
          onClick={() => {
            onStartEarning();
            if (onDepositUnavailable) {
              onDepositUnavailable();
              return;
            }
            navigateTo(
              ROUTES.earn,
              navigate,
              `?${EARN_SOURCE_KEY}=${EARN_SOURCE.POSITIONS_EMPTY}`,
            );
          }}
          data-testid="account-positions-start-earning"
        >
          {t("Start Earning")}
        </Button>
      )}
    </HomeEmptyState>
  );
};
