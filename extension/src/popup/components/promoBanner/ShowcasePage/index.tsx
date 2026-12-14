import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Button, Heading, Icon } from "@stellar/design-system";
import { useTranslation } from "react-i18next";

import {
  BannerAction,
  BannerButton,
  BannerHeroEntrance,
  PromoBanner,
  ShowcaseItem,
  ShowcasePage as ShowcasePageContent,
  SpotlightPage as SpotlightPageContent,
} from "@shared/helpers/promoBanner/types";
import { View } from "popup/basics/layout/View";
import { BannerActionAvailability } from "popup/helpers/promoBanner/bannerActionAvailability";
import {
  BannerText,
  useBannerText,
} from "popup/helpers/promoBanner/useBannerText";

import { BannerThemeLayers } from "../BannerThemeLayers";
import { getBannerThemeProps, withModifiers } from "../theme";

import "./styles.scss";

export const DEFAULT_HERO_ENTRANCE: BannerHeroEntrance = "rise";

// The scroll cue scrolls the page until it sits this far below the close
// button's bar, with the items under it.
const SCROLL_CUE_GAP = 20;
const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

export interface BannerPageProps {
  banner: PromoBanner;
  onClose: () => void;
  // A button or the footer link was pressed. `scrollTop` is where the page
  // is, so the caller can bring it back there.
  onAction: (action: BannerAction, ctaId: string, scrollTop: number) => void;
  // Set when the user comes back from a button's screen: the page opens
  // scrolled here and does not replay its entrance.
  returnScrollTop?: number;
  // How to offer a button or the footer link. Without it all are usable.
  getActionAvailability?: (action: BannerAction) => BannerActionAvailability;
  onScroll?: (scroller: HTMLDivElement) => void;
}

interface ShowcasePageProps extends BannerPageProps {
  page: ShowcasePageContent;
}

const isLink = (action: BannerAction) => action.type === "url";

interface ShowcaseButtonProps {
  button: BannerButton;
  text: BannerText;
  onPress: (button: BannerButton) => void;
  availability?: BannerActionAvailability;
}

// A page button in any of the four styles. Every layout draws its buttons
// with it.
export const ShowcaseButton = ({
  button,
  text,
  onPress,
  availability = "available",
}: ShowcaseButtonProps) => {
  if (availability === "hidden") {
    return null;
  }
  // The account cannot use this screen yet.
  const isDisabled = availability === "disabled";
  const icon = isLink(button.action) ? <Icon.ArrowUpRight /> : undefined;
  const testId = `promo-banner-button-${button.id}`;

  // No SDS Button variant is transparent, so the text style is drawn here at
  // the metrics of the SDS lg Button the other styles use.
  if (button.style === "text") {
    return (
      <button
        type="button"
        className="ShowcasePage__text-button"
        disabled={isDisabled}
        onClick={() => onPress(button)}
        data-testid={testId}
      >
        {text(button.label)}
        {icon}
      </button>
    );
  }

  return (
    <Button
      size="lg"
      variant={button.style}
      isFullWidth
      isRounded
      icon={icon}
      iconPosition="right"
      disabled={isDisabled}
      onClick={() => onPress(button)}
      data-testid={testId}
    >
      {text(button.label)}
    </Button>
  );
};

interface ShowcaseItemRowProps {
  item: ShowcaseItem;
  text: BannerText;
  onPress: (button: BannerButton) => void;
  getActionAvailability?: (action: BannerAction) => BannerActionAvailability;
}

const ShowcaseItemRow = ({
  item,
  text,
  onPress,
  getActionAvailability,
}: ShowcaseItemRowProps) => (
  <div className="ShowcasePage__item" data-testid="promo-banner-item">
    <div className="ShowcasePage__item__info">
      <div className="ShowcasePage__item__heading">
        {item.icon_url ? (
          // Decorative: the title beside it names the item.
          <img
            className="ShowcasePage__item__icon"
            src={item.icon_url}
            alt=""
          />
        ) : null}
        <div>
          <div className="ShowcasePage__item__title">{text(item.title)}</div>
          {item.subtitle ? (
            <div className="ShowcasePage__item__subtitle">
              {text(item.subtitle)}
            </div>
          ) : null}
        </div>
      </div>
      {item.description ? (
        <div className="ShowcasePage__item__description">
          {text(item.description)}
        </div>
      ) : null}
    </div>
    <div className="ShowcasePage__item__buttons">
      {item.buttons.map((button) => (
        <ShowcaseButton
          key={button.id}
          button={button}
          text={text}
          onPress={onPress}
          availability={getActionAvailability?.(button.action)}
        />
      ))}
    </div>
  </div>
);

