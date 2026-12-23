import type { i18n as I18n } from "i18next";

import {
  bannerNamespace,
  registerBannerTranslations,
  removeBannerTranslations,
  syncBannerTranslations,
  translateBannerText,
} from "popup/helpers/promoBanner/bannerTranslations";

// i18next is replaced by a stub in every test (see setupTests). These tests
// need the real lookup, on an instance of their own.
const realI18next = jest.requireActual<typeof import("i18next")>("i18next");

const TITLE = "Meet Ethena on Stellar";
const SUBTITLE = "USDe and sUSDe are now available.";
const LEARN_MORE = "Learn more";
const UNTRANSLATED = "Swap to USDe: now live.";
const WALLET_KEY = "Transaction Rejected";

const banner = {
  id: "ethena",
  translations: {
    pt: {
      [TITLE]: "Conheça a Ethena na Stellar",
      [SUBTITLE]: "USDe e sUSDe já estão disponíveis.",
    },
    // A language the wallet does not ship.
    fr: { [TITLE]: "Découvrez Ethena sur Stellar" },
  },
};

const makeInstance = async (language: string): Promise<I18n> => {
  const instance = realI18next.createInstance();
  await instance.init({
    lng: language,
    fallbackLng: "en",
    resources: {
      en: {
        translation: {
          [LEARN_MORE]: "Learn more",
          // A wallet key whose English value is not the key itself.
          [WALLET_KEY]: "Transaction Rejected.",
        },
      },
      pt: {
        translation: {
          [LEARN_MORE]: "Saiba mais",
          // The banner's own block wins over the wallet's.
          [TITLE]: "wallet's version",
        },
      },
    },
  });
  return instance;
};

