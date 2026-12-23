import type { Mock } from "vitest";
import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Route, Routes, useNavigate } from "react-router-dom";

import { emitMetric } from "helpers/metrics";
import { ROUTES } from "popup/constants/routes";
import { Wrapper } from "popup/__testHelpers__";
import { EthenaLaunch } from "popup/views/EthenaLaunch";

vi.mock("popup/helpers/navigate", async () => ({
  ...(await vi.importActual<typeof import("popup/helpers/navigate")>(
    "popup/helpers/navigate",
  )),
  openTab: vi.fn(),
}));

vi.mock("helpers/metrics", async () => ({
  ...(await vi.importActual<typeof import("helpers/metrics")>(
    "helpers/metrics",
  )),
  emitMetric: vi.fn(),
}));

const mockEmitMetric = emitMetric as Mock;

// The calls that reported the named event, each as [name, properties?].
const eventsNamed = (name: string) =>
  mockEmitMetric.mock.calls.filter(([eventName]) => eventName === name);

// The global mock returns keys verbatim; the per-token labels need their
// {{code}} filled in to be told apart.
vi.mock("react-i18next", () => ({
  initReactI18next: { type: "3rdParty", init: vi.fn() },
  useTranslation: () => ({
    t: (key: string, values: Record<string, string> = {}) =>
      Object.entries(values).reduce(
        (text, [name, value]) => text.split(`{{${name}}}`).join(value),
        key,
      ),
  }),
}));

const { openTab } = await import("popup/helpers/navigate");

// From XLM (token0) to each token (token1), by their Mainnet token contracts.
const SUSHI_USDE_URL =
  "https://www.sushi.com/stellar/swap?token0=CAS3J7GYLGXMF6TDJBBYYSE3HQ6BBSMLNUQ34T6TZMYMW2EVH34XOWMA&token1=CCNOV6XVI2O5BSTA3232GIRUQULDEBV7IWGKM6QKI6II5OIIQTU24JJN";
const SUSHI_SUSDE_URL =
  "https://www.sushi.com/stellar/swap?token0=CAS3J7GYLGXMF6TDJBBYYSE3HQ6BBSMLNUQ34T6TZMYMW2EVH34XOWMA&token1=CACSKWC753QVGC4J6YPDBIR2BEHFVWIAE7CBSS3HOVYMN623OAIQYE2M";
const STARGATE_USDE_URL =
  "https://stargate.finance/?srcChain=ethereum&srcToken=0x4c9EDD5852cd905f086C759E8383e09bff1E68B3&dstChain=stellar&dstToken=CCNOV6XVI2O5BSTA3232GIRUQULDEBV7IWGKM6QKI6II5OIIQTU24JJN";
const STARGATE_SUSDE_URL =
  "https://stargate.finance/?srcChain=ethereum&srcToken=0x9D39A5DE30e57443BfF2A8307A4256c8797A3497&dstChain=stellar&dstToken=CACSKWC753QVGC4J6YPDBIR2BEHFVWIAE7CBSS3HOVYMN623OAIQYE2M";

// The address screen, closed the way the real one is: back in history.
const ViewPublicKeyStub = () => {
  const navigate = useNavigate();
  return (
    <button type="button" onClick={() => navigate(-1)}>
      view-public-key
    </button>
  );
};

// Home, with the browser's Back button: shows where history leads from Home.
const HomeStub = () => {
  const navigate = useNavigate();
  return (
    <>
      <div>account-home</div>
      <button type="button" onClick={() => navigate(-1)}>
        history-back
      </button>
    </>
  );
};

// What sits in history before the promo, oldest first.
const renderView = (destination?: string, history: string[] = []) =>
  render(
    <Wrapper
      state={{}}
      routes={[
        ...history,
        {
          pathname: ROUTES.ethenaLaunch,
          state: destination ? { destination } : undefined,
        },
      ]}
    >
      <Routes>
        <Route path={ROUTES.ethenaLaunch} element={<EthenaLaunch />} />
        <Route path={ROUTES.account} element={<HomeStub />} />
        <Route path={ROUTES.settings} element={<div>settings-home</div>} />
        <Route path={ROUTES.viewPublicKey} element={<ViewPublicKeyStub />} />
      </Routes>
    </Wrapper>,
  );

// Home's banner opens the promo on top of Home, with no destination. Settings
// sits before Home so that Back from Home has somewhere else to go.
const renderFromBanner = () =>
  renderView(undefined, [ROUTES.settings, ROUTES.account]);

