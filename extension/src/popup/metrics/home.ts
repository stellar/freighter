import { emitMetric } from "helpers/metrics";
import { METRIC_NAMES } from "popup/constants/metricsNames";
import { HomeTotal, HomeTotalLook } from "popup/helpers/homeTotal";
import { TabsList } from "popup/views/Account/contexts/activeTabContext";

/**
 * The balance information sheet opened from a partial or unknown total.
 * `reasons` keep the sheet's order. The values are the same in both apps.
 */
export const trackHomeTotalInfoOpened = ({ look, reasons }: HomeTotal) => {
  emitMetric(METRIC_NAMES.homeTotalInfoOpened, {
    look: look === HomeTotalLook.PARTIAL_LOADING ? "partial_loading" : look,
    reasons,
  });
};

/** `tab` is "tokens", "positions" or "collectibles", as in the mobile app. */
export const trackHomeTabErrorShown = (tab: TabsList) => {
  emitMetric(METRIC_NAMES.homeTabErrorShown, { tab });
};
