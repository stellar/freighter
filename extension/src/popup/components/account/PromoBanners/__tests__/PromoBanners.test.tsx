import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Route, Routes, useLocation } from "react-router-dom";
import { captureException } from "@sentry/browser";

import * as ApiInternal from "@shared/api/internal";
import {
  MAINNET_NETWORK_DETAILS,
  TESTNET_NETWORK_DETAILS,
} from "@shared/constants/stellar";
import {
  FIXTURE_IMAGE_HOSTS,
  validPayload,
} from "@shared/helpers/promoBanner/fixtures";
import { PromoBannerPayload } from "@shared/helpers/promoBanner/types";
import { validateBannerPayload } from "@shared/helpers/promoBanner/validate";
import { ROUTES } from "popup/constants/routes";
import { Wrapper } from "popup/__testHelpers__";
import * as Navigate from "popup/helpers/navigate";
import { PromoBanners } from "popup/components/account/PromoBanners";

jest.mock("@sentry/browser", () => ({
  ...jest.requireActual("@sentry/browser"),
  captureException: jest.fn(),
}));

const makeBanner = (id: string, changes: Partial<PromoBannerPayload> = {}) => {
  const result = validateBannerPayload(
    id,
    { ...validPayload, ...changes },
    { allowedImageHosts: FIXTURE_IMAGE_HOSTS },
  );
  if (result.status !== "valid") {
    throw new Error(`fixture ${id} is not valid`);
  }
  return result.banner;
};

const PageStub = () => {
  const location = useLocation();
  return <div data-testid="promo-banner-page-stub">{location.search}</div>;
};

const renderBanners = (
  promoBanners: ReturnType<typeof makeBanner>[],
  networkDetails = MAINNET_NETWORK_DETAILS,
) =>
  render(
    <Wrapper
      state={{
        settings: { networkDetails },
        remoteConfig: { promoBanners, rejectedPromoBanners: [] },
      }}
      routes={[ROUTES.account]}
    >
      <Routes>
        <Route path={ROUTES.account} element={<PromoBanners />} />
        <Route path={ROUTES.promoBanner} element={<PageStub />} />
      </Routes>
    </Wrapper>,
  );

