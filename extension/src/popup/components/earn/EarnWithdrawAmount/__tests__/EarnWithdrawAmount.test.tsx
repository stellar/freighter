import React, { useState } from "react";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import BigNumber from "bignumber.js";

import { TESTNET_NETWORK_DETAILS } from "@shared/constants/stellar";
import { RequestState } from "constants/request";
import { emitMetric } from "helpers/metrics";
import { AppDataType } from "helpers/hooks/useGetAppData";
import * as UseGetEarnAmountData from "popup/components/earn/EarnAmount/hooks/useGetEarnAmountData";
import {
  ConfirmedWithdraw,
  EarnWithdrawAmount,
  WithdrawLiquidityUpdate,
} from "popup/components/earn/EarnWithdrawAmount";
import { EarnWithdrawSeed } from "popup/ducks/earn";
import { readBlendReserveLiquidity } from "popup/helpers/blendLiquidity";
import { buildAndSimulateBlendWithdraw } from "popup/helpers/blendWithdraw";
import * as UseNetworkFees from "popup/helpers/useNetworkFees";
import { getTestStore, TEST_PUBLIC_KEY, Wrapper } from "popup/__testHelpers__";

jest.mock("popup/helpers/blendLiquidity", () => ({
  ...jest.requireActual("popup/helpers/blendLiquidity"),
  readBlendReserveLiquidity: jest.fn(),
}));
jest.mock("popup/helpers/blendWithdraw", () => ({
  ...jest.requireActual("popup/helpers/blendWithdraw"),
  buildAndSimulateBlendWithdraw: jest.fn(),
}));
jest.mock("@sentry/browser", () => ({
  captureException: jest.fn(),
}));
jest.mock("helpers/metrics", () => ({
  ...jest.requireActual("helpers/metrics"),
  emitMetric: jest.fn(),
  emitScreenViewed: jest.fn(),
}));
// The global mock returns keys as is, which would hide every figure.
jest.mock("react-i18next", () => ({
  ...jest.requireActual("react-i18next"),
  useTranslation: () => ({
    t: (key: string, values: Record<string, unknown> = {}) =>
      Object.entries(values).reduce(
        (text, [name, value]) => text.split(`{{${name}}}`).join(String(value)),
        key,
      ),
    i18n: { changeLanguage: () => Promise.resolve() },
  }),
}));

const USDC_ISSUER = "GCK3D3V2XNLLKRFGFFFDEJXA4O2J4X36HET2FE446AV3M4U7DPHO3PEM";

// 1,000 USDC of collateral and 500.1223 USDC supplied: 1,500.1223 in all.
const SEED: EarnWithdrawSeed = {
  publicKey: TEST_PUBLIC_KEY,
  network: TESTNET_NETWORK_DETAILS.network,
  poolId: "CPOOL",
  poolName: "Fixed v2",
  assetId: "CUSDC",
  code: "USDC",
  issuer: USDC_ISSUER,
  decimals: 7,
  collateralTokens: "10000000000",
  suppliedTokens: "5001223000",
  totalTokens: "15001223000",
  priceUsd: 1,
};

const PREPARED = "AAAA-prepared-withdrawal";
// Far more than the position: nothing holds a withdrawal back.
const PLENTY = BigInt("1000000000000");
// 280 USDC.
const LIMITED = BigInt("2800000000");
const NONE = BigInt("0");

const OVER_LIMIT_280 =
  "Only 280.00 USDC is available to withdraw right now. Please try a smaller amount.";
const FEE_SHEET_BODY =
  "You don't have enough available XLM to cover the transaction fee. Add XLM to continue with your withdrawal.";
const LIQUIDITY_BANNER =
  "Transaction failed due to liquidity change, please try again with a smaller amount.";

const readMock = readBlendReserveLiquidity as jest.Mock;
const buildMock = buildAndSimulateBlendWithdraw as jest.Mock;

