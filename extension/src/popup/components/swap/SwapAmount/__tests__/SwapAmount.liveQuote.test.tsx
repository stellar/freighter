import type { MockInstance } from "vitest";
import React from "react";
import { render, act, screen, within, fireEvent } from "@testing-library/react";
import BigNumber from "bignumber.js";
import { captureException } from "@sentry/browser";

import { RequestState } from "constants/request";
import { MAINNET_NETWORK_DETAILS } from "@shared/constants/stellar";
import { AppDataType } from "helpers/hooks/useGetAppData";
import { Wrapper, getTestStore } from "popup/__testHelpers__";
import {
  initialState as transactionSubmissionInitialState,
  saveAmount,
} from "popup/ducks/transactionSubmission";
import { SwapAmount } from "popup/components/swap/SwapAmount";
import * as UseGetSwapAmountData from "popup/components/swap/SwapAmount/hooks/useGetSwapAmountData";
import * as UseSimulateSwapData from "popup/components/swap/SwapAmount/hooks/useSimulateSwapData";
import * as UseSwapLiveQuote from "popup/components/swap/SwapAmount/hooks/useSwapLiveQuote";
import * as UseNetworkFees from "popup/helpers/useNetworkFees";
import * as FetchBackendV2 from "@shared/api/helpers/fetchBackendV2";
import * as HorizonGetBestPath from "popup/helpers/horizonGetBestPath";
import * as XlmReserve from "popup/helpers/xlmReserve";
import * as Blockaid from "popup/helpers/blockaid";

vi.mock("@sentry/browser", async () => ({
  ...(await vi.importActual<typeof import("@sentry/browser")>(
    "@sentry/browser",
  )),
  captureException: vi.fn(),
}));

const nativeBalance = {
  token: { type: "native", code: "XLM" },
  total: new BigNumber("100"),
  available: new BigNumber("100"),
  blockaidData: {},
};

const swapData = {
  type: AppDataType.RESOLVED,
  applicationState: "MNEMONIC_PHRASE_CONFIRMED",
  networkDetails: { network: "TESTNET" },
  icons: {},
  userBalances: { balances: [nativeBalance] },
  tokenPrices: {},
};

const AQUA = "AQUA:GBNZILSTVQZ4R7IKQDGHYGY2QXL5QOFJYQMXPKWRRM5PAV7Y4M67AQUA";
const USDC = "USDC:GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";

const classicRoute = {
  source: "classic",
  fromAmount: "5",
  toAmount: "42",
  paths: [
    {
      share: "1",
      hops: [
        { venue: "stellar-dex", from: "XLM", to: USDC },
        { venue: "stellar-dex", from: USDC, to: AQUA },
      ],
    },
  ],
  fees: [],
};
const lifiRoute = { ...classicRoute, source: "lifi", toAmount: "50" };

const quotesReply = (routes: unknown[]) => ({
  status: 200,
  body: { data: { routes, unavailable: [] } },
});

