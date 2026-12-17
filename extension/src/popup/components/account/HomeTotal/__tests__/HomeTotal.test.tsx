import React from "react";
import BigNumber from "bignumber.js";
import { fireEvent, render, screen, within } from "@testing-library/react";

import { REDUCED_MOTION_QUERY } from "helpers/hooks/usePrefersReducedMotion";
import { Wrapper } from "popup/__testHelpers__";
import { HomeTotal as HomeTotalComponent } from "popup/components/account/HomeTotal";
import {
  HomeTotal,
  HomeTotalReason,
  HomeTotalLook,
} from "popup/helpers/homeTotal";

const makeTotal = (
  look: HomeTotal["look"],
  amount: string | null,
  reasons: HomeTotalReason[] = [],
): HomeTotal => ({
  look,
  totalUsd: amount === null ? null : new BigNumber(amount),
  reasons,
});

const wrap = (total: HomeTotal, onInfoOpen?: jest.Mock) => (
  <Wrapper routes={["/"]} state={{}}>
    <HomeTotalComponent total={total} onInfoOpen={onInfoOpen} />
  </Wrapper>
);

const renderTotal = (total: HomeTotal, onInfoOpen?: jest.Mock) =>
  render(wrap(total, onInfoOpen));

// The sheet stays mounted while closed (as every InfoBottomSheet does), so its
// state is the dialog's class, and the total's button is found by its name.
// The mocked t() does not interpolate, so {{amount}} stays literal here.
const TOTAL_BUTTON_NAME = "{{amount}}, Balance information";
const tapTotal = () =>
  fireEvent.click(screen.getByRole("button", { name: TOTAL_BUTTON_NAME }));
const isSheetOpen = () =>
  document.querySelector(".SlideupModal")?.classList.contains("open");

