import React from "react";
import { Icon } from "@stellar/design-system";

import "./styles.scss";

export enum WarningBannerVariant {
  /** Amber: the preview is missing or uncertain. */
  CAUTION = "caution",
  /** Red: the request needs a closer look. */
  CRITICAL = "critical",
}

interface WarningBannerProps {
  text: string;
  variant: WarningBannerVariant;
  /** Makes the banner a button, with an arrow. */
  onClick?: () => void;
  className?: string;
  "data-testid"?: string;
}

/** A warning of the state changes section and the sign views around it. */
export const WarningBanner = ({
  text,
  variant,
  onClick,
  className,
  "data-testid": dataTestId,
}: WarningBannerProps) => {
  const classNames = ["WarningBanner", `WarningBanner--${variant}`, className]
    .filter(Boolean)
    .join(" ");
  const info = (
    <span className="WarningBanner__Info">
      <Icon.AlertSquare />
      <span>{text}</span>
    </span>
  );

  return onClick ? (
    <button
      type="button"
      className={`${classNames} WarningBanner--action`}
      onClick={onClick}
      data-testid={dataTestId}
    >
      {info}
      <Icon.ChevronRight />
    </button>
  ) : (
    <div className={classNames} data-testid={dataTestId}>
      {info}
    </div>
  );
};
