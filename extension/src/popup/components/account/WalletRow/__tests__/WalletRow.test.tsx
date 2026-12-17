import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";

import { Wrapper } from "popup/__testHelpers__";
import { WalletRow } from "popup/components/account/WalletRow";

const PUBLIC_KEY = "GDF3ZEFYPUBLICKEYFORTESTINGONLYAAAAAAAAAAAAAAAAAAAAAAAAA";

const renderRow = (props: Partial<React.ComponentProps<typeof WalletRow>>) =>
  render(
    <Wrapper state={{}} routes={["/"]}>
      <WalletRow
        isFetchingTokenPrices={false}
        accountName="Account 1"
        isImported={false}
        isSelected={false}
        publicKey={PUBLIC_KEY}
        onClick={() => {}}
        {...props}
      />
    </Wrapper>,
  );

describe("WalletRow balance cell", () => {
  it("shows a spinner while this account's total is still pending", () => {
    renderRow({ accountValue: undefined, isFetchingTokenPrices: true });

    expect(
      screen.getByTestId("wallet-row-balance-spinner"),
    ).toBeInTheDocument();
    expect(screen.getByTestId("wallet-row-balance")).not.toHaveTextContent("$");
  });

  it("shows the total once it has arrived, even while other rows load", () => {
    // Totals arrive in batches, so a resolved row must render its value while
    // the global fetching flag is still true for the accounts behind it.
    renderRow({ accountValue: "$1,149.23", isFetchingTokenPrices: true });

    expect(screen.getByTestId("wallet-row-balance")).toHaveTextContent(
      "$1,149.23",
    );
    expect(
      screen.queryByTestId("wallet-row-balance-spinner"),
    ).not.toBeInTheDocument();
  });

  // Which of these the hook decides is getTotalUsdLabel's business; the row
  // only has to render what it is handed.
  it.each(["$0.00", "--", "$1,149.23"])(
    "renders the label verbatim: %s",
    (label) => {
      renderRow({ accountValue: label, isFetchingTokenPrices: false });

      expect(screen.getByTestId("wallet-row-balance")).toHaveTextContent(label);
      expect(
        screen.queryByTestId("wallet-row-balance-spinner"),
      ).not.toBeInTheDocument();
    },
  );

  it("keeps spinning until this account's own batch resolves", () => {
    renderRow({ accountValue: undefined, isFetchingTokenPrices: true });

    expect(
      screen.getByTestId("wallet-row-balance-spinner"),
    ).toBeInTheDocument();
  });

  it("still reports the selected account and fires onClick", () => {
    const onClick = jest.fn();
    renderRow({ accountValue: "$1.00", isSelected: true, onClick });

    expect(screen.getByTestId("wallet-row-select")).toHaveAttribute(
      "aria-current",
      "true",
    );
    fireEvent.click(screen.getByTestId("wallet-row-select"));
    expect(onClick).toHaveBeenCalledWith(PUBLIC_KEY);
  });
});

describe("WalletRow while an account switch runs", () => {
  it("dims the tapped row with a spinner centred over the row, keeps its balance, and shows the selected badge on it", () => {
    renderRow({
      accountValue: "$1.00",
      isSelected: false,
      isSwitching: true,
      isAccountSwitching: true,
    });

    const row = screen.getByTestId("wallet-row-select");
    const spinner = screen.getByTestId("wallet-row-switching-spinner");
    expect(row).toHaveClass("WalletRow--switching");
    // Over the row, not in the balance's place.
    expect(spinner.parentElement).toHaveClass("WalletRow__switching-overlay");
    expect(row).toContainElement(spinner);
    expect(screen.getByTestId("wallet-row-balance")).not.toContainElement(
      spinner,
    );
    expect(screen.getByTestId("wallet-row-balance")).toHaveTextContent("$1.00");
    expect(screen.getByTestId("wallet-row-selected-check")).toBeInTheDocument();
  });

  it("moves the badge off the selected row and disables the other rows without dimming them", () => {
    const onClick = jest.fn();
    renderRow({
      accountValue: "$2.00",
      isSelected: true,
      isSwitching: false,
      isAccountSwitching: true,
      onClick,
    });

    const row = screen.getByTestId("wallet-row-select");
    expect(row).toHaveAttribute("aria-disabled", "true");
    expect(row).not.toHaveClass("WalletRow--switching");
    expect(
      screen.queryByTestId("wallet-row-switching-spinner"),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByTestId("wallet-row-selected-check"),
    ).not.toBeInTheDocument();

    fireEvent.click(row);
    expect(onClick).not.toHaveBeenCalled();
  });

  it("is a plain row when no switch runs", () => {
    renderRow({ accountValue: "$2.00", isSelected: true });

    const row = screen.getByTestId("wallet-row-select");
    expect(row).not.toHaveAttribute("aria-disabled");
    expect(row).not.toHaveClass("WalletRow--switching");
    expect(screen.getByTestId("wallet-row-selected-check")).toBeInTheDocument();
  });
});
