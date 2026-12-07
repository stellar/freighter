// Query param that names the banner on the expanded page's route.
export const PROMO_BANNER_ID_PARAM = "id";

export const promoBannerQuery = (bannerId: string) =>
  `?${PROMO_BANNER_ID_PARAM}=${encodeURIComponent(bannerId)}`;

// What a card that runs its own action reports in place of a button id.
export const CARD_CTA_ID = "card";
