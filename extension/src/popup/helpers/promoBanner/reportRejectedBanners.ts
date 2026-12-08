import { useEffect } from "react";
import { useSelector } from "react-redux";
import * as Sentry from "@sentry/browser";

import { rejectedPromoBannersSelector } from "popup/ducks/remoteConfig";
import { settingsDataSharingSelector } from "popup/ducks/settings";

import { RejectedPromoBanner } from "./readBannerFlags";

export const REJECTED_BANNER_REPORT_TITLE = "Promo banner payload rejected";
const REJECTED_BANNER_FINGERPRINT = "promo-banner-payload-rejected";

// The popup is created each time the wallet is opened, so this module's
// lifetime is one open: a banner is reported at most once per open.
const reportedFlagKeys = new Set<string>();

/** For tests: forgets which banners were reported. */
export const resetRejectedBannerReports = (): void => {
  reportedFlagKeys.clear();
};

// Reports a banner flag that is switched on and cannot be drawn. A rejected
// banner is hidden with no visible sign, so this is how a broken campaign
// gets noticed. The report names the banner and lists every failed rule with
// the path to the bad value. It carries no payload and nothing about the
// user's account.
export const reportRejectedBanner = (rejected: RejectedPromoBanner): void => {
  if (reportedFlagKeys.has(rejected.flagKey)) {
    return;
  }
  // Sentry starts only in a build that has a key, and after the page that
  // starts it has mounted. A message sent before that goes nowhere, so the
  // banner is left unmarked and tried again.
  if (!Sentry.getClient()) {
    return;
  }
  reportedFlagKeys.add(rejected.flagKey);

  // A flag with a bad name has no id, so it is known by its name.
  const bannerId = rejected.bannerId ?? rejected.flagKey;

  Sentry.withScope((scope) => {
    // One Sentry issue per banner, whatever the errors are, so one bad
    // publish is one alert with a count of the wallets it reached.
    scope.setFingerprint([REJECTED_BANNER_FINGERPRINT, bannerId]);
    scope.setLevel("error");
    scope.setTag("banner_id", bannerId);
    scope.setExtras({
      banner_id: bannerId,
      schema_version: rejected.schemaVersion,
      errors: rejected.errors,
    });
    Sentry.captureMessage(REJECTED_BANNER_REPORT_TITLE);
  });
};

// Reports every rejected banner once the flags have loaded. Wallets with
// data sharing turned off hide the banner and send nothing.
export const useReportRejectedBanners = (): void => {
  const rejectedBanners = useSelector(rejectedPromoBannersSelector);
  const isDataSharingAllowed = useSelector(settingsDataSharingSelector);

  useEffect(() => {
    if (!isDataSharingAllowed) {
      return;
    }
    rejectedBanners.forEach(reportRejectedBanner);
  }, [rejectedBanners, isDataSharingAllowed]);
};
