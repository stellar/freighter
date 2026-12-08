import { BannerAction } from "@shared/helpers/promoBanner/types";
import { emitMetric } from "helpers/metrics";
import { METRIC_NAMES } from "popup/constants/metricsNames";
import { SwapPromoBanner } from "popup/constants/swap";
import { bannerActionDestination } from "popup/helpers/promoBanner/runBannerAction";

// The popup is created each time the wallet is opened, so this module's
// lifetime is one open.
const viewedBannerIds = new Set<string>();

/** A card is at least half visible. Sent once per banner per wallet open. */
export const emitPromoBannerViewed = ({
  bannerId,
  position,
  bannerCount,
}: {
  bannerId: string;
  // The card's place in the carousel, starting at 0.
  position: number;
  bannerCount: number;
}): void => {
  if (viewedBannerIds.has(bannerId)) {
    return;
  }
  viewedBannerIds.add(bannerId);
  emitMetric(METRIC_NAMES.promoBannerViewed, {
    banner_id: bannerId,
    position,
    banner_count: bannerCount,
  });
};

/** For tests: forgets which banners were viewed. */
export const resetPromoBannerViews = (): void => {
  viewedBannerIds.clear();
};

/** The expanded page appears. */
export const emitPromoBannerOpened = (bannerId: string): void => {
  emitMetric(METRIC_NAMES.promoBannerOpened, { banner_id: bannerId });
};

/**
 * A button is tapped, on the card or on the page. A card that runs its own
 * action has no button id and reports `card`.
 */
export const emitPromoBannerCtaTapped = ({
  bannerId,
  ctaId,
  action,
}: {
  bannerId: string;
  ctaId: string;
  action: BannerAction;
}): void => {
  emitMetric(METRIC_NAMES.promoBannerCtaTapped, {
    banner_id: bannerId,
    cta_id: ctaId,
    action_type: action.type,
    destination: bannerActionDestination(action),
  });
};

/** The user closed the card, and the dismissal is saved. */
export const emitPromoBannerDismissed = (bannerId: string): void => {
  emitMetric(METRIC_NAMES.promoBannerDismissed, { banner_id: bannerId });
};

/** The user left the expanded page. */
export const emitPromoBannerPageClosed = ({
  bannerId,
  maxScrollPct,
  durationMs,
}: {
  bannerId: string;
  maxScrollPct: number;
  durationMs: number;
}): void => {
  emitMetric(METRIC_NAMES.promoBannerPageClosed, {
    banner_id: bannerId,
    max_scroll_pct: maxScrollPct,
    duration_ms: durationMs,
  });
};

/** The banner and button a swap was started from, for the swap events. */
export const swapPromoBannerProps = (
  swapPromoBanner: SwapPromoBanner | null | undefined,
): { banner_id?: string; cta_id?: string } =>
  swapPromoBanner
    ? { banner_id: swapPromoBanner.bannerId, cta_id: swapPromoBanner.ctaId }
    : {};

// How much of a scroller's content has been on screen, as a whole percent.
export const scrollPercent = (scroller: {
  scrollTop: number;
  clientHeight: number;
  scrollHeight: number;
}): number => {
  if (scroller.scrollHeight <= 0) {
    return 0;
  }
  const seen =
    (scroller.scrollTop + scroller.clientHeight) / scroller.scrollHeight;
  return Math.round(Math.min(Math.max(seen, 0), 1) * 100);
};
