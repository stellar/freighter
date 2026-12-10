import React from "react";
import { Icon } from "@stellar/design-system";

import "./styles.scss";

interface EarnNoticeProps {
  label: string;
  /** Opens what the line is about, e.g. the sheet that explains it. */
  onOpen: () => void;
  testId: string;
}

/**
 * One amber line with the warning icon, quiet but tappable, for a position's
 * caveat: a frozen pool's paused deposits, or a token's limited withdrawals.
 * The tap opens the sheet that explains it.
 */
export const EarnNotice = ({ label, onOpen, testId }: EarnNoticeProps) => (
  <button
    type="button"
    className="EarnNotice"
    onClick={onOpen}
    data-testid={testId}
  >
    <Icon.AlertCircle />
    {label}
  </button>
);