describe("banner translations", () => {
  it("names a banner's namespace after its flag", () => {
    expect(bannerNamespace("ethena")).toBe("promo_banner_ethena");
  });

  it("uses the banner's own block first", async () => {
    const instance = await makeInstance("pt");
    registerBannerTranslations(banner, instance);
    expect(translateBannerText("ethena", TITLE, { instance })).toBe(
      "Conheça a Ethena na Stellar",
    );
    expect(translateBannerText("ethena", SUBTITLE, { instance })).toBe(
      "USDe e sUSDe já estão disponíveis.",
    );
  });

  it("then the wallet's translation of the same English text", async () => {
    const instance = await makeInstance("pt");
    registerBannerTranslations(banner, instance);
    expect(translateBannerText("ethena", LEARN_MORE, { instance })).toBe(
      "Saiba mais",
    );
  });

  it("then the English, for that string alone", async () => {
    const instance = await makeInstance("pt");
    registerBannerTranslations(banner, instance);
    expect(translateBannerText("ethena", UNTRANSLATED, { instance })).toBe(
      UNTRANSLATED,
    );
    expect(translateBannerText("ethena", TITLE, { instance })).toBe(
      "Conheça a Ethena na Stellar",
    );
  });

  it("resolves a regional variant to its language's block", async () => {
    const instance = await makeInstance("pt-BR");
    registerBannerTranslations(banner, instance);
    expect(translateBannerText("ethena", TITLE, { instance })).toBe(
      "Conheça a Ethena na Stellar",
    );
  });

  it("translates into a language the wallet does not ship", async () => {
    const instance = await makeInstance("fr");
    registerBannerTranslations(banner, instance);
    expect(translateBannerText("ethena", TITLE, { instance })).toBe(
      "Découvrez Ethena sur Stellar",
    );
    // The wallet has no French, so its own strings stay English.
    expect(translateBannerText("ethena", LEARN_MORE, { instance })).toBe(
      "Learn more",
    );
  });

  it("shows English in English, and for a banner with no block", async () => {
    const instance = await makeInstance("en");
    registerBannerTranslations(banner, instance);
    expect(translateBannerText("ethena", TITLE, { instance })).toBe(TITLE);
    expect(translateBannerText("other", TITLE, { instance })).toBe(TITLE);
  });

  it("keeps the payload's English when it matches a wallet key", async () => {
    const instance = await makeInstance("en");
    registerBannerTranslations(banner, instance);
    expect(translateBannerText("ethena", WALLET_KEY, { instance })).toBe(
      WALLET_KEY,
    );
  });

  it("keeps the payload's English for a regional English", async () => {
    const instance = await makeInstance("en-US");
    registerBannerTranslations(banner, instance);
    expect(translateBannerText("ethena", WALLET_KEY, { instance })).toBe(
      WALLET_KEY,
    );
  });

  it("keeps the payload's English when English is asked for", async () => {
    const instance = await makeInstance("pt");
    registerBannerTranslations(banner, instance);
    expect(
      translateBannerText("ethena", WALLET_KEY, { instance, language: "en" }),
    ).toBe(WALLET_KEY);
    expect(
      translateBannerText("ethena", WALLET_KEY, {
        instance,
        language: "en-GB",
      }),
    ).toBe(WALLET_KEY);
  });

  it("can translate into a language other than the wallet's", async () => {
    const instance = await makeInstance("en");
    registerBannerTranslations(banner, instance);
    expect(
      translateBannerText("ethena", TITLE, { instance, language: "pt" }),
    ).toBe("Conheça a Ethena na Stellar");
  });

  it("keeps text that looks like a placeholder or a nested key as it is", async () => {
    const instance = await makeInstance("pt");
    const odd = "Earn {{rate}} on a.b: $t(key)";
    registerBannerTranslations(
      { id: "odd", translations: { pt: { [odd]: "Ganhe {{rate}} em a.b" } } },
      instance,
    );
    expect(translateBannerText("odd", odd, { instance })).toBe(
      "Ganhe {{rate}} em a.b",
    );
    expect(translateBannerText("ethena", odd, { instance })).toBe(odd);
  });

  it("does not expand a nested key or a placeholder in a translation", async () => {
    const instance = await makeInstance("pt");
    // A payload must not be able to read the wallet's own strings.
    const hostile = "Olá $t(Learn more) $t(translation:Learn more) {{lng}}";
    registerBannerTranslations(
      { id: "hostile", translations: { pt: { [TITLE]: hostile } } },
      instance,
    );
    expect(translateBannerText("hostile", TITLE, { instance })).toBe(hostile);
  });

  it("keeps each banner's translations apart", async () => {
    const instance = await makeInstance("pt");
    registerBannerTranslations(banner, instance);
    registerBannerTranslations(
      { id: "other", translations: { pt: { [SUBTITLE]: "outro" } } },
      instance,
    );
    expect(translateBannerText("other", SUBTITLE, { instance })).toBe("outro");
    expect(translateBannerText("ethena", SUBTITLE, { instance })).toBe(
      "USDe e sUSDe já estão disponíveis.",
    );
  });

  it("removes a banner's bundles when it is gone", async () => {
    const instance = await makeInstance("pt");
    registerBannerTranslations(banner, instance);
    expect(instance.hasResourceBundle("pt", "promo_banner_ethena")).toBe(true);

    removeBannerTranslations(banner.id, instance);

    expect(instance.hasResourceBundle("pt", "promo_banner_ethena")).toBe(false);
    expect(instance.hasResourceBundle("fr", "promo_banner_ethena")).toBe(false);
    // Back to the wallet's own translation of the same text.
    expect(translateBannerText("ethena", TITLE, { instance })).toBe(
      "wallet's version",
    );
  });

  it("falls from a regional variant to the wallet's translation", async () => {
    const instance = await makeInstance("pt-BR");
    registerBannerTranslations(banner, instance);
    expect(translateBannerText("ethena", LEARN_MORE, { instance })).toBe(
      "Saiba mais",
    );
  });

  it("leaves out a block for English, the payload's own language", async () => {
    const withEnglish = {
      id: "english",
      translations: {
        en: { [LEARN_MORE]: "EN block", [TITLE]: "EN block" },
        pt: { [TITLE]: "Conheça a Ethena na Stellar" },
      },
    };
    const portuguese = await makeInstance("pt");
    registerBannerTranslations(withEnglish, portuguese);
    // The wallet's Portuguese is next in line, not the banner's English.
    expect(
      translateBannerText("english", LEARN_MORE, { instance: portuguese }),
    ).toBe("Saiba mais");
    expect(portuguese.hasResourceBundle("en", "promo_banner_english")).toBe(
      false,
    );

    const english = await makeInstance("en");
    registerBannerTranslations(withEnglish, english);
    expect(translateBannerText("english", TITLE, { instance: english })).toBe(
      TITLE,
    );
  });

  it("replaces a banner's block when its payload changes", async () => {
    const instance = await makeInstance("pt");
    registerBannerTranslations(banner, instance);

    // The same id, with one string and one language gone.
    registerBannerTranslations(
      { id: "ethena", translations: { pt: { [SUBTITLE]: "novo" } } },
      instance,
    );

    expect(translateBannerText("ethena", SUBTITLE, { instance })).toBe("novo");
    expect(translateBannerText("ethena", TITLE, { instance })).toBe(
      "wallet's version",
    );
    expect(instance.hasResourceBundle("fr", "promo_banner_ethena")).toBe(false);
  });

  it("syncs to the banners it is given", async () => {
    const instance = await makeInstance("pt");
    const other = {
      id: "other",
      translations: { pt: { [SUBTITLE]: "outro" } },
    };
    syncBannerTranslations([banner, other], instance);
    expect(instance.hasResourceBundle("pt", "promo_banner_other")).toBe(true);

    // `other` is switched off, and a banner drawn outside the store is
    // cleared with it.
    registerBannerTranslations(
      { id: "preview", translations: { pt: { [TITLE]: "prévia" } } },
      instance,
    );
    syncBannerTranslations([banner], instance);

    expect(instance.hasResourceBundle("pt", "promo_banner_other")).toBe(false);
    expect(instance.hasResourceBundle("pt", "promo_banner_preview")).toBe(
      false,
    );
    expect(translateBannerText("ethena", TITLE, { instance })).toBe(
      "Conheça a Ethena na Stellar",
    );
  });
});
