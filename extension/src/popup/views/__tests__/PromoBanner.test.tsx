import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Route, Routes, useNavigate } from "react-router-dom";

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
import { PromoBanner } from "popup/views/PromoBanner";

jest.mock("popup/helpers/navigate", () => ({
  ...jest.requireActual("popup/helpers/navigate"),
  openTab: jest.fn(),
}));

const { openTab } = jest.requireMock<typeof import("popup/helpers/navigate")>(
  "popup/helpers/navigate",
);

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

const PUBLIC_KEY = "GBNZILSTVQZ4R7IKQDGHYGY2QXL5QOFJYQMXPKWRRM5PAV7Y4M67AQUA";

const samplePage = validPayload.page as NonNullable<PromoBannerPayload["page"]>;

// Home, with a way to open the page the way the card does.
const HomeStub = () => {
  const navigate = useNavigate();
  return (
    <button
      type="button"
      onClick={() => navigate(`${ROUTES.promoBanner}?id=ethena`)}
    >
      home
    </button>
  );
};

// The address screen, closed the way the real one is: back in history.
const ViewPublicKeyStub = () => {
  const navigate = useNavigate();
  return (
    <button type="button" onClick={() => navigate(-1)}>
      view-public-key
    </button>
  );
};

const renderPage = ({
  banners = [makeBanner("ethena")],
  networkDetails = MAINNET_NETWORK_DETAILS,
  route = `${ROUTES.promoBanner}?id=ethena`,
  isInitialized = true,
  accountBalances,
}: {
  // What Home last loaded for the account. Left out, nothing has loaded.
  accountBalances?: { balances: object; isFunded: boolean };
  banners?: ReturnType<typeof makeBanner>[];
  networkDetails?: typeof MAINNET_NETWORK_DETAILS;
  // A path, or a history entry that carries state.
  route?: string | { pathname: string; search: string; state: unknown };
  isInitialized?: boolean;
} = {}) =>
  render(
    <Wrapper
      state={{
        settings: { networkDetails },
        ...(accountBalances
          ? {
              auth: { publicKey: PUBLIC_KEY },
              cache: {
                balanceData: {
                  [networkDetails.network]: { [PUBLIC_KEY]: accountBalances },
                },
              },
            }
          : {}),
        remoteConfig: {
          isInitialized,
          promoBanners: banners,
          rejectedPromoBanners: [],
        },
      }}
      routes={[route]}
    >
      <Routes>
        <Route path={ROUTES.promoBanner} element={<PromoBanner />} />
        <Route path={ROUTES.account} element={<HomeStub />} />
        <Route path={ROUTES.viewPublicKey} element={<ViewPublicKeyStub />} />
      </Routes>
    </Wrapper>,
  );

