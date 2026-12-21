import React from "react";
import { render, screen } from "@testing-library/react";

import { MAINNET_NETWORK_DETAILS } from "@shared/constants/stellar";
import { NetworkFeeSheet } from "popup/components/earn/EarnAmount/NetworkFeeSheet";
import { ROUTES } from "popup/constants/routes";
import { Wrapper } from "popup/__testHelpers__";

const DEPOSIT_BODY =
  "You don’t have enough available XLM to cover the transaction fee. Add XLM to continue with your deposit.";
const WITHDRAW_BODY =
  "You don't have enough available XLM to cover the transaction fee. Add XLM to continue with your withdrawal.";

const renderSheet = (body?: string) =>
  render(
    <Wrapper
      routes={[ROUTES.earn]}
      state={{ settings: { networkDetails: MAINNET_NETWORK_DETAILS } }}
    >
      <NetworkFeeSheet onClose={jest.fn()} canBuyXlm body={body} />
    </Wrapper>,
  );

describe("NetworkFeeSheet", () => {
  it("says what the fee blocks for a deposit by default", () => {
    renderSheet();

    expect(screen.getByTestId("earn-network-fee-sheet")).toHaveTextContent(
      DEPOSIT_BODY,
    );
  });

  it("says the body it is given instead", () => {
    renderSheet(WITHDRAW_BODY);

    const sheet = screen.getByTestId("earn-network-fee-sheet");
    expect(sheet).toHaveTextContent(WITHDRAW_BODY);
    expect(sheet).not.toHaveTextContent(DEPOSIT_BODY);
    // Only the words change: the title and the ways to add XLM stay.
    expect(sheet).toHaveTextContent("You need XLM to pay fees");
    expect(screen.getByTestId("earn-network-fee-buy")).toBeInTheDocument();
    expect(screen.getByTestId("earn-network-fee-transfer")).toBeInTheDocument();
  });
});
