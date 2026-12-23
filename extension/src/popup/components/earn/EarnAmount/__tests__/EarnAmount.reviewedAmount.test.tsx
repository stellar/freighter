import type { Mock } from "vitest";
import React from "react";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import BigNumber from "bignumber.js";

import { TESTNET_NETWORK_DETAILS, NETWORKS } from "@shared/constants/stellar";
import { BLEND_FIXED_POOL_IDS } from "@shared/constants/blend";
import { getBlendSuppliedTokens } from "@shared/api/helpers/blend";
import { getAccountSequence } from "@shared/api/helpers/getAccountSequence";
import { simulateTransaction } from "@shared/api/internal";
import { showToast } from "popup/basics/shadcn/Toast";
import { emitMetric, emitScreenViewed } from "helpers/metrics";
import { RequestState } from "constants/request";
import { AppDataType } from "helpers/hooks/useGetAppData";
import { EarnAmount } from "popup/components/earn/EarnAmount";
import * as UseGetEarnAmountData from "popup/components/earn/EarnAmount/hooks/useGetEarnAmountData";
import * as BlendDeposit from "popup/helpers/blendDeposit";
import * as UseNetworkFees from "popup/helpers/useNetworkFees";
import { initialState as earnInitialState } from "popup/ducks/earn";
import {
  initialState as transactionSubmissionInitialState,
  saveAmount,
} from "popup/ducks/transactionSubmission";
import {
  assembleSimulatedTx,
  getTestStore,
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

// The test Wrapper mounts no Toaster; the tests render what the toast would.
vi.mock("popup/basics/shadcn/Toast", async () => ({
  ...(await vi.importActual<typeof import("popup/basics/shadcn/Toast")>(
    "popup/basics/shadcn/Toast",
  )),
  showToast: vi.fn(),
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

const earnAmountData = {
  type: AppDataType.RESOLVED,
  publicKey: TEST_PUBLIC_KEY,
  networkDetails: TESTNET_NETWORK_DETAILS,
  balances: {
    balances: [
      {
        token: { type: "native", code: "XLM" },
        total: new BigNumber("100"),
        available: new BigNumber("100"),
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

const renderAmount = () =>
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

const isReviewOpen = () =>
  Boolean(
    screen
      .getByTestId("earn-review")
      .closest(".SlideupModal")
      ?.classList.contains("open"),
  );

/** Opens Review on a 100 USDC deposit. */
const openReview = async () => {
  renderAmount();
  fireEvent.change(screen.getByTestId("send-amount-amount-input"), {
    target: { value: "100" },
  });
  await act(async () => {
    fireEvent.click(screen.getByTestId("earn-amount-btn-continue"));
  });
  await waitFor(() => expect(isReviewOpen()).toBe(true));
};

const rejections = () =>
  (emitMetric as Mock).mock.calls.filter(
    ([name]) => name === "signing.transaction_rejected",
  );

/** Opens Review on a 100 USDC deposit, then its settings sheet. */
const openSettingsFromReview = async () => {
  renderAmount();
  fireEvent.change(screen.getByTestId("send-amount-amount-input"), {
    target: { value: "100" },
  });
  await act(async () => {
    fireEvent.click(screen.getByTestId("earn-amount-btn-continue"));
  });
  await waitFor(() => expect(isReviewOpen()).toBe(true));
  expect(screen.getByTestId("earn-review-confirm")).not.toBeDisabled();

  await act(async () => {
    fireEvent.click(screen.getByTestId("earn-review-settings-btn"));
  });
  await waitFor(() => expect(isReviewOpen()).toBe(false));
};

const saveFee = async (fee: string) => {
  const feeInput = await screen.findByTestId("edit-tx-settings-fee-input");
  fireEvent.change(feeInput, { target: { value: fee } });
  await act(async () => {
    fireEvent.click(screen.getByText("Save"));
  });
};

/** The title of the toast shown last. */
const lastToastText = () => {
  const calls = (showToast as Mock).mock.calls;
  const { container } = render(calls[calls.length - 1][0]("toast"));
  return container.textContent;
};

/** A simulation the test resolves itself, to act while the build is in flight. */
const deferSimulation = () => {
  let resolve: () => void = () => {};
  (simulateTransaction as Mock).mockImplementationOnce(
    ({
      xdr,
      networkDetails,
    }: {
      xdr: string;
      networkDetails: { networkPassphrase: string };
    }) =>
      new Promise((done) => {
        resolve = () =>
          done({
            ok: true,
            response: {
              preparedTransaction: assembleSimulatedTx({
                xdr,
                networkPassphrase: networkDetails.networkPassphrase,
                resourceFee: "10000",
              }),
              simulationResponse: { minResourceFee: "10000" },
            },
          });
      }),
  );
  return () => resolve();
};

describe("EarnAmount reviewed amount", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(UseNetworkFees, "useNetworkFees").mockReturnValue({
      networkCongestion: "LOW",
      recommendedFee: "0.00001",
    } as any);
    vi.spyOn(UseGetEarnAmountData, "useGetEarnAmountData").mockReturnValue({
      state: {
        state: RequestState.SUCCESS,
        data: earnAmountData,
        error: null,
      },
      fetchData: vi.fn().mockResolvedValue(earnAmountData),
      loadCachedThenFresh: vi.fn().mockResolvedValue(undefined),
    } as any);
    vi.spyOn(BlendDeposit, "buildAndSimulateBlendDeposit");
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
            resourceFee: "10000",
          }),
          simulationResponse: { minResourceFee: "10000" },
        },
      }),
    );
    (getBlendSuppliedTokens as Mock).mockResolvedValue("0");
  });
  afterEach(() => vi.restoreAllMocks());

  it("keeps Review closed when the amount changes while the deposit is built", async () => {
    // The amount and the percentage buttons stay live during the build. A
    // Review opened on the old build would show the new amount and sign the
    // old one.
    renderAmount();
    const input = screen.getByTestId("send-amount-amount-input");
    fireEvent.change(input, { target: { value: "100" } });

    const finishBuild = deferSimulation();
    await act(async () => {
      fireEvent.click(screen.getByTestId("earn-amount-btn-continue"));
    });
    fireEvent.change(input, { target: { value: "300" } });
    await act(async () => {
      finishBuild();
    });

    await waitFor(() =>
      expect(screen.getByTestId("earn-amount-btn-continue")).not.toBeDisabled(),
    );
    expect(isReviewOpen()).toBe(false);
    expect(getTestStore()!.getState().earn.reviewedAmount).toBeNull();

    // The CTA builds the amount the field says now, and Review shows it.
    await act(async () => {
      fireEvent.click(screen.getByTestId("earn-amount-btn-continue"));
    });
    await waitFor(() => expect(isReviewOpen()).toBe(true));
    expect(BlendDeposit.buildAndSimulateBlendDeposit).toHaveBeenLastCalledWith(
      expect.objectContaining({ amount: "300" }),
    );
    expect(screen.getByTestId("earn-review-amount")).toHaveTextContent(
      "300.00 USDC",
    );
    expect(getTestStore()!.getState().earn.reviewedAmount).toBe("300");
  });

  it("shows the amount the deposit was built with, not the field", async () => {
    renderAmount();
    fireEvent.change(screen.getByTestId("send-amount-amount-input"), {
      target: { value: "100" },
    });
    await act(async () => {
      fireEvent.click(screen.getByTestId("earn-amount-btn-continue"));
    });
    await waitFor(() => expect(isReviewOpen()).toBe(true));

    act(() => {
      getTestStore()!.dispatch(saveAmount("250"));
    });

    expect(screen.getByTestId("earn-review-amount")).toHaveTextContent(
      "100.00 USDC",
    );
  });

  it("rebuilds the deposit with a fee saved from the review's settings", async () => {
    renderAmount();
    fireEvent.change(screen.getByTestId("send-amount-amount-input"), {
      target: { value: "100" },
    });
    await act(async () => {
      fireEvent.click(screen.getByTestId("earn-amount-btn-continue"));
    });
    await waitFor(() => expect(isReviewOpen()).toBe(true));
    expect(BlendDeposit.buildAndSimulateBlendDeposit).toHaveBeenCalledWith(
      expect.objectContaining({ transactionFee: "0.00001" }),
    );

    // The gear leaves the review for the shared settings sheet.
    await act(async () => {
      fireEvent.click(screen.getByTestId("earn-review-settings-btn"));
    });
    await waitFor(() => expect(isReviewOpen()).toBe(false));

    const feeInput = await screen.findByTestId("edit-tx-settings-fee-input");
    fireEvent.change(feeInput, { target: { value: "0.01" } });
    await act(async () => {
      fireEvent.click(screen.getByText("Save"));
    });

    // Rebuilt with the saved fee and the reviewed amount before Review comes
    // back, so Confirm signs the new transaction.
    await waitFor(() => expect(isReviewOpen()).toBe(true));
    expect(BlendDeposit.buildAndSimulateBlendDeposit).toHaveBeenCalledTimes(2);
    expect(BlendDeposit.buildAndSimulateBlendDeposit).toHaveBeenLastCalledWith(
      expect.objectContaining({ amount: "100", transactionFee: "0.01" }),
    );
    expect(
      getTestStore()!.getState().transactionSubmission.transactionData
        .transactionFee,
    ).toBe("0.01");
    expect(screen.getByTestId("earn-review-confirm")).not.toBeDisabled();
    expect(showToast).not.toHaveBeenCalled();
  });

  it("brings Review back with Confirm off when the settings rebuild fails", async () => {
    await openSettingsFromReview();

    // The pool rejects the rebuilt deposit.
    (simulateTransaction as Mock).mockResolvedValueOnce({
      ok: false,
      response: "Pool is frozen",
    });
    await saveFee("0.01");

    // Review is back, but the deposit it shows was built with the old fee, so
    // there is nothing to sign. A toast says why, in plain words.
    const reason =
      "The pool can’t take this deposit right now. Try again later.";
    await waitFor(() => expect(isReviewOpen()).toBe(true));
    expect(screen.getByTestId("earn-review-confirm")).toBeDisabled();
    // The reason is the toast's; the amount screen behind Review stays clear.
    expect(
      within(screen.getByTestId("earn-amount")).queryByText(reason),
    ).not.toBeInTheDocument();
    expect(showToast).toHaveBeenCalledTimes(1);
    expect(lastToastText()).toContain(reason);

    // A save that rebuilds cleanly turns Confirm back on.
    await act(async () => {
      fireEvent.click(screen.getByTestId("earn-review-settings-btn"));
    });
    await waitFor(() => expect(isReviewOpen()).toBe(false));
    await saveFee("0.001");
    await waitFor(() => expect(isReviewOpen()).toBe(true));
    await waitFor(() =>
      expect(screen.getByTestId("earn-review-confirm")).not.toBeDisabled(),
    );
  });

  it("says XLM can't pay a saved fee it can't cover", async () => {
    await openSettingsFromReview();

    // More than the 100 XLM the account holds.
    await saveFee("150");

    await waitFor(() => expect(isReviewOpen()).toBe(true));
    expect(screen.getByTestId("earn-review-confirm")).toBeDisabled();
    expect(lastToastText()).toContain("Not enough XLM for network fees");
    // Nothing was simulated with a fee the account cannot pay.
    expect(BlendDeposit.buildAndSimulateBlendDeposit).toHaveBeenCalledTimes(1);
  });

  it("reports Review's transaction details each time they open", async () => {
    const DETAILS_VIEW = ["earn_deposit_transaction_details", { flow: "earn" }];
    const detailsViews = () =>
      (emitScreenViewed as Mock).mock.calls.filter(
        ([name]) => name === "earn_deposit_transaction_details",
      );
    await openReview();
    expect(detailsViews()).toEqual([]);

    await act(async () => {
      fireEvent.click(screen.getByTestId("earn-review-details-btn"));
    });

    expect(screen.getByTestId("earn-review-details-pane")).toBeInTheDocument();
    expect(detailsViews()).toEqual([DETAILS_VIEW]);

    // Back to Review, then into its details again.
    await act(async () => {
      fireEvent.click(screen.getByTestId("earn-review-details-close"));
    });
    await act(async () => {
      fireEvent.click(screen.getByTestId("earn-review-details-btn"));
    });

    expect(detailsViews()).toEqual([DETAILS_VIEW, DETAILS_VIEW]);
    expect(
      (emitScreenViewed as Mock).mock.calls.filter(
        ([name]) => name === "earn_withdraw_transaction_details",
      ),
    ).toEqual([]);
  });

  describe("leaving Review", () => {
    // The signing rejection Send and Swap report for a wallet-composed
    // transaction the user walks away from.
    it("reports a rejection when the user cancels", async () => {
      await openReview();

      await act(async () => {
        fireEvent.click(screen.getByTestId("earn-review-cancel"));
      });

      await waitFor(() => expect(isReviewOpen()).toBe(false));
      expect(rejections()).toEqual([
        [
          "signing.transaction_rejected",
          expect.objectContaining({ source: "internal" }),
        ],
      ]);
    });

    it("reports none when the user confirms", async () => {
      await openReview();

      await act(async () => {
        fireEvent.click(screen.getByTestId("earn-review-confirm"));
      });

      await waitFor(() => expect(isReviewOpen()).toBe(false));
      expect(rejections()).toEqual([]);
    });

    it("reports none for a trip to its settings and back", async () => {
      await openReview();

      await act(async () => {
        fireEvent.click(screen.getByTestId("earn-review-settings-btn"));
      });
      await waitFor(() => expect(isReviewOpen()).toBe(false));
      await saveFee("0.01");
      await waitFor(() => expect(isReviewOpen()).toBe(true));

      expect(rejections()).toEqual([]);
    });
  });
});
