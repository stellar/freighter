import { useSelector } from "react-redux";
import * as Sentry from "@sentry/browser";

import { SENTRY_KEY } from "constants/env";
import { getUserId } from "helpers/metrics";
import { settingsDataSharingSelector } from "popup/ducks/settings";
import { scrubPathGkey } from "popup/helpers/formatters";
import { INDEXER_URL } from "@shared/constants/mercury";
import packageJson from "../../../../package.json";

export const ErrorTracking = () => {
  const isDataSharingAllowed = useSelector(settingsDataSharingSelector);

  if (SENTRY_KEY && isDataSharingAllowed) {
    Sentry.init({
      dsn: SENTRY_KEY,
      release: `freighter@${packageJson.version}`,
      integrations: [Sentry.browserTracingIntegration()],
      tracesSampleRate: 1.0,
      denyUrls: [
        // Suppress Amplitude SDK network errors (rate-limits, transient 4xx/5xx).
        // The SDK handles retries internally; these errors are noise in Sentry.
        // Covers both the legacy endpoint (api.) and the SDK default (api2.).
        /api2?\.amplitude\.com/i,
      ],
      beforeSend(event) {
        if (!event.request) {
          return event;
        }

        const url = event.request?.url;
        if (url?.includes(`${INDEXER_URL}/account-history`)) {
          const route = "account-history/";
          const scrubbedUrl = scrubPathGkey(route, url);

          event.request.url = scrubbedUrl;
        }

        if (url?.includes(`${INDEXER_URL}/account-balances`)) {
          const route = "account-balances/";
          const scrubbedUrl = scrubPathGkey(route, url);

          event.request.url = scrubbedUrl;
        }

        return event;
      },
    });

    // Attach a stable anonymous user ID so Sentry can report "users
    // affected" counts (helpers/metrics getUserId). After the wallet is
    // unlocked, this is the same wallet id that Amplitude uses. Before the
    // wallet exists, it is a random per-install id that only Sentry gets:
    // Amplitude stays anonymous until the wallet id exists.
    // No PII / wallet address — just an opaque identifier.
    // Mirrors freighter-mobile's Sentry.setUser in src/components/App.tsx.
    Sentry.setUser({ id: getUserId() });
  }

  if (!isDataSharingAllowed) {
    /*
    Note: Sentry.close does not completely disable calls to Sentry. Sentry will still report, but with a completely anonymized payload.
    When you refresh/reopen the app after disabling tracking, it will not initialize Sentry, thus disabling *all* calls to Sentry
    */

    // Clear the per-install user id before closing. Sentry.close may still
    // report (anonymized) until the next refresh; without this, those reports
    // would keep the user id attached and defeat the anonymization.
    Sentry.setUser(null);
    Sentry.close(500);
  }

  return null;
};
