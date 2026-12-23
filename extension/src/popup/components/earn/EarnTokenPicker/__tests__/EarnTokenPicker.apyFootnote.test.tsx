import React from "react";
import { render, screen } from "@testing-library/react";

import { TESTNET_NETWORK_DETAILS } from "@shared/constants/stellar";
import { RequestState } from "constants/request";
import { AppDataType } from "helpers/hooks/useGetAppData";
import { Wrapper } from "popup/__testHelpers__";
import { EarnTokenPicker } from "popup/components/earn/EarnTokenPicker";

let mockState: { state: RequestState; data: unknown; error: unknown };

vi.mock(
  "popup/components/earn/EarnTokenPicker/hooks/useGetEarnTokensData",
  () => ({
    useGetEarnTokensData: () => ({ state: mockState, fetchData: vi.fn() }),
  }),
);

vi.mock("helpers/metrics", async () => ({
  ...(await vi.importActual<typeof import("helpers/metrics")>(
    "helpers/metrics",
  )),
  emitMetric: vi.fn(),
}));

vi.mock("popup/helpers/useNetworkFees", () => ({
  useNetworkFees: () => ({ recommendedFee: "0.00001" }),
}));

/** A token the wallet holds none of, at the given rate. */
const usdcRow = (apy: number | null) => ({
  assetId: "CUSDC",
  code: "USDC",
  decimals: 7,
  total: "0",
  hasTrustline: false,
  apy,
  poolId: "CPOOL",
});

const showPicker = (supported: ReturnType<typeof usdcRow>[]) => {
  mockState = {
    state: RequestState.SUCCESS,
    error: null,
    data: {
      type: AppDataType.RESOLVED,
      publicKey: "G123",
      networkDetails: TESTNET_NETWORK_DETAILS,
      balances: { balances: [] },
      held: [],
      supported,
      pool: { id: "CPOOL", name: "Fixed v2.1 Pool", reserves: [] },
    },
  };

  render(
    <Wrapper
      routes={["/earn"]}
      state={{ settings: { networkDetails: TESTNET_NETWORK_DETAILS } }}
    >
      <EarnTokenPicker
        onClose={vi.fn()}
        onSelect={vi.fn()}
        onSwapRequested={vi.fn()}
      />
    </Wrapper>,
  );
};

describe("EarnTokenPicker's APY footnote", () => {
  it("marks a rate with a superscript asterisk and explains it below", () => {
    showPicker([usdcRow(0.0512)]);

    expect(
      screen.getByTestId("earn-apy-USDC").querySelector("sup"),
    ).toHaveTextContent("*");
    const footnote = screen.getByTestId("earn-apy-disclaimer");
    expect(footnote).toHaveTextContent(
      "*APY is variable and subject to change.",
    );
    expect(footnote.querySelector("sup")).toHaveTextContent("*");
  });

  it("is left out when no token is listed", () => {
    showPicker([]);

    expect(
      screen.getByText("No supported tokens in your wallet"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Add a supported token to start earning."),
    ).toBeInTheDocument();
    expect(screen.queryByTestId("earn-apy-disclaimer")).not.toBeInTheDocument();
  });

  it("is left out when no listed token has a rate", () => {
    showPicker([usdcRow(null)]);

    expect(
      screen.getByTestId("earn-apy-USDC").querySelector("sup"),
    ).not.toBeInTheDocument();
    expect(screen.queryByTestId("earn-apy-disclaimer")).not.toBeInTheDocument();
  });
});
