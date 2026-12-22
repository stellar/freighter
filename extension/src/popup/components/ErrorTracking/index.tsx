import { useRef } from "react";
import { useSelector } from "react-redux";
import * as Sentry from "@sentry/browser";

import { SENTRY_KEY } from "constants/env";
import { getUserId } from "helpers/metrics";
import {
  settingsDataCollectionGrantsSelector,
  settingsDataSharingSelector,
  settingsPersonalDataSelector,
} from "popup/ducks/settings";
import { scrubPathGkey } from "popup/helpers/formatters";
import { scrubStrKeys } from "helpers/stellarStrKey";
import { INDEXER_URL } from "@shared/constants/mercury";
import packageJson from "../../../../package.json";

// A signing window's URL carries the request (dApp, transaction) as a query
// after the hash route; cut it and keep the route. Wallet addresses appear in
// request URLs (account-history/G...).
const PAGE_URL_QUERY = /(#[^?\s"']*)\?[^\s"'#]*/g;
// Backend request queries can name the dApp (scan-dapp?url=...), which needs
// Firefox's browsingActivity grant.
const HTTP_URL_QUERY = /(https?:\/\/[^?\s"'#]*)\?[^\s"'#]*/g;
const URL_PART_ATTRIBUTES = new Set([
  "http.query",
  "http.fragment",
  "url.query",
  "url.fragment",
]);
// Transaction amounts need Firefox's financial grant (e.g. the extra that
// failed send simulations attach).
const AMOUNT_KEY = /amount/i;
const isPersonalKey = (key: string) =>
  URL_PART_ATTRIBUTES.has(key) || AMOUNT_KEY.test(key);

const scrub = (value: unknown, isPersonalDataAllowed: boolean): unknown => {
  if (typeof value === "string") {
    const scrubbed = scrubStrKeys(value.replace(PAGE_URL_QUERY, "$1")) ?? "";
    return isPersonalDataAllowed
      ? scrubbed
      : scrubbed.replace(HTTP_URL_QUERY, "$1");
  }
  if (Array.isArray(value)) {
    return value.map((v) => scrub(v, isPersonalDataAllowed));
  }
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value)
        // Tracing spans store the query without its URL.
        .filter(([key]) => isPersonalDataAllowed || !isPersonalKey(key))
        .map(([key, v]) => [key, scrub(v, isPersonalDataAllowed)]),
    );
  }
  return value;
};

// Returns null, so nothing is sent, if scrubbing fails: a throw here makes
// Sentry send a replacement event that skips beforeSend. sdkProcessingMetadata
// holds Sentry's own (circular) scope objects, which it reads after this hook.
const scrubEvent = <T extends { sdkProcessingMetadata?: unknown }>(
  event: T,
  isPersonalDataAllowed: boolean,
): T | null => {
  try {
    const { sdkProcessingMetadata, ...rest } = event;
    const scrubbed = scrub(rest, isPersonalDataAllowed) as T;
    return sdkProcessingMetadata === undefined
      ? scrubbed
      : { ...scrubbed, sdkProcessingMetadata };
  } catch {
    return null;
  }
};

export const ErrorTracking = () => {
  const isDataSharingAllowed = useSelector(settingsDataSharingSelector);
  // Read by beforeSend: Sentry.close below still lets anonymized reports out
  // until the popup reopens, and Firefox's grant can be revoked mid-session.
  const isDataSharingAllowedRef = useRef(isDataSharingAllowed);
  isDataSharingAllowedRef.current = isDataSharingAllowed;
  const isPersonalDataAllowedRef = useRef(false);
  isPersonalDataAllowedRef.current = useSelector(settingsPersonalDataSelector);
  const isFirefox =
    useSelector(settingsDataCollectionGrantsSelector).status === "supported";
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
        return isFirefox
          ? scrubEvent(event, isPersonalDataAllowedRef.current)
          : event;
      },
      beforeSend(rawEvent) {
        if (!isDataSharingAllowedRef.current) {
          return null;
        }
        const event = isFirefox
          ? scrubEvent(rawEvent, isPersonalDataAllowedRef.current)
          : rawEvent;
        if (!event) return null;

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
    // affected" counts (helpers/metrics getUserId). On Chrome, after the
    // wallet is unlocked, this is the same wallet id that Amplitude uses.
    // Before the wallet exists, it is a random per-install id that only
    // Sentry gets: Amplitude stays anonymous until the wallet id exists.
    // Firefox always gets the random id. No PII / wallet address.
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
