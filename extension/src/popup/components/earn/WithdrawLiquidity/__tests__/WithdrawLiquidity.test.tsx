import React, { useState } from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { TFunction } from "i18next";

import { Wrapper } from "popup/__testHelpers__";
import { WithdrawInfoSheetKind } from "popup/constants/earn";
import {
  getWithdrawInfoSheetTitle,
  WithdrawAlert,
  WithdrawInfoSheet,
  WithdrawInfoSheetContent,
} from "popup/components/earn/WithdrawLiquidity";

const renderIn = (ui: React.ReactElement) =>
  render(
    <Wrapper state={{}} routes={["/"]}>
      {ui}
    </Wrapper>,
  );

const COPY: Record<
  WithdrawInfoSheetKind,
  { title: string; intro: string; lead: string; rest: string }
> = {
  limited: {
    title: "Why is my withdrawal limited?",
    intro:
      "The pool is currently experiencing high borrowing demand, limiting how much you can withdraw.",
    lead: "Your remaining balance continues to earn interest.",
    rest: "More funds become available as borrowers repay loans or new deposits are made.",
  },
  unavailable: {
    title: "Why can't I withdraw?",
    intro:
      "The pool is currently experiencing high borrowing demand, leaving no liquidity available for withdrawals.",
    lead: "Your deposited funds continue to earn interest.",
    rest: "Withdrawals become available as borrowers repay loans or others deposit into the pool.",
  },
  restricted: {
    title: "Why are deposits and withdrawals restricted?",
    intro: "This pool is currently frozen and isn't accepting new deposits.",
    lead: "You can still withdraw a portion of your existing deposits,",
    rest: "subject to available liquidity.",
  },
  restricted_unavailable: {
    title: "Why can't I deposit or withdraw?",
    intro: "This pool is currently frozen and isn't accepting new deposits.",
    lead: "Withdrawals are also unavailable",
    rest: "due to insufficient liquidity. New deposits may resume once the pool is unfrozen, and withdrawals depend on available liquidity.",
  },
};

const KINDS = Object.keys(COPY) as WithdrawInfoSheetKind[];

const renderSheet = (kind: WithdrawInfoSheetKind) => {
  renderIn(
    <WithdrawInfoSheetContent
      kind={kind}
      totalText="500.1223 USDC"
      availableText="280.00 USDC"
      onClose={jest.fn()}
    />,
  );
  return screen.getByTestId(`withdraw-info-sheet-${kind}`);
};

