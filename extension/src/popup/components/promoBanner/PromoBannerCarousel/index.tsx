import React, { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { PromoBanner } from "@shared/helpers/promoBanner/types";

import { PromoBannerCard } from "../PromoBannerCard";

import "./styles.scss";

interface PromoBannerCarouselProps {
  // Already filtered and sorted, highest priority first.
  banners: PromoBanner[];
  onOpen: (banner: PromoBanner) => void;
  onDismiss: (banner: PromoBanner) => void;
  // A card became at least half visible. `position` starts at 0.
  onCardVisible?: (banner: PromoBanner, position: number) => void;
}

// How much of a card must be on screen to count as seen.
const VISIBLE_RATIO = 0.5;

// One card per live banner in a row that snaps as it is swiped, with a dot
// per card. A single banner is a plain card with no dots.
export const PromoBannerCarousel = ({
  banners,
  onOpen,
  onDismiss,
  onCardVisible,
}: PromoBannerCarouselProps) => {
  const { t } = useTranslation();
  const trackRef = useRef<HTMLDivElement>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const count = banners.length;

  // The latest list and callback, without rebuilding the observer on every
  // render.
  const visibleRef = useRef({ banners, onCardVisible });
  visibleRef.current = { banners, onCardVisible };
  const bannerIds = banners.map((banner) => banner.id).join(",");

  // Watches each card against the window, so a card counts as seen whether
  // it came into view by swiping the row or by scrolling Home.
  useEffect(() => {
    const track = trackRef.current;
    if (!track || typeof IntersectionObserver === "undefined") {
      return undefined;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (
            !entry.isIntersecting ||
            entry.intersectionRatio < VISIBLE_RATIO
          ) {
            return;
          }
          const { bannerId } = (entry.target as HTMLElement).dataset;
          const position = visibleRef.current.banners.findIndex(
            (banner) => banner.id === bannerId,
          );
          if (position >= 0) {
            visibleRef.current.onCardVisible?.(
              visibleRef.current.banners[position],
              position,
            );
          }
        });
      },
      { threshold: VISIBLE_RATIO },
    );
    Array.from(track.children).forEach((slide) => observer.observe(slide));
    return () => observer.disconnect();
  }, [bannerIds]);

  // A dismissed card can leave the index past the end.
  useEffect(() => {
    setActiveIndex((index) => Math.min(index, Math.max(count - 1, 0)));
  }, [count]);

  if (count === 0) {
    return null;
  }

  const handleScroll = () => {
    const track = trackRef.current;
    if (!track || track.clientWidth === 0) {
      return;
    }
    const index = Math.round(track.scrollLeft / track.clientWidth);
    setActiveIndex(Math.min(Math.max(index, 0), count - 1));
  };

  const scrollToIndex = (index: number) => {
    const track = trackRef.current;
    if (!track) {
      return;
    }
    const slide = track.children[index] as HTMLElement | undefined;
    slide?.scrollIntoView?.({
      behavior: "auto",
      block: "nearest",
      inline: "start",
    });
    setActiveIndex(index);
  };

  return (
    <div className="PromoBannerCarousel" data-testid="promo-banner-carousel">
      <div
        className="PromoBannerCarousel__track"
        ref={trackRef}
        onScroll={handleScroll}
      >
        {banners.map((banner) => (
          <div
            className="PromoBannerCarousel__slide"
            key={banner.id}
            data-banner-id={banner.id}
          >
            <PromoBannerCard
              banner={banner}
              onOpen={onOpen}
              onDismiss={onDismiss}
            />
          </div>
        ))}
      </div>
      {count > 1 ? (
        <div
          className="PromoBannerCarousel__dots"
          data-testid="promo-banner-dots"
        >
          {banners.map((banner, index) => (
            <button
              type="button"
              key={banner.id}
              className={`PromoBannerCarousel__dot${
                index === activeIndex ? " PromoBannerCarousel__dot--active" : ""
              }`}
              onClick={() => scrollToIndex(index)}
              aria-label={t("Show banner {{position}} of {{count}}", {
                position: index + 1,
                count,
              })}
              aria-current={index === activeIndex}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
};
