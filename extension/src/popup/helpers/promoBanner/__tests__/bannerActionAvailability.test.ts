import { BannerAction } from "@shared/helpers/promoBanner/types";
import { getBannerActionAvailability } from "popup/helpers/promoBanner/bannerActionAvailability";

const screenAction = (screen: string) =>
  ({ type: "screen", screen }) as BannerAction;
const link: BannerAction = { type: "url", url: "https://docs.ethena.fi/" };

const SCREENS = ["receive", "swap", "send", "add_token", "discover"];

describe("getBannerActionAvailability", () => {
  it("offers every screen to an account that can use it", () => {
    SCREENS.forEach((screen) => {
      expect(
        getBannerActionAvailability(screenAction(screen), {
          isFunded: true,
          hasFunds: true,
        }),
      ).toBe("available");
    });
  });

  it("offers everything while the balances have not loaded", () => {
    SCREENS.forEach((screen) => {
      expect(getBannerActionAvailability(screenAction(screen), {})).toBe(
        "available",
      );
    });
  });

  it("disables Swap and Send while there is nothing to spend", () => {
    const state = { isFunded: true, hasFunds: false };

    expect(getBannerActionAvailability(screenAction("swap"), state)).toBe(
      "disabled",
    );
    expect(getBannerActionAvailability(screenAction("send"), state)).toBe(
      "disabled",
    );
  });

  it("hides Add token until the account is funded", () => {
    expect(
      getBannerActionAvailability(screenAction("add_token"), {
        isFunded: false,
        hasFunds: false,
      }),
    ).toBe("hidden");
  });

  describe("an action that requires a trustline", () => {
    const requiring = (screen: string) =>
      ({
        type: "screen",
        screen,
        requires: {
          type: "trustline",
          asset:
            "USDC:GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN",
          prompt: { title: "Add USDC", body: "It is needed.", button: "Add" },
        },
      }) as BannerAction;

    it("is disabled on an account that is not funded", () => {
      const unfunded = { isFunded: false, hasFunds: false };

      expect(getBannerActionAvailability(requiring("receive"), unfunded)).toBe(
        "disabled",
      );
      expect(getBannerActionAvailability(requiring("discover"), unfunded)).toBe(
        "disabled",
      );
      // Still hidden, as Add token is without a requirement.
      expect(
        getBannerActionAvailability(requiring("add_token"), unfunded),
      ).toBe("hidden");
    });

    it("is offered on a funded account, and while the balances load", () => {
      expect(
        getBannerActionAvailability(requiring("receive"), {
          isFunded: true,
          hasFunds: false,
        }),
      ).toBe("available");
      expect(getBannerActionAvailability(requiring("receive"), {})).toBe(
        "available",
      );
    });
  });

  it("always offers a link, Receive and Discover", () => {
    const empty = { isFunded: false, hasFunds: false };

    expect(getBannerActionAvailability(link, empty)).toBe("available");
    expect(getBannerActionAvailability(screenAction("receive"), empty)).toBe(
      "available",
    );
    expect(getBannerActionAvailability(screenAction("discover"), empty)).toBe(
      "available",
    );
  });
});
