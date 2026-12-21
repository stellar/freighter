import { useRef } from "react";
import { useSelector } from "react-redux";
import * as Sentry from "@sentry/browser";

import { SENTRY_KEY } from "constants/env";
import { getUserId } from "helpers/metrics";
import {
  settingsDataCollectionGrantsSelector,
  settingsDataSharingSelector,
  settingsWalletLinkedIdSelector,
} from "popup/ducks/settings";
import { scrubPathGkey } from "popup/helpers/formatters";
import { INDEXER_URL } from "@shared/constants/mercury";
import packageJson from "../../../../package.json";

// A signing window's URL carries the request (dApp, transaction) as a query
// after the hash route. Cuts that query from every URL in the event and keeps
// the route. sdkProcessingMetadata holds Sentry's own scope objects, which
// aren't serializable and which Sentry reads after this hook.
const scrubPageUrls = <T extends { sdkProcessingMetadata?: unknown }>(
  event: T,
): T => {
  const { sdkProcessingMetadata, ...rest } = event;
  const scrubbed = JSON.parse(
    JSON.stringify(rest).replace(/(#[^?"\s]*)\?[^"\s#]*/g, "$1"),
  );
  return sdkProcessingMetadata === undefined
    ? scrubbed
    : { ...scrubbed, sdkProcessingMetadata };
};

export const ErrorTracking = () => {
  const isDataSharingAllowed = useSelector(settingsDataSharingSelector);
  // Read by beforeSend: Sentry.close below still lets anonymized reports out
  // until the popup reopens, and Firefox's grant can be revoked mid-session.
  const isDataSharingAllowedRef = useRef(isDataSharingAllowed);
  isDataSharingAllowedRef.current = isDataSharingAllowed;
  const isFirefox =
    useSelector(settingsDataCollectionGrantsSelector).status === "supported";
  // Subscribed so a consent change re-renders and re-sets the Sentry user
  // below to the id getUserId() now hands out.
  useSelector(settingsWalletLinkedIdSelector);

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
      beforeSendTransaction(event) {
        if (!isDataSharingAllowedRef.current) return null;
        return isFirefox ? scrubPageUrls(event) : event;
      },
      beforeSend(rawEvent) {
        if (!isDataSharingAllowedRef.current) {
          return null;
        }
        const event = isFirefox ? scrubPageUrls(rawEvent) : rawEvent;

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

    // Same id as Amplitude (helpers/metrics getUserId): seed-derived once
    // reconciled, except on Firefox, which always gets the random id.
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
