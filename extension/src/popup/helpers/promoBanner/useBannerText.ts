import { createContext, useContext, useMemo } from "react";
import { useTranslation } from "react-i18next";

import { PromoBanner } from "@shared/helpers/promoBanner/types";

import {
  registerBannerTranslations,
  translateBannerText,
} from "./bannerTranslations";

export type BannerText = (english: string) => string;

// Lets the preview panel draw a banner in a language other than the
// wallet's. Everywhere else it is unset.
export const BannerLanguageContext = createContext<string | undefined>(
  undefined,
);

// Turns a banner's English text into the text to show. Every banner
// component reads its text through this, so translations apply in one place.
export const useBannerText = (banner: PromoBanner): BannerText => {
  // Subscribes the component to language changes.
  const { i18n: activeI18n } = useTranslation();
  const activeLanguage = activeI18n?.language;
  const language = useContext(BannerLanguageContext);

  return useMemo(() => {
    // Banners in the store are registered when the flags load, and this
    // then does nothing. It covers a banner that is drawn before that, or
    // that is not in the store, and it has to run before the first paint.
    // The next sync with the store removes what it added.
    registerBannerTranslations(banner);
    return (english: string) =>
      translateBannerText(banner.id, english, { language });
    // activeLanguage is read by i18next, not here: it is listed so the text
    // is resolved again when the wallet's language changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [banner, language, activeLanguage]);
};
