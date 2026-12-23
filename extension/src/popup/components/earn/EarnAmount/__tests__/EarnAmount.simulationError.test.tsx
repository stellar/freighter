import type { Mock } from "vitest";
import React from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import BigNumber from "bignumber.js";

import { TESTNET_NETWORK_DETAILS, NETWORKS } from "@shared/constants/stellar";
import { BLEND_FIXED_POOL_IDS } from "@shared/constants/blend";
import { getBlendSuppliedTokens } from "@shared/api/helpers/blend";
import { getAccountSequence } from "@shared/api/helpers/getAccountSequence";
import { simulateTransaction } from "@shared/api/internal";
import { captureException } from "@sentry/browser";
import { emitMetric } from "helpers/metrics";
import { METRIC_NAMES } from "popup/constants/metricsNames";
import { RequestState } from "constants/request";
import { AppDataType } from "helpers/hooks/useGetAppData";
import { EarnAmount } from "popup/components/earn/EarnAmount";
import * as UseGetEarnAmountData from "popup/components/earn/EarnAmount/hooks/useGetEarnAmountData";
import * as UseNetworkFees from "popup/helpers/useNetworkFees";
import { initialState as earnInitialState } from "popup/ducks/earn";
import { initialState as transactionSubmissionInitialState } from "popup/ducks/transactionSubmission";
import {
  TEST_PUBLIC_KEY,
  TEST_USDC_CANONICAL,
  Wrapper,
} from "popup/__testHelpers__";

vi.mock("@shared/api/helpers/blend", () => ({
  getBlendSuppliedTokens: vi.fn(),
}));

vi.mock("@shared/api/helpers/getAccountSequence", () => ({
  getAccountSequence: vi.fn(),
}));

vi.mock("@shared/api/internal", async () => ({
  ...(await vi.importActual<typeof import("@shared/api/internal")>(
    "@shared/api/internal",
  )),
  simulateTransaction: vi.fn(),
}));

vi.mock("@sentry/browser", async () => ({
  ...(await vi.importActual<typeof import("@sentry/browser")>(
    "@sentry/browser",
  )),
  captureException: vi.fn(),
}));

vi.mock("helpers/metrics", async () => ({
  ...(await vi.importActual<typeof import("helpers/metrics")>(
    "helpers/metrics",
  )),
  emitMetric: vi.fn(),
  emitScreenViewed: vi.fn(),
}));

const POOL_ID = BLEND_FIXED_POOL_IDS[NETWORKS.PUBLIC]!;
const USDC_SAC = "CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75";
const USDC_ISSUER = "GCK3D3V2XNLLKRFGFFFDEJXA4O2J4X36HET2FE446AV3M4U7DPHO3PEM";
const INCLUSION_FEE = "0.00001";

const mockAmountData = (xlmTotal: string) => {
  const data = {
    type: AppDataType.RESOLVED,
    publicKey: TEST_PUBLIC_KEY,
    networkDetails: TESTNET_NETWORK_DETAILS,
    balances: {
      balances: [
        {
          token: { type: "native", code: "XLM" },
          total: new BigNumber(xlmTotal),
          available: new BigNumber(xlmTotal),
          // A 1 XLM reserve, so what's spendable is what sits above it.
          minimumBalance: new BigNumber("1"),
          blockaidData: {},
        },
        {
          token: { code: "USDC", issuer: { key: USDC_ISSUER } },
          total: new BigNumber("5000"),
          available: new BigNumber("5000"),
          blockaidData: {},
        },
      ],
      icons: {},
    },
    tokenPrices: { [TEST_USDC_CANONICAL]: { currentPrice: "1" } },
  };
  vi.spyOn(UseGetEarnAmountData, "useGetEarnAmountData").mockReturnValue({
    state: { state: RequestState.SUCCESS, data, error: null },
    fetchData: vi.fn().mockResolvedValue(data),
    loadCachedThenFresh: vi.fn().mockResolvedValue(undefined),
  } as any);
};

/** Asks to review a 100 USDC deposit. */
const continueWithUsdc = async () => {
  render(
    <Wrapper
      state={
        {
          transactionSubmission: {
            ...transactionSubmissionInitialState,
            transactionData: {
              ...transactionSubmissionInitialState.transactionData,
              asset: TEST_USDC_CANONICAL,
              destination: POOL_ID,
              isToken: true,
            },
          },
          earn: {
            ...earnInitialState,
            pool: null,
            selectedAssetId: USDC_SAC,
            selectedAssetApy: 0.05,
            currentPositionTokens: "0",
          },
        } as any
      }
      routes={["/"]}
    >
      <EarnAmount goBack={vi.fn()} onClose={vi.fn()} onConfirm={vi.fn()} />
    </Wrapper>,
  );
  fireEvent.change(screen.getByTestId("send-amount-amount-input"), {
    target: { value: "100" },
  });
  await act(async () => {
    fireEvent.click(screen.getByTestId("earn-amount-btn-continue"));
  });
};

/** The pool, as the backend reports it, rejects the simulation. */
const rejectSimulation = (reason: string) =>
  (simulateTransaction as Mock).mockResolvedValue({
    ok: false,
    response: `Error: Error - simulation incorrect: ${JSON.stringify({
      error: `${reason}\n\nEvent log (newest first): …`,
    })}\n    at simulateTx (soroban.ts:1:1)`,
  });

// A rejected simulation says why in plain words, as on mobile. The pool's own
// refusal isn't sent to Sentry, as on mobile; any other failure is.
describe("EarnAmount's simulation errors", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(UseNetworkFees, "useNetworkFees").mockReturnValue({
      networkCongestion: "LOW",
      recommendedFee: INCLUSION_FEE,
    } as any);
    (getAccountSequence as Mock).mockResolvedValue("1");
    (getBlendSuppliedTokens as Mock).mockResolvedValue("0");
    mockAmountData("100");
  });
  afterEach(() => vi.restoreAllMocks());

  it("says the pool can't take the deposit, and sends the pool's refusal to analytics only", async () => {
    rejectSimulation("HostError: Error(Contract, #1206)");

    await continueWithUsdc();

    expect(
      await screen.findByText(
        "The pool can’t take this deposit right now. Try again later.",
      ),
    ).toBeInTheDocument();
    expect(captureException).not.toHaveBeenCalled();
    expect(emitMetric).toHaveBeenCalledWith(
      METRIC_NAMES.earnSimulationFailed,
      expect.objectContaining({
        reason_code: "HostError: Error(Contract, #1206)",
      }),
    );
  });

  it("reports a failure without a contract code as an error", async () => {
    // The account in the reason is scrubbed before it's reported.
    (simulateTransaction as Mock).mockRejectedValue(
      new Error(`Failed to fetch for ${TEST_PUBLIC_KEY}`),
    );

    await continueWithUsdc();

    expect(
      await screen.findByText(
        "The pool can’t take this deposit right now. Try again later.",
      ),
    ).toBeInTheDocument();
    expect((captureException as Mock).mock.calls).toEqual([
      ["Failed to simulate an Earn deposit - Failed to fetch for G***"],
    ]);
  });

  it("says when there isn't enough of the token", async () => {
    rejectSimulation("HostError: Error(Contract, #10)");

    await continueWithUsdc();

    // The tests' translator doesn't interpolate, so the token code shows as
    // its placeholder.
    expect(
      await screen.findByText(
        "Not enough {{code}} for this deposit. Try a smaller amount.",
      ),
    ).toBeInTheDocument();
    expect(captureException).not.toHaveBeenCalled();
  });
});
