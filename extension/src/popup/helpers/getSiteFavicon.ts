import { useSelector } from "react-redux";

import { settingsPersonalDataSelector } from "popup/ducks/settings";

export const FAVICON_URL = "https://www.google.com/s2/favicons?sz=24&domain=";

export const getSiteFavicon = (url: string) => `${FAVICON_URL}${url}`;

/**
 * The favicon service gets the site's domain, browsing activity on Firefox:
 * undefined, so no icon is requested, without the personal grants.
 */
export const useSiteFavicon = (url: string): string | undefined =>
  useSelector(settingsPersonalDataSelector) ? getSiteFavicon(url) : undefined;
