import type { Mock } from "vitest";
import React from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import BigNumber from "bignumber.js";

import { RequestState } from "constants/request";
import { MAINNET_NETWORK_DETAILS } from "@shared/constants/stellar";
import { AppDataType } from "helpers/hooks/useGetAppData";
import { Wrapper, getTestStore } from "popup/__testHelpers__";
import { initialState as transactionSubmissionInitialState } from "popup/ducks/transactionSubmission";
import { SwapAmount } from "popup/components/swap/SwapAmount";
import * as UseGetSwapAmountData from "popup/components/swap/SwapAmount/hooks/useGetSwapAmountData";
import * as UseSimulateSwapData from "popup/components/swap/SwapAmount/hooks/useSimulateSwapData";
import * as UseSwapLiveQuote from "popup/components/swap/SwapAmount/hooks/useSwapLiveQuote";
import * as UseNetworkFees from "popup/helpers/useNetworkFees";
import * as Internal from "@shared/api/internal";
import * as TokenList from "@shared/api/helpers/token-list";
import { getSwapQuoteKey } from "popup/helpers/swapQuote";
import {
  saveAmount,
  saveSwapBestPath,
} from "popup/ducks/transactionSubmission";
import { emitMetric } from "helpers/metrics";
import { METRIC_NAMES } from "popup/constants/metricsNames";

vi.mock("helpers/metrics", async () => ({
  ...(await vi.importActual<typeof import("helpers/metrics")>(
    "helpers/metrics",
  )),
  emitMetric: vi.fn(),
}));

// Interpolates, so the fee inside "{{fee}} network fee" is checkable.
vi.mock("react-i18next", () => ({
  initReactI18next: { type: "3rdParty", init: vi.fn() },
  useTranslation: () => ({
    t: (key: string, opts?: Record<string, unknown>) =>
      key.replace(/{{(\w+)}}/g, (_: string, name: string) =>
        String(opts?.[name] ?? `{{${name}}}`),
      ),
  }),
}));

const USDC = "USDC:GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";

const swapData = {
  type: AppDataType.RESOLVED,
  applicationState: "MNEMONIC_PHRASE_CONFIRMED",
  networkDetails: { network: "PUBLIC" },
  icons: {},
  userBalances: {
    balances: [
      {
        token: { type: "native", code: "XLM" },
        total: new BigNumber("100"),
        available: new BigNumber("100"),
        blockaidData: {},
      },
    ],
  },
  tokenPrices: { native: { currentPrice: "0.3" } },
};

const swapQuotes = {
  routes: [
    {
      source: "lifi",
      fromAmount: "5",
      toAmount: "1.85",
      fees: [],
      paths: [
        {
          share: "1",
          hops: [{ venue: "Aquarius", from: "XLM", to: USDC, pool: "p1" }],
        },
      ],
    },
  ],
  unavailable: [],
};

const AQUA = "AQUA:GBNZILSTVQZ4R7IKQDGHYGY2QXL5QOFJYQMXPKWRRM5PAV7Y4M67AQUA";

