import React from "react";
import { Icon, Notification } from "@stellar/design-system";
import { useTranslation } from "react-i18next";

/**
 * Home's grey notice for a browser with no connection. It explains why the
 * figures stop moving; the total keeps its last good figure.
 */
export const HomeOfflineNotice = () => {
  const { t } = useTranslation();

  return (
    <div data-testid="home-offline-notice">
      <Notification
        variant="secondary"
        icon={<Icon.InfoCircle />}
        title={t(
          "No internet connection. Your balances and prices may be out of date or unavailable.",
        )}
      />
    </div>
  );
};
