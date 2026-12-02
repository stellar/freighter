import { NavigateFunction } from "react-router-dom";

import { BannerAction } from "@shared/helpers/promoBanner/types";
import { openTab } from "popup/helpers/navigate";

export interface BannerActionContext {
  navigate: NavigateFunction;
  bannerId: string;
  // The button's id, or `card` when the card runs its own action.
  ctaId: string;
}

// Runs a validated action, from the card or from the page. Actions only
// navigate.
export const runBannerAction = (
  action: BannerAction,
  _context: BannerActionContext,
) => {
  if (action.type === "url") {
    openTab(action.url);
  }
};
