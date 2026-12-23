import type { Mock } from "vitest";
import React from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import BigNumber from "bignumber.js";

import { TESTNET_NETWORK_DETAILS, NETWORKS } from "@shared/constants/stellar";
import { BLEND_FIXED_POOL_IDS } from "@shared/constants/blend";
import { getBlendSuppliedTokens } from "@shared/api/helpers/blend";
import { getAccountSequence } from "@shared/api/helpers/getAccountSequence";
import { simulateTransaction } from "@shared/api/internal";
import { emitMetric } from "helpers/metrics";
import { RequestState } from "constants/request";
import { AppDataType } from "helpers/hooks/useGetAppData";
import { EarnAmount } from "popup/components/earn/EarnAmount";
import * as UseGetEarnAmountData from "popup/components/earn/EarnAmount/hooks/useGetEarnAmountData";
import * as UseNetworkFees from "popup/helpers/useNetworkFees";
import { initialState as earnInitialState } from "popup/ducks/earn";
import { initialState as transactionSubmissionInitialState } from "popup/ducks/transactionSubmission";
import {
  assembleSimulatedTx,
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

const noXlmSheetsShown = () =>
  (emitMetric as Mock).mock.calls.filter(
    ([name, props]) =>
      name === "earn.deposit_xlm_fee_insufficient_shown" &&
      props?.reason === "no_xlm",
  );

// Before simulation only the inclusion fee is known, so the gate is "spendable
// XLM < that fee". The fee must be counted once: the account needs the
// reserve plus one fee, not the reserve plus two.
describe("EarnAmount's XLM-for-fee gate", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(UseNetworkFees, "useNetworkFees").mockReturnValue({
      networkCongestion: "LOW",
      recommendedFee: INCLUSION_FEE,
    } as any);
    (getAccountSequence as Mock).mockResolvedValue("1");
    (simulateTransaction as Mock).mockImplementation(
      async ({
        xdr,
        networkDetails,
      }: {
        xdr: string;
        networkDetails: { networkPassphrase: string };
      }) => ({
        ok: true,
        response: {
          preparedTransaction: assembleSimulatedTx({
            xdr,
            networkPassphrase: networkDetails.networkPassphrase,
            resourceFee: "10",
          }),
          simulationResponse: { minResourceFee: "10" },
        },
      }),
    );
    (getBlendSuppliedTokens as Mock).mockResolvedValue("0");
  });
  afterEach(() => vi.restoreAllMocks());

  it("builds the deposit when the XLM covers the fee once", async () => {
    // 1.5x the fee above the reserve: enough for one fee, not for two.
    mockAmountData("1.000015");

    await continueWithUsdc();

    expect(noXlmSheetsShown()).toHaveLength(0);
    expect(simulateTransaction).toHaveBeenCalled();
  });

  it("asks for XLM when there isn't enough for the fee", async () => {
    mockAmountData("1.000005");

    await continueWithUsdc();

    expect(noXlmSheetsShown()).toHaveLength(1);
    expect(simulateTransaction).not.toHaveBeenCalled();
  });
});
