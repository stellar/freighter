import React from "react";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Route, Routes, useNavigate } from "react-router-dom";

import * as ApiInternal from "@shared/api/internal";
import {
  MAINNET_NETWORK_DETAILS,
  TESTNET_NETWORK_DETAILS,
} from "@shared/constants/stellar";
import {
  FIXTURE_IMAGE_HOSTS,
  validPage,
  validPayload,
} from "@shared/helpers/promoBanner/fixtures";
import { PromoBannerPayload } from "@shared/helpers/promoBanner/types";
import { validateBannerPayload } from "@shared/helpers/promoBanner/validate";
import { emitMetric } from "helpers/metrics";
import { TRUSTLINES_HELP_URL } from "popup/constants/externalLinks";
import { ROUTES } from "popup/constants/routes";
import { Wrapper } from "popup/__testHelpers__";
import { PromoBanner } from "popup/views/PromoBanner";

jest.mock("popup/helpers/navigate", () => ({
  ...jest.requireActual("popup/helpers/navigate"),
  openTab: jest.fn(),
}));

jest.mock("helpers/metrics", () => ({
  ...jest.requireActual("helpers/metrics"),
  emitMetric: jest.fn(),
}));

// The wallet's trustline review, reduced to its two ways out and the step
// in between, where the user has confirmed and the transaction is sent.
jest.mock(
  "popup/components/manageAssets/ManageAssetRows/ChangeTrustInternal",
  () => ({
    ChangeTrustInternal: ({
      asset,
      addTrustline,
      onCancel,
      onSuccess,
      onSubmitStepChange,
    }: {
      asset: { code: string; issuer: string };
      addTrustline: boolean;
      onCancel: () => void;
      onSuccess: () => void;
      onSubmitStepChange: (isOnSubmitStep: boolean) => void;
    }) => (
      <div data-testid="trustline-review">
        <span data-testid="trustline-asset">
          {addTrustline ? "add" : "remove"} {asset.code}:{asset.issuer}
        </span>
        <button type="button" onClick={onCancel}>
          cancel-trustline
        </button>
        <button type="button" onClick={() => onSubmitStepChange(true)}>
          confirm-trustline
        </button>
        <button type="button" onClick={onSuccess}>
          trustline-done
        </button>
      </div>
    ),
  }),
);

const mockEmitMetric = emitMetric as jest.Mock;

// Saving a dismissal goes to the background, which a test does not have.
const dismissPromoBanner = jest.spyOn(ApiInternal, "dismissPromoBanner");

// The calls that reported the named event, each as [name, properties].
const eventsNamed = (name: string) =>
  mockEmitMetric.mock.calls.filter(([eventName]) => eventName === name);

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

const samplePage = validPage;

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

const USDC = "USDC:GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";
const usdcRequirement = {
  type: "trustline" as const,
  asset: USDC,
  prompt: {
    title: "Add USDC to receive it",
    body: "You need to add USDC to your wallet before you can receive it.",
    button: "Add USDC",
  },
};

// A banner with a spotlight page: "Get started" opens the address screen,
// optionally once the account holds USDC, and "Maybe later" closes the page.
const makeSpotlightBanner = (requires?: typeof usdcRequirement) =>
  makeBanner("ethena", {
    translations: undefined,
    page: {
      type: "spotlight",
      hero: {
        title: "Receive USDC across networks",
        subtitle: "From Ethereum, Polygon, or Base to your Stellar wallet.",
        image_url: "https://banners.example.org/usdc/networks.png",
      },
      buttons: [
        {
          id: "start",
          style: "primary",
          label: "Get started",
          action: { type: "screen", screen: "receive", requires },
        },
        {
          id: "later",
          style: "secondary",
          label: "Maybe later",
          action: { type: "close" },
        },
      ],
    },
  });

