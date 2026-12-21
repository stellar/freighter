import React from "react";
import { useTranslation } from "react-i18next";

import "./styles.scss";

/** The reminder above a sign request's buttons, pinned with them. */
export const TrustNotice = () => {
  const { t } = useTranslation();

  return (
    <span className="TrustNotice" data-testid="trust-notice">
      {t("Only confirm if you trust this site")}
    </span>
  );
};