describe("WithdrawInfoSheetContent", () => {
  it.each(KINDS)("explains the %s sheet in its own words", (kind) => {
    const { title, intro, lead, rest } = COPY[kind];

    const sheet = renderSheet(kind);

    expect(within(sheet).getByText(title)).toBeInTheDocument();
    expect(sheet).toHaveTextContent(intro);
    // The lead stands out, and the rest runs on from it.
    expect(within(sheet).getByText(lead)).toHaveClass("InfoSheet__emphasis");
    expect(sheet).toHaveTextContent(`${lead} ${rest}`);
  });

  it.each(["limited", "unavailable"] as const)(
    "shows the %s sheet's position and what can be withdrawn of it",
    (kind) => {
      const sheet = renderSheet(kind);

      expect(sheet).toHaveTextContent("Total position");
      expect(
        within(sheet).getByTestId("withdraw-info-sheet-total"),
      ).toHaveTextContent("500.1223 USDC");
      expect(sheet).toHaveTextContent("Available to withdraw");
      expect(
        within(sheet).getByTestId("withdraw-info-sheet-available"),
      ).toHaveTextContent("280.00 USDC");
    },
  );

  it.each(["restricted", "restricted_unavailable"] as const)(
    "leaves the figures out of the %s sheet, which is about the pool",
    (kind) => {
      const sheet = renderSheet(kind);

      expect(sheet).not.toHaveTextContent("Total position");
      expect(
        within(sheet).queryByTestId("withdraw-info-sheet-total"),
      ).not.toBeInTheDocument();
      expect(
        within(sheet).queryByTestId("withdraw-info-sheet-available"),
      ).not.toBeInTheDocument();
    },
  );

  it("reads an unknown figure as the placeholder", () => {
    renderIn(<WithdrawInfoSheetContent kind="limited" onClose={jest.fn()} />);

    expect(screen.getByTestId("withdraw-info-sheet-total")).toHaveTextContent(
      "--",
    );
    expect(
      screen.getByTestId("withdraw-info-sheet-available"),
    ).toHaveTextContent("--");
  });

  it("closes from Got it, a md button like a position's Deposit", () => {
    const onClose = jest.fn();
    renderIn(<WithdrawInfoSheetContent kind="limited" onClose={onClose} />);

    const action = screen.getByTestId("withdraw-info-sheet-action");
    expect(action).toHaveTextContent("Got it");
    expect(action).toHaveClass("Button--md");
    fireEvent.click(action);

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("renders in flow, without a SlideupModal, when inline", () => {
    renderIn(
      <WithdrawInfoSheetContent
        kind="restricted"
        onClose={jest.fn()}
        isInline
      />,
    );

    const sheet = screen.getByTestId("withdraw-info-sheet-restricted");
    expect(sheet).toHaveClass("InfoSheet--inline");
    expect(sheet.closest(".SlideupModal")).toBeNull();
    expect(document.querySelector(".SlideupModal")).toBeNull();
  });
});

describe("getWithdrawInfoSheetTitle", () => {
  it.each(KINDS)("names the %s sheet by its title", (kind) => {
    const t = ((key: string) => key) as unknown as TFunction;

    expect(getWithdrawInfoSheetTitle(kind, t)).toBe(COPY[kind].title);
  });
});

describe("WithdrawInfoSheet", () => {
  const Host = () => {
    const [isOpen, setIsOpen] = useState(true);
    return (
      <WithdrawInfoSheet
        isOpen={isOpen}
        kind="unavailable"
        totalText="500.1223 USDC"
        availableText="0.00 USDC"
        onClose={() => setIsOpen(false)}
      />
    );
  };

  it("slides up over the screen and closes from Got it", () => {
    renderIn(<Host />);

    const modal = screen
      .getByTestId("withdraw-info-sheet-unavailable")
      .closest(".SlideupModal");
    expect(modal).toHaveClass("open");
    expect(
      screen.getByTestId("withdraw-info-sheet-available"),
    ).toHaveTextContent("0.00 USDC");

    fireEvent.click(screen.getByTestId("withdraw-info-sheet-action"));

    expect(modal).toHaveClass("closed");
  });
});

describe("WithdrawAlert", () => {
  const TITLE = "Deposits and withdrawals restrictions";
  const BODY =
    "Deposits are temporarily unavailable. Only partial withdrawals are available.";

  it("shows its title, body and link, and opens from a tap on its words", () => {
    const onOpen = jest.fn();
    renderIn(
      <WithdrawAlert
        title={TITLE}
        body={BODY}
        linkLabel="View details"
        onOpen={onOpen}
        testId="alert"
      />,
    );

    const alert = screen.getByTestId("alert");
    expect(alert.tagName).toBe("BUTTON");
    expect(alert).toHaveAttribute("type", "button");
    expect(within(alert).getByTestId("alert-title")).toHaveTextContent(TITLE);
    // The link runs on from the body.
    const body = within(alert).getByTestId("alert-body");
    expect(body).toHaveTextContent(`${BODY} View details`);
    expect(within(body).getByTestId("alert-link")).toHaveTextContent(
      "View details",
    );

    fireEvent.click(screen.getByText(BODY));

    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it("sets the link on a line of its own under the body when asked", () => {
    renderIn(
      <WithdrawAlert
        title={TITLE}
        body={BODY}
        linkLabel="Why is my withdrawal limited?"
        onOpen={jest.fn()}
        testId="alert"
        isLinkBelow
      />,
    );

    const body = screen.getByTestId("alert-body");
    expect(within(body).queryByTestId("alert-link")).not.toBeInTheDocument();
    expect(screen.getByTestId("alert-link")).toHaveTextContent(
      "Why is my withdrawal limited?",
    );
  });

  it("shows no link without one, and still opens from a tap", () => {
    const onOpen = jest.fn();
    renderIn(
      <WithdrawAlert
        title={TITLE}
        body={BODY}
        onOpen={onOpen}
        testId="alert"
      />,
    );

    expect(screen.queryByTestId("alert-link")).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId("alert-title"));

    expect(onOpen).toHaveBeenCalledTimes(1);
  });
});