interface ShowcaseHeroProps {
  // A spotlight page's hero is the same without a scroll cue.
  hero: ShowcasePageContent["hero"] | SpotlightPageContent["hero"];
  // An image theme's image, which the hero draws so it scrolls with it.
  themeImageUrl: string | null;
  text: BannerText;
  onScrollCue?: (event: React.MouseEvent<HTMLButtonElement>) => void;
  // An image finished loading or failed and was taken out, either of which
  // can change the page's height.
  onImageLoad?: () => void;
}

// A page's first screen: the theme's image, the backdrop and the image, the
// title and subtitle, and the scroll cue when the layout has one.
export const ShowcaseHero = ({
  hero,
  themeImageUrl,
  text,
  onScrollCue,
  onImageLoad,
}: ShowcaseHeroProps) => {
  // An image that fails to load is left out. The rest of the page stays.
  const [failedImages, setFailedImages] = useState<string[]>([]);
  const canShow = (url: string | undefined | null): url is string =>
    Boolean(url) && !failedImages.includes(url as string);
  const markFailed = (url: string) =>
    setFailedImages((failed) => [...failed, url]);
  // An image that failed is taken out of the page, which makes it shorter,
  // as one that loads can make it taller.
  const onImageLoadRef = useRef(onImageLoad);
  onImageLoadRef.current = onImageLoad;
  useEffect(() => {
    if (failedImages.length > 0) {
      onImageLoadRef.current?.();
    }
  }, [failedImages]);
  const scrollCue = "scroll_cue" in hero ? hero.scroll_cue : undefined;

  return (
    <section className="ShowcasePage__hero">
      {canShow(themeImageUrl) ? (
        <img
          className="ShowcasePage__theme-image"
          src={themeImageUrl}
          alt=""
          aria-hidden="true"
          onLoad={onImageLoad}
          onError={() => markFailed(themeImageUrl as string)}
          data-testid="promo-banner-page-theme-image"
        />
      ) : null}
      {canShow(hero.backdrop_url) ? (
        <div className="ShowcasePage__backdrop" aria-hidden="true">
          <img
            src={hero.backdrop_url}
            alt=""
            onLoad={onImageLoad}
            onError={() => markFailed(hero.backdrop_url as string)}
            data-testid="promo-banner-page-backdrop"
          />
        </div>
      ) : null}
      {canShow(hero.image_url) ? (
        <img
          className="ShowcasePage__image"
          src={hero.image_url}
          alt=""
          aria-hidden="true"
          onLoad={onImageLoad}
          onError={() => markFailed(hero.image_url as string)}
          data-testid="promo-banner-page-image"
        />
      ) : null}
      <div className="ShowcasePage__intro">
        <Heading
          as="h1"
          size="sm"
          weight="medium"
          addlClassName="ShowcasePage__title"
        >
          {text(hero.title)}
        </Heading>
        {hero.subtitle ? (
          <div className="ShowcasePage__subtitle">{text(hero.subtitle)}</div>
        ) : null}
      </div>
      {scrollCue ? (
        <button
          type="button"
          className="ShowcasePage__scroll-cue"
          onClick={onScrollCue}
          data-testid="promo-banner-page-scroll-cue"
        >
          {text(scrollCue)}
          <Icon.ChevronDown aria-hidden="true" />
        </button>
      ) : null}
    </section>
  );
};

