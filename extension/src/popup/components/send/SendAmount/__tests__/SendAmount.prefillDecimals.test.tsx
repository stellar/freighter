import React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import { useSelector } from "react-redux";
import BigNumber from "bignumber.js";

import { RequestState } from "constants/request";
import { AppDataType } from "helpers/hooks/useGetAppData";
import { Wrapper } from "popup/__testHelpers__";
import { SendAmount } from "popup/components/send/SendAmount";
import * as UseGetSendAmountData from "popup/components/send/SendAmount/hooks/useSendAmountData";
import { transactionSubmissionSelector } from "popup/ducks/transactionSubmission";

jest.mock("helpers/muxedAddress", () => ({
  ...jest.requireActual("helpers/muxedAddress"),
  checkIsMuxedSupported: jest.fn().mockResolvedValue(true),
}));

const CONTRACT_ID = "CA3D5KRYM6CB7OWQ6TWYRR3Z4T7GNZLKERYNZGGA5SOAOPIFY6YQGAXE";
const TOKEN = { asset: `TKN:${CONTRACT_ID}`, isToken: true };

const resolvedState = {
  state: RequestState.SUCCESS,
  data: {
    type: AppDataType.RESOLVED,
    applicationState: "MNEMONIC_PHRASE_CONFIRMED",
    publicKey: "G123",
    networkDetails: { network: "PUBLIC" },
    icons: {},
    userBalances: {
      balances: [
        {
          token: { type: "native", code: "XLM" },
          total: new BigNumber("100"),
          available: new BigNumber("100"),
        },
        {
          token: { code: "TKN", issuer: { key: CONTRACT_ID } },
          contractId: CONTRACT_ID,
          total: new BigNumber("100000"),
          available: new BigNumber("100000"),
          decimals: 2,
          name: "Token Name",
          symbol: "TKN",
        },
      ],
    },
    tokenPrices: {},
  },
  error: null,
};
const loadingState = { state: RequestState.LOADING, data: null, error: null };

const mockSendData = (state: unknown) =>
  jest.spyOn(UseGetSendAmountData, "useGetSendAmountData").mockReturnValue({
    state,
    fetchData: jest.fn().mockResolvedValue(undefined),
  } as any);

// Records the stored amount each time a simulation starts, because the
// simulation reads the amount from the store.
const Harness = ({ simulatedAmounts }: { simulatedAmounts: string[] }) => {
  const { transactionData } = useSelector(transactionSubmissionSelector);
  return (
    <SendAmount
      goBack={jest.fn()}
      goToNext={jest.fn()}
      goToChooseDest={jest.fn()}
      goToChooseAsset={jest.fn()}
      simulationState={
        { state: RequestState.IDLE, data: null, error: null } as any
      }
      fetchSimulationData={async () => {
        simulatedAmounts.push(transactionData.amount);
        return { ok: true } as any;
      }}
      networkCongestion={"LOW" as any}
      recommendedFee="0.00001"
    />
  );
};

const buildUi = (
  amount: string,
  overrides: Record<string, unknown>,
  simulatedAmounts: string[],
) => (
  <Wrapper
    state={
      {
        transactionSubmission: {
          soroswapTokens: [],
          transactionData: {
            asset: "native",
            amount,
            amountUsd: "0.00",
            destination:
              "GCQRIRNBBXZ6PCX7EGX5NDZBHS6X22TSHR5ANU77LBLQHAPPQS4X7GIG",
            destinationAsset: "",
            federationAddress: "",
            recipientName: "",
            isToken: false,
            isCollectible: false,
            collectibleData: { collectionAddress: "" },
            manualTransactionFee: null,
            transactionFee: "",
            transactionTimeout: 180,
            allowedSlippage: "2",
            memo: "",
            path: [],
            ...overrides,
          },
        },
      } as any
    }
    routes={["/"]}
  >
    <Harness simulatedAmounts={simulatedAmounts} />
  </Wrapper>
);

const amountInput = () => screen.findByTestId("send-amount-amount-input");

describe("SendAmount prefilled amount decimals", () => {
  afterEach(() => jest.restoreAllMocks());

  it("clears an amount with more decimals than the token before simulating", async () => {
    mockSendData(resolvedState);
    const simulatedAmounts: string[] = [];
    render(buildUi("1.12345", TOKEN, simulatedAmounts));

    const input = await amountInput();
    await waitFor(() => expect(input).toHaveValue("0"));
    await waitFor(() => expect(simulatedAmounts).toEqual(["0"]));
  });

  it.each(["1.12", "1.1200"])(
    "keeps %p, which fits the token's decimals",
    async (amount) => {
      mockSendData(resolvedState);
      const simulatedAmounts: string[] = [];
      render(buildUi(amount, TOKEN, simulatedAmounts));

      await waitFor(() => expect(simulatedAmounts).toEqual([amount]));
      expect(await amountInput()).toHaveValue(amount);
    },
  );

  it("keeps a classic asset amount with seven decimals", async () => {
    mockSendData(resolvedState);
    render(buildUi("1.1234567", {}, []));

    expect(await amountInput()).toHaveValue("1.1234567");
  });

  it("waits for the balances before simulating", async () => {
    mockSendData(loadingState);
    const simulatedAmounts: string[] = [];
    const { rerender } = render(buildUi("1.12", TOKEN, simulatedAmounts));
    expect(simulatedAmounts).toEqual([]);

    mockSendData(resolvedState);
    rerender(buildUi("1.12", TOKEN, simulatedAmounts));
    await waitFor(() => expect(simulatedAmounts).toEqual(["1.12"]));
  });
});
