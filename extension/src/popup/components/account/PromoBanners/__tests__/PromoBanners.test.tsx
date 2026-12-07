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

// jsdom has no layout, so the track's width and scroll position are set by
// hand before the scroll event.
const scrollTrackTo = (clientWidth: number, scrollLeft: number) => {
  const track = screen.getByTestId("promo-banner-carousel")
    .firstElementChild as HTMLElement;
  Object.defineProperty(track, "clientWidth", {
    configurable: true,
    value: clientWidth,
  });
  Object.defineProperty(track, "scrollLeft", {
    configurable: true,
    value: scrollLeft,
  });
  fireEvent.scroll(track);
};

const currentDots = () =>
  Array.from(screen.getByTestId("promo-banner-dots").children).map(
    (dot) => dot.getAttribute("aria-current") === "true",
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
    expect(screen.queryByTestId("promo-banner-carousel")).toBeNull();
    expect(ApiInternal.getDismissedPromoBannerIds).not.toHaveBeenCalled();
  });

  it("draws a single banner as a card with no dots", async () => {
    renderBanners([makeBanner("ethena")]);

    expect(
      await screen.findByTestId("promo-banner-card-ethena"),
    ).toBeInTheDocument();
    expect(screen.getByText("Meet Ethena on Stellar")).toBeInTheDocument();
    expect(
      screen.getByText("USDe and sUSDe are now available."),
    ).toBeInTheDocument();
    expect(screen.queryByTestId("promo-banner-dots")).toBeNull();
  });

  it("orders several banners by priority and shows a dot for each", async () => {
    renderBanners([
      makeBanner("low", { priority: 1 }),
      makeBanner("high", { priority: 9 }),
    ]);

    await screen.findByTestId("promo-banner-card-high");
    const cards = screen.getAllByTestId(/^promo-banner-card-/);
    expect(cards.map((card) => card.dataset.testid)).toEqual([
      "promo-banner-card-high",
      "promo-banner-card-low",
    ]);
    expect(screen.getByTestId("promo-banner-dots").children).toHaveLength(2);
  });

  it("hides banners meant for another network", async () => {
    renderBanners([makeBanner("ethena")], TESTNET_NETWORK_DETAILS);
    await waitFor(() =>
      expect(ApiInternal.getDismissedPromoBannerIds).not.toHaveBeenCalled(),
    );
    expect(screen.queryByTestId("promo-banner-carousel")).toBeNull();
  });

  it("hides a banner that was already dismissed", async () => {
    jest
      .spyOn(ApiInternal, "getDismissedPromoBannerIds")
      .mockResolvedValue(["ethena"]);
    renderBanners([makeBanner("ethena"), makeBanner("other")]);

    expect(
      await screen.findByTestId("promo-banner-card-other"),
    ).toBeInTheDocument();
    expect(screen.queryByTestId("promo-banner-card-ethena")).toBeNull();
  });

  it("dismissing one banner leaves the other", async () => {
    const dismiss = jest
      .spyOn(ApiInternal, "dismissPromoBanner")
      .mockResolvedValue(["ethena"]);
    renderBanners([makeBanner("ethena"), makeBanner("other")]);

    await userEvent.click(
      await screen.findByTestId("promo-banner-dismiss-ethena"),
    );

    await waitFor(() =>
      expect(screen.queryByTestId("promo-banner-card-ethena")).toBeNull(),
    );
    expect(dismiss).toHaveBeenCalledWith("ethena");
    expect(screen.getByTestId("promo-banner-card-other")).toBeInTheDocument();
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
    expect(screen.queryByTestId("promo-banner-carousel")).toBeNull();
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

  it("marks the dot of the card that is scrolled to", async () => {
    renderBanners([makeBanner("ethena"), makeBanner("other")]);
    await screen.findByTestId("promo-banner-card-ethena");
    expect(currentDots()).toEqual([true, false]);

    scrollTrackTo(300, 300);
    expect(currentDots()).toEqual([false, true]);

    // Less than half a card back still rounds to the second card.
    scrollTrackTo(300, 160);
    expect(currentDots()).toEqual([false, true]);

    scrollTrackTo(300, 0);
    expect(currentDots()).toEqual([true, false]);
  });

  it("keeps the active dot within the cards when scrolled past the end", async () => {
    renderBanners([makeBanner("ethena"), makeBanner("other")]);
    await screen.findByTestId("promo-banner-card-ethena");

    scrollTrackTo(300, 900);
    expect(currentDots()).toEqual([false, true]);
  });

  it("ignores a scroll before the track has a width", async () => {
    renderBanners([makeBanner("ethena"), makeBanner("other")]);
    await screen.findByTestId("promo-banner-card-ethena");

    scrollTrackTo(0, 300);
    expect(currentDots()).toEqual([true, false]);
  });

  it("tapping a dot scrolls to its card and marks it", async () => {
    renderBanners([makeBanner("ethena"), makeBanner("other")]);
    const secondSlide = (await screen.findByTestId("promo-banner-card-other"))
      .parentElement as HTMLElement;
    const scrollIntoView = jest.fn();
    secondSlide.scrollIntoView = scrollIntoView;

    await userEvent.click(screen.getByTestId("promo-banner-dots").children[1]);

    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    expect(currentDots()).toEqual([false, true]);
  });

  it("moves back to the remaining card when the last one is dismissed", async () => {
    jest.spyOn(ApiInternal, "dismissPromoBanner").mockResolvedValue(["third"]);
    renderBanners([
      makeBanner("ethena"),
      makeBanner("other"),
      makeBanner("third"),
    ]);
    await screen.findByTestId("promo-banner-card-third");

    scrollTrackTo(300, 600);
    expect(currentDots()).toEqual([false, false, true]);

    await userEvent.click(screen.getByTestId("promo-banner-dismiss-third"));

    await waitFor(() =>
      expect(screen.queryByTestId("promo-banner-card-third")).toBeNull(),
    );
    expect(currentDots()).toEqual([false, true]);
  });

  it("draws the theme through classes and variables", async () => {
    renderBanners([
      makeBanner("themed"),
      makeBanner("plain", {
        card: { title: "Plain card" },
        translations: undefined,
      }),
    ]);

    const themed = await screen.findByTestId("promo-banner-card-themed");
    expect(themed).toHaveClass(
      "PromoBannerCard--themed",
      "PromoBannerCard--text-light",
      "sds-theme-dark",
    );
    const layers = themed.querySelector(".BannerThemeLayers") as HTMLElement;
    expect(layers.style.getPropertyValue("--promo-banner-bg")).toBe("#070908");
    expect(layers.querySelector(".BannerThemeLayers__glow")).not.toBeNull();

    const plain = screen.getByTestId("promo-banner-card-plain");
    expect(plain).not.toHaveClass("PromoBannerCard--themed");
    expect(plain).toHaveClass("sds-theme-dark");
    expect(plain.querySelector(".BannerThemeLayers")).toBeNull();
  });
});
