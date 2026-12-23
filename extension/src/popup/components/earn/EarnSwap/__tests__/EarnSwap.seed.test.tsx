import React from "react";
import { render, screen } from "@testing-library/react";

import { TESTNET_NETWORK_DETAILS } from "@shared/constants/stellar";
import { EarnSwap } from "popup/components/earn/EarnSwap";
import { initialState as transactionSubmissionInitialState } from "popup/ducks/transactionSubmission";
import { Wrapper } from "popup/__testHelpers__";

const USDC_ISSUER = "GCK3D3V2XNLLKRFGFFFDEJXA4O2J4X36HET2FE446AV3M4U7DPHO3PEM";
const USDC = `USDC:${USDC_ISSUER}`;
const EURC = "EURC:GDHU6WRG4IEQXM5NZ4BMPKOXHW76MZM4Y2IEMFDVXBSDP6SJY4ITNPP2";

// What the amount step saw on its first render: it starts fetching then.
const mockFirstSeen: { asset?: string; destinationAsset?: string } = vi.hoisted(
  () => ({}),
);
vi.mock("popup/components/swap/SwapAmount", async () => {
  const { useSelector } =
    await vi.importActual<typeof import("react-redux")>("react-redux");
  const { transactionSubmissionSelector } = await vi.importActual<
    typeof import("popup/ducks/transactionSubmission")
  >("popup/ducks/transactionSubmission");
  return {
    SwapAmount: () => {
      const { transactionData } = useSelector(transactionSubmissionSelector);
      if (!("asset" in mockFirstSeen)) {
        mockFirstSeen.asset = transactionData.asset;
        mockFirstSeen.destinationAsset = transactionData.destinationAsset;
      }
      return <div data-testid="stub-amount" />;
    },
  };
});

vi.mock("helpers/metrics", async () => ({
  ...(await vi.importActual<typeof import("helpers/metrics")>(
    "helpers/metrics",
  )),
  emitMetric: vi.fn(),
  emitScreenViewed: vi.fn(),
}));

describe("EarnSwap's seed", () => {
  it("is in Redux before the amount step first renders", async () => {
    render(
      <Wrapper
        routes={["/earn"]}
        state={{
          settings: { networkDetails: TESTNET_NETWORK_DETAILS },
          // Left over from an earlier swap.
          transactionSubmission: {
            ...transactionSubmissionInitialState,
            transactionData: {
              ...transactionSubmissionInitialState.transactionData,
              asset: EURC,
              destinationAsset: EURC,
            },
          },
        }}
      >
        <EarnSwap
          sourceAsset="native"
          destinationAsset={USDC}
          destinationTokenDetails={null}
          onDone={vi.fn()}
          onCancel={vi.fn()}
        />
      </Wrapper>,
    );

    await screen.findByTestId("stub-amount");
    expect(mockFirstSeen).toEqual({ asset: "native", destinationAsset: USDC });
  });
});
