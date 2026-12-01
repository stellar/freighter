import React, { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";

import { Wrapper } from "popup/__testHelpers__";
import {
  PoolFrozenBanner,
  PoolFrozenNotice,
  PoolFrozenSheet,
} from "popup/components/earn/PoolFrozenBanner";

const Host = ({
  isNotice = false,
  actionLabel,
  onAction,
}: {
  isNotice?: boolean;
  actionLabel: string;
  onAction?: () => void;
}) => {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <>
      {isNotice ? (
        <PoolFrozenNotice onOpen={() => setIsOpen(true)} />
      ) : (
        <PoolFrozenBanner onOpen={() => setIsOpen(true)} />
      )}
      <PoolFrozenSheet
        isOpen={isOpen}
        onClose={() => setIsOpen(false)}
        actionLabel={actionLabel}
        onAction={onAction}
      />
    </>
  );
};

const renderHost = (props: React.ComponentProps<typeof Host>) =>
  render(
    <Wrapper state={{}} routes={["/"]}>
      <Host {...props} />
    </Wrapper>,
  );

const sheetModal = () =>
  screen.getByTestId("earn-pool-frozen-sheet").closest(".SlideupModal");

describe("PoolFrozenBanner", () => {
  it("says deposits are unavailable and offers the reason", () => {
    renderHost({ actionLabel: "Back to home" });

    const banner = screen.getByTestId("earn-pool-frozen-banner");
    expect(banner).toHaveTextContent("Deposits temporarily unavailable");
    expect(banner).toHaveTextContent(
      "This pool is currently frozen and isn’t accepting new deposits.",
    );
    expect(banner).toHaveTextContent("Why can’t I deposit?");
    expect(sheetModal()).toHaveClass("closed");
  });

  it("opens the reason in a sheet, which its X closes", () => {
    renderHost({ actionLabel: "Back to home" });

    fireEvent.click(screen.getByTestId("earn-pool-frozen-banner"));

    expect(sheetModal()).toHaveClass("open");
    expect(screen.getByTestId("earn-pool-frozen-sheet")).toHaveTextContent(
      "You can still withdraw your existing deposits, subject to available liquidity.",
    );

    fireEvent.click(screen.getByTestId("earn-pool-frozen-sheet-close"));
    expect(sheetModal()).toHaveClass("closed");
  });

  it("runs the sheet's action under the label it is given", () => {
    const onAction = jest.fn();
    renderHost({ actionLabel: "Back to home", onAction });

    fireEvent.click(screen.getByTestId("earn-pool-frozen-banner"));
    const action = screen.getByTestId("earn-pool-frozen-sheet-action");
    expect(action).toHaveTextContent("Back to home");

    fireEvent.click(action);
    expect(onAction).toHaveBeenCalledTimes(1);
  });
});

describe("PoolFrozenNotice", () => {
  it("says deposits are unavailable in one line", () => {
    renderHost({ isNotice: true, actionLabel: "Got it" });

    const notice = screen.getByTestId("earn-pool-frozen-notice");
    expect(notice).toHaveTextContent("Deposits temporarily unavailable");
    expect(notice).not.toHaveTextContent("Why can’t I deposit?");
  });

  it("opens the same sheet, whose Got it only closes it", () => {
    renderHost({ isNotice: true, actionLabel: "Got it" });

    fireEvent.click(screen.getByTestId("earn-pool-frozen-notice"));
    expect(sheetModal()).toHaveClass("open");

    const action = screen.getByTestId("earn-pool-frozen-sheet-action");
    expect(action).toHaveTextContent("Got it");
    fireEvent.click(action);
    expect(sheetModal()).toHaveClass("closed");
  });
});
