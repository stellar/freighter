/** How often each Home section that feeds the total re-reads its data. */
export const HOME_POLL_INTERVAL_MS = 15_000;
/** Request timeout for the balances and prices reads Home depends on. */
export const HOME_REQUEST_TIMEOUT_MS = 15_000;
/** How long the total waits for a slow section before it shows a partial figure. */
export const HOME_TOTAL_WAIT_MS = 2_000;
/** How often Earn's catalog is re-read: it isn't a balance, so it keeps its own cadence. */
export const EARN_CATALOG_POLL_INTERVAL_MS = 30_000;