describe("HomeTotal", () => {
  const originalMatchMedia = window.matchMedia;
  afterEach(() => {
    window.matchMedia = originalMatchMedia;
  });

  it("shimmers in the loading look, with no button", () => {
    renderTotal(makeTotal(HomeTotalLook.LOADING, null));
    expect(screen.getByTestId("home-total-shimmer")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: TOTAL_BUTTON_NAME }),
    ).toBeNull();
    const container = screen.getByTestId("account-view-total-balance");
    expect(container).toHaveAttribute("data-look", "loading");
    expect(container).toHaveAttribute("aria-busy", "true");
  });

  it("holds the shimmer still under reduced motion", () => {
    window.matchMedia = jest.fn().mockReturnValue({
      matches: true,
      media: REDUCED_MOTION_QUERY,
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
    }) as never;
    renderTotal(makeTotal(HomeTotalLook.LOADING, null));
    expect(screen.getByTestId("home-total-shimmer")).toHaveClass(
      "Shimmer--static",
    );
  });

  it("shows the complete figure, not tappable", () => {
    renderTotal(makeTotal(HomeTotalLook.COMPLETE, "1437.32"));
    expect(screen.getByTestId("account-view-total-balance")).toHaveTextContent(
      "$1,437.32",
    );
    expect(
      screen.queryByRole("button", { name: TOTAL_BUTTON_NAME }),
    ).toBeNull();
  });

  it("partial: muted figure with the marker, one button named with the figure", () => {
    renderTotal(
      makeTotal(HomeTotalLook.PARTIAL, "795.10", [
        HomeTotalReason.POSITIONS_FAILED,
      ]),
    );
    expect(
      screen.getByRole("button", { name: TOTAL_BUTTON_NAME }),
    ).toBeInTheDocument();
    expect(screen.getByTestId("home-total-marker")).toBeInTheDocument();
    expect(screen.queryByTestId("home-total-spinner")).toBeNull();
    expect(screen.getByText("$795.10")).toHaveClass("HomeTotal__figure--muted");
  });

  it("partial loading: spinner, no marker", () => {
    renderTotal(
      makeTotal(HomeTotalLook.PARTIAL_LOADING, "795.10", [
        HomeTotalReason.POSITIONS_LOADING,
      ]),
    );
    expect(screen.getByTestId("home-total-spinner")).toBeInTheDocument();
    expect(screen.queryByTestId("home-total-marker")).toBeNull();
    expect(screen.getByTestId("account-view-total-balance")).toHaveAttribute(
      "aria-busy",
      "true",
    );
  });

  it("partial loading with no figure shows $-- muted with the spinner", () => {
    renderTotal(
      makeTotal(HomeTotalLook.PARTIAL_LOADING, null, [
        HomeTotalReason.TOKENS_LOADING,
      ]),
    );
    expect(screen.getByText("$--")).toHaveClass("HomeTotal__figure--muted");
    expect(screen.getByTestId("home-total-spinner")).toBeInTheDocument();
  });

  it("turns the spinner into the marker when the load fails", () => {
    const { rerender } = renderTotal(
      makeTotal(HomeTotalLook.PARTIAL_LOADING, "795.10", [
        HomeTotalReason.POSITIONS_LOADING,
      ]),
    );
    expect(screen.getByTestId("home-total-spinner")).toBeInTheDocument();
    rerender(
      wrap(
        makeTotal(HomeTotalLook.PARTIAL, "795.10", [
          HomeTotalReason.POSITIONS_FAILED,
        ]),
      ),
    );
    expect(screen.queryByTestId("home-total-spinner")).toBeNull();
    expect(screen.getByTestId("home-total-marker")).toBeInTheDocument();
  });

  it("reports the tap once per opening, not on re-renders or line updates", () => {
    const onInfoOpen = jest.fn();
    const total = makeTotal(HomeTotalLook.PARTIAL, "795.10", [
      HomeTotalReason.POSITIONS_FAILED,
    ]);
    const { rerender } = renderTotal(total, onInfoOpen);

    tapTotal();
    expect(onInfoOpen).toHaveBeenCalledTimes(1);

    rerender(wrap({ ...total }, onInfoOpen));
    rerender(
      wrap(
        makeTotal(HomeTotalLook.PARTIAL, "795.10", [
          HomeTotalReason.POSITIONS_FAILED,
          HomeTotalReason.PRICES_FAILED,
        ]),
        onInfoOpen,
      ),
    );
    expect(onInfoOpen).toHaveBeenCalledTimes(1);
  });

  it("unknown shows $-- with the marker", () => {
    renderTotal(
      makeTotal(HomeTotalLook.UNKNOWN, null, [HomeTotalReason.TOKENS_FAILED]),
    );
    expect(screen.getByText("$--")).toBeInTheDocument();
    expect(screen.getByTestId("home-total-marker")).toBeInTheDocument();
  });

  it("tapping opens the sheet with one line per reason, in order, with its icon", () => {
    const onInfoOpen = jest.fn();
    const total = makeTotal(HomeTotalLook.PARTIAL_LOADING, "795.10", [
      HomeTotalReason.POSITIONS_LOADING,
      HomeTotalReason.PRICES_FAILED,
    ]);
    renderTotal(total, onInfoOpen);
    expect(isSheetOpen()).toBe(false);

    tapTotal();
    expect(isSheetOpen()).toBe(true);

    expect(onInfoOpen).toHaveBeenCalledWith(total);
    const sheet = screen.getByTestId("balance-info-sheet");
    expect(within(sheet).getByText("Balance information")).toBeInTheDocument();
    expect(
      within(sheet).getByText(
        "The total balance may be incomplete or inaccurate for the following reasons:",
      ),
    ).toBeInTheDocument();
    const items = within(sheet).getAllByRole("listitem");
    expect(items.map((item) => item.getAttribute("data-testid"))).toEqual([
      "balance-info-reason-positions_loading",
      "balance-info-reason-prices_failed",
    ]);
    expect(items[0]).toHaveTextContent("Your positions are still loading.");
    expect(items[1]).toHaveTextContent("Your token prices couldn't be loaded.");
    expect(items[0].querySelector(".Loader")).not.toBeNull();
    expect(items[1].querySelector(".Loader")).toBeNull();
    expect(items[1].querySelector("svg")).not.toBeNull();
    expect(
      within(sheet).getByText("This does not affect your actual funds."),
    ).toBeInTheDocument();
  });

  it("updates the sheet's lines while it is open", () => {
    const { rerender } = renderTotal(
      makeTotal(HomeTotalLook.PARTIAL_LOADING, "795.10", [
        HomeTotalReason.POSITIONS_LOADING,
      ]),
    );
    tapTotal();
    rerender(
      wrap(
        makeTotal(HomeTotalLook.PARTIAL, "795.10", [
          HomeTotalReason.POSITIONS_FAILED,
        ]),
      ),
    );
    expect(
      screen.queryByTestId("balance-info-reason-positions_loading"),
    ).toBeNull();
    expect(
      screen.getByTestId("balance-info-reason-positions_failed"),
    ).toHaveTextContent("We couldn't load your positions.");
  });

  it("closes itself when every reason clears", () => {
    const { rerender } = renderTotal(
      makeTotal(HomeTotalLook.PARTIAL, "795.10", [
        HomeTotalReason.POSITIONS_FAILED,
      ]),
    );
    tapTotal();
    expect(isSheetOpen()).toBe(true);
    rerender(wrap(makeTotal(HomeTotalLook.COMPLETE, "1437.32")));
    expect(isSheetOpen()).toBe(false);
  });

  it.each(["balance-info-got-it", "balance-info-close"])(
    "closes with %s",
    (testId) => {
      renderTotal(
        makeTotal(HomeTotalLook.PARTIAL, "795.10", [
          HomeTotalReason.POSITIONS_FAILED,
        ]),
      );
      tapTotal();
      expect(isSheetOpen()).toBe(true);
      fireEvent.click(screen.getByTestId(testId));
      expect(isSheetOpen()).toBe(false);
    },
  );
});