/** Balances and prices as the deposit's loader returns them. */
const mockAmountData = ({ xlm = "100" }: { xlm?: string } = {}) => {
  const data = {
    type: AppDataType.RESOLVED,
    publicKey: TEST_PUBLIC_KEY,
    networkDetails: TESTNET_NETWORK_DETAILS,
    balances: {
      balances: [
        {
          token: { type: "native", code: "XLM" },
          total: new BigNumber(xlm),
          available: new BigNumber(xlm),
          // A 1 XLM reserve, so what's spendable is what sits above it.
          minimumBalance: new BigNumber("1"),
          blockaidData: {},
        },
      ],
      icons: {},
    },
    tokenPrices: {},
  };
  jest.spyOn(UseGetEarnAmountData, "useGetEarnAmountData").mockReturnValue({
    state: { state: RequestState.SUCCESS, data, error: null },
    fetchData: jest.fn().mockResolvedValue(data),
  } as any);
};

interface RenderParams {
  seed?: EarnWithdrawSeed;
  failureMessage?: string | null;
  onClearFailure?: () => void;
  onConfirm?: (confirmed: ConfirmedWithdraw) => void;
}

const renderAmount = ({
  seed = SEED,
  failureMessage = null,
  onClearFailure = jest.fn(),
  onConfirm = jest.fn(),
}: RenderParams = {}) =>
  render(
    <Wrapper
      routes={["/"]}
      state={{
        auth: {
          allAccounts: [{ publicKey: TEST_PUBLIC_KEY }],
          publicKey: TEST_PUBLIC_KEY,
        },
        settings: { networkDetails: TESTNET_NETWORK_DETAILS },
      }}
    >
      <EarnWithdrawAmount
        seed={seed}
        failureMessage={failureMessage}
        liquidityUpdate={null}
        onClearFailure={onClearFailure}
        onClose={jest.fn()}
        onConfirm={onConfirm}
      />
    </Wrapper>,
  );

const cta = () => screen.getByTestId("earn-withdraw-amount-btn-continue");
// The screen's own card: Review, mounted behind it, repeats some of its text.
const amountCard = () => document.querySelector(".AmountCard") as HTMLElement;
const amountInput = () => screen.getByTestId("send-amount-amount-input");
const chip = (label: string) => screen.getByRole("button", { name: label });
const typeAmount = (value: string) =>
  fireEvent.change(amountInput(), { target: { value } });
const isOpen = (testId: string) =>
  Boolean(
    screen
      .getByTestId(testId)
      .closest(".SlideupModal")
      ?.classList.contains("open"),
  );
/** The Review's sheet, whichever pane it shows. */
const reviewSheet = () =>
  screen.getByRole("dialog", { name: "Review withdraw" });
const isReviewOpen = () => reviewSheet().classList.contains("open");
const rejections = () =>
  (emitMetric as jest.Mock).mock.calls.filter(
    ([name]) => name === "signing.transaction_rejected",
  );

/** Waits for the screen's own read to land and show what it found. */
const waitForAvailable = (text: string) =>
  waitFor(() =>
    expect(screen.getByText(`${text} USDC available`)).toBeInTheDocument(),
  );

const tapReview = async () => {
  await act(async () => {
    fireEvent.click(cta());
  });
};

/** Types `amount` once the read has landed, then taps Review. */
const reviewAmount = async (amount: string, available: string) => {
  await waitForAvailable(available);
  typeAmount(amount);
  await tapReview();
};

const saveFee = async (fee: string) => {
  const feeInput = await screen.findByTestId("edit-tx-settings-fee-input");
  fireEvent.change(feeInput, { target: { value: fee } });
  await act(async () => {
    fireEvent.click(screen.getByText("Save"));
  });
};

