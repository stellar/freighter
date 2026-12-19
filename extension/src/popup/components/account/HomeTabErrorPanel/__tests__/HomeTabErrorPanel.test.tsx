import React from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { useLocation } from "react-router-dom";

import { Wrapper } from "popup/__testHelpers__";
import { HomeTabErrorPanel } from "popup/components/account/HomeTabErrorPanel";
import { TabsList } from "popup/views/Account/contexts/activeTabContext";

const LocationProbe = () => (
  <div data-testid="location-probe">{useLocation().pathname}</div>
);

const renderPanel = (tab: TabsList, props: { isEntryVisible?: boolean } = {}) =>
  render(
    <Wrapper routes={["/"]} state={{}}>
      <HomeTabErrorPanel tab={tab} {...props} />
      <LocationProbe />
    </Wrapper>,
  );

const CASES = [
  {
    tab: TabsList.TOKENS,
    title: "Unable to load tokens",
    body: "Your tokens will update automatically once available.",
    entry: "Add token",
  },
  {
    tab: TabsList.POSITIONS,
    title: "Unable to load positions",
    body: "Your positions will update automatically once available.",
    entry: "Deposit",
  },
  {
    tab: TabsList.COLLECTIBLES,
    title: "Unable to load collectibles",
    body: "Your collectibles will update automatically once available.",
    entry: "Add collectible",
  },
];

describe("HomeTabErrorPanel", () => {
  describe.each(CASES)("$tab tab", ({ tab, title, body, entry }) => {
    it("shows its notice title and body", () => {
      renderPanel(tab);

      const panel = screen.getByTestId(`home-tab-error-${tab}`);
      expect(within(panel).getByText(title)).toBeInTheDocument();
      expect(within(panel).getByText(body)).toBeInTheDocument();
    });

    it("renders the sample hidden from screen readers and inert", () => {
      renderPanel(tab);

      const sample = screen
        .getByTestId(`home-tab-error-${tab}`)
        .querySelector(".HomeTabErrorPanel__sample");
      expect(sample).not.toBeNull();
      expect(sample).toHaveAttribute("aria-hidden", "true");
      expect(sample).toHaveAttribute("inert");
    });

    it("shows its entry button disabled, announced as disabled, going nowhere on click", () => {
      renderPanel(tab);

      const button = screen.getByRole("link", { name: entry });
      expect(button).toHaveAttribute("aria-disabled", "true");
      expect(button).not.toHaveAttribute("href");

      fireEvent.click(button);
      expect(screen.getByTestId("location-probe")).toHaveTextContent("/");
    });
  });

  it("hides + Deposit when deposits are off", () => {
    renderPanel(TabsList.POSITIONS, { isEntryVisible: false });

    expect(screen.getByText("Unable to load positions")).toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: "Deposit" }),
    ).not.toBeInTheDocument();
  });
});