describe("EthenaLaunch", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("introduces Ethena and both of its tokens", () => {
    renderView();

    expect(
      screen.getByRole("heading", { name: "Meet Ethena on Stellar" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Discover USDe and sUSDe, now available on Stellar."),
    ).toBeInTheDocument();
    expect(screen.getByText("Scroll to discover tokens")).toBeInTheDocument();
    expect(screen.getByText("Synthetic Dollar")).toBeInTheDocument();
    expect(
      screen.getByText(
        "A synthetic dollar designed to maintain a value of $1.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByText("Staked USDe")).toBeInTheDocument();
    expect(
      screen.getByText(
        "A staked version of USDe that accrues variable protocol rewards.",
      ),
    ).toBeInTheDocument();
  });

  it("stays on the dark theme whatever the app theme is", () => {
    renderView();

    expect(screen.getByTestId("ethena-launch")).toHaveClass("sds-theme-dark");
  });

  it("puts the close button on a bar once the page scrolls", () => {
    renderView();
    const page = screen.getByTestId("ethena-launch");
    const header = screen.getByTestId("ethena-launch-header");

    // Clear over the hero at the top, where the wave runs up behind the X.
    expect(header).not.toHaveClass("EthenaLaunch__header--scrolled");

    fireEvent.scroll(page, { target: { scrollTop: 120 } });
    expect(header).toHaveClass("EthenaLaunch__header--scrolled");

    fireEvent.scroll(page, { target: { scrollTop: 0 } });
    expect(header).not.toHaveClass("EthenaLaunch__header--scrolled");
  });

  describe("scroll cue", () => {
    // jsdom has no layout: the cue 544px down a page scrolled 20px, under
    // the 80px bar.
    const layOut = () => {
      const page = screen.getByTestId("ethena-launch");
      const cue = screen.getByRole("button", {
        name: "Scroll to discover tokens",
      });
      const scrollTo = vi.fn();
      page.scrollTo = scrollTo;
      page.scrollTop = 20;
      vi.spyOn(page, "getBoundingClientRect").mockReturnValue({
        top: 0,
      } as DOMRect);
      vi.spyOn(cue, "getBoundingClientRect").mockReturnValue({
        top: 544,
      } as DOMRect);
      Object.defineProperty(
        screen.getByTestId("ethena-launch-header"),
        "offsetHeight",
        { configurable: true, value: 80 },
      );
      return { cue, scrollTo };
    };

    afterEach(() => {
      vi.restoreAllMocks();
    });

    it("scrolls the tokens up until the cue is 20px below the bar", async () => {
      renderView();
      const { cue, scrollTo } = layOut();

      await userEvent.click(cue);

      expect(scrollTo).toHaveBeenCalledWith({
        top: 20 + 544 - 80 - 20,
        behavior: "smooth",
      });
    });

    it("jumps there instead under reduced motion", async () => {
      vi.spyOn(window, "matchMedia").mockImplementation(
        (query: string) =>
          ({
            matches: query === "(prefers-reduced-motion: reduce)",
            media: query,
          }) as MediaQueryList,
      );
      renderView();
      const { cue, scrollTo } = layOut();

      await userEvent.click(cue);

      expect(scrollTo).toHaveBeenCalledWith({
        top: 20 + 544 - 80 - 20,
        behavior: "auto",
      });
    });
  });

  it("swaps from XLM to each token on Sushi", async () => {
    renderView();

    await userEvent.click(screen.getByTestId("ethena-launch-swap-usde"));
    await userEvent.click(screen.getByTestId("ethena-launch-swap-susde"));

    expect(screen.getByTestId("ethena-launch-swap-usde")).toHaveTextContent(
      "Swap to USDe",
    );
    expect(screen.getByTestId("ethena-launch-swap-susde")).toHaveTextContent(
      "Swap to sUSDe",
    );
    expect(openTab).toHaveBeenNthCalledWith(1, SUSHI_USDE_URL);
    expect(openTab).toHaveBeenNthCalledWith(2, SUSHI_SUSDE_URL);
  });

  it("transfers each token to Stellar through Stargate", async () => {
    renderView();

    await userEvent.click(screen.getByTestId("ethena-launch-transfer-usde"));
    await userEvent.click(screen.getByTestId("ethena-launch-transfer-susde"));

    expect(openTab).toHaveBeenNthCalledWith(1, STARGATE_USDE_URL);
    expect(openTab).toHaveBeenNthCalledWith(2, STARGATE_SUSDE_URL);
  });

  it("receives USDe on the wallet's address screen", async () => {
    renderView();

    expect(screen.getByTestId("ethena-launch-receive-usde")).toHaveTextContent(
      "Receive USDe",
    );
    await userEvent.click(screen.getByTestId("ethena-launch-receive-usde"));

    expect(await screen.findByText("view-public-key")).toBeInTheDocument();
  });

  it("receives sUSDe on the wallet's address screen", async () => {
    renderView();

    expect(screen.getByTestId("ethena-launch-receive-susde")).toHaveTextContent(
      "Receive sUSDe",
    );
    await userEvent.click(screen.getByTestId("ethena-launch-receive-susde"));

    expect(await screen.findByText("view-public-key")).toBeInTheDocument();
  });

  it("comes back from Receive as it was left: same scroll, no intro", async () => {
    renderView();
    const page = screen.getByTestId("ethena-launch");
    expect(page).not.toHaveClass("EthenaLaunch--returning");
    page.scrollTop = 420;
    fireEvent.scroll(page);

    await userEvent.click(screen.getByTestId("ethena-launch-receive-usde"));
    await userEvent.click(await screen.findByText("view-public-key"));

    const returned = await screen.findByTestId("ethena-launch");
    expect(returned).toHaveClass("EthenaLaunch--returning");
    expect(returned.scrollTop).toBe(420);
    expect(screen.getByTestId("ethena-launch-header")).toHaveClass(
      "EthenaLaunch__header--scrolled",
    );
  });

  it("still closes to its destination after a trip to Receive", async () => {
    renderView(ROUTES.settings);

    await userEvent.click(screen.getByTestId("ethena-launch-receive-usde"));
    await userEvent.click(await screen.findByText("view-public-key"));
    await userEvent.click(await screen.findByTestId("ethena-launch-close"));

    expect(await screen.findByText("settings-home")).toBeInTheDocument();
  });

  it("links out to Ethena's docs", async () => {
    renderView();

    await userEvent.click(screen.getByTestId("ethena-launch-learn-more"));

    expect(openTab).toHaveBeenCalledWith("https://docs.ethena.fi/");
  });

  it("closes to the destination it was given", async () => {
    // Shown on unlock, with history behind it that closing doesn't go back to.
    renderView(ROUTES.settings, [ROUTES.account]);

    await userEvent.click(screen.getByTestId("ethena-launch-close"));

    expect(await screen.findByText("settings-home")).toBeInTheDocument();
  });

  it("closes to its destination on Esc, keeping the popup open", async () => {
    renderView(ROUTES.settings);

    // fireEvent returns false when the key was marked handled, which is what
    // stops Chrome closing the popup on Esc.
    expect(fireEvent.keyDown(document, { key: "Escape" })).toBe(false);

    expect(await screen.findByText("settings-home")).toBeInTheDocument();
  });

  it("closes back to Home when opened from the banner, leaving history as it was", async () => {
    renderFromBanner();

    await userEvent.click(screen.getByTestId("ethena-launch-close"));
    expect(await screen.findByText("account-home")).toBeInTheDocument();

    // Back from Home leads where it led before the promo, not to Home again.
    await userEvent.click(screen.getByText("history-back"));
    expect(await screen.findByText("settings-home")).toBeInTheDocument();
  });

  it("still closes back to Home after a trip to Receive when opened from the banner", async () => {
    renderFromBanner();

    await userEvent.click(screen.getByTestId("ethena-launch-receive-usde"));
    await userEvent.click(await screen.findByText("view-public-key"));
    await userEvent.click(await screen.findByTestId("ethena-launch-close"));
    expect(await screen.findByText("account-home")).toBeInTheDocument();

    await userEvent.click(screen.getByText("history-back"));
    expect(await screen.findByText("settings-home")).toBeInTheDocument();
  });

  it("closes to the account view when it has no destination and nothing to go back to", async () => {
    renderView();

    await userEvent.click(screen.getByTestId("ethena-launch-close"));

    expect(await screen.findByText("account-home")).toBeInTheDocument();
  });

  // The mobile app reports the same events with the same properties, into the
  // same project; `surface` tells the two apart.
  describe("analytics", () => {
    it("reports a promo shown on unlock as a launch view", () => {
      renderView(ROUTES.account);

      expect(eventsNamed("ethena_launch.promo_viewed")).toEqual([
        ["ethena_launch.promo_viewed", { source: "launch" }],
      ]);
    });

    it("reports a promo opened from Home's banner as a banner view", () => {
      renderFromBanner();

      expect(eventsNamed("ethena_launch.promo_viewed")).toEqual([
        ["ethena_launch.promo_viewed", { source: "banner" }],
      ]);
    });

    it("doesn't count coming back from Receive as another view", async () => {
      renderFromBanner();

      await userEvent.click(screen.getByTestId("ethena-launch-receive-usde"));
      await userEvent.click(await screen.findByText("view-public-key"));
      expect(await screen.findByTestId("ethena-launch")).toBeInTheDocument();

      expect(eventsNamed("ethena_launch.promo_viewed")).toHaveLength(1);
    });

    it("reports Swap and Transfer with the token tapped", async () => {
      renderView();

      await userEvent.click(screen.getByTestId("ethena-launch-swap-usde"));
      await userEvent.click(screen.getByTestId("ethena-launch-transfer-susde"));

      expect(eventsNamed("ethena_launch.swap_tapped")).toEqual([
        ["ethena_launch.swap_tapped", { token: "USDe" }],
      ]);
      expect(eventsNamed("ethena_launch.transfer_tapped")).toEqual([
        ["ethena_launch.transfer_tapped", { token: "sUSDe" }],
      ]);
    });

    it("reports Receive with the token tapped", async () => {
      renderView();

      await userEvent.click(screen.getByTestId("ethena-launch-receive-susde"));

      expect(eventsNamed("ethena_launch.receive_tapped")).toEqual([
        ["ethena_launch.receive_tapped", { token: "sUSDe" }],
      ]);
    });

    it("reports Learn more", async () => {
      renderView();

      await userEvent.click(screen.getByTestId("ethena-launch-learn-more"));

      expect(eventsNamed("ethena_launch.learn_more_tapped")).toEqual([
        ["ethena_launch.learn_more_tapped"],
      ]);
    });
  });
});
