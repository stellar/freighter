import React from "react";

import "./styles.scss";

export enum AlertCardVariant {
  Neutral = "neutral",
  Warning = "warning",
}

interface AlertCardProps {
  variant?: AlertCardVariant;
  /** A 14px icon, e.g. `<Icon.AlertCircle />`, in the variant's icon colour. */
  icon?: React.ReactNode;
  /** With a title, the icon sits beside it and the body runs below both. */
  title?: React.ReactNode;
  children?: React.ReactNode;
  "data-testid"?: string;
}

/**
 * The Varial alert card: a bordered, rounded card of 12px text, grey for
 * information or amber for a warning.
 *
 * - With a `title`, the icon and title share the top row and the body sits
 *   under them across the card's width.
 * - Without one, the icon leads the body's first line and the text wraps
 *   under it.
 */
export const AlertCard = ({
  variant = AlertCardVariant.Neutral,
  icon,
  title,
  children,
  "data-testid": testId,
}: AlertCardProps) => {
  const iconElement = icon ? (
    <span className="AlertCard__icon" aria-hidden="true">
      {icon}
    </span>
  ) : null;

  return (
    <div className={`AlertCard AlertCard--${variant}`} data-testid={testId}>
      {title ? (
        <>
          <div className="AlertCard__title">
            {iconElement}
            <span>{title}</span>
          </div>
          {children && <div className="AlertCard__body">{children}</div>}
        </>
      ) : (
        <div className="AlertCard__body">
          {iconElement}
          {children}
        </div>
      )}
    </div>
  );
};
