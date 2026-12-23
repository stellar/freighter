import React, { useEffect, useRef } from "react";

import { PromoBanner } from "@shared/helpers/promoBanner/types";

import { PromoBannerCard } from "../PromoBannerCard";

import "./styles.scss";

interface PromoBannerSlotProps {
  banner: PromoBanner;
  onOpen: (banner: PromoBanner) => void;
  onDismiss: (banner: PromoBanner) => void;
  // The card became at least half visible.
  onVisible?: (banner: PromoBanner) => void;
}

// How much of the card must be on screen to count as seen.
const VISIBLE_RATIO = 0.5;

// Home's banner slot. It draws one card. The list of live banners, their
// order and their dismissals are kept by the code that feeds this, so a
// layout for several banners can take this component's place.
export const PromoBannerSlot = ({
  banner,
  onOpen,
  onDismiss,
  onVisible,
}: PromoBannerSlotProps) => {
  const slotRef = useRef<HTMLDivElement>(null);

  // The latest banner and callback, without rebuilding the observer on
  // every render.
  const visibleRef = useRef({ banner, onVisible });
  visibleRef.current = { banner, onVisible };

  // Watches the card against the window, so it counts as seen when Home
  // scrolls it into view as well as when Home opens on it.
  useEffect(() => {
    const slot = slotRef.current;
    if (!slot || typeof IntersectionObserver === "undefined") {
      return undefined;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (
            entry.isIntersecting &&
            entry.intersectionRatio >= VISIBLE_RATIO
          ) {
            visibleRef.current.onVisible?.(visibleRef.current.banner);
          }
        });
      },
      { threshold: VISIBLE_RATIO },
    );
    observer.observe(slot);
    return () => observer.disconnect();
  }, [banner.id]);

  return (
    <div
      className="PromoBannerSlot"
      data-testid="promo-banner-slot"
      data-banner-id={banner.id}
      ref={slotRef}
    >
      <PromoBannerCard banner={banner} onOpen={onOpen} onDismiss={onDismiss} />
    </div>
  );
};
