import React from "react";
import { Icon } from "@stellar/design-system";
import { useTranslation } from "react-i18next";

import { AlertCard, AlertCardVariant } from "popup/components/AlertCard";

/**
 * Home's grey notice for a browser with no connection. It explains why the
 * figures stop moving; the total keeps its last good figure.
 */
export const HomeOfflineNotice = () => {
  const { t } = useTranslation();

  return (
    <AlertCard
      variant={AlertCardVariant.Neutral}
      icon={<Icon.AlertCircle />}
      data-testid="home-offline-notice"
    >
      {t(
        "No internet connection. Your balances and prices may be out of date or unavailable.",
      )}
    </AlertCard>
  );
};