const quoteKey = (amount: string, destAsset = USDC) =>
  getSwapQuoteKey({
    mode: "send",
    amount,
    sourceAsset: "native",
    destAsset,
    networkDetails: MAINNET_NETWORK_DETAILS,
    publicKey: "G123",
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
              destinationAmount: "1.85",
              allowedSlippage: "2",
              transactionFee: "",
              transactionTimeout: 180,
              memo: "",
              destination: "",
              path: [],
              destinationAsset: USDC,
              destinationTokenDetails: null,
              isToken: false,
              swapQuotes,
              swapQuoteKey: quoteKey("5"),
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

describe("SwapAmount details sheet", () => {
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
    vi.spyOn(UseSwapLiveQuote, "useSwapLiveQuote").mockReturnValue({
      cancelLiveQuote: vi.fn(),
    } as any);
    vi.spyOn(Internal, "getDiscoverData").mockResolvedValue([]);
    vi.spyOn(TokenList, "getCombinedAssetListData").mockResolvedValue([]);
  });

  afterEach(() => vi.restoreAllMocks());

  it("opens Details from See details, then Route, then back", async () => {
    renderSwapAmount({});
    expect(screen.getByTestId("swap-details-link")).toHaveTextContent(
      "0.00002 XLM network fee",
    );

    await act(async () => {
      fireEvent.click(screen.getByTestId("swap-see-details"));
    });
    expect(screen.getByTestId("SwapDetails__fee")).toHaveTextContent(
      /^0\.00002 XLM$/,
    );
    expect(screen.getByTestId("SwapDetails__rate")).toHaveTextContent(
      "1 XLM ≈ 0.37 USDC",
    );

    fireEvent.click(screen.getByTestId("SwapDetails__route"));
    expect(screen.getByTestId("SwapRoute")).toBeInTheDocument();
    expect(screen.getByTestId("SwapRoute__path-0")).toHaveTextContent("100%");

    fireEvent.click(screen.getByTestId("SwapRoute__back"));
    expect(screen.getByTestId("SwapDetails")).toBeInTheDocument();
  });

  it("hides the Route row when no backend quotes are stored", async () => {
    renderSwapAmount({ swapQuotes: null });
    await act(async () => {
      fireEvent.click(screen.getByTestId("swap-see-details"));
    });
    expect(screen.getByTestId("SwapDetails")).toBeInTheDocument();
    expect(screen.queryByTestId("SwapDetails__route")).toBeNull();
  });

  it("reads a comma-formatted sell amount", async () => {
    renderSwapAmount({
      amount: "1,500",
      destinationAmount: "555",
      swapQuoteKey: quoteKey("1500"),
    });
    await act(async () => {
      fireEvent.click(screen.getByTestId("swap-see-details"));
    });
    expect(screen.getByTestId("SwapDetails__rate")).toHaveTextContent(
      "1 XLM ≈ 0.37 USDC",
    );
  });

  it.each([
    ["the amount", { amount: "50" }],
    ["the bought token", { swapQuoteKey: quoteKey("5", AQUA) }],
    ["a cleared key", { swapQuoteKey: null }],
  ])(
    "shows no See details link while the quote is for other inputs (%s)",
    (_, transactionData) => {
      renderSwapAmount(transactionData);
      expect(screen.queryByTestId("swap-details-link")).toBeNull();
    },
  );

  describe("fee display", () => {
    const withRoute = (route: Record<string, unknown>) => ({
      swapQuotes: {
        ...swapQuotes,
        routes: [{ ...swapQuotes.routes[0], ...route }],
      },
    });

    it("adds a LI.FI route's resource fee to the inclusion fee", async () => {
      renderSwapAmount(withRoute({ resourceFee: "0.0858459" }));
      expect(screen.getByTestId("swap-amount-fee-display")).toHaveTextContent(
        "0.0858659 XLM",
      );
      // $0.0258 at $0.30 per XLM: a cent or more reads in dollars.
      expect(screen.getByTestId("swap-details-link")).toHaveTextContent(
        "$0.03 network fee",
      );
      await act(async () => {
        fireEvent.click(screen.getByTestId("swap-see-details"));
      });
      expect(screen.getByTestId("SwapDetails__fee")).toHaveTextContent(
        "0.0858659 XLM ($0.03)",
      );
      expect(screen.getByTestId("SwapDetails")).toHaveTextContent(
        "Fees description soroban",
      );
    });

    it("shows the inclusion fee alone on a classic route", async () => {
      renderSwapAmount(withRoute({ source: "classic" }));
      expect(screen.getByTestId("swap-amount-fee-display")).toHaveTextContent(
        "0.00002 XLM",
      );
      await act(async () => {
        fireEvent.click(screen.getByTestId("swap-see-details"));
      });
      // Under a cent the dollar part says nothing, as on mobile.
      expect(screen.getByTestId("SwapDetails__fee")).toHaveTextContent(
        /^0\.00002 XLM$/,
      );
      expect(screen.getByTestId("SwapDetails")).not.toHaveTextContent(
        "Fees description soroban",
      );
    });

    it("ignores the resource fee of a quote for other inputs", () => {
      renderSwapAmount({
        ...withRoute({ resourceFee: "0.0858459" }),
        amount: "50",
      });
      expect(screen.queryByTestId("swap-details-link")).toBeNull();
      expect(screen.getByTestId("swap-amount-fee-display")).toHaveTextContent(
        "0.00002 XLM",
      );
    });
  });

  describe("fees held back before review", () => {
    const xlm = (total: string) => ({
      token: { type: "native", code: "XLM" },
      total: new BigNumber(total),
      available: new BigNumber(total),
      minimumBalance: new BigNumber("1"),
      blockaidData: {},
    });
    const usdc = {
      token: {
        code: "USDC",
        issuer: { key: USDC.split(":")[1] },
      },
      total: new BigNumber("100"),
      available: new BigNumber("100"),
      blockaidData: {},
    };
    const withBalances = (balances: unknown[]) =>
      vi.spyOn(UseGetSwapAmountData, "useGetSwapAmountData").mockReturnValue({
        state: {
          state: RequestState.SUCCESS,
          data: { ...swapData, userBalances: { balances } },
          error: null,
        },
        fetchData: vi.fn().mockResolvedValue(undefined),
      } as any);
    const quotes = (route: Record<string, unknown>) => ({
      ...swapQuotes,
      routes: [{ ...swapQuotes.routes[0], ...route }],
    });
    const clickMax = () =>
      fireEvent.click(screen.getByTestId("SendAmountSetMax"));
    const savedAmount = () =>
      getTestStore()!.getState().transactionSubmission.transactionData.amount;

    // 100 XLM - 1 minimum balance - 0.5 new-trustline reserve - fees.
    it("Max on an XLM source leaves a LI.FI route's resource fee", () => {
      withBalances([xlm("100")]);
      renderSwapAmount({ swapQuotes: quotes({ resourceFee: "0.0858459" }) });
      clickMax();
      expect(savedAmount()).toBe("98.4141341");
    });

    describe("before the quote for the current amount lands", () => {
      const lastQuoted = (destAsset: string) => ({
        // The stored quote is for another amount, so it isn't current.
        amount: "50",
        swapQuotes: null,
        swapQuoteKey: null,
        swapLastQuotedFee: {
          key: quoteKey("5", destAsset),
          resourceFee: "0.0858459",
        },
      });

      it("Max holds back the pair's last quoted resource fee", () => {
        withBalances([xlm("100")]);
        renderSwapAmount(lastQuoted(USDC));
        clickMax();
        expect(savedAmount()).toBe("98.4141341");
      });

      it("Max ignores a resource fee quoted for another pair", () => {
        withBalances([xlm("100")]);
        renderSwapAmount(lastQuoted(AQUA));
        clickMax();
        expect(savedAmount()).toBe("98.49998");
      });
    });

    describe("when the pair's first quote lands after Max", () => {
      const noQuoteYet = {
        amount: "50",
        swapQuotes: null,
        swapQuoteKey: null,
      };
      const quoteLands = (forAmount: string, resourceFee: string) =>
        act(() => {
          getTestStore()!.dispatch(
            saveSwapBestPath({
              path: [],
              destinationAmount: "30",
              quotes: quotes({ resourceFee }) as any,
              key: quoteKey(forAmount),
            }),
          );
        });

      it("re-applies Max to leave the quote's resource fee", () => {
        const metric = emitMetric as Mock;
        metric.mockClear();
        withBalances([xlm("100")]);
        renderSwapAmount(noQuoteYet);
        clickMax();
        expect(savedAmount()).toBe("98.49998");
        quoteLands("98.49998", "0.0858459");
        expect(savedAmount()).toBe("98.4141341");
        // The re-apply isn't a tap.
        expect(
          metric.mock.calls.filter(
            ([name]) => name === METRIC_NAMES.paymentMaxAmountSelected,
          ),
        ).toHaveLength(1);
      });

      it("leaves an amount typed after Max", () => {
        withBalances([xlm("100")]);
        renderSwapAmount(noQuoteYet);
        clickMax();
        act(() => {
          getTestStore()!.dispatch(saveAmount("50"));
        });
        quoteLands("50", "0.0858459");
        expect(savedAmount()).toBe("50");
      });

      it("re-applies once per tap", () => {
        withBalances([xlm("100")]);
        renderSwapAmount(noQuoteYet);
        clickMax();
        quoteLands("98.49998", "0.0858459");
        quoteLands("98.4141341", "0.1");
        expect(savedAmount()).toBe("98.4141341");
      });

      it("leaves an amount the user typed", () => {
        withBalances([xlm("100")]);
        renderSwapAmount({ ...noQuoteYet, amount: "98.49998" });
        quoteLands("98.49998", "0.0858459");
        expect(savedAmount()).toBe("98.49998");
      });
    });

    it("Max on an XLM source holds back the inclusion fee alone on a classic route", () => {
      withBalances([xlm("100")]);
      renderSwapAmount({ swapQuotes: quotes({ source: "classic" }) });
      clickMax();
      expect(savedAmount()).toBe("98.49998");
    });

    const nonXlmSource = (route: Record<string, unknown>) => ({
      asset: USDC,
      destinationAsset: "native",
      swapQuotes: quotes(route),
      swapQuoteKey: getSwapQuoteKey({
        mode: "send",
        amount: "5",
        sourceAsset: USDC,
        destAsset: "native",
        networkDetails: MAINNET_NETWORK_DETAILS,
        publicKey: "G123",
      }),
    });

    // 0.0001 XLM spendable covers the 0.00001 inclusion fee, not the total.
    it("flags a non-XLM source short of XLM for the resource fee", () => {
      withBalances([xlm("1.0001"), usdc]);
      renderSwapAmount(nonXlmSource({ resourceFee: "0.0858459" }));
      expect(screen.getByTestId("swap-amount-btn-continue")).toHaveTextContent(
        "Not enough XLM for network fees",
      );
    });

    // 0.55 XLM spendable after the inclusion fee clears the 0.5 trustline
    // reserve; after the LI.FI resource fee too, it doesn't.
    it("opens the XLM-reserve sheet when the resource fee leaves too little for a new trustline", async () => {
      withBalances([xlm("1.55"), usdc]);
      renderSwapAmount({
        asset: USDC,
        destinationAsset: AQUA,
        swapQuotes: quotes({ resourceFee: "0.0858459" }),
        swapQuoteKey: getSwapQuoteKey({
          mode: "send",
          amount: "5",
          sourceAsset: USDC,
          destAsset: AQUA,
          networkDetails: MAINNET_NETWORK_DETAILS,
          publicKey: "G123",
        }),
      });
      expect(screen.getByTestId("swap-amount-btn-continue")).toHaveTextContent(
        "Review swap",
      );
      await act(async () => {
        fireEvent.click(screen.getByTestId("swap-amount-btn-continue"));
      });
      expect(await screen.findByTestId("XlmReserveSheet")).toBeInTheDocument();
    });

    it("lets a non-XLM source through on a classic route", () => {
      withBalances([xlm("1.0001"), usdc]);
      renderSwapAmount(nonXlmSource({ source: "classic" }));
      expect(screen.getByTestId("swap-amount-btn-continue")).toHaveTextContent(
        "Review swap",
      );
    });
  });

  it("shows no See details link without a quote", () => {
    renderSwapAmount({ destinationAmount: "0", swapQuotes: null });
    expect(screen.queryByTestId("swap-details-link")).toBeNull();
  });
});
