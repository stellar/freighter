import React from "react";
import { Icon } from "@stellar/design-system";
import { useTranslation } from "react-i18next";

import { PromoBanner } from "@shared/helpers/promoBanner/types";
import { useBannerText } from "popup/helpers/promoBanner/useBannerText";

import { BannerThemeLayers } from "../BannerThemeLayers";
import { getBannerThemeProps, withModifiers } from "../theme";

import "./styles.scss";

interface PromoBannerCardProps {
  banner: PromoBanner;
  onOpen: (banner: PromoBanner) => void;
  onDismiss: (banner: PromoBanner) => void;
}

// The Home card of a remote banner. Every theme draws through this one
// component with the same layout.
export const PromoBannerCard = ({
  banner,
  onOpen,
  onDismiss,
}: PromoBannerCardProps) => {
  const { t } = useTranslation();
  const text = useBannerText(banner);
  const theme = getBannerThemeProps(banner.card.theme);
  // With no theme this is the wallet's default dark card.
  const sdsThemeClass = theme.sdsThemeClass ?? "sds-theme-dark";

  return (
    <div
      className={`${withModifiers("PromoBannerCard", theme.modifiers)} ${sdsThemeClass}`}
      data-testid={`promo-banner-card-${banner.id}`}
    >
      <BannerThemeLayers theme={theme} size="card" />
      <button
        type="button"
        className="PromoBannerCard__content"
        onClick={() => onOpen(banner)}
        data-testid={`promo-banner-open-${banner.id}`}
      >
        <span className="PromoBannerCard__title">
          {text(banner.card.title)}
        </span>
        {banner.card.subtitle ? (
          <span className="PromoBannerCard__subtitle">
            {text(banner.card.subtitle)}
          </span>
        ) : null}
      </button>
      {banner.dismissible ? (
        <button
          type="button"
          className="PromoBannerCard__dismiss"
          onClick={() => onDismiss(banner)}
          aria-label={t("Dismiss banner")}
          data-testid={`promo-banner-dismiss-${banner.id}`}
        >
          <Icon.X />
        </button>
      ) : null}
    </div>
  );
};
