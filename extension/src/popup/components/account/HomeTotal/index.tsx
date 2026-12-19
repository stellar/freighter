import React, { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import { Icon, Loader } from "@stellar/design-system";

import { Shimmer } from "popup/components/Shimmer";
import {
  HomeTotal as HomeTotalData,
  HomeTotalLook,
  formatHomeTotal,
} from "popup/helpers/homeTotal";
import { BalanceInfoSheet } from "./BalanceInfoSheet";

import "./styles.scss";

interface HomeTotalProps {
  total: HomeTotalData;
  /** Runs when the sheet opens from a tap. */
  onInfoOpen?: (total: HomeTotalData) => void;
}

export const HomeTotal = ({ total, onInfoOpen }: HomeTotalProps) => {
  const { t } = useTranslation();
  const [isSheetOpen, setIsSheetOpen] = useState(false);
  const { look } = total;
  const figure = formatHomeTotal(total);
  const closeSheet = useCallback(() => setIsSheetOpen(false), []);

  const isLoading = look === HomeTotalLook.PARTIAL_LOADING;
  const isTappable =
    look === HomeTotalLook.PARTIAL_LOADING ||
    look === HomeTotalLook.PARTIAL ||
    look === HomeTotalLook.UNKNOWN;

  let content: React.ReactNode = figure;
  if (look === HomeTotalLook.LOADING) {
    content = (
      <Shimmer
        width="9.125rem"
        height="2.5rem"
        data-testid="home-total-shimmer"
      />
    );
  } else if (isTappable) {
    content = (
      <button
        type="button"
        className="HomeTotal__button"
        aria-label={t("{{amount}}, Balance information", { amount: figure })}
        onClick={() => {
          setIsSheetOpen(true);
          onInfoOpen?.(total);
        }}
      >
        <span className="HomeTotal__figure HomeTotal__figure--muted">
          {figure}
        </span>
        {isLoading ? (
          <span
            className="HomeTotal__indicator"
            data-testid="home-total-spinner"
            aria-hidden="true"
          >
            <Loader size="1.25rem" />
          </span>
        ) : (
          <span className="HomeTotal__indicator" aria-hidden="true">
            <Icon.InfoCircle data-testid="home-total-marker" />
          </span>
        )}
      </button>
    );
  }

  return (
    <>
      <div
        className="HomeTotal"
        data-testid="account-view-total-balance"
        data-look={look}
        aria-busy={
          look === HomeTotalLook.LOADING || isLoading ? true : undefined
        }
      >
        {content}
      </div>
      {/* A sibling of the figure, not a child: the figure's nowrap and tight
          letter-spacing would otherwise reach the sheet's text. Mounted in
          every look so it closes itself when the reasons clear, rather than
          reopening with the next partial total. */}
      <BalanceInfoSheet
        isOpen={isSheetOpen}
        reasons={total.reasons}
        onClose={closeSheet}
      />
    </>
  );
};