describe("PromoBanners", () => {
  beforeEach(() => {
    jest.spyOn(ApiInternal, "getDismissedPromoBannerIds").mockResolvedValue([]);
  });

  afterEach(() => {
    jest.restoreAllMocks();
    jest.clearAllMocks();
  });

  it("draws nothing with no banners, and looks nothing up", () => {
    renderBanners([]);
    expect(screen.queryByTestId("promo-banner-slot")).toBeNull();
    expect(ApiInternal.getDismissedPromoBannerIds).not.toHaveBeenCalled();
  });

  it("draws a banner as a card", async () => {
    renderBanners([makeBanner("ethena")]);

    expect(
      await screen.findByTestId("promo-banner-card-ethena"),
    ).toBeInTheDocument();
    expect(screen.getByText("Meet Ethena on Stellar")).toBeInTheDocument();
    expect(
      screen.getByText("USDe and sUSDe are now available."),
    ).toBeInTheDocument();
  });

  it("draws only the banner with the highest priority", async () => {
    renderBanners([
      makeBanner("low", { priority: 1 }),
      makeBanner("high", { priority: 9 }),
    ]);

    await screen.findByTestId("promo-banner-card-high");
    const cards = screen.getAllByTestId(/^promo-banner-card-/);
    expect(cards.map((card) => card.dataset.testid)).toEqual([
      "promo-banner-card-high",
    ]);
  });

  it("hides banners meant for another network", async () => {
    renderBanners([makeBanner("ethena")], TESTNET_NETWORK_DETAILS);
    await waitFor(() =>
      expect(ApiInternal.getDismissedPromoBannerIds).not.toHaveBeenCalled(),
    );
    expect(screen.queryByTestId("promo-banner-slot")).toBeNull();
  });

  it("skips a banner that was already dismissed", async () => {
    jest
      .spyOn(ApiInternal, "getDismissedPromoBannerIds")
      .mockResolvedValue(["high"]);
    renderBanners([
      makeBanner("high", { priority: 9 }),
      makeBanner("low", { priority: 1 }),
    ]);

    expect(
      await screen.findByTestId("promo-banner-card-low"),
    ).toBeInTheDocument();
    expect(screen.queryByTestId("promo-banner-card-high")).toBeNull();
  });

  it("shows the next banner once the first is dismissed", async () => {
    const dismiss = jest
      .spyOn(ApiInternal, "dismissPromoBanner")
      .mockResolvedValue(["high"]);
    renderBanners([
      makeBanner("high", { priority: 9 }),
      makeBanner("low", { priority: 1 }),
    ]);
    expect(await screen.findByTestId("promo-banner-card-high")).toBeVisible();
    expect(screen.queryByTestId("promo-banner-card-low")).toBeNull();

    await userEvent.click(screen.getByTestId("promo-banner-dismiss-high"));

    expect(
      await screen.findByTestId("promo-banner-card-low"),
    ).toBeInTheDocument();
    expect(dismiss).toHaveBeenCalledWith("high");
    expect(screen.queryByTestId("promo-banner-card-high")).toBeNull();
  });

  it("draws the next banner's image after the closed banner's image failed", async () => {
    jest.spyOn(ApiInternal, "dismissPromoBanner").mockResolvedValue(["high"]);
    const imageCard = (imageUrl: string) => ({
      title: "Image card",
      theme: {
        type: "image" as const,
        image_url: imageUrl,
        background_color: "#070908",
      },
    });
    const lowImageUrl = "https://banners.example.org/low.png";
    renderBanners([
      makeBanner("high", {
        priority: 9,
        card: imageCard("https://banners.example.org/high.png"),
        translations: undefined,
      }),
      makeBanner("low", {
        priority: 1,
        card: imageCard(lowImageUrl),
        translations: undefined,
      }),
    ]);

    const high = await screen.findByTestId("promo-banner-card-high");
    fireEvent.error(
      high.querySelector(".BannerThemeLayers__image") as HTMLElement,
    );
    expect(high.querySelector(".BannerThemeLayers__image")).toBeNull();

    await userEvent.click(screen.getByTestId("promo-banner-dismiss-high"));

    const low = await screen.findByTestId("promo-banner-card-low");
    expect(low.querySelector(".BannerThemeLayers__image")).toHaveAttribute(
      "src",
      lowImageUrl,
    );
  });

  it("leaves the slot empty once the only banner is dismissed", async () => {
    jest.spyOn(ApiInternal, "dismissPromoBanner").mockResolvedValue(["ethena"]);
    renderBanners([makeBanner("ethena")]);

    await userEvent.click(
      await screen.findByTestId("promo-banner-dismiss-ethena"),
    );

    await waitFor(() =>
      expect(screen.queryByTestId("promo-banner-slot")).toBeNull(),
    );
  });

  it("keeps the card when the dismissal cannot be saved", async () => {
    jest
      .spyOn(ApiInternal, "dismissPromoBanner")
      .mockRejectedValue(new Error("no background"));
    renderBanners([makeBanner("ethena")]);

    await userEvent.click(
      await screen.findByTestId("promo-banner-dismiss-ethena"),
    );

    await waitFor(() => expect(captureException).toHaveBeenCalled());
    expect(screen.getByTestId("promo-banner-card-ethena")).toBeInTheDocument();
  });

  it("shows no dismiss button when the banner is not dismissible", async () => {
    renderBanners([makeBanner("ethena", { dismissible: false })]);
    await screen.findByTestId("promo-banner-card-ethena");
    expect(screen.queryByTestId("promo-banner-dismiss-ethena")).toBeNull();
  });

  it("stays hidden when the dismissed list cannot be read", async () => {
    jest
      .spyOn(ApiInternal, "getDismissedPromoBannerIds")
      .mockRejectedValue(new Error("no background"));
    renderBanners([makeBanner("ethena")]);

    await waitFor(() => expect(captureException).toHaveBeenCalled());
    expect(screen.queryByTestId("promo-banner-slot")).toBeNull();
  });

  it("opens the expanded page when the banner has one", async () => {
    renderBanners([makeBanner("ethena")]);
    await userEvent.click(
      await screen.findByTestId("promo-banner-open-ethena"),
    );
    expect(screen.getByTestId("promo-banner-page-stub")).toHaveTextContent(
      "?id=ethena",
    );
  });

  it("runs the banner's action when it has no page", async () => {
    const openTab = jest
      .spyOn(Navigate, "openTab")
      .mockResolvedValue({} as never);
    renderBanners([
      makeBanner("link", {
        page: undefined,
        action: { type: "url", url: "https://stellar.org/learn" },
        translations: undefined,
      }),
    ]);

    await userEvent.click(await screen.findByTestId("promo-banner-open-link"));
    expect(openTab).toHaveBeenCalledWith("https://stellar.org/learn");
    expect(screen.queryByTestId("promo-banner-page-stub")).toBeNull();
  });

  it("draws the theme through classes and variables", async () => {
    renderBanners([makeBanner("themed")]);

    const themed = await screen.findByTestId("promo-banner-card-themed");
    expect(themed).toHaveClass(
      "PromoBannerCard--themed",
      "PromoBannerCard--text-light",
      "sds-theme-dark",
    );
    const layers = themed.querySelector(".BannerThemeLayers") as HTMLElement;
    expect(layers.style.getPropertyValue("--promo-banner-bg")).toBe("#070908");
    expect(layers.querySelector(".BannerThemeLayers__glow")).not.toBeNull();
  });

  it("draws a card with no theme in the wallet's own colors", async () => {
    renderBanners([
      makeBanner("plain", {
        card: { title: "Plain card" },
        translations: undefined,
      }),
    ]);

    const plain = await screen.findByTestId("promo-banner-card-plain");
    expect(plain).not.toHaveClass("PromoBannerCard--themed");
    expect(plain).toHaveClass("sds-theme-dark");
    expect(plain.querySelector(".BannerThemeLayers")).toBeNull();
  });
});
