import React from "react";
import { Icon } from "@stellar/design-system";
import { useTranslation } from "react-i18next";

import { InfoBottomSheet } from "popup/components/InfoBottomSheet";

import "./styles.scss";

interface PoolFrozenBannerProps {
  /** Opens the "Why can't I deposit?" sheet, which the host renders. */
  onOpen: () => void;
}

/**
 * Says a pool is frozen, so it takes no deposits, at the top of the token
 * picker, which has nothing else to offer. Its link opens
 * {@link PoolFrozenSheet}, rendered by the host next to its other sheets so it
 * spans the popup rather than the host's padded content. A position's screens
 * use the quieter {@link PoolFrozenNotice}.
 *
 * Figma: Varial 5004:136195. "Frozen" is Blend's own word for every status
 * that stops deposits.
 */
export const PoolFrozenBanner = ({ onOpen }: PoolFrozenBannerProps) => {
  const { t } = useTranslation();

  return (
    <button
      type="button"
      className="PoolFrozenBanner"
      onClick={onOpen}
      data-testid="earn-pool-frozen-banner"
    >
      <span className="PoolFrozenBanner__title">
        <Icon.AlertCircle />
        {t("Deposits temporarily unavailable")}
      </span>
      <span className="PoolFrozenBanner__body">
        {t("This pool is currently frozen and isn’t accepting new deposits.")}
      </span>
      <span className="PoolFrozenBanner__link">
        {t("Why can’t I deposit?")}
      </span>
    </button>
  );
};

interface PoolFrozenNoticeProps {
  /** Opens the "Why can't I deposit?" sheet, which the host renders. */
  onOpen: () => void;
}

/**
 * The one-line form of {@link PoolFrozenBanner}, for a position in a frozen
 * pool: what the account holds there can still be withdrawn, so the warning
 * stays quiet. Tapping it opens {@link PoolFrozenSheet}, which the host
 * renders.
 *
 * Figma: Varial 4992:134915 (a pool's position) and 4992:135000 (a token's,
 * above its Deposit button).
 */
export const PoolFrozenNotice = ({ onOpen }: PoolFrozenNoticeProps) => {
  const { t } = useTranslation();

  return (
    <button
      type="button"
      className="PoolFrozenNotice"
      onClick={onOpen}
      data-testid="earn-pool-frozen-notice"
    >
      <Icon.AlertCircle />
      {t("Deposits temporarily unavailable")}
    </button>
  );
};

interface PoolFrozenSheetProps {
  isOpen: boolean;
  onClose: () => void;
  /**
   * The sheet's one button: "Back to home" from the token picker, which has
   * nothing to offer, and "Got it" on a position, which stays useful.
   */
  actionLabel: string;
  /** Runs on the button. Omitted, the button only dismisses the sheet. */
  onAction?: () => void;
}

/**
 * What a frozen pool means, and what still works. Figma: Varial 4992:134499
 * (Back to home) and 4992:134903 (Got it), without their "Learn more" link,
 * which has nowhere to go yet.
 */
export const PoolFrozenSheet = ({
  isOpen,
  onClose,
  actionLabel,
  onAction,
}: PoolFrozenSheetProps) => {
  const { t } = useTranslation();

  return (
    <InfoBottomSheet
      isOpen={isOpen}
      onClose={onClose}
      onAction={onAction}
      title={t("Why can’t I deposit?")}
      actionLabel={actionLabel}
      data-testid="earn-pool-frozen-sheet"
      closeTestId="earn-pool-frozen-sheet-close"
      actionTestId="earn-pool-frozen-sheet-action"
    >
      <div className="PoolFrozenSheet">
        <div>
          {t("This pool is currently frozen and isn’t accepting new deposits.")}
        </div>
        <div>
          <span className="InfoSheet__emphasis">
            {t(
              "You can still withdraw your existing deposits, subject to available liquidity.",
            )}
          </span>{" "}
          {t("New deposits will be available once the pool is unfrozen.")}
        </div>
      </div>
    </InfoBottomSheet>
  );
};