const renderSwapAmount = (transactionData: Record<string, unknown>) =>
  render(
    <Wrapper
      state={
        {
          settings: { networkDetails: MAINNET_NETWORK_DETAILS },
          transactionSubmission: {
            ...transactionSubmissionInitialState,
            transactionData: {
              ...transactionSubmissionInitialState.transactionData,
              asset: "native",
              amount: "5",
              amountUsd: "0.00",
              destinationAmount: "0",
              allowedSlippage: "2",
              transactionFee: "",
              transactionTimeout: 180,
              memo: "",
              destination: "",
              path: [],
              destinationAsset: AQUA,
              destinationTokenDetails: null,
              isToken: false,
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

describe("SwapAmount live receive-amount quote", () => {
  let fetchBackendV2: MockInstance;
  let horizonGetBestPath: MockInstance;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(UseNetworkFees, "useNetworkFees").mockReturnValue({
      networkCongestion: "LOW",
      recommendedFee: "0.00001",
    } as any);
    vi.spyOn(UseGetSwapAmountData, "useGetSwapAmountData").mockReturnValue({
      state: { state: RequestState.SUCCESS, data: swapData, error: null },
      fetchData: vi.fn().mockResolvedValue(undefined),
    } as any);
    // The review-time simulation hook is still mounted; keep it inert.
    vi.spyOn(UseSimulateSwapData, "useSimulateTxData").mockReturnValue({
      state: { state: RequestState.IDLE, data: null, error: null },
      isQuoteExpired: false,
      fetchData: vi.fn().mockResolvedValue(undefined),
    } as any);
    fetchBackendV2 = vi
      .spyOn(FetchBackendV2, "fetchBackendV2")
      .mockResolvedValue(quotesReply([lifiRoute, classicRoute]));
    horizonGetBestPath = vi
      .spyOn(HorizonGetBestPath, "horizonGetBestPath")
      .mockRejectedValue(new Error("Horizon must not be called"));
  });

  afterEach(() => {
    vi.runOnlyPendingTimers();
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });

  const settle = () =>
    act(async () => {
      vi.advanceTimersByTime(600);
    });

  const cta = () => screen.getByTestId("swap-amount-btn-continue");
  // The no-quote branch is the only one that shows the Quote unavailable
  // line; a disabled CTA alone could also be the pending or balance branch.
  const expectQuoteUnavailable = () => {
    expect(cta()).toHaveTextContent("Review swap");
    expect(cta()).toBeDisabled();
    expect(screen.getByTestId("swap-quote-unavailable")).toBeInTheDocument();
  };

  it("runs a debounced send quote against the backend, not Horizon", async () => {
    renderSwapAmount({ amount: "5", destinationAsset: AQUA });

    // Debounced: nothing fires synchronously.
    expect(fetchBackendV2).not.toHaveBeenCalled();

    await settle();

    expect(fetchBackendV2).toHaveBeenCalledTimes(1);
    expect(fetchBackendV2).toHaveBeenCalledWith({
      method: "POST",
      path: "/swap/quotes?network=PUBLIC",
      body: JSON.stringify({
        account: "G123",
        mode: "send",
        fromAsset: "XLM",
        toAsset: AQUA,
        amount: "5",
      }),
    });
    expect(horizonGetBestPath).not.toHaveBeenCalled();
  });

  it("stores the best route's amount and path, and the full response", async () => {
    renderSwapAmount({ amount: "5", destinationAsset: AQUA });

    await settle();

    const { transactionData } =
      getTestStore()!.getState().transactionSubmission;
    expect(transactionData.destinationAmount).toBe("50");
    expect(transactionData.path).toEqual([USDC]);
    expect(transactionData.swapQuotes).toEqual({
      routes: [lifiRoute, classicRoute],
      unavailable: [],
    });
    expect(transactionData.swapQuoteKey).toEqual({
      account: "G123",
      network: "PUBLIC",
      networkUrl: MAINNET_NETWORK_DETAILS.networkUrl,
      mode: "send",
      sourceAsset: "native",
      destAsset: AQUA,
      amount: "5",
    });
    expect(
      within(screen.getByTestId("swap-receive-card")).getByDisplayValue("50"),
    ).toBeInTheDocument();
    expect(cta()).toHaveTextContent("Review swap");
  });

  it("offers review when LI.FI is the only source that quotes", async () => {
    fetchBackendV2.mockResolvedValue({
      status: 200,
      body: {
        data: {
          routes: [lifiRoute],
          unavailable: [{ source: "classic", reason: "timeout" }],
        },
      },
    });
    renderSwapAmount({ amount: "5", destinationAsset: AQUA });

    await settle();

    expect(cta()).toHaveTextContent("Review swap");
  });

  it("disables Review swap on empty routes", async () => {
    fetchBackendV2.mockResolvedValue(quotesReply([]));
    renderSwapAmount({ amount: "5", destinationAsset: AQUA });

    await settle();

    expect(fetchBackendV2).toHaveBeenCalled();
    expectQuoteUnavailable();
  });

  it("shows no quote for a Soroban token no source routes, asking for its contract ID", async () => {
    const contract = "CBI7UCH5KGSVQRO5H4SUCZUTZABCITZLRHQQZTWL2TK4RZ72TAR6IHRV";
    fetchBackendV2.mockResolvedValue({
      status: 200,
      body: {
        data: {
          routes: [],
          unavailable: [
            { source: "classic", reason: "unsupported" },
            { source: "lifi", reason: "no_route" },
          ],
        },
      },
    });
    renderSwapAmount({ amount: "5", destinationAsset: `TKN:${contract}` });

    await settle();

    expect(JSON.parse(fetchBackendV2.mock.calls[0][0].body).toAsset).toBe(
      contract,
    );
    expectQuoteUnavailable();
  });

  it("disables Review swap on a 400 without reporting it", async () => {
    fetchBackendV2.mockResolvedValue({
      status: 400,
      body: { error: "invalid amount" },
    });
    renderSwapAmount({ amount: "5", destinationAsset: AQUA });

    await settle();

    expect(fetchBackendV2).toHaveBeenCalled();
    expectQuoteUnavailable();
    expect(captureException).not.toHaveBeenCalled();
  });

  it.each([502, 503])(
    "disables Review swap on a %s and reports it",
    async (status) => {
      fetchBackendV2.mockResolvedValue({ status, body: { error: "x" } });
      renderSwapAmount({ amount: "5", destinationAsset: AQUA });

      await settle();

      expectQuoteUnavailable();
      expect(captureException).toHaveBeenCalledTimes(1);
    },
  );

  it("reports an outage once per screen, not once per keystroke", async () => {
    fetchBackendV2.mockResolvedValue({ status: 503, body: { error: "x" } });
    renderSwapAmount({ amount: "5", destinationAsset: AQUA });
    await settle();
    expect(captureException).toHaveBeenCalledTimes(1);

    await act(async () => {
      getTestStore()!.dispatch(saveAmount("6"));
    });
    await settle();
    await act(async () => {
      getTestStore()!.dispatch(saveAmount("7"));
    });
    await settle();
    expect(fetchBackendV2).toHaveBeenCalledTimes(3);
    expect(captureException).toHaveBeenCalledTimes(1);

    // A recovery re-arms the report, so a second outage is seen.
    fetchBackendV2.mockResolvedValueOnce(quotesReply([classicRoute]));
    await act(async () => {
      getTestStore()!.dispatch(saveAmount("8"));
    });
    await settle();
    expect(cta()).toBeEnabled();
    await act(async () => {
      getTestStore()!.dispatch(saveAmount("9"));
    });
    await settle();
    expectQuoteUnavailable();
    expect(captureException).toHaveBeenCalledTimes(2);
  });

  it("disables Review swap when the backend is unreachable", async () => {
    fetchBackendV2.mockRejectedValue(new TypeError("Failed to fetch"));
    renderSwapAmount({ amount: "5", destinationAsset: AQUA });

    await settle();

    expectQuoteUnavailable();
    expect(captureException).toHaveBeenCalledTimes(1);
  });

  it("disables Review swap and reports once when classic errored and nothing quoted", async () => {
    fetchBackendV2.mockResolvedValue({
      status: 200,
      body: {
        data: {
          routes: [],
          unavailable: [{ source: "classic", reason: "timeout" }],
        },
      },
    });
    renderSwapAmount({ amount: "5", destinationAsset: AQUA });

    await settle();

    expectQuoteUnavailable();
    expect(captureException).toHaveBeenCalledTimes(1);
  });

  it("drops a quote that lands after the screen unmounts", async () => {
    let resolve: (v: unknown) => void = () => {};
    fetchBackendV2.mockReturnValue(
      new Promise((r) => {
        resolve = r;
      }),
    );
    const { unmount } = renderSwapAmount({
      amount: "5",
      destinationAsset: AQUA,
    });
    await settle();
    expect(fetchBackendV2).toHaveBeenCalledTimes(1);

    unmount();
    await act(async () => {
      resolve(quotesReply([classicRoute]));
    });

    const { transactionData } =
      getTestStore()!.getState().transactionSubmission;
    expect(transactionData.destinationAmount).toBe("0");
    expect(transactionData.swapQuotes).toBeNull();
  });

  it("clears the unavailable state once a quote succeeds", async () => {
    fetchBackendV2.mockResolvedValueOnce({ status: 503, body: {} });
    renderSwapAmount({ amount: "5", destinationAsset: AQUA });
    await settle();
    expectQuoteUnavailable();

    await act(async () => {
      getTestStore()!.dispatch(saveAmount("6"));
    });
    await settle();

    expect(cta()).toBeEnabled();
  });

  describe("while the quote for the current inputs is pending", () => {
    const pendingQuote = () => {
      let resolve: (v: unknown) => void = () => {};
      fetchBackendV2.mockReturnValue(
        new Promise((r) => {
          resolve = r;
        }),
      );
      return () =>
        act(async () => {
          resolve(quotesReply([classicRoute]));
        });
    };
    const receiveCard = () => screen.getByTestId("swap-receive-card");
    const expectQuoteLoading = () => {
      expect(cta()).toHaveTextContent("Review swap");
      expect(cta()).toBeDisabled();
      expect(cta().querySelector(".Loader")).not.toBeNull();
      expect(
        within(receiveCard()).getByTestId("amount-card-amount-loading"),
      ).toBeInTheDocument();
      expect(within(receiveCard()).queryByRole("textbox")).toBeNull();
    };

    it("shows the CTA and the receive amount loading during the debounce and the fetch", async () => {
      pendingQuote();
      renderSwapAmount({ amount: "5", destinationAsset: AQUA });

      expectQuoteLoading();
      await settle();
      expect(fetchBackendV2).toHaveBeenCalledTimes(1);
      expectQuoteLoading();
    });

    it("shows loading when the stored quote is for other inputs, with no quote in flight", () => {
      vi.spyOn(UseSwapLiveQuote, "useSwapLiveQuote").mockReturnValue({
        cancelLiveQuote: vi.fn(),
        requote: vi.fn(),
      });
      renderSwapAmount({
        amount: "6",
        destinationAsset: AQUA,
        destinationAmount: "42",
        swapQuoteKey: {
          account: "G123",
          network: "PUBLIC",
          networkUrl: MAINNET_NETWORK_DETAILS.networkUrl,
          mode: "send",
          sourceAsset: "native",
          destAsset: AQUA,
          amount: "5",
        },
      });

      expectQuoteLoading();
    });

    it("enables Review swap once the matching quote lands", async () => {
      const resolveQuote = pendingQuote();
      renderSwapAmount({ amount: "5", destinationAsset: AQUA });
      await settle();
      expectQuoteLoading();

      await resolveQuote();

      expect(cta()).toHaveTextContent("Review swap");
      expect(cta()).toBeEnabled();
      expect(cta().querySelector(".Loader")).toBeNull();
      expect(
        within(receiveCard()).queryByTestId("amount-card-amount-loading"),
      ).toBeNull();
      expect(within(receiveCard()).getByDisplayValue("42")).toBeInTheDocument();
    });

    it("shows insufficient balance without waiting for the quote", async () => {
      pendingQuote();
      renderSwapAmount({ amount: "500", destinationAsset: AQUA });
      await settle();

      expect(cta()).toHaveTextContent("Insufficient balance");
      expect(cta()).toBeDisabled();
      expect(cta().querySelector(".Loader")).toBeNull();
    });
  });

  it("does not start the review while a live quote is in flight", async () => {
    fetchBackendV2.mockReturnValue(new Promise(() => {}));
    const fetchSimulation = vi.fn().mockResolvedValue(undefined);
    vi.spyOn(UseSimulateSwapData, "useSimulateTxData").mockReturnValue({
      state: { state: RequestState.IDLE, data: null, error: null },
      isQuoteExpired: false,
      fetchData: fetchSimulation,
    } as any);
    renderSwapAmount({ amount: "5", destinationAsset: AQUA });
    await settle();

    await act(async () => {
      fireEvent.click(cta());
    });

    expect(fetchSimulation).not.toHaveBeenCalled();
  });

  describe("while the review is being built", () => {
    const storedDestinationAmount = () =>
      getTestStore()!.getState().transactionSubmission.transactionData
        .destinationAmount;

    describe("after the backend says the quote moved (409)", () => {
      // Each build 409s, which the real hook reports through onQuoteMoved.
      const mockQuoteMovedBuilds = () => {
        const fetchData = vi.fn();
        vi.spyOn(UseSimulateSwapData, "useSimulateTxData").mockImplementation(
          ({ onQuoteMoved }: any) => {
            fetchData.mockImplementation(async () => {
              onQuoteMoved();
              return new Error(
                UseSimulateSwapData.ERROR_TO_DISPLAY.QUOTE_EXPIRED,
              );
            });
            return {
              state: { state: RequestState.IDLE, data: null, error: null },
              isQuoteExpired: true,
              fetchData,
            } as any;
          },
        );
        return fetchData;
      };

      it("fetches one new quote, and builds again only on the next Review press", async () => {
        const fetchData = mockQuoteMovedBuilds();
        renderSwapAmount({ amount: "5", destinationAsset: AQUA });
        await settle();
        expect(fetchBackendV2).toHaveBeenCalledTimes(1);

        await act(async () => {
          fireEvent.click(cta());
        });
        await settle();
        expect(fetchData).toHaveBeenCalledTimes(1);
        expect(fetchBackendV2).toHaveBeenCalledTimes(2);

        // Nothing retries by itself.
        await act(async () => {
          vi.advanceTimersByTime(60_000);
        });
        expect(fetchData).toHaveBeenCalledTimes(1);
        expect(fetchBackendV2).toHaveBeenCalledTimes(2);

        await act(async () => {
          fireEvent.click(cta());
        });
        await settle();
        expect(fetchData).toHaveBeenCalledTimes(2);
        expect(fetchBackendV2).toHaveBeenCalledTimes(3);
      });

      it("stores the new quote even with the review sheet showing the error", async () => {
        mockQuoteMovedBuilds();
        renderSwapAmount({ amount: "5", destinationAsset: AQUA });
        await settle();
        expect(storedDestinationAmount()).toBe("50");

        let answerRequote: (r: unknown) => void = () => {};
        fetchBackendV2.mockImplementationOnce(
          () =>
            new Promise((resolve) => {
              answerRequote = resolve;
            }),
        );
        await act(async () => {
          fireEvent.click(cta());
        });
        expect(
          screen.getByRole("dialog", { name: "Review swap" }),
        ).toBeInTheDocument();

        await act(async () => {
          answerRequote(quotesReply([classicRoute]));
        });

        expect(storedDestinationAmount()).toBe("42");
      });
    });

    it("ignores amount edits made while the review is being built", async () => {
      vi.spyOn(UseSimulateSwapData, "useSimulateTxData").mockReturnValue({
        state: { state: RequestState.IDLE, data: null, error: null },
        isQuoteExpired: false,
        fetchData: vi.fn(() => new Promise(() => {})),
      } as any);
      renderSwapAmount({ amount: "5", destinationAsset: AQUA });
      await settle();
      expect(storedDestinationAmount()).toBe("50");

      await act(async () => {
        fireEvent.click(cta());
      });
      fetchBackendV2.mockResolvedValue(quotesReply([classicRoute]));
      await act(async () => {
        getTestStore()!.dispatch(saveAmount("6"));
      });
      await settle();

      expect(storedDestinationAmount()).toBe("50");
    });

    it("stays frozen until the newest of two overlapping builds finishes", async () => {
      vi.spyOn(XlmReserve, "shouldShowXlmReservePreflight").mockReturnValue(
        true,
      );
      let finishFirst: () => void = () => {};
      const fetchData = vi
        .fn()
        .mockImplementationOnce(
          () =>
            new Promise<void>((r) => {
              finishFirst = r;
            }),
        )
        .mockImplementation(() => new Promise(() => {}));
      vi.spyOn(UseSimulateSwapData, "useSimulateTxData").mockReturnValue({
        state: { state: RequestState.IDLE, data: null, error: null },
        isQuoteExpired: false,
        fetchData,
      } as any);
      renderSwapAmount({ amount: "5", destinationAsset: AQUA });
      await settle();

      await act(async () => {
        fireEvent.click(cta());
      });
      await act(async () => {
        fireEvent.click(cta());
      });
      await act(async () => {
        finishFirst();
      });
      fetchBackendV2.mockResolvedValue(quotesReply([classicRoute]));
      await act(async () => {
        getTestStore()!.dispatch(saveAmount("6"));
      });
      await settle();

      expect(fetchData).toHaveBeenCalledTimes(2);
      expect(storedDestinationAmount()).toBe("50");
    });

    it("stays frozen while settings are open from the review", async () => {
      vi.spyOn(Blockaid, "useShouldTreatTxAsUnableToScan").mockReturnValue(
        () => false,
      );
      vi.spyOn(UseSimulateSwapData, "useSimulateTxData").mockReturnValue({
        state: {
          state: RequestState.SUCCESS,
          data: { transactionXdr: "AAAA", dstAmountPriceUsd: "0" },
          error: null,
        },
        isQuoteExpired: false,
        fetchData: vi.fn().mockResolvedValue(undefined),
      } as any);
      renderSwapAmount({ amount: "5", destinationAsset: AQUA });
      await settle();

      await act(async () => {
        fireEvent.click(cta());
      });
      await act(async () => {
        fireEvent.click(screen.getByTestId("review-tx-settings-btn"));
      });
      expect(screen.getByLabelText("Timeout (seconds)")).toBeInTheDocument();
      fetchBackendV2.mockResolvedValue(quotesReply([classicRoute]));
      await act(async () => {
        getTestStore()!.dispatch(saveAmount("6"));
      });
      await settle();

      expect(storedDestinationAmount()).toBe("50");
    });
  });

  it("re-enables Review swap after the review is cancelled", async () => {
    // Review commits the cleaned amount ("1,000" -> "1000") to Redux. That
    // must not re-quote (the stored quote is for the same inputs), and the
    // CTA must settle on the stored quote after a cancel rather than stay
    // pending.
    vi.spyOn(UseGetSwapAmountData, "useGetSwapAmountData").mockReturnValue({
      state: {
        state: RequestState.SUCCESS,
        data: {
          ...swapData,
          userBalances: {
            balances: [
              {
                ...nativeBalance,
                total: new BigNumber("5000"),
                available: new BigNumber("5000"),
              },
            ],
          },
        },
        error: null,
      },
      fetchData: vi.fn().mockResolvedValue(undefined),
    } as any);
    vi.spyOn(UseSimulateSwapData, "useSimulateTxData").mockReturnValue({
      state: {
        state: RequestState.SUCCESS,
        data: { transactionXdr: "AAAA", scanResult: null },
        error: null,
      },
      isQuoteExpired: false,
      fetchData: vi.fn().mockResolvedValue(undefined),
    } as any);
    renderSwapAmount({ amount: "1,000", destinationAsset: AQUA });
    await settle();
    expect(cta()).toBeEnabled();

    await act(async () => {
      fireEvent.click(cta());
    });
    const review = screen.getByRole("dialog", { name: "Review swap" });
    expect(within(review).getByText("Cancel")).toBeInTheDocument();
    // Let any re-armed live quote fire and resolve while the review is open.
    await settle();

    await act(async () => {
      fireEvent.click(within(review).getByText("Cancel"));
    });

    expect(fetchBackendV2).toHaveBeenCalledTimes(1);
    expect(cta()).toHaveTextContent("Review swap");
    expect(cta()).toBeEnabled();
    expect(cta().querySelector(".Loader")).toBeNull();
    expect(
      within(screen.getByTestId("swap-receive-card")).queryByTestId(
        "amount-card-amount-loading",
      ),
    ).toBeNull();
  });

  it("quotes a percentage of a tiny balance as a plain decimal", async () => {
    vi.spyOn(UseGetSwapAmountData, "useGetSwapAmountData").mockReturnValue({
      state: {
        state: RequestState.SUCCESS,
        data: {
          ...swapData,
          userBalances: {
            balances: [
              nativeBalance,
              {
                token: {
                  code: "USDC",
                  issuer: { key: USDC.split(":")[1] },
                },
                total: new BigNumber("0.0000004"),
                available: new BigNumber("0.0000004"),
                blockaidData: {},
              },
            ],
          },
        },
        error: null,
      },
      fetchData: vi.fn().mockResolvedValue(undefined),
    } as any);
    renderSwapAmount({ asset: USDC, amount: "0", destinationAsset: AQUA });

    await act(async () => {
      fireEvent.click(screen.getByText("25%"));
    });
    await settle();

    expect(
      getTestStore()!.getState().transactionSubmission.transactionData.amount,
    ).toBe("0.0000001");
    expect(JSON.parse(fetchBackendV2.mock.calls[0][0].body).amount).toBe(
      "0.0000001",
    );
  });

  it("does not quote when there is no destination asset", async () => {
    renderSwapAmount({ amount: "5", destinationAsset: "" });

    await settle();

    expect(fetchBackendV2).not.toHaveBeenCalled();
  });
});
