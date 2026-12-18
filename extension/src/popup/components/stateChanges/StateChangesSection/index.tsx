import React, { useState } from "react";
import { Icon } from "@stellar/design-system";
import { useTranslation } from "react-i18next";

import { AssetIcons } from "@shared/api/types";
import { StateChangesViewState } from "@shared/api/types/state-changes";

import { StateChangeGroupView } from "../StateChangeGroupView";
import { StateChangeGroup } from "../types";
import { WarningBanner, WarningBannerVariant } from "../WarningBanner";

import { Shimmer } from "popup/components/Shimmer";

import "./styles.scss";

export enum StateChangesRequestType {
  TRANSACTION = "transaction",
  AUTH_ENTRY = "authEntry",
}

interface StateChangesSectionProps {
  state: StateChangesViewState;
  /** The groups to show when `state` is `CHANGES`. */
  groups: StateChangeGroup[];
  requestType: StateChangesRequestType;
  networkPassphrase: string;
  /** Icon URLs for the tokens in the groups. */
  icons: AssetIcons;
  /** The request's other warnings, shown with the section's own. */
  banners?: React.ReactNode;
}

/**
 * The "Estimated changes" section of a sign view: the heading with its
 * notice, the warnings, and the changes in whichever state it is in.
 */
export const StateChangesSection = ({
  state,
  groups,
  requestType,
  networkPassphrase,
  icons,
  banners,
}: StateChangesSectionProps) => {
  const { t } = useTranslation();
  const [isNoticeOpen, setIsNoticeOpen] = useState(false);

  const isAuthEntry = requestType === StateChangesRequestType.AUTH_ENTRY;
  // Rows that all have nothing to show look the same to the user as no
  // rows.
  const hasGroups =
    state === StateChangesViewState.CHANGES && groups.length > 0;
  const hasNoRows =
    state === StateChangesViewState.NO_ROWS ||
    (state === StateChangesViewState.CHANGES && groups.length === 0);

  return (
    <div className="StateChanges" data-testid="state-changes-section">
      <div className="StateChanges__Heading">
        {isNoticeOpen && (
          <div
            className="StateChanges__Notice"
            role="tooltip"
            data-testid="state-changes-notice"
          >
            {isAuthEntry
              ? t(
                  "These changes are estimates and show only what this authorization allows. The transaction that uses it can do more.",
                )
              : t(
                  "These changes are estimates and may be incomplete or differ from actual results.",
                )}
          </div>
        )}
        <button
          type="button"
          className="StateChanges__HeadingButton"
          onClick={() => setIsNoticeOpen((isOpen) => !isOpen)}
          aria-expanded={isNoticeOpen}
          data-testid="state-changes-heading"
        >
          <span>{t("Estimated changes")}</span>
          <Icon.InfoCircle />
        </button>
      </div>

      <div className="StateChanges__Body">
        {banners}

        {state === StateChangesViewState.MAY_FAIL && (
          <WarningBanner
            text={
              isAuthEntry
                ? t("This authorization may fail")
                : t("This transaction may fail")
            }
            variant={WarningBannerVariant.CAUTION}
            data-testid="state-changes-may-fail"
          />
        )}

        {state === StateChangesViewState.UNAVAILABLE && (
          <WarningBanner
            text={t("Unable to preview changes")}
            variant={WarningBannerVariant.CAUTION}
            data-testid="state-changes-unavailable"
          />
        )}

        {state === StateChangesViewState.LOADING && (
          <div
            className="StateChanges__Loading"
            data-testid="state-changes-loading"
          >
            <Shimmer width="6.375rem" height="1.375rem" />
            <div className="StateChanges__Loading__Values">
              <Shimmer width="7.5rem" height="1.5rem" />
              <Shimmer width="7.5rem" height="1.125rem" />
            </div>
          </div>
        )}

        {hasNoRows && (
          <div
            className="StateChanges__NoRows"
            data-testid="state-changes-no-rows"
          >
            {isAuthEntry
              ? t(
                  "This preview may not show all changes this authorization allows.",
                )
              : t("This preview may not show all changes to your account.")}
          </div>
        )}

        {hasGroups && (
          <div className="StateChanges__Groups">
            {groups.map((group) => (
              <StateChangeGroupView
                key={group.key}
                group={group}
                networkPassphrase={networkPassphrase}
                icons={icons}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
