import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Icon } from "@stellar/design-system";
import { useTranslation } from "react-i18next";

import {
  BannerAction,
  SpotlightPage as SpotlightPageContent,
} from "@shared/helpers/promoBanner/types";
import { View } from "popup/basics/layout/View";
import { useBannerText } from "popup/helpers/promoBanner/useBannerText";

import { BannerThemeLayers } from "../BannerThemeLayers";
import {
  BannerPageProps,
  DEFAULT_HERO_ENTRANCE,
  ShowcaseButton,
  ShowcaseHero,
} from "../ShowcasePage";
import { getBannerThemeProps, withModifiers } from "../theme";

import "./styles.scss";

interface SpotlightPageProps extends BannerPageProps {
  page: SpotlightPageContent;
}

// The `spotlight` page layout: a hero that fills the window, with the page's
// buttons pinned under it. It shares the showcase page's frame, theme layers
// and hero. In a window too short for the hero, the hero scrolls and the
// buttons stay where they are.
export const SpotlightPage = ({
  banner,
  page,
  onClose,
  onAction,
  returnScrollTop,
  onScroll,
  getActionAvailability,
}: SpotlightPageProps) => {
  const { t } = useTranslation();
  const text = useBannerText(banner);
  const theme = getBannerThemeProps(page.theme);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const isReturning = returnScrollTop !== undefined;

  // The close button's bar fills in once the hero scrolls under it, as on
  // the showcase page. The hero scrolls in a window too short for it.
  const [isScrolled, setIsScrolled] = useState(Boolean(returnScrollTop));
  // Before the first paint, so the page never shows at the top first.
  useLayoutEffect(() => {
    if (returnScrollTop !== undefined && scrollerRef.current) {
      scrollerRef.current.scrollTop = returnScrollTop;
    }
  }, [returnScrollTop]);

  // Reports what is on screen before any scrolling, and after a return.
  const onScrollRef = useRef(onScroll);
  onScrollRef.current = onScroll;
  useEffect(() => {
    if (scrollerRef.current) {
      onScrollRef.current?.(scrollerRef.current);
    }
  }, []);

  const handlePress = (action: BannerAction, ctaId: string) =>
    onAction(action, ctaId, scrollerRef.current?.scrollTop ?? 0);

  const entrance = page.hero.entrance ?? DEFAULT_HERO_ENTRANCE;
  const themeClass = theme.sdsThemeClass ?? "";
  const pageClassName = [
    withModifiers("ShowcasePage", [
      ...theme.modifiers,
      "spotlight",
      `entrance-${entrance}`,
      ...(isReturning ? ["returning"] : []),
    ]),
    // With no theme the page follows the wallet's own theme.
    themeClass,
  ]
    .join(" ")
    .trim();
  const buttonsClassName = [
    withModifiers("SpotlightPage__buttons", theme.modifiers),
    themeClass,
  ]
    .join(" ")
    .trim();

  return (
    <View.Inset
      hasVerticalBorder
      hasNoPadding
      additionalClassName="ShowcasePage__frame"
      data-testid="promo-banner-page-frame"
    >
      <div className="ShowcasePage__surface" style={theme.style}>
        {/* Nothing scrolls over the theme here, but the image is still drawn
          by the hero, as on the showcase page. */}
        <BannerThemeLayers theme={theme} size="page" hideImage />
        <div
          ref={scrollerRef}
          className={pageClassName}
          onScroll={(event) => {
            setIsScrolled(event.currentTarget.scrollTop > 0);
            onScroll?.(event.currentTarget);
          }}
          data-testid="promo-banner-page"
        >
          <div
            className={`ShowcasePage__header${isScrolled ? " ShowcasePage__header--scrolled" : ""}`}
            data-testid="promo-banner-page-header"
          >
            <button
              type="button"
              className="ShowcasePage__close"
              aria-label={t("Close")}
              onClick={onClose}
              data-testid="promo-banner-page-close"
            >
              <Icon.X />
            </button>
          </div>
          <ShowcaseHero
            hero={page.hero}
            themeImageUrl={theme.imageUrl}
            text={text}
            onImageLoad={() => {
              if (scrollerRef.current) {
                onScrollRef.current?.(scrollerRef.current);
              }
            }}
          />
        </div>
        <div
          className={buttonsClassName}
          data-testid="promo-banner-page-buttons"
        >
          {page.buttons.map((button) => (
            <ShowcaseButton
              key={button.id}
              button={button}
              text={text}
              onPress={() => handlePress(button.action, button.id)}
              availability={getActionAvailability?.(button.action)}
            />
          ))}
        </div>
      </div>
    </View.Inset>
  );
};