describe("EarnWithdrawAmount", () => {
  beforeEach(() => {
    mockAmountData();
    jest.spyOn(UseNetworkFees, "useNetworkFees").mockReturnValue({
      networkCongestion: "LOW",
      recommendedFee: "0.00001",
    } as any);
    readMock.mockResolvedValue(PLENTY);
    buildMock.mockResolvedValue({
      preparedTransaction: PREPARED,
      simulationResponse: { minResourceFee: "100" },
    });
  });
  afterEach(() => {
    jest.clearAllMocks();
    jest.restoreAllMocks();
  });

  it("shows -- until the read lands, with the CTA loading and the chips disabled", async () => {
    let answerRead: (value: bigint | null) => void = () => {};
    readMock.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          answerRead = resolve;
        }),
    );
    renderAmount();

    expect(screen.getByText("-- USDC available")).toBeInTheDocument();
    expect(cta()).toBeDisabled();
    expect(cta().querySelector(".Loader")).not.toBeNull();
    ["25%", "50%", "75%", "Max"].forEach((label) =>
      expect(chip(label)).toBeDisabled(),
    );

    await act(async () => {
      answerRead(PLENTY);
    });

    expect(screen.getByText("1,500.1223 USDC available")).toBeInTheDocument();
    expect(cta().querySelector(".Loader")).toBeNull();
    ["25%", "50%", "75%", "Max"].forEach((label) =>
      expect(chip(label)).toBeEnabled(),
    );
  });

  it("takes the position as the limit when the first read fails", async () => {
    readMock.mockResolvedValue(null);
    renderAmount();

    await waitForAvailable("1,500.1223");
    // Nothing explains a figure that's the whole position.
    expect(
      screen.queryByTestId("amount-card-available-balance-btn"),
    ).not.toBeInTheDocument();
    expect(chip("Max")).toBeEnabled();

    typeAmount("1500");
    expect(cta()).toBeEnabled();
    expect(cta()).toHaveTextContent("Review withdraw");
  });

  it("explains a limited withdrawal from its label, under a notice that isn't a button", async () => {
    readMock.mockResolvedValue(LIMITED);
    renderAmount();

    await waitForAvailable("280.00");
    const notice = screen.getByTestId("earn-withdraw-amount-notice");
    expect(notice).toHaveTextContent("Withdrawals temporarily limited");
    expect(notice.closest("button")).toBeNull();

    fireEvent.click(screen.getByTestId("amount-card-available-balance-btn"));

    const sheet = screen.getByTestId("withdraw-info-sheet-limited");
    expect(isOpen("withdraw-info-sheet-limited")).toBe(true);
    expect(sheet).toHaveTextContent("Why is my withdrawal limited?");
    expect(
      within(sheet).getByTestId("withdraw-info-sheet-total"),
    ).toHaveTextContent("1,500.1223 USDC");
    expect(
      within(sheet).getByTestId("withdraw-info-sheet-available"),
    ).toHaveTextContent("280.00 USDC");
  });

  it("says withdrawals are unavailable when the pool can pay out none", async () => {
    readMock.mockResolvedValue(NONE);
    renderAmount();

    await waitForAvailable("0.00");
    expect(screen.getByTestId("earn-withdraw-amount-notice")).toHaveTextContent(
      "Withdrawals temporarily unavailable",
    );

    fireEvent.click(screen.getByTestId("amount-card-available-balance-btn"));

    expect(isOpen("withdraw-info-sheet-unavailable")).toBe(true);
    expect(
      screen.getByTestId("withdraw-info-sheet-unavailable"),
    ).toHaveTextContent("Why can't I withdraw?");
  });

  it("fills 25%, 50%, 75% and Max of what can be withdrawn, rounded down", async () => {
    // 280.0000003 USDC.
    readMock.mockResolvedValue(BigInt("2800000003"));
    renderAmount();
    await waitForAvailable("280.0000003");

    const expected: [string, string][] = [
      ["25%", "70"],
      ["50%", "140.0000001"],
      ["75%", "210.0000002"],
      ["Max", "280.0000003"],
    ];
    expected.forEach(([label, amount]) => {
      fireEvent.click(chip(label));
      expect(
        getTestStore()!.getState().transactionSubmission.transactionData.amount,
      ).toBe(amount);
    });
  });

  it("holds an amount above what's available, and one above the position, with their own messages", async () => {
    readMock.mockResolvedValue(LIMITED);
    renderAmount();
    await waitForAvailable("280.00");

    typeAmount("300");
    expect(within(amountCard()).getByText(OVER_LIMIT_280)).toBeInTheDocument();
    expect(cta()).toBeDisabled();

    typeAmount("1600");
    expect(
      within(amountCard()).getByText(
        "Insufficient balance. Maximum spendable: 1,500.1223 USDC",
      ),
    ).toBeInTheDocument();
    expect(
      within(amountCard()).queryByText(OVER_LIMIT_280),
    ).not.toBeInTheDocument();
    expect(cta()).toBeDisabled();

    typeAmount("0");
    expect(cta()).toHaveTextContent("Enter an amount");
    expect(cta()).toBeDisabled();
  });

  it("drops the fiat row and its toggle for a token with no price", async () => {
    renderAmount({ seed: { ...SEED, priceUsd: null } });
    await waitForAvailable("1,500.1223");

    expect(screen.queryByTestId("amount-fiat-toggle")).not.toBeInTheDocument();
    expect(
      document.querySelector(".AmountCard__balance-row"),
    ).not.toBeInTheDocument();
  });

  it("keeps the fiat row and its toggle for a priced token", async () => {
    renderAmount();
    await waitForAvailable("1,500.1223");

    typeAmount("300");
    expect(screen.getByTestId("amount-fiat-toggle")).toBeInTheDocument();
    expect(within(amountCard()).getByText("$300.00")).toBeInTheDocument();
  });

  it("names the pool it withdraws from on a card that opens nothing", async () => {
    renderAmount();
    await waitForAvailable("1,500.1223");

    const card = screen.getByTestId("earn-pool-card");
    expect(card.tagName).not.toBe("BUTTON");
    expect(card).toHaveTextContent("From");
    expect(card).toHaveTextContent("Fixed v2 Pool");
  });

  it("shows a failed Confirm's banner and clears it on the first edit", async () => {
    const mockClearFailure = jest.fn();
    const Harness = () => {
      const [message, setMessage] = useState<string | null>(
        "Transaction failed. Try again.",
      );
      return (
        <EarnWithdrawAmount
          seed={SEED}
          failureMessage={message}
          liquidityUpdate={null}
          onClearFailure={() => {
            mockClearFailure();
            setMessage(null);
          }}
          onClose={jest.fn()}
          onConfirm={jest.fn()}
        />
      );
    };
    render(
      <Wrapper
        routes={["/"]}
        state={{
          auth: {
            allAccounts: [{ publicKey: TEST_PUBLIC_KEY }],
            publicKey: TEST_PUBLIC_KEY,
          },
          settings: { networkDetails: TESTNET_NETWORK_DETAILS },
        }}
      >
        <Harness />
      </Wrapper>,
    );
    await waitForAvailable("1,500.1223");

    expect(
      screen.getByTestId("earn-withdraw-amount-fail-banner"),
    ).toHaveTextContent("Transaction failed. Try again.");

    typeAmount("30");
    typeAmount("300");

    expect(mockClearFailure).toHaveBeenCalledTimes(1);
    expect(
      screen.queryByTestId("earn-withdraw-amount-fail-banner"),
    ).not.toBeInTheDocument();
  });

  it("clears a failure when Review is tapped", async () => {
    const onClearFailure = jest.fn();
    renderAmount({ onClearFailure });

    await reviewAmount("300", "1,500.1223");

    expect(onClearFailure).toHaveBeenCalled();
  });

  it("keeps the CTA loading while a tap builds", async () => {
    let answerBuild: (value: unknown) => void = () => {};
    buildMock.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          answerBuild = resolve;
        }),
    );
    renderAmount();

    await reviewAmount("300", "1,500.1223");

    expect(cta()).toBeDisabled();
    expect(cta().querySelector(".Loader")).not.toBeNull();

    await act(async () => {
      answerBuild({
        preparedTransaction: PREPARED,
        simulationResponse: { minResourceFee: "100" },
      });
    });

    await waitFor(() => expect(isReviewOpen()).toBe(true));
    expect(cta().querySelector(".Loader")).toBeNull();
  });

  it("puts the pool's refusal in the banner, and opens no Review", async () => {
    buildMock.mockRejectedValue(new Error("HostError: Error(Contract, #13)"));
    renderAmount();

    await reviewAmount("300", "1,500.1223");

    expect(
      screen.getByTestId("earn-withdraw-amount-fail-banner"),
    ).toHaveTextContent("Add USDC to your wallet to withdraw it.");
    expect(isOpen("earn-review")).toBe(false);
  });

  it("asks for XLM, in a withdrawal's words, when none is left for the fee", async () => {
    // Exactly the reserve: nothing spendable.
    mockAmountData({ xlm: "1" });
    renderAmount();

    await reviewAmount("300", "1,500.1223");

    expect(isOpen("earn-network-fee-sheet")).toBe(true);
    expect(screen.getByTestId("earn-network-fee-sheet")).toHaveTextContent(
      FEE_SHEET_BODY,
    );
    // Only the screen's own read: the tap read and built nothing.
    expect(readMock).toHaveBeenCalledTimes(1);
    expect(buildMock).not.toHaveBeenCalled();
  });

  it("opens Review in its warning state when liquidity dropped, and Back to edit shows the new figure", async () => {
    readMock.mockResolvedValueOnce(PLENTY).mockResolvedValueOnce(LIMITED);
    renderAmount();

    await reviewAmount("300", "1,500.1223");

    expect(isOpen("earn-review")).toBe(true);
    expect(
      screen.getByTestId("earn-review-liquidity-alert-body"),
    ).toHaveTextContent(OVER_LIMIT_280);
    expect(screen.getByTestId("earn-review-confirm")).toBeDisabled();
    expect(buildMock).not.toHaveBeenCalled();

    const backToEdit = screen.getByTestId("earn-review-cancel");
    expect(backToEdit).toHaveTextContent("Back to edit");
    await act(async () => {
      fireEvent.click(backToEdit);
    });

    await waitFor(() => expect(isOpen("earn-review")).toBe(false));
    expect(screen.getByText("280.00 USDC available")).toBeInTheDocument();
    // The amount stays, and now says it's above what's available.
    expect(within(amountCard()).getByText(OVER_LIMIT_280)).toBeInTheDocument();
    // Nothing was built, so leaving it rejects nothing.
    expect(rejections()).toEqual([]);
  });

  it("opens each Review tap's sheet on its summary, not on a pane an earlier one left open", async () => {
    readMock
      .mockResolvedValueOnce(PLENTY)
      .mockResolvedValueOnce(LIMITED)
      // 200 USDC.
      .mockResolvedValueOnce(BigInt("2000000000"));
    renderAmount();
    await reviewAmount("300", "1,500.1223");

    // The alert opens its explanation in place of the summary.
    fireEvent.click(screen.getByTestId("earn-review-liquidity-alert"));
    expect(
      within(reviewSheet()).getByTestId("withdraw-info-sheet-limited"),
    ).toBeInTheDocument();
    await act(async () => {
      fireEvent.keyDown(document, { key: "Escape" });
    });
    await waitFor(() => expect(isReviewOpen()).toBe(false));
    expect(screen.getByText("280.00 USDC available")).toBeInTheDocument();

    typeAmount("250");
    await tapReview();

    await waitFor(() => expect(isReviewOpen()).toBe(true));
    expect(
      within(reviewSheet()).getByTestId("earn-review-liquidity-alert-body"),
    ).toHaveTextContent(
      "Only 200.00 USDC is available to withdraw right now. Please try a smaller amount.",
    );
    expect(
      within(reviewSheet()).queryByTestId("withdraw-info-sheet-limited"),
    ).not.toBeInTheDocument();
  });

  it("confirms the transaction the tap built, with the amount Review showed", async () => {
    const onConfirm = jest.fn();
    renderAmount({ onConfirm });

    await reviewAmount("1234.5", "1,500.1223");

    expect(isOpen("earn-review")).toBe(true);
    expect(screen.getByTestId("earn-review-amount")).toHaveTextContent(
      "1,234.50 USDC",
    );
    expect(screen.getByTestId("earn-review-position")).toHaveTextContent(
      "1,500.1223 → 265.6223 USDC",
    );

    await act(async () => {
      fireEvent.click(screen.getByTestId("earn-review-confirm"));
    });

    // Cleaned of the separator the field keeps, with the fee it was built
    // with: the network's, since none was saved.
    expect(onConfirm).toHaveBeenCalledWith({
      xdr: PREPARED,
      amount: "1234.5",
      fee: "0.00001",
    });
    await waitFor(() => expect(isOpen("earn-review")).toBe(false));
    expect(rejections()).toEqual([]);
  });

  it("hands on the fee its withdrawal was built with, even after the network's fee moved", async () => {
    const onConfirm = jest.fn();
    renderAmount({ onConfirm });
    await reviewAmount("300", "1,500.1223");

    // The network's fee lands after the tap, and the screen renders with it.
    jest.spyOn(UseNetworkFees, "useNetworkFees").mockReturnValue({
      networkCongestion: "LOW",
      recommendedFee: "0.00002",
    } as any);
    fireEvent.click(screen.getByTestId("amount-fiat-toggle"));

    await act(async () => {
      fireEvent.click(screen.getByTestId("earn-review-confirm"));
    });

    expect(onConfirm).toHaveBeenCalledWith({
      xdr: PREPARED,
      amount: "300",
      fee: "0.00001",
    });
  });

  it("reports a rejection when a Review holding a transaction is cancelled", async () => {
    renderAmount();
    await reviewAmount("300", "1,500.1223");

    await act(async () => {
      fireEvent.click(screen.getByTestId("earn-review-cancel"));
    });

    await waitFor(() => expect(isOpen("earn-review")).toBe(false));
    expect(rejections()).toEqual([
      [
        "signing.transaction_rejected",
        expect.objectContaining({ source: "internal" }),
      ],
    ]);
  });

  it("rebuilds with a fee saved from Review's settings", async () => {
    renderAmount();
    await reviewAmount("300", "1,500.1223");

    await act(async () => {
      fireEvent.click(screen.getByTestId("earn-review-settings-btn"));
    });
    await waitFor(() => expect(isOpen("earn-review")).toBe(false));
    await saveFee("0.01");

    await waitFor(() => expect(isOpen("earn-review")).toBe(true));
    expect(buildMock).toHaveBeenCalledTimes(2);
    expect(buildMock).toHaveBeenLastCalledWith(
      expect.objectContaining({ transactionFee: "0.01" }),
    );
    expect(screen.getByTestId("earn-review-confirm")).toBeEnabled();
    expect(rejections()).toEqual([]);
  });

  it("keeps Confirm off when a settings save's rebuild fails", async () => {
    renderAmount();
    await reviewAmount("300", "1,500.1223");
    expect(screen.getByTestId("earn-review-confirm")).toBeEnabled();
    buildMock.mockRejectedValue(new Error("network down"));

    await act(async () => {
      fireEvent.click(screen.getByTestId("earn-review-settings-btn"));
    });
    await saveFee("0.01");

    await waitFor(() => expect(isOpen("earn-review")).toBe(true));
    expect(buildMock).toHaveBeenCalledTimes(2);
    // The first build is still in the store, but it isn't the one Review
    // would now sign.
    expect(screen.getByTestId("earn-review-confirm")).toBeDisabled();
  });

  it("takes no more decimals than the token has", async () => {
    // Six decimals, where the card's default is seven.
    renderAmount({
      seed: {
        ...SEED,
        decimals: 6,
        collateralTokens: "1000000000",
        suppliedTokens: "500122300",
        totalTokens: "1500122300",
      },
    });
    await waitForAvailable("1,500.1223");

    typeAmount("1.123456789");

    expect(
      getTestStore()!.getState().transactionSubmission.transactionData.amount,
    ).toBe("1.123456");
  });

  it("saves settings from a warning without rebuilding", async () => {
    readMock.mockResolvedValueOnce(PLENTY).mockResolvedValueOnce(LIMITED);
    renderAmount();
    await reviewAmount("300", "1,500.1223");

    await act(async () => {
      fireEvent.click(screen.getByTestId("earn-review-settings-btn"));
    });
    await waitFor(() => expect(isOpen("earn-review")).toBe(false));
    await saveFee("0.01");

    await waitFor(() => expect(isOpen("earn-review")).toBe(true));
    expect(
      getTestStore()!.getState().transactionSubmission.transactionData
        .transactionFee,
    ).toBe("0.01");
    // Still the warning: nothing read, built or signable.
    expect(readMock).toHaveBeenCalledTimes(2);
    expect(buildMock).not.toHaveBeenCalled();
    expect(
      screen.getByTestId("earn-review-liquidity-alert"),
    ).toBeInTheDocument();
    expect(screen.getByTestId("earn-review-confirm")).toBeDisabled();
  });

  it("shows only a failed Confirm's banner, with the fresh figure and the limited notice, until the first edit", async () => {
    const onClearFailure = jest.fn();
    const Harness = () => {
      const [message, setMessage] = useState<string | null>(null);
      const [update, setUpdate] = useState<WithdrawLiquidityUpdate | null>(
        null,
      );
      return (
        <>
          <button
            type="button"
            data-testid="fail-on-liquidity"
            // What the flow does when Confirm fails on liquidity.
            onClick={() => {
              setMessage(LIQUIDITY_BANNER);
              setUpdate({ available: LIMITED, key: 1 });
            }}
          />
          <EarnWithdrawAmount
            seed={SEED}
            failureMessage={message}
            liquidityUpdate={update}
            onClearFailure={() => {
              onClearFailure();
              setMessage(null);
            }}
            onClose={jest.fn()}
            onConfirm={jest.fn()}
          />
        </>
      );
    };
    render(
      <Wrapper
        routes={["/"]}
        state={{
          auth: {
            allAccounts: [{ publicKey: TEST_PUBLIC_KEY }],
            publicKey: TEST_PUBLIC_KEY,
          },
          settings: { networkDetails: TESTNET_NETWORK_DETAILS },
        }}
      >
        <Harness />
      </Wrapper>,
    );
    await waitForAvailable("1,500.1223");
    typeAmount("400");

    fireEvent.click(screen.getByTestId("fail-on-liquidity"));

    // One message: the banner. The card shows the fresh figure and its
    // limited notice, as for any amount that fits, and nothing about the
    // amount being above it; the CTA stays off.
    expect(
      screen.getByTestId("earn-withdraw-amount-fail-banner"),
    ).toHaveTextContent(LIQUIDITY_BANNER);
    expect(screen.getByText("280.00 USDC available")).toBeInTheDocument();
    expect(screen.getByTestId("earn-withdraw-amount-notice")).toHaveTextContent(
      "Withdrawals temporarily limited",
    );
    expect(
      within(amountCard()).queryByText(OVER_LIMIT_280),
    ).not.toBeInTheDocument();
    expect(amountCard().querySelector(".AmountCard__invalid-state")).toBeNull();
    expect(cta()).toBeDisabled();
    expect(readMock).toHaveBeenCalledTimes(1);

    typeAmount("401");

    expect(onClearFailure).toHaveBeenCalledTimes(1);
    expect(
      screen.queryByTestId("earn-withdraw-amount-fail-banner"),
    ).not.toBeInTheDocument();
    expect(within(amountCard()).getByText(OVER_LIMIT_280)).toBeInTheDocument();
    // The sentence takes the notice's place, as it always does.
    expect(
      screen.queryByTestId("earn-withdraw-amount-notice"),
    ).not.toBeInTheDocument();
    expect(cta()).toBeDisabled();
  });

  it("shows a fresh read a failed Confirm brought back, without reading again", async () => {
    const Harness = () => {
      const [update, setUpdate] = useState<WithdrawLiquidityUpdate | null>(
        null,
      );
      return (
        <>
          <button
            type="button"
            data-testid="push-update"
            onClick={() => setUpdate({ available: LIMITED, key: 1 })}
          />
          <EarnWithdrawAmount
            seed={SEED}
            failureMessage={null}
            liquidityUpdate={update}
            onClearFailure={jest.fn()}
            onClose={jest.fn()}
            onConfirm={jest.fn()}
          />
        </>
      );
    };
    render(
      <Wrapper
        routes={["/"]}
        state={{
          auth: {
            allAccounts: [{ publicKey: TEST_PUBLIC_KEY }],
            publicKey: TEST_PUBLIC_KEY,
          },
          settings: { networkDetails: TESTNET_NETWORK_DETAILS },
        }}
      >
        <Harness />
      </Wrapper>,
    );
    await waitForAvailable("1,500.1223");

    fireEvent.click(screen.getByTestId("push-update"));

    expect(screen.getByText("280.00 USDC available")).toBeInTheDocument();
    expect(readMock).toHaveBeenCalledTimes(1);
  });
});
