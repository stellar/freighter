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

  return (
    <PromoBannerCarousel
      banners={banners}
      onOpen={handleOpen}
      onDismiss={handleDismiss}
    />
  );
};
