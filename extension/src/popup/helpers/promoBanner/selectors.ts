import { createSelector } from "@reduxjs/toolkit";

import { allPromoBannersSelector } from "popup/ducks/remoteConfig";
import { settingsNetworkDetailsSelector } from "popup/ducks/settings";
import { bannersForNetwork } from "popup/helpers/promoBanner/readBannerFlags";

// The remote banners for the active network, highest priority first.
// Dismissed banners are still included.
export const promoBannersSelector = createSelector(
  allPromoBannersSelector,
  settingsNetworkDetailsSelector,
  (banners, networkDetails) =>
    bannersForNetwork(banners, networkDetails.network),
);
