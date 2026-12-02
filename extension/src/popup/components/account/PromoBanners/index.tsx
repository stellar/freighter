import React from "react";
import { useNavigate } from "react-router-dom";

import { PromoBanner } from "@shared/helpers/promoBanner/types";
import { ROUTES } from "popup/constants/routes";
import { PromoBannerCarousel } from "popup/components/promoBanner/PromoBannerCarousel";
import { navigateTo } from "popup/helpers/navigate";
import {
  CARD_CTA_ID,
  promoBannerQuery,
} from "popup/helpers/promoBanner/constants";
import { runBannerAction } from "popup/helpers/promoBanner/runBannerAction";
import { usePromoBanners } from "popup/helpers/promoBanner/usePromoBanners";
import {
  emitPromoBannerCtaTapped,
  emitPromoBannerDismissed,
  emitPromoBannerViewed,
} from "popup/metrics/promoBanner";

// Home's banner slot: every live remote banner for the active network.
export const PromoBanners = () => {
  const navigate = useNavigate();
  const { banners, dismiss } = usePromoBanners();

  const handleOpen = (banner: PromoBanner) => {
    if (banner.page) {
      navigateTo(ROUTES.promoBanner, navigate, promoBannerQuery(banner.id));
      return;
    }
    if (banner.action) {
      emitPromoBannerCtaTapped({
        bannerId: banner.id,
        ctaId: CARD_CTA_ID,
        action: banner.action,
      });
      runBannerAction(banner.action, {
        navigate,
        bannerId: banner.id,
        ctaId: CARD_CTA_ID,
      });
    }
  };

  const handleDismiss = async (banner: PromoBanner) => {
    // Only once the background has recorded it.
    if (await dismiss(banner.id)) {
      emitPromoBannerDismissed(banner.id);
    }
  };

  const handleCardVisible = (banner: PromoBanner, position: number) => {
    emitPromoBannerViewed({
      bannerId: banner.id,
      position,
      bannerCount: banners.length,
    });
  };

  return (
    <PromoBannerCarousel
      banners={banners}
      onOpen={handleOpen}
      onDismiss={handleDismiss}
      onCardVisible={handleCardVisible}
    />
  );
};