describe("PromoBanner page", () => {
  afterEach(() => {
    jest.clearAllMocks();
  });

  it("draws the hero, the items and the footer link from the payload", () => {
    renderPage();

    expect(
      screen.getByRole("heading", { name: samplePage.hero.title }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(samplePage.hero.subtitle as string),
    ).toBeInTheDocument();
    expect(
      screen.getByTestId("promo-banner-page-scroll-cue"),
    ).toHaveTextContent(samplePage.hero.scroll_cue as string);
    expect(screen.getByTestId("promo-banner-page-backdrop")).toHaveAttribute(
      "src",
      samplePage.hero.backdrop_url,
    );
    expect(screen.getByTestId("promo-banner-page-image")).toHaveAttribute(
      "src",
      samplePage.hero.image_url,
    );

    const items = screen.getAllByTestId("promo-banner-item");
    expect(items).toHaveLength(samplePage.items.length);
    samplePage.items.forEach((item, index) => {
      expect(items[index]).toHaveTextContent(item.title);
      item.buttons.forEach((button) => {
        expect(
          screen.getByTestId(`promo-banner-button-${button.id}`),
        ).toHaveTextContent(button.label);
      });
    });
    expect(
      screen.getByTestId(
        `promo-banner-button-${samplePage.footer_link?.id as string}`,
      ),
    ).toHaveTextContent(samplePage.footer_link?.label as string);
  });

  it("draws a color theme behind the scroller, with its text tone", () => {
    renderPage();

    const page = screen.getByTestId("promo-banner-page");
    expect(page).toHaveClass(
      "ShowcasePage--themed",
      "ShowcasePage--text-light",
      "sds-theme-dark",
    );
    const layers = document.querySelector(".BannerThemeLayers") as HTMLElement;
    expect(layers).toHaveClass("BannerThemeLayers--size-page");
    // Fixed to the window: the layers are not inside the scroller.
    expect(page.contains(layers)).toBe(false);
    expect(screen.queryByTestId("promo-banner-page-theme-image")).toBeNull();
  });

  it("draws an image theme's image in the hero, where it scrolls", () => {
    renderPage({
      banners: [
        makeBanner("ethena", {
          page: {
            ...samplePage,
            theme: {
              type: "image",
              image_url: "https://banners.example.org/page.png",
              background_color: "#101010",
              text: "dark",
            },
          },
        }),
      ],
    });

    const page = screen.getByTestId("promo-banner-page");
    expect(page).toHaveClass("ShowcasePage--text-dark", "sds-theme-light");
    const image = screen.getByTestId("promo-banner-page-theme-image");
    expect(image).toHaveAttribute(
      "src",
      "https://banners.example.org/page.png",
    );
    expect(page.contains(image)).toBe(true);
    // The fill is still drawn behind, and it does not draw the image twice.
    const layers = document.querySelector(".BannerThemeLayers") as HTMLElement;
    expect(layers.querySelector("img")).toBeNull();
  });

  it("follows the wallet's theme when the page has none", () => {
    renderPage({
      banners: [
        makeBanner("ethena", { page: { ...samplePage, theme: undefined } }),
      ],
    });

    const page = screen.getByTestId("promo-banner-page");
    expect(page).not.toHaveClass("ShowcasePage--themed");
    expect(page).not.toHaveClass("sds-theme-dark");
    expect(page).not.toHaveClass("sds-theme-light");
    expect(document.querySelector(".BannerThemeLayers")).toBeNull();
  });

  it.each([
    ["rise", "rise"],
    ["fade", "fade"],
    ["none", "none"],
    [undefined, "rise"],
  ] as const)("plays the %s entrance as %s", (entrance, expected) => {
    renderPage({
      banners: [
        makeBanner("ethena", {
          page: { ...samplePage, hero: { ...samplePage.hero, entrance } },
        }),
      ],
    });
    expect(screen.getByTestId("promo-banner-page")).toHaveClass(
      `ShowcasePage--entrance-${expected}`,
    );
  });

  it("leaves out the parts the hero does not have", () => {
    renderPage({
      banners: [
        makeBanner("ethena", {
          page: {
            ...samplePage,
            hero: { title: samplePage.hero.title },
            footer_link: undefined,
          },
          translations: undefined,
        }),
      ],
    });

    expect(screen.queryByTestId("promo-banner-page-backdrop")).toBeNull();
    expect(screen.queryByTestId("promo-banner-page-image")).toBeNull();
    expect(screen.queryByTestId("promo-banner-page-scroll-cue")).toBeNull();
  });

  it("drops an image that fails to load and keeps the page", () => {
    renderPage();
    fireEvent.error(screen.getByTestId("promo-banner-page-image"));
    expect(screen.queryByTestId("promo-banner-page-image")).toBeNull();
    expect(
      screen.getByTestId("promo-banner-page-backdrop"),
    ).toBeInTheDocument();
  });

  it("opens a link button in a new tab and stays on the page", async () => {
    renderPage();
    const linkButton = samplePage.items[0].buttons.find(
      (button) => button.action.type === "url",
    );
    if (!linkButton || linkButton.action.type !== "url") {
      throw new Error("the sample has no link button");
    }

    await userEvent.click(
      screen.getByTestId(`promo-banner-button-${linkButton.id}`),
    );

    expect(openTab).toHaveBeenCalledWith(linkButton.action.url);
    expect(screen.getByTestId("promo-banner-page")).toBeInTheDocument();
  });

  it("restores the scroll position and skips the entrance on the way back", () => {
    renderPage({
      route: {
        pathname: ROUTES.promoBanner,
        search: "?id=ethena",
        state: { scrollTop: 120 },
      },
    });

    const page = screen.getByTestId("promo-banner-page");
    expect(page.scrollTop).toBe(120);
    expect(page).toHaveClass("ShowcasePage--returning");
    expect(screen.getByTestId("promo-banner-page-header")).toHaveClass(
      "ShowcasePage__header--scrolled",
    );
  });

  it("plays the entrance on a first visit", () => {
    renderPage();
    const page = screen.getByTestId("promo-banner-page");
    expect(page.scrollTop).toBe(0);
    expect(page).not.toHaveClass("ShowcasePage--returning");
  });

  it("fills the close button's bar once the page scrolls", () => {
    renderPage();
    const header = screen.getByTestId("promo-banner-page-header");
    expect(header).not.toHaveClass("ShowcasePage__header--scrolled");

    const page = screen.getByTestId("promo-banner-page");
    page.scrollTop = 40;
    fireEvent.scroll(page);

    expect(header).toHaveClass("ShowcasePage__header--scrolled");
  });

  it("closes back to Home from the X and from Esc", async () => {
    renderPage({ route: ROUTES.account });
    await userEvent.click(screen.getByText("home"));
    await userEvent.click(screen.getByTestId("promo-banner-page-close"));
    expect(screen.getByText("home")).toBeInTheDocument();

    await userEvent.click(screen.getByText("home"));
    expect(screen.getByTestId("promo-banner-page")).toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
    expect(screen.getByText("home")).toBeInTheDocument();
  });

  it("goes Home when it is the first page in history", async () => {
    renderPage();
    await userEvent.click(screen.getByTestId("promo-banner-page-close"));
    expect(screen.getByText("home")).toBeInTheDocument();
  });

  it("goes Home when the banner is gone or is for another network", () => {
    const { unmount } = renderPage({ banners: [] });
    expect(screen.getByText("home")).toBeInTheDocument();
    unmount();

    renderPage({ networkDetails: TESTNET_NETWORK_DETAILS });
    expect(screen.getByText("home")).toBeInTheDocument();
  });

  it("goes Home for a banner that has no page", () => {
    renderPage({
      banners: [
        makeBanner("ethena", {
          page: undefined,
          action: { type: "url", url: "https://stellar.org" },
          translations: undefined,
        }),
      ],
    });
    expect(screen.getByText("home")).toBeInTheDocument();
  });

  it("waits for the flags before deciding the banner is gone", () => {
    renderPage({ banners: [], isInitialized: false });
    expect(screen.queryByText("home")).toBeNull();
    expect(screen.queryByTestId("promo-banner-page")).toBeNull();
  });

  describe("buttons the account cannot use", () => {
    const withAddToken = () => {
      const [first, ...rest] = samplePage.items;
      return makeBanner("ethena", {
        page: {
          ...samplePage,
          items: [
            {
              ...first,
              buttons: [
                ...first.buttons.slice(0, 2),
                {
                  id: "add_usde",
                  label: "Add USDe",
                  style: "tertiary",
                  action: {
                    type: "screen",
                    screen: "add_token",
                    params: { query: "USDe" },
                  },
                },
              ],
            },
            ...rest,
          ],
        },
      } as Partial<PromoBannerPayload>);
    };

    it("disables Swap and Send and hides Add token on an empty account", () => {
      renderPage({
        banners: [withAddToken()],
        accountBalances: { balances: {}, isFunded: false },
      });

      expect(
        screen.getByTestId("promo-banner-button-swap_usde"),
      ).toBeDisabled();
      expect(
        screen.getByTestId("promo-banner-button-send_usde"),
      ).toBeDisabled();
      expect(
        screen.queryByTestId("promo-banner-button-add_usde"),
      ).not.toBeInTheDocument();
      // Receive and a link need no balance.
      expect(
        screen.getByTestId("promo-banner-button-receive_usde"),
      ).toBeEnabled();
      expect(
        screen.getByTestId("promo-banner-button-learn_more"),
      ).toBeEnabled();
    });

    it("offers every button once the account has a balance", () => {
      renderPage({
        banners: [withAddToken()],
        accountBalances: {
          balances: { native: { total: "12.5" } },
          isFunded: true,
        },
      });

      ["swap_usde", "send_usde", "add_usde", "receive_usde"].forEach((id) => {
        expect(screen.getByTestId(`promo-banner-button-${id}`)).toBeEnabled();
      });
    });

    it("offers every button while the balances have not loaded", () => {
      renderPage({ banners: [withAddToken()] });

      ["swap_usde", "send_usde", "add_usde"].forEach((id) => {
        expect(screen.getByTestId(`promo-banner-button-${id}`)).toBeEnabled();
      });
    });
  });

  it("comes back from a button's screen where it was, without the entrance", async () => {
    renderPage();
    const receiveButton = samplePage.items[0].buttons.find(
      (button) =>
        button.action.type === "screen" && button.action.screen === "receive",
    );
    if (!receiveButton) {
      throw new Error("the sample has no receive button");
    }
    const page = screen.getByTestId("promo-banner-page");
    expect(page).not.toHaveClass("ShowcasePage--returning");
    page.scrollTop = 420;
    fireEvent.scroll(page);

    await userEvent.click(
      screen.getByTestId(`promo-banner-button-${receiveButton.id}`),
    );
    await userEvent.click(screen.getByText("view-public-key"));

    const restored = screen.getByTestId("promo-banner-page");
    expect(restored.scrollTop).toBe(420);
    expect(restored).toHaveClass("ShowcasePage--returning");
    expect(screen.getByTestId("promo-banner-page-header")).toHaveClass(
      "ShowcasePage__header--scrolled",
    );
  });
});
