import { useEffect } from "react";
import { useSelector } from "react-redux";
import * as Sentry from "@sentry/browser";

import { rejectedPromoBannersSelector } from "popup/ducks/remoteConfig";
import { settingsDataSharingSelector } from "popup/ducks/settings";

import { REJECTED_PROMO_BANNER_REPORTS } from "constants/localStorageTypes";

import { RejectedPromoBanner } from "./readBannerFlags";

export const REJECTED_BANNER_REPORT_TITLE = "Promo banner payload rejected";
const REJECTED_BANNER_FINGERPRINT = "promo-banner-payload-rejected";

// A wallet reports the same mistake in a banner once in this long. The popup
// is created on every open, so without a limit one bad publish would send an
// event per open from every wallet until the flag is fixed.
export const REJECTED_BANNER_REPORT_INTERVAL_MS = 24 * 60 * 60 * 1000;

interface SentReport {
  // The schema version and the failed rules. A banner published again with
  // a different mistake has a different signature and is reported at once.
  signature: string;
  reportedAt: number;
}

type SentReports = Record<string, SentReport>;

// What this open has reported, by flag name. The copy in localStorage is
// shared by every extension page and outlives the popup. This one stands in
// when storage cannot be read or written, which limits reports to one per
// open.
let reportsThisOpen: SentReports = {};

const isSentReport = (value: unknown): value is SentReport =>
  typeof value === "object" &&
  value !== null &&
  typeof (value as SentReport).signature === "string" &&
  typeof (value as SentReport).reportedAt === "number";

const readStoredReports = (): SentReports | null => {
  try {
    const stored = localStorage.getItem(REJECTED_PROMO_BANNER_REPORTS);
    if (!stored) {
      return {};
    }
    const parsed: unknown = JSON.parse(stored);
    if (typeof parsed !== "object" || parsed === null) {
      return {};
    }
    return Object.fromEntries(
      Object.entries(parsed).filter(([, report]) => isSentReport(report)),
    ) as SentReports;
  } catch {
    return null;
  }
};

// A time in the future means the clock was moved back, so it counts as old.
const isRecent = (report: SentReport, now: number): boolean => {
  const age = now - report.reportedAt;
  return age >= 0 && age < REJECTED_BANNER_REPORT_INTERVAL_MS;
};

const signatureOf = (rejected: RejectedPromoBanner): string =>
  JSON.stringify([rejected.schemaVersion, rejected.errors]);

/**
 * For tests: forgets which banners were reported. With `keepStored` only
 * this open's memory is cleared, which is what closing the popup does.
 */
export const resetRejectedBannerReports = ({
  keepStored = false,
}: { keepStored?: boolean } = {}): void => {
  reportsThisOpen = {};
  if (keepStored) {
    return;
  }
  try {
    localStorage.removeItem(REJECTED_PROMO_BANNER_REPORTS);
  } catch {
    // Nothing was stored.
  }
};

// Reports a banner flag that is switched on and cannot be drawn. A rejected
// banner is hidden with no visible sign, so this is how a broken campaign
// gets noticed. The report names the banner and lists every failed rule with
// the path to the bad value. It carries no payload and nothing about the
// user's account.
export const reportRejectedBanner = (rejected: RejectedPromoBanner): void => {
  const now = Date.now();
  const signature = signatureOf(rejected);
  const sentReports = { ...reportsThisOpen, ...readStoredReports() };
  const sent = sentReports[rejected.flagKey];

  if (sent && sent.signature === signature && isRecent(sent, now)) {
    return;
  }
  // Sentry starts only in a build that has a key, and after the page that
  // starts it has mounted. A message sent before that goes nowhere, so the
  // banner is left unmarked and tried again.
  if (!Sentry.getClient()) {
    return;
  }

  const report: SentReport = { signature, reportedAt: now };
  reportsThisOpen[rejected.flagKey] = report;
  try {
    // Old entries go, so the record holds only banners that are broken now.
    const recent = Object.entries(sentReports).filter(([, entry]) =>
      isRecent(entry, now),
    );
    localStorage.setItem(
      REJECTED_PROMO_BANNER_REPORTS,
      JSON.stringify({
        ...Object.fromEntries(recent),
        [rejected.flagKey]: report,
      }),
    );
  } catch {
    // The report is remembered for this open only.
  }

  // A flag with a bad name has no id, so it is known by its name.
  const bannerId = rejected.bannerId ?? rejected.flagKey;

  Sentry.withScope((scope) => {
    // One Sentry issue per banner, whatever the errors are, so one bad
    // publish is one alert. Its event count is reports, about one per wallet
    // per day. The users column is the wallets it reached.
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
