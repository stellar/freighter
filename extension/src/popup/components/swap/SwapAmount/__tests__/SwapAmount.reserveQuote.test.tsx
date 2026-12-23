import type { MockInstance } from "vitest";
import React from "react";
import {
  render,
  screen,
  fireEvent,
  waitFor,
  act,
} from "@testing-library/react";
import BigNumber from "bignumber.js";
import { captureException } from "@sentry/browser";

import { RequestState } from "constants/request";
import { AppDataType } from "helpers/hooks/useGetAppData";
import { MAINNET_NETWORK_DETAILS } from "@shared/constants/stellar";
import * as FetchBackendV2 from "@shared/api/helpers/fetchBackendV2";
import { Wrapper, getTestStore } from "popup/__testHelpers__";
import {
  initialState as transactionSubmissionInitialState,
  saveAsset,
} from "popup/ducks/transactionSubmission";
import { SwapAmount } from "popup/components/swap/SwapAmount";
import * as UseGetSwapAmountData from "popup/components/swap/SwapAmount/hooks/useGetSwapAmountData";
import * as UseSimulateSwapData from "popup/components/swap/SwapAmount/hooks/useSimulateSwapData";
import * as UseNetworkFees from "popup/helpers/useNetworkFees";
import * as HorizonGetBestPath from "popup/helpers/horizonGetBestPath";
import * as XlmReserve from "popup/helpers/xlmReserve";

vi.mock("@sentry/browser", async () => ({
  ...(await vi.importActual<typeof import("@sentry/browser")>(
    "@sentry/browser",
  )),
  captureException: vi.fn(),
}));

const USDC_ISSUER = "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";
const USDC = `USDC:${USDC_ISSUER}`;
const AQUA = "AQUA:GBNZILSTVQZ4R7IKQDGHYGY2QXL5QOFJYQMXPKWRRM5PAV7Y4M67AQUA";

const swapData = {
  type: AppDataType.RESOLVED,
  applicationState: "MNEMONIC_PHRASE_CONFIRMED",
  networkDetails: MAINNET_NETWORK_DETAILS,
  icons: {},
  userBalances: {
    balances: [
      {
        token: { type: "native", code: "XLM" },
        total: new BigNumber("1"),
        available: new BigNumber("1"),
        blockaidData: {},
      },
      {
        token: { code: "USDC", issuer: { key: USDC_ISSUER } },
        total: new BigNumber("100"),
        available: new BigNumber("100"),
        blockaidData: {},
      },
    ],
  },
  tokenPrices: {},
};

const route = (fromAmount: string, toAmount: string, to: string) => ({
  source: "classic",
  fromAmount,
  toAmount,
  paths: [{ share: "1", hops: [{ venue: "stellar-dex", from: "USDC", to }] }],
  fees: [],
});

const sendQuoteReply = {
  status: 200,
  body: { data: { routes: [route("5", "40", AQUA)], unavailable: [] } },
};

