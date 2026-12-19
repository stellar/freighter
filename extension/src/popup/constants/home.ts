/** How often each Home section that feeds the total re-reads its data. */
export const HOME_POLL_INTERVAL_MS = 15_000;
/** Request timeout for the balances and prices reads Home depends on. */
export const HOME_REQUEST_TIMEOUT_MS = 15_000;
/**
 * How long a Blockaid scan still running keeps Home from starting another.
 * The scan's own requests have no timeout: past this, a hung one doesn't
 * stop the next scanned round, so a new scan starts every 30 s, as before.
 */
export const HOME_SCAN_SINGLE_FLIGHT_MS = 30_000;
/** How long the total waits for a slow section before it shows a partial figure. */
export const HOME_TOTAL_WAIT_MS = 2_000;
/** How often Earn's catalog is re-read: it isn't a balance, so it keeps its own cadence. */
export const EARN_CATALOG_POLL_INTERVAL_MS = 30_000;
