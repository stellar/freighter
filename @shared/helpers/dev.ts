import { DEV_EXTENSION } from "@shared/constants/services";

/**
 * True in development builds (the Vite dev server and `yarn
 * build:extension`), false in production builds (`build:extension:production`,
 * used for every store, beta and PR-preview build).
 *
 * Reads only DEV_EXTENSION, which the build defines as a boolean. Don't add
 * the PRODUCTION environment variable: only the build sees it, so it would be
 * undefined at runtime and make isDev true in production.
 */
export const isDev = DEV_EXTENSION === true;
