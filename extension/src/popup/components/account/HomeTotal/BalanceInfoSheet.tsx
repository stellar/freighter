import React, { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { Icon, Loader } from "@stellar/design-system";

import { AlertCard, AlertCardVariant } from "popup/components/AlertCard";
import { InfoBottomSheet } from "popup/components/InfoBottomSheet";
import { HomeTotalReason } from "popup/helpers/homeTotal";

import "./styles.scss";

/** The reasons that show a spinner: the ones still loading. */
const LOADING_REASONS: HomeTotalReason[] = [
  HomeTotalReason.POSITIONS_LOADING,
  HomeTotalReason.POSITIONS_UPDATING,
  HomeTotalReason.TOKENS_LOADING,
];

interface BalanceInfoSheetProps {
  isOpen: boolean;
  reasons: HomeTotalReason[];
  onClose: () => void;
}

export const BalanceInfoSheet = ({
  isOpen,
  reasons,
  onClose,
}: BalanceInfoSheetProps) => {
  const { t } = useTranslation();

  const reasonCopy: Record<HomeTotalReason, string> = {
    [HomeTotalReason.POSITIONS_LOADING]: t("Your positions are still loading."),
    [HomeTotalReason.POSITIONS_UPDATING]: t("Your positions are updating."),
    [HomeTotalReason.TOKENS_LOADING]: t("Your tokens are still loading."),
    [HomeTotalReason.POSITIONS_FAILED]: t("We couldn't load your positions."),
    [HomeTotalReason.POSITIONS_UNPRICED]: t(
      "Some of your positions don't have a price right now.",
    ),
    [HomeTotalReason.PRICES_FAILED]: t("Your token prices couldn't be loaded."),
    [HomeTotalReason.TOKENS_FAILED]: t("Your tokens couldn't be loaded."),
  };

  // Nothing is left to explain once every reason clears.
  const hasReasons = reasons.length > 0;
  useEffect(() => {
    if (isOpen && !hasReasons) {
      onClose();
    }
  }, [isOpen, hasReasons, onClose]);

  return (
    <InfoBottomSheet
      isOpen={isOpen}
      onClose={onClose}
      title={t("Balance information")}
      actionLabel={t("Got it")}
      actionSize="md"
      closeTestId="balance-info-close"
      actionTestId="balance-info-got-it"
      data-testid="balance-info-sheet"
    >
      <div className="BalanceInfoSheet">
        <p className="BalanceInfoSheet__intro">
          {t(
            "The total balance may be incomplete or inaccurate for the following reasons:",
          )}
        </p>
        <ul className="BalanceInfoSheet__reasons">
          {reasons.map((reason) => (
            <li
              key={reason}
              className="BalanceInfoSheet__reason"
              data-testid={`balance-info-reason-${reason}`}
            >
              <span className="BalanceInfoSheet__reason-icon">
                {LOADING_REASONS.includes(reason) ? (
                  <Loader size="0.875rem" />
                ) : (
                  <Icon.InfoCircle />
                )}
              </span>
              <span>{reasonCopy[reason]}</span>
            </li>
          ))}
        </ul>
        <AlertCard variant={AlertCardVariant.Neutral}>
          {t("This does not affect your actual funds.")}
        </AlertCard>
      </div>
    </InfoBottomSheet>
  );
};
