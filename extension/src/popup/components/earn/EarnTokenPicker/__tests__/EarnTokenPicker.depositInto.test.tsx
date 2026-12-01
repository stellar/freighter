import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";

import { TESTNET_NETWORK_DETAILS } from "@shared/constants/stellar";
import { RequestState } from "constants/request";
import { emitMetric } from "helpers/metrics";
import { AppDataType } from "helpers/hooks/useGetAppData";
import { Wrapper } from "popup/__testHelpers__";
import { EarnTokenPicker } from "popup/components/earn/EarnTokenPicker";
import { METRIC_NAMES } from "popup/constants/metricsNames";

let mockState: { state: RequestState; data: unknown; error: unknown };

jest.mock(
  "popup/components/earn/EarnTokenPicker/hooks/useGetEarnTokensData",
  () => ({
    useGetEarnTokensData: () => ({ state: mockState, fetchData: jest.fn() }),
  }),
);

jest.mock("helpers/metrics", () => ({
  ...jest.requireActual("helpers/metrics"),
  emitMetric: jest.fn(),
}));

jest.mock("popup/helpers/useNetworkFees", () => ({
  useNetworkFees: () => ({ recommendedFee: "0.00001" }),
}));

const renderPicker = () => {
  const onClose = jest.fn();
  const onSelect = jest.fn();
  render(
    <Wrapper
      routes={["/earn"]}
      state={{ settings: { networkDetails: TESTNET_NETWORK_DETAILS } }}
    >
      <EarnTokenPicker
        onClose={onClose}
        onSelect={onSelect}
        onSwapRequested={jest.fn()}
      />
    </Wrapper>,
  );
  return { onClose, onSelect };
};

describe("EarnTokenPicker's Deposit into chip", () => {
  it("stays behind the spinner while the list loads", () => {
    mockState = { state: RequestState.LOADING, data: null, error: null };

    renderPicker();

    expect(screen.getByTestId("earn-token-picker-loading")).toBeInTheDocument();
    expect(screen.queryByText("Deposit into")).not.toBeInTheDocument();
    expect(screen.queryByTestId("earn-protocol-chip")).not.toBeInTheDocument();
  });

  it("appears with the list, already naming the pool", () => {
    mockState = {
      state: RequestState.SUCCESS,
      error: null,
      data: {
        type: AppDataType.RESOLVED,
        publicKey: "G123",
        networkDetails: TESTNET_NETWORK_DETAILS,
        balances: { balances: [] },
        held: [],
        supported: [],
        // Already ending in "Pool", so the name shows as is (the tests'
        // translator doesn't interpolate).
        pool: { id: "C123", name: "Fixed v2.1 Pool", reserves: [] },
      },
    };

    renderPicker();

    expect(screen.getByText("Deposit into")).toBeInTheDocument();
    expect(screen.getByTestId("earn-protocol-chip")).toHaveTextContent(
      "Blend · Fixed v2.1 Pool",
    );
  });

  it("puts the frozen banner on top and lists the pool's tokens, none of them pickable", () => {
    const row = (code: string, total: string) => ({
      assetId: `C${code}`,
      code,
      issuer: "GISSUER",
      decimals: 7,
      total,
      hasTrustline: total !== "0",
      apy: 0.1,
      poolId: "C123",
    });
    mockState = {
      state: RequestState.SUCCESS,
      error: null,
      data: {
        type: AppDataType.RESOLVED,
        publicKey: "G123",
        networkDetails: TESTNET_NETWORK_DETAILS,
        balances: { balances: [] },
        held: [row("USDC", "500")],
        supported: [row("EURC", "0")],
        pool: {
          id: "C123",
          name: "Fixed v2.1 Pool",
          status: "FROZEN",
          reserves: [],
        },
      },
    };

    const { onClose, onSelect } = renderPicker();

    // Above everything else on the screen, the title included.
    const banner = screen.getByTestId("earn-pool-frozen-banner");
    expect(
      banner.compareDocumentPosition(screen.getByText("Choose a token")) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    // Listed as always, at their rates and with the footnote.
    const usdc = screen.getByTestId("earn-token-row-USDC");
    expect(screen.getByTestId("earn-token-row-EURC")).toBeInTheDocument();
    expect(screen.getByTestId("earn-apy-USDC")).toHaveClass(
      "EarnTokenPicker__apy--disabled",
    );
    expect(screen.getByTestId("earn-apy-disclaimer")).toBeInTheDocument();

    // But a tap starts nothing.
    expect(usdc).not.toHaveAttribute("role", "button");
    fireEvent.click(usdc);
    fireEvent.click(screen.getByTestId("earn-token-row-EURC"));
    expect(onSelect).not.toHaveBeenCalled();
    expect(
      screen.queryByTestId("earn-not-enough-sheet"),
    ).not.toBeInTheDocument();

    fireEvent.click(banner);

    expect(
      screen.getByTestId("earn-pool-frozen-sheet").closest(".SlideupModal"),
    ).toHaveClass("open");
    expect(emitMetric).toHaveBeenCalledWith(
      METRIC_NAMES.earnPoolFrozenInfoOpened,
      expect.objectContaining({
        pool_id: "C123",
        pool_status: "FROZEN",
        source: "earn_select_token",
      }),
    );

    // Back to home leaves the flow the way the picker's X does.
    const action = screen.getByTestId("earn-pool-frozen-sheet-action");
    expect(action).toHaveTextContent("Back to home");
    fireEvent.click(action);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