const renderPage = ({
  banners = [makeBanner("ethena")],
  networkDetails = MAINNET_NETWORK_DETAILS,
  route = `${ROUTES.promoBanner}?id=ethena`,
  isInitialized = true,
  accountBalances,
  heldAssets,
  hasHomeBehind = false,
}: {
  // Home is the history entry under the page, as when its card opened it.
  hasHomeBehind?: boolean;
  // What Home last loaded for the account. Left out, nothing has loaded.
  accountBalances?: { balances: object; isFunded: boolean };
  banners?: ReturnType<typeof makeBanner>[];
  networkDetails?: typeof MAINNET_NETWORK_DETAILS;
  // A path, or a history entry that carries state.
  route?: string | { pathname: string; search: string; state: unknown };
  isInitialized?: boolean;
  // The account's balances, by canonical asset. Unset: not loaded yet.
  heldAssets?: string[];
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
        ...(heldAssets
          ? {
              cache: {
                balanceData: {
                  [networkDetails.network]: {
                    G123: {
                      balances: Object.fromEntries(
                        heldAssets.map((asset) => [asset, {}]),
                      ),
                    },
                  },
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
      routes={(hasHomeBehind ? [ROUTES.account, route] : [route]) as string[]}
    >
      <Routes>
        <Route path={ROUTES.promoBanner} element={<PromoBanner />} />
        <Route path={ROUTES.account} element={<HomeStub />} />
        <Route path={ROUTES.viewPublicKey} element={<ViewPublicKeyStub />} />
      </Routes>
    </Wrapper>,
  );

describe("PromoBanner page", () => {
  beforeEach(() => {
    dismissPromoBanner.mockResolvedValue(["ethena"]);
  });

  afterEach(() => {
    // Unmounting the page ends its visit, which sends an event. It has to
    // land before the mocks are cleared, not in the next test.
    cleanup();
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
    expect(eventsNamed("promo_banner.cta_tapped")).toEqual([
      [
        "promo_banner.cta_tapped",
        {
          banner_id: "ethena",
          cta_id: linkButton.id,
          action_type: "url",
          destination: new URL(linkButton.action.url).hostname,
        },
      ],
    ]);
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
    // A showcase page has more buttons to use, so its card is kept.
    expect(dismissPromoBanner).not.toHaveBeenCalled();
    // Leaving for the screen ended one visit, and coming back began another.
    expect(eventsNamed("promo_banner.opened")).toHaveLength(2);
    expect(eventsNamed("promo_banner.page_closed")).toHaveLength(1);
    expect(eventsNamed("promo_banner.cta_tapped")).toEqual([
      [
        "promo_banner.cta_tapped",
        {
          banner_id: "ethena",
          cta_id: receiveButton.id,
          action_type: "screen",
          destination: "receive",
        },
      ],
    ]);
    expect(restored).toHaveClass("ShowcasePage--returning");
    expect(screen.getByTestId("promo-banner-page-header")).toHaveClass(
      "ShowcasePage__header--scrolled",
    );
  });

  it("reports the page opening, and how far and how long it was read on close", async () => {
    const now = jest.spyOn(Date, "now").mockReturnValue(1_000);
    renderPage({ route: ROUTES.account });
    await userEvent.click(screen.getByText("home"));

    expect(eventsNamed("promo_banner.opened")).toEqual([
      ["promo_banner.opened", { banner_id: "ethena" }],
    ]);

    // jsdom lays nothing out, so the scroller's sizes are given here.
    const page = screen.getByTestId("promo-banner-page");
    Object.defineProperty(page, "clientHeight", { value: 600 });
    Object.defineProperty(page, "scrollHeight", { value: 2400 });
    page.scrollTop = 1200;
    fireEvent.scroll(page);
    // Scrolling back up does not lower the furthest point reached.
    page.scrollTop = 0;
    fireEvent.scroll(page);

    now.mockReturnValue(9_500);
    await userEvent.click(screen.getByTestId("promo-banner-page-close"));

    expect(eventsNamed("promo_banner.page_closed")).toEqual([
      [
        "promo_banner.page_closed",
        { banner_id: "ethena", max_scroll_pct: 75, duration_ms: 8_500 },
      ],
    ]);
    now.mockRestore();
  });

  it("ends the visit whichever way the page is left, once", async () => {
    // Esc.
    renderPage({ route: ROUTES.account });
    await userEvent.click(screen.getByText("home"));
    await userEvent.keyboard("{Escape}");
    expect(eventsNamed("promo_banner.page_closed")).toHaveLength(1);
    cleanup();
    expect(eventsNamed("promo_banner.page_closed")).toHaveLength(1);
    jest.clearAllMocks();

    // A wallet screen opened from a button, which the page does not come
    // back from unless the user goes back.
    renderPage();
    await userEvent.click(
      screen.getByTestId("promo-banner-button-receive_usde"),
    );
    expect(screen.getByText("view-public-key")).toBeInTheDocument();
    expect(eventsNamed("promo_banner.page_closed")).toHaveLength(1);
    cleanup();
    expect(eventsNamed("promo_banner.page_closed")).toHaveLength(1);
    jest.clearAllMocks();

    // The popup closing, which unloads the page without unmounting it.
    renderPage();
    fireEvent(window, new Event("pagehide"));
    expect(eventsNamed("promo_banner.page_closed")).toHaveLength(1);
    cleanup();
    expect(eventsNamed("promo_banner.page_closed")).toHaveLength(1);
  });

  it("counts time on the page only, not on a button's screen", async () => {
    const now = jest.spyOn(Date, "now").mockReturnValue(1_000);
    // Opened from Home, as the card does, so the X has Home to go back to.
    renderPage({ route: ROUTES.account });
    await userEvent.click(screen.getByText("home"));

    now.mockReturnValue(6_000);
    await userEvent.click(
      screen.getByTestId("promo-banner-button-receive_usde"),
    );
    // A minute on Receive.
    now.mockReturnValue(66_000);
    await userEvent.click(screen.getByText("view-public-key"));
    now.mockReturnValue(68_000);
    await userEvent.click(screen.getByTestId("promo-banner-page-close"));

    expect(
      eventsNamed("promo_banner.page_closed").map(
        ([, props]) => (props as { duration_ms: number }).duration_ms,
      ),
    ).toEqual([5_000, 2_000]);
    now.mockRestore();
  });

  it("measures how far the page was read against its final height", async () => {
    renderPage();
    const page = screen.getByTestId("promo-banner-page");
    // Before its images load the page fits the window.
    Object.defineProperty(page, "clientHeight", {
      value: 600,
      configurable: true,
    });
    Object.defineProperty(page, "scrollHeight", {
      value: 600,
      configurable: true,
    });
    fireEvent.scroll(page);
    // Then it grows to four windows tall, and nothing more is scrolled.
    Object.defineProperty(page, "scrollHeight", {
      value: 2400,
      configurable: true,
    });
    fireEvent.scroll(page);

    cleanup();

    expect(eventsNamed("promo_banner.page_closed")).toEqual([
      [
        "promo_banner.page_closed",
        expect.objectContaining({ max_scroll_pct: 25 }),
      ],
    ]);
  });

  it("measures again when an image fails and the page gets shorter", async () => {
    renderPage();
    const page = screen.getByTestId("promo-banner-page");
    Object.defineProperty(page, "clientHeight", {
      value: 600,
      configurable: true,
    });
    Object.defineProperty(page, "scrollHeight", {
      value: 2400,
      configurable: true,
    });
    fireEvent.scroll(page);
    // The hero image fails and is taken out, with nothing scrolled.
    Object.defineProperty(page, "scrollHeight", {
      value: 1200,
      configurable: true,
    });
    fireEvent.error(screen.getByTestId("promo-banner-page-image"));

    cleanup();

    expect(eventsNamed("promo_banner.page_closed")).toEqual([
      [
        "promo_banner.page_closed",
        expect.objectContaining({ max_scroll_pct: 50 }),
      ],
    ]);
  });

  it("reports a tap on the footer link, and none on a disabled button", async () => {
    renderPage({ accountBalances: { balances: {}, isFunded: false } });

    await userEvent.click(screen.getByTestId("promo-banner-button-swap_usde"));
    expect(eventsNamed("promo_banner.cta_tapped")).toEqual([]);

    await userEvent.click(screen.getByTestId("promo-banner-button-learn_more"));
    expect(eventsNamed("promo_banner.cta_tapped")).toEqual([
      [
        "promo_banner.cta_tapped",
        {
          banner_id: "ethena",
          cta_id: "learn_more",
          action_type: "url",
          destination: "docs.ethena.fi",
        },
      ],
    ]);
  });

  it("reports nothing for a banner that cannot be drawn", () => {
    renderPage({ banners: [] });
    expect(eventsNamed("promo_banner.opened")).toEqual([]);
  });

  describe("a spotlight page", () => {
    it("draws the hero and its pinned buttons, with no items or scroll cue", () => {
      renderPage({ banners: [makeSpotlightBanner()] });

      expect(
        screen.getByRole("heading", { name: "Receive USDC across networks" }),
      ).toBeInTheDocument();
      expect(screen.getByTestId("promo-banner-page-image")).toBeInTheDocument();
      const buttons = screen.getByTestId("promo-banner-page-buttons");
      expect(buttons).toContainElement(
        screen.getByTestId("promo-banner-button-start"),
      );
      expect(buttons).toContainElement(
        screen.getByTestId("promo-banner-button-later"),
      );
      // The hero takes the layout's tighter spacing, so it fits above them.
      expect(screen.getByTestId("promo-banner-page")).toHaveClass(
        "ShowcasePage--spotlight",
      );
      // Pinned: the buttons are not inside the part that scrolls.
      expect(screen.getByTestId("promo-banner-page")).not.toContainElement(
        buttons,
      );
      expect(screen.queryByTestId("promo-banner-item")).toBeNull();
      expect(screen.queryByTestId("promo-banner-page-scroll-cue")).toBeNull();
    });

    it("fills the close button's bar once the hero scrolls", () => {
      renderPage({ banners: [makeSpotlightBanner()] });
      const header = screen.getByTestId("promo-banner-page-header");
      expect(header).not.toHaveClass("ShowcasePage__header--scrolled");

      const page = screen.getByTestId("promo-banner-page");
      page.scrollTop = 40;
      fireEvent.scroll(page);
      expect(header).toHaveClass("ShowcasePage__header--scrolled");

      // Back at the top the hero art runs up behind the X again.
      page.scrollTop = 0;
      fireEvent.scroll(page);
      expect(header).not.toHaveClass("ShowcasePage__header--scrolled");
    });

    it("closes the page from a close button, and reports the tap", async () => {
      renderPage({ banners: [makeSpotlightBanner()] });

      await userEvent.click(screen.getByTestId("promo-banner-button-later"));

      expect(screen.getByText("home")).toBeInTheDocument();
      expect(eventsNamed("promo_banner.cta_tapped")).toEqual([
        [
          "promo_banner.cta_tapped",
          expect.objectContaining({ cta_id: "later", destination: "close" }),
        ],
      ]);
      expect(eventsNamed("promo_banner.page_closed")).toHaveLength(1);
      // Closing the page is not the banner's action: the card stays.
      expect(dismissPromoBanner).not.toHaveBeenCalled();
    });

    it("leaves history and retires the card once its action runs", async () => {
      renderPage({ banners: [makeSpotlightBanner()], hasHomeBehind: true });

      await userEvent.click(screen.getByTestId("promo-banner-button-start"));
      expect(screen.getByText("view-public-key")).toBeInTheDocument();
      expect(dismissPromoBanner).toHaveBeenCalledWith("ethena");
      // Retired, and not reported as closed by the user.
      expect(eventsNamed("promo_banner.dismissed")).toEqual([]);

      // Closing the screen shows Home, and not the page again.
      await userEvent.click(screen.getByText("view-public-key"));
      expect(screen.getByText("home")).toBeInTheDocument();
      expect(screen.queryByTestId("promo-banner-page")).toBeNull();
      expect(eventsNamed("promo_banner.opened")).toHaveLength(1);
    });

    it("puts Home under the action's screen when the page had nothing behind it", async () => {
      renderPage({ banners: [makeSpotlightBanner()] });

      await userEvent.click(screen.getByTestId("promo-banner-button-start"));
      await userEvent.click(screen.getByText("view-public-key"));

      expect(screen.getByText("home")).toBeInTheDocument();
    });

    it("closes to Home after a link, once the card is retired", async () => {
      const banner = makeBanner("ethena", {
        translations: undefined,
        page: {
          type: "spotlight",
          hero: { title: "Receive USDC across networks" },
          buttons: [
            {
              id: "docs",
              style: "primary",
              label: "Read more",
              action: { type: "url", url: "https://stellar.org/learn" },
            },
          ],
        },
      });
      renderPage({ banners: [banner], hasHomeBehind: true });

      await userEvent.click(screen.getByTestId("promo-banner-button-docs"));

      expect(openTab).toHaveBeenCalledWith("https://stellar.org/learn");
      expect(dismissPromoBanner).toHaveBeenCalledWith("ethena");
      expect(await screen.findByText("home")).toBeInTheDocument();
    });

    it("still closes after a link when the card cannot be retired", async () => {
      dismissPromoBanner.mockRejectedValueOnce(new Error("storage"));
      const banner = makeBanner("ethena", {
        translations: undefined,
        page: {
          type: "spotlight",
          hero: { title: "Receive USDC across networks" },
          buttons: [
            {
              id: "docs",
              style: "primary",
              label: "Read more",
              action: { type: "url", url: "https://stellar.org/learn" },
            },
          ],
        },
      });
      renderPage({ banners: [banner], hasHomeBehind: true });

      await userEvent.click(screen.getByTestId("promo-banner-button-docs"));

      expect(await screen.findByText("home")).toBeInTheDocument();
    });
  });

  describe("an action that requires a trustline", () => {
    const openPrompt = async (heldAssets: string[] | undefined) => {
      renderPage({
        banners: [makeSpotlightBanner(usdcRequirement)],
        heldAssets,
      });
      await userEvent.click(screen.getByTestId("promo-banner-button-start"));
    };

    it("runs at once when the account holds the asset", async () => {
      await openPrompt(["native", USDC]);

      expect(screen.getByText("view-public-key")).toBeInTheDocument();
      expect(
        screen.queryByTestId("promo-banner-requirement-prompt"),
      ).toBeNull();
    });

    it("runs at once while the balances are not known", async () => {
      await openPrompt(undefined);

      expect(screen.getByText("view-public-key")).toBeInTheDocument();
    });

    it("shows the payload's prompt and stays on the page without it", async () => {
      await openPrompt(["native"]);

      const prompt = screen.getByTestId("promo-banner-requirement-prompt");
      expect(prompt).toHaveTextContent(usdcRequirement.prompt.title);
      expect(prompt).toHaveTextContent(usdcRequirement.prompt.body);
      expect(
        screen.getByTestId("promo-banner-requirement-confirm"),
      ).toHaveTextContent(usdcRequirement.prompt.button);
      expect(screen.getByTestId("promo-banner-page")).toBeInTheDocument();
      expect(screen.queryByText("view-public-key")).toBeNull();
    });

    it("ends the prompt with the wallet's own reserve line and help link", async () => {
      await openPrompt(["native"]);

      expect(
        screen.getByTestId("promo-banner-requirement-reserve"),
        // The test i18n returns the key, so the amount is not filled in.
      ).toHaveTextContent(/^This requires a .+ XLM reserve\.$/);
      const help = screen.getByTestId("promo-banner-requirement-help");
      expect(help).toHaveTextContent("What is a trustline?");
      expect(help).toHaveAttribute("href", TRUSTLINES_HELP_URL);
      expect(help).toHaveAttribute("target", "_blank");

      // The link opens the docs in a new tab. The prompt stays, and the
      // action does not run.
      await userEvent.click(help);
      expect(
        screen.getByTestId("promo-banner-requirement-prompt"),
      ).toBeInTheDocument();
      expect(screen.queryByText("view-public-key")).toBeNull();
      expect(screen.queryByTestId("trustline-review")).toBeNull();
    });

    it("hands the named asset to the wallet's trustline review", async () => {
      await openPrompt(["native"]);

      await userEvent.click(
        screen.getByTestId("promo-banner-requirement-confirm"),
      );

      expect(screen.getByTestId("trustline-asset")).toHaveTextContent(
        `add ${USDC}`,
      );
      expect(screen.queryByText("view-public-key")).toBeNull();
    });

    it("runs the action once the trustline is done", async () => {
      await openPrompt(["native"]);
      await userEvent.click(
        screen.getByTestId("promo-banner-requirement-confirm"),
      );

      await userEvent.click(screen.getByText("trustline-done"));

      expect(screen.getByText("view-public-key")).toBeInTheDocument();
    });

    it("runs nothing when the trustline review is cancelled", async () => {
      await openPrompt(["native"]);
      await userEvent.click(
        screen.getByTestId("promo-banner-requirement-confirm"),
      );

      await userEvent.click(screen.getByText("cancel-trustline"));

      expect(screen.getByTestId("promo-banner-page")).toBeInTheDocument();
      expect(screen.queryByText("view-public-key")).toBeNull();
      expect(eventsNamed("promo_banner.cta_tapped")).toEqual([]);
    });

    it("counts the tap when the action runs, not when the button is pressed", async () => {
      await openPrompt(["native"]);
      expect(eventsNamed("promo_banner.cta_tapped")).toEqual([]);

      await userEvent.click(
        screen.getByTestId("promo-banner-requirement-confirm"),
      );
      await userEvent.click(screen.getByText("trustline-done"));

      expect(eventsNamed("promo_banner.cta_tapped")).toEqual([
        [
          "promo_banner.cta_tapped",
          expect.objectContaining({ cta_id: "start", destination: "receive" }),
        ],
      ]);
    });

    it("closes only the prompt on Esc, and keeps the page", async () => {
      await openPrompt(["native"]);

      await userEvent.keyboard("{Escape}");

      await waitFor(() =>
        expect(
          screen.queryByTestId("promo-banner-requirement-prompt"),
        ).toBeNull(),
      );
      expect(screen.getByTestId("promo-banner-page")).toBeInTheDocument();
      expect(screen.queryByText("home")).toBeNull();
      expect(eventsNamed("promo_banner.page_closed")).toEqual([]);
    });

    const clickBackdrop = () =>
      userEvent.click(
        document.querySelector(".LoadingBackground--active") as HTMLElement,
      );

    it("closes the review from the backdrop before it is confirmed", async () => {
      await openPrompt(["native"]);
      await userEvent.click(
        screen.getByTestId("promo-banner-requirement-confirm"),
      );

      await clickBackdrop();

      await waitFor(() =>
        expect(screen.queryByTestId("trustline-review")).toBeNull(),
      );
      expect(screen.queryByText("view-public-key")).toBeNull();
    });

    it("keeps the review open for Esc and the backdrop once it is confirmed", async () => {
      await openPrompt(["native"]);
      await userEvent.click(
        screen.getByTestId("promo-banner-requirement-confirm"),
      );
      await userEvent.click(screen.getByText("confirm-trustline"));

      await userEvent.keyboard("{Escape}");
      await clickBackdrop();
      // Longer than the sheet's slide-out, after which a closed one is gone.
      await new Promise((resolve) => {
        setTimeout(resolve, 300);
      });

      expect(screen.getByTestId("trustline-review")).toBeInTheDocument();
      expect(screen.getByTestId("promo-banner-page")).toBeInTheDocument();

      // Its own Done button still closes it and runs the action.
      await userEvent.click(screen.getByText("trustline-done"));
      expect(screen.getByText("view-public-key")).toBeInTheDocument();
    });

    it("disables the button on an account that is not funded", async () => {
      renderPage({
        banners: [makeSpotlightBanner(usdcRequirement)],
        accountBalances: { balances: {}, isFunded: false },
      });

      const button = screen.getByTestId("promo-banner-button-start");
      expect(button).toBeDisabled();
      await userEvent.click(button);

      expect(
        screen.queryByTestId("promo-banner-requirement-prompt"),
      ).toBeNull();
      expect(screen.queryByText("view-public-key")).toBeNull();
    });
  });
});
