import React from "react";
import { act, render, screen } from "@testing-library/react";
import { Route, Routes } from "react-router-dom";

import { MAINNET_NETWORK_DETAILS } from "@shared/constants/stellar";
import {
  FIXTURE_IMAGE_HOSTS,
  validPayload,
} from "@shared/helpers/promoBanner/fixtures";
import { PromoBannerPayload } from "@shared/helpers/promoBanner/types";
import { validateBannerPayload } from "@shared/helpers/promoBanner/validate";
import { PromoBannerCard } from "popup/components/promoBanner/PromoBannerCard";
import { ROUTES } from "popup/constants/routes";
import { removeBannerTranslations } from "popup/helpers/promoBanner/bannerTranslations";
import { useSyncBannerTranslations } from "popup/helpers/promoBanner/useSyncBannerTranslations";
import i18n from "popup/helpers/localizationConfig";
import { Wrapper } from "popup/__testHelpers__";
import { PromoBanner } from "popup/views/PromoBanner";

// i18next is a stub in every test (see setupTests). These tests draw a
// banner through the real one, with the wallet in Portuguese.
jest.mock("popup/helpers/localizationConfig", () => {
  const realI18next = jest.requireActual<typeof import("i18next")>("i18next");
  const { initReactI18next } =
    jest.requireActual<typeof import("react-i18next")>("react-i18next");
  const instance = realI18next.createInstance();
  instance.use(initReactI18next).init({
    lng: "pt",
    fallbackLng: "en",
    initAsync: false,
    resources: {
      en: { translation: { "Learn more": "Learn more" } },
      pt: { translation: { "Learn more": "Saiba mais" } },
    },
  });
  return { __esModule: true, default: instance };
});

// The real hook, bound to the instance above, so a language change reaches
// the components the way it does in the wallet.
jest.mock("react-i18next", () =>
  jest.requireActual<typeof import("react-i18next")>("react-i18next"),
);

const makeBanner = (changes: Partial<PromoBannerPayload> = {}) => {
  const result = validateBannerPayload(
    "ethena",
    { ...validPayload, ...changes },
    { allowedImageHosts: FIXTURE_IMAGE_HOSTS },
  );
  if (result.status !== "valid") {
    throw new Error("the fixture is not valid");
  }
  return result.banner;
};

const SyncProbe = () => {
  useSyncBannerTranslations();
  return null;
};

const renderWith = (
  banners: ReturnType<typeof makeBanner>[],
  children: React.ReactNode,
) =>
  render(
    <Wrapper
      state={{
        settings: { networkDetails: MAINNET_NETWORK_DETAILS },
        remoteConfig: {
          isInitialized: true,
          promoBanners: banners,
          rejectedPromoBanners: [],
        },
      }}
      routes={[`${ROUTES.promoBanner}?id=ethena`]}
    >
      {children}
    </Wrapper>,
  );

describe("banner text in the wallet's language", () => {
  afterEach(async () => {
    await act(async () => {
      removeBannerTranslations("ethena");
      await i18n.changeLanguage("pt");
    });
  });

  it("draws the sample page in Portuguese, string by string", () => {
    // The footer link's text is one the wallet already translates, and the
    // sample's block has no entry for it.
    const { page } = validPayload;
    if (page?.type !== "showcase" || !page.footer_link) {
      throw new Error("the sample has no showcase page with a footer link");
    }
    const banner = makeBanner({
      page: {
        ...page,
        footer_link: { ...page.footer_link, label: "Learn more" },
      },
      translations: {
        pt: {
          "Meet Ethena on Stellar": "Conheça a Ethena na Stellar",
          "Swap to USDe": "Trocar para USDe",
        },
      },
    });
    renderWith(
      [banner],
      <Routes>
        <Route path={ROUTES.promoBanner} element={<PromoBanner />} />
      </Routes>,
    );

    // From the banner's own block.
    expect(
      screen.getAllByText("Conheça a Ethena na Stellar").length,
    ).toBeGreaterThan(0);
    expect(screen.getByText("Trocar para USDe")).toBeInTheDocument();
    // From the wallet's own translations.
    expect(screen.getByText("Saiba mais")).toBeInTheDocument();
    // Left out of both, so it stays English while the rest is translated.
    expect(screen.getByText("Receive USDe")).toBeInTheDocument();
  });

  it("follows the wallet's language while the page is open", async () => {
    renderWith(
      [makeBanner()],
      <Routes>
        <Route path={ROUTES.promoBanner} element={<PromoBanner />} />
      </Routes>,
    );
    expect(screen.getByText("Trocar para USDe")).toBeInTheDocument();

    await act(async () => {
      await i18n.changeLanguage("en");
    });

    expect(screen.getByText("Swap to USDe")).toBeInTheDocument();
    expect(screen.queryByText("Trocar para USDe")).not.toBeInTheDocument();

    await act(async () => {
      await i18n.changeLanguage("pt");
    });

    expect(screen.getByText("Trocar para USDe")).toBeInTheDocument();
  });

  it("draws the Home card in Portuguese", () => {
    const banner = makeBanner();
    renderWith(
      [banner],
      <PromoBannerCard
        banner={banner}
        onOpen={jest.fn()}
        onDismiss={jest.fn()}
      />,
    );

    expect(screen.getByText("Conheça a Ethena na Stellar")).toBeInTheDocument();
  });

  it("follows the banners in the store", () => {
    const banner = makeBanner();
    const { unmount } = renderWith([banner], <SyncProbe />);
    expect(i18n.hasResourceBundle("pt", "promo_banner_ethena")).toBe(true);
    unmount();

    // The flag is switched off.
    renderWith([], <SyncProbe />);
    expect(i18n.hasResourceBundle("pt", "promo_banner_ethena")).toBe(false);
  });
});
