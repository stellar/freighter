import React from "react";
import { useNavigate } from "react-router-dom";

import { PromoBanner } from "@shared/helpers/promoBanner/types";
import { ROUTES } from "popup/constants/routes";
import { PromoBannerSlot } from "popup/components/promoBanner/PromoBannerSlot";
import { navigateTo } from "popup/helpers/navigate";
import {
  CARD_CTA_ID,
  promoBannerQuery,
} from "popup/helpers/promoBanner/constants";
import { runBannerAction } from "popup/helpers/promoBanner/runBannerAction";
import { usePromoBanners } from "popup/helpers/promoBanner/usePromoBanners";

// Home's banner slot. Home shows one banner: of the live banners for the
// active network that the user has not closed, the one with the highest
// priority. When the user closes it, the next one takes its place.
export const PromoBanners = () => {
  const navigate = useNavigate();
  // The whole list, highest priority first. Only the first is drawn.
  const { banners, dismiss } = usePromoBanners();
  const banner = banners.at(0);

  const handleOpen = (banner: PromoBanner) => {
    if (banner.page) {
      navigateTo(ROUTES.promoBanner, navigate, promoBannerQuery(banner.id));
      return;
    }
    if (banner.action) {
      runBannerAction(banner.action, {
        navigate,
        bannerId: banner.id,
        ctaId: CARD_CTA_ID,
      });
    }
  };

  const handleDismiss = (banner: PromoBanner) => {
    dismiss(banner.id);
  };

  if (!banner) {
    return null;
  }

  return (
    <PromoBannerSlot
      banner={banner}
      onOpen={handleOpen}
      onDismiss={handleDismiss}
    />
  );
};