// The `showcase` page layout: a hero at least one screen tall, a list of
// items with buttons, and a footer link. It generalizes the Ethena launch
// page. Every value it draws comes from a validated payload.
export const ShowcasePage = ({
  banner,
  page,
  onClose,
  onAction,
  returnScrollTop,
  getActionAvailability,
  onScroll,
}: ShowcasePageProps) => {
  const { t } = useTranslation();
  const text = useBannerText(banner);
  const footerAvailability =
    (page.footer_link && getActionAvailability?.(page.footer_link.action)) ??
    "available";
  const theme = getBannerThemeProps(page.theme);
  const { hero } = page;

  const scrollerRef = useRef<HTMLDivElement>(null);
  const headerRef = useRef<HTMLDivElement>(null);
  const isReturning = returnScrollTop !== undefined;

  // The close button's bar fills in once the page scrolls (see styles).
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
  // An image that loads makes the page taller, which changes how much of
  // it has been seen.
  const reportScroll = () => {
    if (scrollerRef.current) {
      onScrollRef.current?.(scrollerRef.current);
    }
  };
  useEffect(() => {
    if (scrollerRef.current) {
      onScrollRef.current?.(scrollerRef.current);
    }
  }, []);

  const handleScroll = (event: React.UIEvent<HTMLDivElement>) => {
    setIsScrolled(event.currentTarget.scrollTop > 0);
    onScroll?.(event.currentTarget);
  };

  const handleScrollToItems = (event: React.MouseEvent<HTMLButtonElement>) => {
    const scroller = scrollerRef.current;
    if (!scroller) {
      return;
    }
    const cueTop =
      event.currentTarget.getBoundingClientRect().top -
      scroller.getBoundingClientRect().top;
    const barHeight = headerRef.current?.offsetHeight ?? 0;
    scroller.scrollTo({
      top: scroller.scrollTop + cueTop - barHeight - SCROLL_CUE_GAP,
      behavior: window.matchMedia?.(REDUCED_MOTION_QUERY)?.matches
        ? "auto"
        : "smooth",
    });
  };

  const handlePress = (action: BannerAction, ctaId: string) =>
    onAction(action, ctaId, scrollerRef.current?.scrollTop ?? 0);

  const entrance = hero.entrance ?? DEFAULT_HERO_ENTRANCE;
  const pageClassName = [
    withModifiers("ShowcasePage", [
      ...theme.modifiers,
      `entrance-${entrance}`,
      ...(isReturning ? ["returning"] : []),
    ]),
    // With no theme the page follows the wallet's own theme.
    theme.sdsThemeClass ?? "",
  ]
    .join(" ")
    .trim();

  return (
    // Home's frame: in fullscreen mode a centred column with vertical
    // borders, which the page fills instead of the whole window.
    <View.Inset
      hasVerticalBorder
      hasNoPadding
      additionalClassName="ShowcasePage__frame"
      data-testid="promo-banner-page-frame"
    >
      <div className="ShowcasePage__surface" style={theme.style}>
        {/* Outside the scroller, so a color theme's fill, gradient and glow
          stay fixed to the window while the content scrolls over them. An
          image theme draws its image in the hero, where it scrolls. */}
        <BannerThemeLayers theme={theme} size="page" hideImage />
        <div
          ref={scrollerRef}
          className={pageClassName}
          onScroll={handleScroll}
          data-testid="promo-banner-page"
        >
          <div
            ref={headerRef}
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
            hero={hero}
            themeImageUrl={theme.imageUrl}
            text={text}
            onScrollCue={handleScrollToItems}
            onImageLoad={reportScroll}
          />

          <section className="ShowcasePage__items">
            {page.items.map((item, index) => (
              <ShowcaseItemRow
                // Items have no id, and the list never reorders.
                key={index}
                item={item}
                text={text}
                onPress={(button) => handlePress(button.action, button.id)}
                getActionAvailability={getActionAvailability}
              />
            ))}
            {page.footer_link && footerAvailability !== "hidden" ? (
              <button
                type="button"
                className="ShowcasePage__footer-link"
                disabled={footerAvailability === "disabled"}
                onClick={() =>
                  page.footer_link &&
                  handlePress(page.footer_link.action, page.footer_link.id)
                }
                data-testid={`promo-banner-button-${page.footer_link.id}`}
              >
                {text(page.footer_link.label)}
                {isLink(page.footer_link.action) ? <Icon.ArrowUpRight /> : null}
              </button>
            ) : null}
          </section>
        </div>
      </div>
    </View.Inset>
  );
};
