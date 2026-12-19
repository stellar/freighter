import React from "react";
import { useTranslation } from "react-i18next";

import "./styles.scss";

const PERCENTAGE_OPTIONS = [
  ["25%", 25],
  ["50%", 50],
  ["75%", 75],
] as const;

export interface PercentageButtonsProps {
  onSelect: (pct: number) => void;
  /** Disables every chip, e.g. until there is an amount to take a share of. */
  isDisabled?: boolean;
}

export const PercentageButtons = ({
  onSelect,
  isDisabled = false,
}: PercentageButtonsProps) => {
  const { t } = useTranslation();
  return (
    <div className="PercentageButtons">
      {PERCENTAGE_OPTIONS.map(([label, pct]) => (
        <button
          key={label}
          className="PercentageButtons__btn"
          type="button"
          disabled={isDisabled}
          onClick={(e) => {
            e.preventDefault();
            onSelect(pct);
          }}
        >
          {label}
        </button>
      ))}
      <button
        className="PercentageButtons__btn"
        type="button"
        data-testid="SendAmountSetMax"
        disabled={isDisabled}
        onClick={(e) => {
          e.preventDefault();
          onSelect(100);
        }}
      >
        {t("Max")}
      </button>
    </div>
  );
};
