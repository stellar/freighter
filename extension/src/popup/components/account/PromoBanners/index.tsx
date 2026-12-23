import React, { useRef } from "react";
import { useNavigate } from "react-router-dom";

import { PromoBanner } from "@shared/helpers/promoBanner/types";
import { ROUTES } from "popup/constants/routes";
import { useBannerRequirementGate } from "popup/components/promoBanner/BannerRequirementSheet";
import { PromoBannerSlot } from "popup/components/promoBanner/PromoBannerSlot";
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

// Home's banner slot. Home shows one banner: of the live banners for the
// active network that the user has not closed, the one with the highest
// priority. When the user closes it, the next one takes its place.
export const PromoBanners = () => {
  const navigate = useNavigate();
  // The whole list, highest priority first. Only the first is drawn.
  const { banners, dismiss } = usePromoBanners();
  const banner = banners.at(0);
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

  // `position` and `bannerCount` describe the cards in the slot. Home draws
  // one, so it is the first of one.
  const handleVisible = (seen: PromoBanner) => {
    emitPromoBannerViewed({ bannerId: seen.id, position: 0, bannerCount: 1 });
  };

  if (!banner) {
    return null;
  }

  return (
    <>
      <PromoBannerSlot
        banner={banner}
        onOpen={handleOpen}
        onDismiss={handleDismiss}
        onVisible={handleVisible}
      />
      {requirementSheet}
    </>
  );
};
