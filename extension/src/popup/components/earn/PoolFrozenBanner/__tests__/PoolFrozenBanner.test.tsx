import React, { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";

import { Wrapper } from "popup/__testHelpers__";
import {
  PoolFrozenBanner,
  PoolFrozenSheet,
} from "popup/components/earn/PoolFrozenBanner";

const Host = ({ onBackToHome }: { onBackToHome: () => void }) => {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <>
      <PoolFrozenBanner onOpen={() => setIsOpen(true)} />
      <PoolFrozenSheet
        isOpen={isOpen}
        onClose={() => setIsOpen(false)}
        onBackToHome={onBackToHome}
      />
    </>
  );
};

const renderBanner = () => {
  const onBackToHome = jest.fn();
  render(
    <Wrapper state={{}} routes={["/"]}>
      <Host onBackToHome={onBackToHome} />
    </Wrapper>,
  );
  return { onBackToHome };
};

const sheetModal = () =>
  screen.getByTestId("earn-pool-frozen-sheet").closest(".SlideupModal");

describe("PoolFrozenBanner", () => {
  it("says deposits are unavailable and offers the reason", () => {
    renderBanner();

    const banner = screen.getByTestId("earn-pool-frozen-banner");
    expect(banner).toHaveTextContent("Deposits temporarily unavailable");
    expect(banner).toHaveTextContent(
      "This pool is currently frozen and isn’t accepting new deposits.",
    );
    expect(banner).toHaveTextContent("Why can’t I deposit?");
    expect(sheetModal()).toHaveClass("closed");
  });

  it("opens the reason in a sheet, which its X closes", () => {
    renderBanner();

    fireEvent.click(screen.getByTestId("earn-pool-frozen-banner"));

    expect(sheetModal()).toHaveClass("open");
    expect(screen.getByTestId("earn-pool-frozen-sheet")).toHaveTextContent(
      "You can still withdraw your existing deposits, subject to available liquidity.",
    );

    fireEvent.click(screen.getByTestId("earn-pool-frozen-sheet-close"));
    expect(sheetModal()).toHaveClass("closed");
  });

  it("takes the user home from the sheet", () => {
    const { onBackToHome } = renderBanner();

    fireEvent.click(screen.getByTestId("earn-pool-frozen-banner"));
    const action = screen.getByTestId("earn-pool-frozen-sheet-action");
    expect(action).toHaveTextContent("Back to home");

    fireEvent.click(action);
    expect(onBackToHome).toHaveBeenCalledTimes(1);
  });
});
