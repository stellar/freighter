import { BannerAction } from "@shared/helpers/promoBanner/types";
import { ROUTES } from "popup/constants/routes";
import {
  bannerActionDestination,
  runBannerAction,
  unmetBannerRequirement,
} from "popup/helpers/promoBanner/runBannerAction";

jest.mock("popup/helpers/navigate", () => ({
  ...jest.requireActual("popup/helpers/navigate"),
  openTab: jest.fn(),
}));

const { openTab } = jest.requireMock<typeof import("popup/helpers/navigate")>(
  "popup/helpers/navigate",
);

const USDE = "USDe:CCNOV6XVI2O5BSTA3232GIRUQULDEBV7IWGKM6QKI6II5OIIQTU24JJN";

const run = (action: BannerAction) => {
  const navigate = jest.fn();
  runBannerAction(action, { navigate, bannerId: "ethena", ctaId: "swap_usde" });
  return navigate;
};

// The path and the query params the action navigated to.
const target = (navigate: jest.Mock) => {
  expect(navigate).toHaveBeenCalledTimes(1);
  const [path, search = ""] = (navigate.mock.calls[0][0] as string).split("?");
  return { path, params: Object.fromEntries(new URLSearchParams(search)) };
};

describe("runBannerAction", () => {
  afterEach(() => jest.clearAllMocks());

  it("opens a link in a new tab without navigating", () => {
    const navigate = run({ type: "url", url: "https://docs.ethena.fi/" });
    expect(openTab).toHaveBeenCalledWith("https://docs.ethena.fi/");
    expect(navigate).not.toHaveBeenCalled();
  });

  it("opens Receive and Discover with no params", () => {
    expect(target(run({ type: "screen", screen: "receive" }))).toEqual({
      path: ROUTES.viewPublicKey,
      params: {},
    });
    expect(target(run({ type: "screen", screen: "discover" }))).toEqual({
      path: ROUTES.discover,
      params: {},
    });
    expect(openTab).not.toHaveBeenCalled();
  });

  it("opens Swap with both tokens and the banner's attribution", () => {
    expect(
      target(
        run({
          type: "screen",
          screen: "swap",
          params: { from: "native", to: USDE },
        }),
      ),
    ).toEqual({
      path: ROUTES.swap,
      params: {
        source_asset: "native",
        destination_asset: USDE,
        source: "promo_banner",
        banner_id: "ethena",
        cta_id: "swap_usde",
      },
    });
  });

  it("opens Swap with attribution alone when no token is named", () => {
    expect(target(run({ type: "screen", screen: "swap" })).params).toEqual({
      source: "promo_banner",
      banner_id: "ethena",
      cta_id: "swap_usde",
    });
  });

  it("opens Send with the token preselected", () => {
    expect(
      target(run({ type: "screen", screen: "send", params: { asset: USDE } })),
    ).toEqual({ path: ROUTES.sendPayment, params: { asset: USDE } });
    expect(target(run({ type: "screen", screen: "send" })).params).toEqual({});
  });

  it("opens Send with an amount and a recipient filled in", () => {
    const recipient =
      "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";
    expect(
      target(
        run({
          type: "screen",
          screen: "send",
          params: { asset: "native", amount: "10.5", recipient },
        }),
      ),
    ).toEqual({
      path: ROUTES.sendPayment,
      params: { asset: "native", amount: "10.5", destination: recipient },
    });
  });

  it("drops an amount that names no asset", () => {
    expect(
      target(run({ type: "screen", screen: "send", params: { amount: "5" } }))
        .params,
    ).toEqual({});
  });

  it("opens Add token with the search term", () => {
    expect(
      target(
        run({
          type: "screen",
          screen: "add_token",
          params: { query: "USDe & co" },
        }),
      ),
    ).toEqual({ path: ROUTES.searchAsset, params: { query: "USDe & co" } });
    expect(target(run({ type: "screen", screen: "add_token" })).params).toEqual(
      {},
    );
  });
});

describe("bannerActionDestination", () => {
  it("is the host of a link and the name of a screen", () => {
    expect(
      bannerActionDestination({
        type: "url",
        url: "https://www.sushi.com/stellar/swap?token0=a",
      }),
    ).toBe("www.sushi.com");
    expect(bannerActionDestination({ type: "screen", screen: "swap" })).toBe(
      "swap",
    );
  });

  it("is `close` for a button that closes the page", () => {
    expect(bannerActionDestination({ type: "close" })).toBe("close");
  });
});

describe("a close action", () => {
  it("navigates nowhere and opens nothing", () => {
    expect(run({ type: "close" })).not.toHaveBeenCalled();
    expect(openTab).not.toHaveBeenCalled();
  });
});

describe("unmetBannerRequirement", () => {
  const USDC = "USDC:GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";
  const requires = {
    type: "trustline" as const,
    asset: USDC,
    prompt: { title: "Add USDC", body: "You need USDC.", button: "Add" },
  };
  const receive: BannerAction = { type: "screen", screen: "receive", requires };

  it("reports a trustline the account lacks", () => {
    expect(unmetBannerRequirement(receive, { heldAssets: ["native"] })).toBe(
      requires,
    );
  });

  it("reports nothing once the account holds the asset", () => {
    expect(
      unmetBannerRequirement(receive, { heldAssets: ["native", USDC] }),
    ).toBeNull();
  });

  it("holds nothing back while the balances are unknown", () => {
    expect(unmetBannerRequirement(receive, {})).toBeNull();
  });

  it("reports nothing for an action with no requirement", () => {
    const held = { heldAssets: [] };
    expect(
      unmetBannerRequirement({ type: "screen", screen: "receive" }, held),
    ).toBeNull();
    expect(
      unmetBannerRequirement({ type: "url", url: "https://a.org/" }, held),
    ).toBeNull();
    expect(unmetBannerRequirement({ type: "close" }, held)).toBeNull();
  });
});
