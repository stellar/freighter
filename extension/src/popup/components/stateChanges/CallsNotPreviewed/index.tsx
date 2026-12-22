import React from "react";
import { useTranslation } from "react-i18next";

import { NotPreviewedCall, StateChangeTone } from "../types";
import { WarningBanner, WarningBannerVariant } from "../WarningBanner";

import "./styles.scss";

interface CallsNotPreviewedBannerProps {
  count: number;
  /** Opens the list of the calls. */
  onClick: () => void;
}

/** The warning that the request allows calls the simulation did not use. */
export const CallsNotPreviewedBanner = ({
  count,
  onClick,
}: CallsNotPreviewedBannerProps) => {
  const { t } = useTranslation();

  return (
    <WarningBanner
      text={t("{{count}} calls not previewed", { count })}
      variant={WarningBannerVariant.CRITICAL}
      onClick={onClick}
      className="CallsNotPreviewed__Banner"
      data-testid="calls-not-previewed-banner"
    />
  );
};

interface CallsNotPreviewedListProps {
  calls: NotPreviewedCall[];
}

/** The "Not previewed" list: one box per call the simulation did not use. */
export const CallsNotPreviewedList = ({
  calls,
}: CallsNotPreviewedListProps) => {
  const { t } = useTranslation();

  return (
    <div className="CallsNotPreviewed" data-testid="calls-not-previewed-list">
      <span className="CallsNotPreviewed__Description">
        {t(
          "These calls were not used in the simulation but may still be executed if you confirm.",
        )}
      </span>
      {calls.map((call) => (
        <div
          key={call.key}
          className="CallsNotPreviewed__Call"
          data-testid="not-previewed-call"
        >
          <span className="CallsNotPreviewed__Call__Title">{call.title}</span>
          {call.rows.map((row) => (
            <div key={row.label} className="CallsNotPreviewed__Call__Row">
              <span className="CallsNotPreviewed__Call__Label">
                {row.label}
              </span>
              <span
                className={`CallsNotPreviewed__Call__Text${
                  row.tone === StateChangeTone.NEGATIVE
                    ? " CallsNotPreviewed__Call__Text--negative"
                    : ""
                }`}
              >
                {row.text}
              </span>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
};
