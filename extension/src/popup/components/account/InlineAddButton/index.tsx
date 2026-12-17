import React from "react";
import { Link } from "react-router-dom";
import { Icon } from "@stellar/design-system";

import { ROUTES } from "popup/constants/routes";

import "./styles.scss";

interface InlineAddButtonProps {
  label: string;
  route: ROUTES;
  /** A query string for the route, e.g. "?source=positions_pill". */
  search?: string;
  /** Runs on the tap; `preventDefault()` keeps it from following the route. */
  onClick?: React.MouseEventHandler<HTMLAnchorElement>;
  /**
   * Shows the button as unavailable: a span announced as a disabled link,
   * with no route, no focus stop and no click.
   */
  isDisabled?: boolean;
  "data-testid"?: string;
}

/**
 * The "+ Add token" / "+ Add collectible" action that ends a Home list and
 * scrolls with it (Figma 760:33267). Mobile's InlineAddButton.
 */
export const InlineAddButton = ({
  label,
  route,
  search,
  onClick,
  isDisabled = false,
  "data-testid": dataTestId,
}: InlineAddButtonProps) =>
  isDisabled ? (
    <span
      className="InlineAddButton InlineAddButton--disabled"
      role="link"
      aria-disabled="true"
      data-testid={dataTestId}
    >
      <Icon.Plus />
      <span>{label}</span>
    </span>
  ) : (
    <Link
      className="InlineAddButton"
      to={search ? { pathname: route, search } : route}
      onClick={onClick}
      data-testid={dataTestId}
    >
      <Icon.Plus />
      <span>{label}</span>
    </Link>
  );