describe("SwapAmount swap-for-reserve quote", () => {
  let fetchBackendV2: MockInstance;
  let horizonReceive: MockInstance;

  beforeEach(() => {
    vi.spyOn(UseNetworkFees, "useNetworkFees").mockReturnValue({
      networkCongestion: "LOW",
      recommendedFee: "0.00001",
    } as any);
    vi.spyOn(UseGetSwapAmountData, "useGetSwapAmountData").mockReturnValue({
      state: { state: RequestState.SUCCESS, data: swapData, error: null },
      fetchData: vi.fn().mockResolvedValue(undefined),
    } as any);
    vi.spyOn(UseSimulateSwapData, "useSimulateTxData").mockReturnValue({
      state: { state: RequestState.IDLE, data: null, error: null },
      isQuoteExpired: false,
      fetchData: vi.fn().mockResolvedValue(undefined),
    } as any);
    vi.spyOn(XlmReserve, "shouldShowXlmReservePreflight").mockReturnValue(true);
    horizonReceive = vi
      .spyOn(HorizonGetBestPath, "horizonGetBestReceivePath")
      .mockRejectedValue(new Error("Horizon must not be called"));
    fetchBackendV2 = vi
      .spyOn(FetchBackendV2, "fetchBackendV2")
      .mockImplementation(async ({ body }) => {
        const { mode } = JSON.parse(body!);
        const r =
          mode === "receive"
            ? route("3.25", "0.5102041", "XLM")
            : route("5", "40", AQUA);
        return {
          status: 200,
          body: { data: { routes: [r], unavailable: [] } },
        };
      });
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });

  const renderAndSwapForReserve = async (
    transactionData: Record<string, unknown> = {},
  ) => {
    render(
      <Wrapper
        state={
          {
            settings: { networkDetails: MAINNET_NETWORK_DETAILS },
            transactionSubmission: {
              ...transactionSubmissionInitialState,
              transactionData: {
                ...transactionSubmissionInitialState.transactionData,
                asset: USDC,
                amount: "5",
                allowedSlippage: "2",
                destinationAsset: AQUA,
                destinationTokenDetails: {
                  tokenCode: "AQUA",
                  requiresTrustline: true,
                  decimals: 7,
                },
                ...transactionData,
              },
            },
          } as any
        }
        routes={["/"]}
      >
        <SwapAmount
          inputType="crypto"
          setInputType={vi.fn()}
          goBack={vi.fn()}
          goToNext={vi.fn()}
          goToEditSrc={vi.fn()}
          goToEditDst={vi.fn()}
        />
      </Wrapper>,
    );

    await waitFor(() =>
      expect(screen.getByTestId("swap-amount-btn-continue")).toBeEnabled(),
    );
    await act(async () => {
      fireEvent.click(screen.getByTestId("swap-amount-btn-continue"));
    });
    await waitFor(() =>
      expect(screen.getByTestId("XlmReserveSheet")).toBeInTheDocument(),
    );
    await act(async () => {
      fireEvent.click(screen.getByTestId("XlmReserveSheet__swap-for-reserve"));
    });
  };

  it("prefills the amount from a backend receive quote for ~0.5 XLM", async () => {
    await renderAndSwapForReserve();
    expect(fetchBackendV2).toHaveBeenCalledWith({
      method: "POST",
      path: "/swap/quotes?network=PUBLIC",
      body: JSON.stringify({
        account: "G123",
        mode: "receive",
        fromAsset: USDC,
        toAsset: "XLM",
        // 0.5 XLM / (1 - 2% slippage)
        amount: "0.5102041",
      }),
    });
    expect(horizonReceive).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(
        getTestStore()!.getState().transactionSubmission.transactionData.amount,
      ).toBe("3.2500000"),
    );
  });

  it("marks the swap classic again when it replaces a Soroban source", async () => {
    const contract = "CBI7UCH5KGSVQRO5H4SUCZUTZABCITZLRHQQZTWL2TK4RZ72TAR6IHRV";
    vi.spyOn(UseGetSwapAmountData, "useGetSwapAmountData").mockReturnValue({
      state: {
        state: RequestState.SUCCESS,
        data: {
          ...swapData,
          userBalances: {
            balances: [
              ...swapData.userBalances.balances,
              {
                token: { code: "TKN", issuer: { key: contract } },
                contractId: contract,
                total: new BigNumber("50000000"),
                decimals: 7,
                name: "Token",
                symbol: "TKN",
              },
            ],
          },
        },
        error: null,
      },
      fetchData: vi.fn().mockResolvedValue(undefined),
    } as any);

    await renderAndSwapForReserve({ asset: `TKN:${contract}`, isToken: true });

    const { transactionData } =
      getTestStore()!.getState().transactionSubmission;
    expect(transactionData.asset).toBe(USDC);
    expect(transactionData.isToken).toBe(false);
  });

  it("reports a classic outage instead of treating it as no route", async () => {
    fetchBackendV2.mockImplementation(async ({ body }) =>
      JSON.parse(body!).mode === "send"
        ? sendQuoteReply
        : {
            status: 200,
            body: {
              data: {
                routes: [],
                unavailable: [{ source: "classic", reason: "timeout" }],
              },
            },
          },
    );

    await renderAndSwapForReserve();

    await waitFor(() =>
      expect(captureException).toHaveBeenCalledWith(
        "Swap-for-reserve prefill failed - Swap quotes: classic source timeout",
      ),
    );
    expect(
      getTestStore()!.getState().transactionSubmission.transactionData.amount,
    ).toBe("5");
  });

  it("reports a rejected receive quote to Sentry once", async () => {
    fetchBackendV2.mockImplementation(async ({ body }) =>
      JSON.parse(body!).mode === "send"
        ? sendQuoteReply
        : { status: 400, body: { error: "invalid amount" } },
    );

    await renderAndSwapForReserve();

    expect(fetchBackendV2).toHaveBeenCalledWith(
      expect.objectContaining({
        body: expect.stringContaining('"mode":"receive"'),
      }),
    );
    await waitFor(() => expect(captureException).toHaveBeenCalledTimes(1));
    expect(captureException).toHaveBeenCalledWith(
      expect.stringMatching(/^Swap-for-reserve prefill failed - .* - 400: /),
    );
  });

  it("drops the prefill when the sell token changes while the quote is in flight", async () => {
    let resolveReceive: (v: unknown) => void = () => {};
    fetchBackendV2.mockImplementation(async ({ body }) =>
      JSON.parse(body!).mode === "send"
        ? sendQuoteReply
        : new Promise((resolve) => {
            resolveReceive = resolve;
          }),
    );

    await renderAndSwapForReserve();
    await waitFor(() =>
      expect(fetchBackendV2).toHaveBeenCalledWith(
        expect.objectContaining({
          body: expect.stringContaining('"mode":"receive"'),
        }),
      ),
    );

    // The user picks another sell token before the receive quote lands.
    await act(async () => {
      getTestStore()!.dispatch(saveAsset(AQUA));
    });
    await act(async () => {
      resolveReceive({
        status: 200,
        body: {
          data: {
            routes: [route("3.25", "0.5102041", "XLM")],
            unavailable: [],
          },
        },
      });
    });

    expect(
      getTestStore()!.getState().transactionSubmission.transactionData.amount,
    ).toBe("5");
  });
});
