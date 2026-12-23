import type { i18n as I18n } from "i18next";

import { PROMO_BANNER_FLAG_PREFIX } from "@shared/helpers/promoBanner/validate";
import { PromoBanner } from "@shared/helpers/promoBanner/types";
import i18n from "popup/helpers/localizationConfig";

// The wallet's own strings live in i18next's default namespace.
const WALLET_NAMESPACE = "translation";

// A payload's English text is the source, so a block for English has
// nothing to translate and is left out.
const SOURCE_LANGUAGE = "en";

// True for English and its regional variants, such as `en-US`.
const isSourceLanguage = (language: string | undefined) =>
  language?.split("-")[0].toLowerCase() === SOURCE_LANGUAGE;

// Each banner's translations are registered under a namespace of its own,
// named after its flag.
export const bannerNamespace = (bannerId: string) =>
  `${PROMO_BANNER_FLAG_PREFIX}${bannerId}`;

type BannerTranslationSource = Pick<PromoBanner, "id" | "translations">;

interface Registration {
  // The block the bundles were made from, to tell an edited payload apart.
  translations: PromoBanner["translations"];
  languages: string[];
}

// What each i18next instance holds, by banner id. i18next cannot list a
// namespace's languages, so the bundles to remove are remembered here.
const registrations = new WeakMap<I18n, Map<string, Registration>>();

const registeredOn = (instance: I18n) => {
  let registered = registrations.get(instance);
  if (!registered) {
    registered = new Map();
    registrations.set(instance, registered);
  }
  return registered;
};

// Removes a banner's bundles once the banner is gone.
export const removeBannerTranslations = (
  bannerId: string,
  instance: I18n = i18n,
) => {
  const registered = registeredOn(instance);
  const namespace = bannerNamespace(bannerId);
  (registered.get(bannerId)?.languages ?? []).forEach((language) => {
    instance.removeResourceBundle(language, namespace);
  });
  registered.delete(bannerId);
};

// Adds a banner's `translations` block to i18next, one bundle per language.
// Safe to call again: the same block is left alone, and a changed one
// replaces what was there, so an edited payload leaves no stale strings.
export const registerBannerTranslations = (
  banner: BannerTranslationSource,
  instance: I18n = i18n,
) => {
  const registered = registeredOn(instance);
  if (registered.get(banner.id)?.translations === banner.translations) {
    return;
  }
  removeBannerTranslations(banner.id, instance);

  const namespace = bannerNamespace(banner.id);
  const languages = Object.keys(banner.translations ?? {}).filter(
    (language) => language !== SOURCE_LANGUAGE,
  );
  languages.forEach((language) => {
    instance.addResourceBundle(
      language,
      namespace,
      banner.translations[language],
      false,
      true,
    );
  });
  registered.set(banner.id, {
    translations: banner.translations,
    languages,
  });
};

// Makes i18next hold the translations of exactly these banners: each one is
// registered, and a banner that is no longer in the list is removed.
export const syncBannerTranslations = (
  banners: BannerTranslationSource[],
  instance: I18n = i18n,
) => {
  const liveIds = new Set(banners.map((banner) => banner.id));
  [...registeredOn(instance).keys()]
    .filter((bannerId) => !liveIds.has(bannerId))
    .forEach((bannerId) => removeBannerTranslations(bannerId, instance));
  banners.forEach((banner) => registerBannerTranslations(banner, instance));
};

interface TranslateOptions {
  // Defaults to the wallet's current language.
  language?: string;
  instance?: I18n;
}

// Looks one English string up in one namespace, in the user's language and
// its regional parents only, so `pt-BR` finds a `pt` bundle. A miss returns
// an empty string.
const lookUp = (
  instance: I18n,
  namespace: string,
  english: string,
  language: string | undefined,
): string => {
  const found = instance.t(english, {
    ns: namespace,
    lng: language,
    // Another language's text is not a translation. Without this i18next
    // would also try the fallback language in the same namespace.
    fallbackLng: false,
    defaultValue: "",
    // English text holds dots and colons, which are i18next's separators.
    keySeparator: false,
    nsSeparator: false,
    // Banner text is plain: nothing in it is a placeholder or a nested key.
    skipInterpolation: true,
    nest: false,
  });
  return typeof found === "string" ? found : "";
};

// Resolves one piece of a banner's English text. In the user's language it
// tries the banner's own block, then the wallet's existing translation of
// the same English text, then falls back to the English. Each string
// resolves alone: one with no translation falls back while the rest of the
// banner stays translated.
//
// In English the text is returned as the payload has it, with no lookup.
// Some of the wallet's English keys are not their own text (a few add a
// full stop, a few are labels for a longer string), and a banner line equal
// to one of those keys would otherwise show the wallet's wording.
export const translateBannerText = (
  bannerId: string,
  english: string,
  { language, instance = i18n }: TranslateOptions = {},
): string => {
  // `instance.language` is what i18next translates into when none is given.
  // `resolvedLanguage` would be wrong here: it is English for a language the
  // wallet does not ship, and a banner can still carry that language.
  if (isSourceLanguage(language ?? instance.language)) {
    return english;
  }
  return (
    lookUp(instance, bannerNamespace(bannerId), english, language) ||
    lookUp(instance, WALLET_NAMESPACE, english, language) ||
    english
  );
};
