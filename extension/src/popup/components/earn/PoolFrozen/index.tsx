import React from "react";
import { Icon } from "@stellar/design-system";
import { useTranslation } from "react-i18next";

import { InfoBottomSheet } from "popup/components/InfoBottomSheet";

import "./styles.scss";

/**
 * A frozen pool takes no deposits. "Frozen" is Blend's own word for every
 * status that stops them (see `isPoolFrozen`).
 */

interface PoolFrozenNoticeProps {
  /** Opens {@link PoolFrozenSheet}, which the host renders. */
  onOpen: () => void;
}

/**
 * One line saying deposits are paused, for a position in a frozen pool: what
 * the account holds there can still be withdrawn, so the warning stays quiet.
 *
 * Figma: Varial 5131:158534 (a pool's position) and 5131:158212 (a token's,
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
   * "Why can't I deposit?" from a position's notice, "Deposits temporarily
   * unavailable" from an entry into Earn the frozen pool turns away.
   */
  title: string;
}

/**
 * What a frozen pool means, and what still works, under the title its caller
 * gives it. Its one button, Got it, only closes it, and is sized as a
 * position's Deposit is.
 *
 * Figma: Varial 5131:158622 and 5131:157573, without their "Learn more" link,
 * which has nowhere to go yet.
 */
export const PoolFrozenSheet = ({
  isOpen,
  onClose,
  title,
}: PoolFrozenSheetProps) => {
  const { t } = useTranslation();

  return (
    <InfoBottomSheet
      isOpen={isOpen}
      onClose={onClose}
      title={title}
      actionLabel={t("Got it")}
      actionSize="md"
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
