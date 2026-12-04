import React, { useRef } from "react";
import { useNavigate } from "react-router-dom";

import { PromoBanner } from "@shared/helpers/promoBanner/types";
import { ROUTES } from "popup/constants/routes";
import { useBannerRequirementGate } from "popup/components/promoBanner/BannerRequirementSheet";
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
  const { runWhenMet, sheet: requirementSheet } = useBannerRequirementGate();

  const handleOpen = (banner: PromoBanner) => {
    if (banner.page) {
      navigateTo(ROUTES.promoBanner, navigate, promoBannerQuery(banner.id));
      return;
    }
    if (banner.action) {
      const { action } = banner;
      // Counted when the action runs, so a press that stops at a
      // requirement the user then leaves is not a tap.
      runWhenMet(action, banner, () => {
        emitPromoBannerCtaTapped({
          bannerId: banner.id,
          ctaId: CARD_CTA_ID,
          action,
        });
        runBannerAction(action, {
          navigate,
          bannerId: banner.id,
          ctaId: CARD_CTA_ID,
        });
      });
    }
  };

  // The card stays until its dismissal is saved, so a second click can
  // land in between. It is one dismissal, saved and reported once.
  const pendingDismissals = useRef(new Set<string>());

  const handleDismiss = async (banner: PromoBanner) => {
    if (pendingDismissals.current.has(banner.id)) {
      return;
    }
    pendingDismissals.current.add(banner.id);
    // Only once the background has recorded it.
    const isSaved = await dismiss(banner.id);
    // A dismissal that failed can be tried again.
    pendingDismissals.current.delete(banner.id);
    if (isSaved) {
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
    <>
      <PromoBannerCarousel
        banners={banners}
        onOpen={handleOpen}
        onDismiss={handleDismiss}
        onCardVisible={handleCardVisible}
      />
      {requirementSheet}
    </>
  );
};
