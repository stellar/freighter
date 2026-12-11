import React from "react";
import { act, fireEvent, render, screen, within } from "@testing-library/react";

import {
  DevLiquidityMode,
  getDevLiquidityMode,
  setDevLiquidityMode,
} from "popup/helpers/devLiquiditySwitch";
import { Debug } from "popup/views/Debug";

// Read where it's used, so each test can say which build it is.
let mockIsDev = true;
jest.mock("@shared/helpers/dev", () => ({
  get isDev() {
    return mockIsDev;
  },
}));
jest.mock("@shared/api/internal", () => ({
  getBlockaidOverrideState: jest.fn().mockResolvedValue(null),
  saveBlockaidOverrideState: jest.fn(),
}));

const MODE_LABELS: [DevLiquidityMode, string][] = [
  ["off", "Off"],
  ["limited", "Limited"],
  ["zero", "Zero"],
  ["drops_at_review", "Drops at Review"],
  ["refused_at_review", "Refused at Review"],
];

const renderDebug = async () => {
  // The Blockaid card loads its saved override as the page opens.
  await act(async () => {
    render(<Debug />);
  });
};

const liquidityCard = () => screen.getByTestId("debug-withdraw-liquidity");
const modeButtons = () => within(liquidityCard()).getAllByRole("button");

/** The one button marked as the current mode. */
const expectCurrentMode = (label: string) => {
  modeButtons().forEach((button) => {
    const isCurrent = button.textContent === label;
    expect(button).toHaveClass(
      isCurrent ? "Button--primary" : "Button--secondary",
    );
  });
};

describe("Debug", () => {
  afterEach(() => {
    mockIsDev = true;
    setDevLiquidityMode("off");
  });

  describe("in a dev build", () => {
    it("shows the withdraw liquidity override, off", async () => {
      await renderDebug();

      const card = liquidityCard();
      expect(card).toHaveTextContent("Withdraw liquidity override");
      expect(card).toHaveTextContent(
        "Changes the pool liquidity Withdraw reads, to test its states (DEV only). Kept on this page until it reloads.",
      );
      expect(modeButtons().map((button) => button.textContent)).toEqual(
        MODE_LABELS.map(([, label]) => label),
      );
      modeButtons().forEach((button) =>
        expect(button).toHaveClass("Button--sm"),
      );
      expectCurrentMode("Off");
    });

    it.each(MODE_LABELS)(
      "sets %s, and marks its button",
      async (mode, label) => {
        // Start from another mode, so every button is a change.
        setDevLiquidityMode(mode === "zero" ? "limited" : "zero");
        await renderDebug();

        fireEvent.click(
          within(liquidityCard()).getByRole("button", { name: label }),
        );

        expect(getDevLiquidityMode()).toBe(mode);
        expectCurrentMode(label);
      },
    );

    it("opens on the mode already set", async () => {
      setDevLiquidityMode("drops_at_review");

      await renderDebug();

      expectCurrentMode("Drops at Review");
    });
  });

  describe("in a production build", () => {
    it("says the page is for development only, with no override", async () => {
      mockIsDev = false;

      await renderDebug();

      expect(
        screen.getByText("Debug menu is only available in development mode."),
      ).toBeInTheDocument();
      expect(
        screen.queryByTestId("debug-withdraw-liquidity"),
      ).not.toBeInTheDocument();
      expect(screen.queryByRole("button")).not.toBeInTheDocument();
    });
  });
});
