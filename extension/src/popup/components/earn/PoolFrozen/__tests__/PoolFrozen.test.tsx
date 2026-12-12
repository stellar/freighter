import React, { useState } from "react";
import { Icon } from "@stellar/design-system";
import { fireEvent, render, screen, within } from "@testing-library/react";

import { Wrapper } from "popup/__testHelpers__";
import {
  PoolFrozenNotice,
  PoolFrozenSheet,
} from "popup/components/earn/PoolFrozen";

const Host = ({ title }: { title: string }) => {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <>
      <PoolFrozenNotice onOpen={() => setIsOpen(true)} />
      <PoolFrozenSheet
        isOpen={isOpen}
        onClose={() => setIsOpen(false)}
        title={title}
      />
    </>
  );
};

const renderHost = (title = "Why can’t I deposit?") =>
  render(
    <Wrapper state={{}} routes={["/"]}>
      <Host title={title} />
    </Wrapper>,
  );

const sheetModal = () =>
  screen.getByTestId("earn-pool-frozen-sheet").closest(".SlideupModal");

/** What SDS draws for an icon, to tell which one an element shows. */
const drawnIcon = (icon: React.ReactElement) =>
  render(icon, { container: document.createElement("div") }).container
    .innerHTML;

describe("PoolFrozenNotice", () => {
  it("says deposits are limited in one line, with the sheet closed", () => {
    renderHost();

    const notice = screen.getByTestId("earn-pool-frozen-notice");
    expect(notice).toHaveTextContent("Deposits temporarily limited");
    // The same line a token's limited withdrawals use.
    expect(notice).toHaveClass("EarnNotice");
    expect(sheetModal()).toHaveClass("closed");
  });

  // A token's withdrawal lines share the line with an info icon instead.
  it("keeps the alert icon before its words", () => {
    renderHost();

    const notice = screen.getByTestId("earn-pool-frozen-notice");
    expect(
      within(notice).getByTestId("earn-pool-frozen-notice-alert-icon")
        .innerHTML,
    ).toBe(drawnIcon(<Icon.AlertCircle />));
  });
});

describe("PoolFrozenSheet", () => {
  it("explains the pool under the title it is given", () => {
    renderHost("Deposits temporarily limited");

    fireEvent.click(screen.getByTestId("earn-pool-frozen-notice"));

    const sheet = screen.getByTestId("earn-pool-frozen-sheet");
    expect(sheetModal()).toHaveClass("open");
    expect(sheet).toHaveTextContent("Deposits temporarily limited");
    expect(sheet).toHaveTextContent(
      "This pool is currently frozen and isn’t accepting new deposits.",
    );
    expect(sheet).toHaveTextContent(
      "You can still withdraw your existing deposits, subject to available liquidity.",
    );
  });

  it("closes on Got it, a md button like a position's Deposit", () => {
    renderHost();

    fireEvent.click(screen.getByTestId("earn-pool-frozen-notice"));
    const action = screen.getByTestId("earn-pool-frozen-sheet-action");
    expect(action).toHaveTextContent("Got it");
    expect(action).toHaveClass("Button--md");

    fireEvent.click(action);
    expect(sheetModal()).toHaveClass("closed");
  });

  it("closes on its X", () => {
    renderHost();

    fireEvent.click(screen.getByTestId("earn-pool-frozen-notice"));
    fireEvent.click(screen.getByTestId("earn-pool-frozen-sheet-close"));

    expect(sheetModal()).toHaveClass("closed");
  });
});
