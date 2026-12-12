import React from "react";
import { Icon } from "@stellar/design-system";

import "./styles.scss";

/** The icon before a notice's words. */
export type EarnNoticeIcon = "alert" | "info";

interface EarnNoticeProps {
  label: string;
  /** Opens what the line is about, e.g. the sheet that explains it. */
  onOpen: () => void;
  /** On the line; its icon takes `<testId>-alert-icon` or `-info-icon`. */
  testId: string;
  /** "alert" (the default) for a frozen pool, "info" for a token's withdrawals. */
  icon?: EarnNoticeIcon;
}

/**
 * One amber line with an icon, quiet but tappable, for a position's caveat:
 * a frozen pool's paused deposits, behind the alert icon, or a token's
 * limited withdrawals, behind the info icon. The tap opens the sheet that
 * explains it.
 */
export const EarnNotice = ({
  label,
  onOpen,
  testId,
  icon = "alert",
}: EarnNoticeProps) => (
  <button
    type="button"
    className="EarnNotice"
    onClick={onOpen}
    data-testid={testId}
  >
    <span className="EarnNotice__icon" data-testid={`${testId}-${icon}-icon`}>
      {icon === "info" ? <Icon.InfoCircle /> : <Icon.AlertCircle />}
    </span>
    {label}
  </button>
);
