import { NavigateFunction } from "react-router-dom";

import { BannerAction, BannerScreen } from "@shared/helpers/promoBanner/types";
import { SEARCH_ASSET_QUERY_PARAM } from "popup/components/manageAssets/SearchAsset/constants";
import { ROUTES } from "popup/constants/routes";
import {
  SWAP_BANNER_ID_PARAM,
  SWAP_CTA_ID_PARAM,
  SwapSource,
} from "popup/constants/swap";
import { navigateTo, openTab } from "popup/helpers/navigate";

export interface BannerActionContext {
  navigate: NavigateFunction;
  bannerId: string;
  // The button's id, or `card` when the card runs its own action.
  ctaId: string;
}

type ScreenAction = Extract<BannerAction, { type: "screen" }>;

export const BANNER_SCREEN_ROUTES: Record<BannerScreen, ROUTES> = {
  receive: ROUTES.viewPublicKey,
  swap: ROUTES.swap,
  send: ROUTES.sendPayment,
  add_token: ROUTES.searchAsset,
  discover: ROUTES.discover,
};

// A payload token is `native` or `CODE:ISSUER`, which is already the
// canonical asset string Swap and Send read from their query params. Each
// screen checks the value itself and opens in its default state when it
// does not accept it.
const screenQuery = (
  action: ScreenAction,
  { bannerId, ctaId }: BannerActionContext,
): string => {
  const query = new URLSearchParams();

  switch (action.screen) {
    case "swap":
      if (action.params?.from) {
        query.set("source_asset", action.params.from);
      }
      if (action.params?.to) {
        query.set("destination_asset", action.params.to);
      }
      // Carried to the swap events, so a swap can be traced to its banner.
      query.set("source", SwapSource.PromoBanner);
      query.set(SWAP_BANNER_ID_PARAM, bannerId);
      query.set(SWAP_CTA_ID_PARAM, ctaId);
      break;
    case "send":
      if (action.params?.asset) {
        query.set("asset", action.params.asset);
      }
      // Schema version 2. These only fill the form: Send validates both
      // again, and the user still reviews and confirms as usual.
      // An amount is only used with the asset it is in. With no asset the
      // Send form keeps the one it had, and the amount would apply to that.
      if (action.params?.amount && action.params.asset) {
        query.set("amount", action.params.amount);
      }
      if (action.params?.recipient) {
        query.set("destination", action.params.recipient);
      }
      break;
    case "add_token":
      if (action.params?.query) {
        query.set(SEARCH_ASSET_QUERY_PARAM, action.params.query);
      }
      break;
    default:
      break;
  }

  const search = query.toString();
  return search ? `?${search}` : "";
};

// Where an action leads, for metrics: the link's host or the screen's name.
export const bannerActionDestination = (action: BannerAction): string => {
  if (action.type === "screen") {
    return action.screen;
  }
  try {
    // No port, as on mobile.
    return new URL(action.url).hostname;
  } catch {
    return "";
  }
};

// Runs a validated action, from the card or from the page. Actions only
// navigate: a link opens in a new tab, and a screen opens in the wallet.
export const runBannerAction = (
  action: BannerAction,
  context: BannerActionContext,
) => {
  if (action.type === "url") {
    openTab(action.url);
    return;
  }
  navigateTo(
    BANNER_SCREEN_ROUTES[action.screen],
    context.navigate,
    screenQuery(action, context),
  );
};
