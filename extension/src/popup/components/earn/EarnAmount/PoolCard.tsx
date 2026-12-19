import React from "react";
import { Icon } from "@stellar/design-system";
import { useTranslation } from "react-i18next";

import { formatRate } from "popup/components/earn/helpers/formatPoolStats";
import { formatPoolName } from "popup/components/earn/helpers/formatPoolName";
import { PoolIcon } from "popup/components/earn/PoolIcon";

import "./PoolCard.scss";

interface PoolCardProps {
  poolName: string | null;
  /**
   * The chosen asset's headline rate, on a ribbon above the card; null when
   * there is no fresh price. Leave it out for no ribbon, as a withdrawal does.
   */
  apy?: number | null;
  /** Opens the pool details sheet. Without it the card is a plain row, with
   * no chevron. */
  onOpenDetails?: () => void;
  /** A secondary line above the name, e.g. a withdrawal's "From", in place
   * of "by Blend" under it. */
  label?: string;
}

/**
 * The deposit's destination pool, with its current rate on a ribbon above the
 * card; tapping it opens the pool details sheet. A withdrawal shows the pool
 * it comes from on the same card: labelled, with no ribbon, and nothing to
 * open.
 */
export const PoolCard = ({
  poolName,
  apy,
  onOpenDetails,
  label,
}: PoolCardProps) => {
  const { t } = useTranslation();

  const identity = (
    <>
      <PoolIcon size={40} />
      <div className="PoolCard__identity">
        {label && <div className="PoolCard__label">{label}</div>}
        <div className="PoolCard__name">{formatPoolName(poolName, t)}</div>
        {!label && <div className="PoolCard__provider">{t("by Blend")}</div>}
      </div>
    </>
  );

  return (
    <div className="PoolCard">
      {apy !== undefined && (
        <div className="PoolCard__ribbon" data-testid="earn-pool-apy">
          {t("Current APY: {{rate}}", { rate: formatRate(apy) })}
        </div>
      )}

      {onOpenDetails ? (
        <button
          type="button"
          className="PoolCard__body"
          onClick={onOpenDetails}
          data-testid="earn-pool-card"
        >
          {identity}
          <div className="PoolCard__chevron">
            <Icon.ChevronRight />
          </div>
        </button>
      ) : (
        <div
          className="PoolCard__body PoolCard__body--static"
          data-testid="earn-pool-card"
        >
          {identity}
        </div>
      )}
    </div>
  );
};
