import React from "react";

import { PromoBanner } from "@shared/helpers/promoBanner/types";

import { PromoBannerCard } from "../PromoBannerCard";

import "./styles.scss";

interface PromoBannerSlotProps {
  banner: PromoBanner;
  onOpen: (banner: PromoBanner) => void;
  onDismiss: (banner: PromoBanner) => void;
}

// Home's banner slot. It draws one card. The list of live banners, their
// order and their dismissals are kept by the code that feeds this, so a
// layout for several banners can take this component's place.
export const PromoBannerSlot = ({
  banner,
  onOpen,
  onDismiss,
}: PromoBannerSlotProps) => (
  <div
    className="PromoBannerSlot"
    data-testid="promo-banner-slot"
    data-banner-id={banner.id}
  >
    <PromoBannerCard banner={banner} onOpen={onOpen} onDismiss={onDismiss} />
  </div>
);
