import type { Mock } from "vitest";
import React from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { Route, Routes, useLocation } from "react-router-dom";

import { ActionStatus } from "@shared/api/types";
import { TESTNET_NETWORK_DETAILS } from "@shared/constants/stellar";
import { emitScreenViewed } from "helpers/metrics";
import { WITHDRAW_STEPS } from "popup/constants/earn";
import { ROUTES } from "popup/constants/routes";
import {
  EarnWithdrawSeed,
  initialState as earnInitialState,
} from "popup/ducks/earn";
import {
  initialState as transactionSubmissionInitialState,
  submitFreighterSorobanTransaction,
} from "popup/ducks/transactionSubmission";
import { EarnWithdraw } from "popup/views/EarnWithdraw";
import { getTestStore, TEST_PUBLIC_KEY, Wrapper } from "popup/__testHelpers__";

const SEED: EarnWithdrawSeed = {
  publicKey: TEST_PUBLIC_KEY,
  network: TESTNET_NETWORK_DETAILS.network,
  poolId: "CPOOL",
  poolName: "Fixed v2",
  assetId: "CUSDC",
  code: "USDC",
  issuer: "GCK3D3V2XNLLKRFGFFFDEJXA4O2J4X36HET2FE446AV3M4U7DPHO3PEM",
  decimals: 7,
  collateralTokens: "5001223000",
  suppliedTokens: "0",
  totalTokens: "5001223000",
  priceUsd: 1,
};

// The fee the Review tap built the withdrawal with.
const BUILT_FEE = "0.00001";
// 280 USDC and 10,000 USDC: what a failure's fresh read may bring back.
const LIMITED = BigInt("2800000000");
const PLENTY = BigInt("100000000000");
const LIQUIDITY_SENTENCE =
  "Transaction failed due to liquidity change, please try again with a smaller amount.";

// Counts mounts, which is the point: the terminal submits from a mount
// effect, so its mounts are its submissions, and a remounted amount screen
// would have lost what the user typed.
const mockAmountMounts = vi.hoisted(() => vi.fn());
const mockSubmitMounts = vi.hoisted(() => vi.fn());
// The latest terminal's failure callback, so a test can settle a withdrawal
// after the flow that started it is gone.
const mockTerminal: {
  onFailed: (isLiquidityFailure: boolean, available?: bigint) => void;
} = {
  onFailed: () => undefined,
};

vi.mock("helpers/metrics", async () => ({
  ...(await vi.importActual<typeof import("helpers/metrics")>(
    "helpers/metrics",
  )),
  emitMetric: vi.fn(),
  emitScreenViewed: vi.fn(),
}));

vi.mock("popup/components/earn/EarnWithdrawAmount", async () => {
  const { useEffect } = await vi.importActual<typeof import("react")>("react");
  return {
    EarnWithdrawAmount: ({
      failureMessage,
      liquidityUpdate,
      onClearFailure,
      onClose,
      onConfirm,
    }: {
      failureMessage: string | null;
      liquidityUpdate: { available: bigint; key: number } | null;
      onClearFailure: () => void;
      onClose: () => void;
      onConfirm: (confirmed: {
        xdr: string;
        amount: string;
        fee: string;
      }) => void;
    }) => {
      useEffect(() => {
        mockAmountMounts();
      }, []);
      return (
        <div data-testid="stub-withdraw-amount">
          <div data-testid="stub-failure">{failureMessage ?? ""}</div>
          <div data-testid="stub-liquidity">
            {liquidityUpdate
              ? `${liquidityUpdate.available} #${liquidityUpdate.key}`
              : ""}
          </div>
          <button
            data-testid="stub-confirm"
            // BUILT_FEE: a mock factory can't reach the module's constants.
            onClick={() =>
              onConfirm({ xdr: "AAAA-built", amount: "500", fee: "0.00001" })
            }
          >
            confirm
          </button>
          <button data-testid="stub-edit" onClick={onClearFailure}>
            edit
          </button>
          <button data-testid="stub-close" onClick={onClose}>
            close
          </button>
        </div>
      );
    },
  };
});

vi.mock("popup/components/earn/EarnWithdrawSubmit", async () => {
  const { useEffect } = await vi.importActual<typeof import("react")>("react");
  return {
    EarnWithdrawSubmit: ({
      xdr,
      amount,
      fee,
      onExit,
      onFailed,
    }: {
      xdr: string;
      amount: string;
      fee: string;
      onExit: () => void;
      onFailed: (isLiquidityFailure: boolean, available?: bigint) => void;
    }) => {
      useEffect(() => {
        mockSubmitMounts({ xdr, amount, fee });
        // eslint-disable-next-line react-hooks/exhaustive-deps -- once per mount, as the real terminal submits
      }, []);
      mockTerminal.onFailed = onFailed;
      return (
        <div data-testid="stub-withdraw-submit">
          <button data-testid="stub-fail" onClick={() => onFailed(false)}>
            fail
          </button>
          <button data-testid="stub-exit" onClick={onExit}>
            exit
          </button>
        </div>
      );
    },
  };
});

const LocationProbe = () => (
  <div data-testid="location-probe">{useLocation().pathname}</div>
);

const viewTree = () => (
  <Wrapper
    routes={[ROUTES.earnWithdraw]}
    state={{
      auth: {
        allAccounts: [{ publicKey: TEST_PUBLIC_KEY }],
        publicKey: TEST_PUBLIC_KEY,
      },
      settings: { networkDetails: TESTNET_NETWORK_DETAILS },
      transactionSubmission: {
        ...transactionSubmissionInitialState,
        transactionData: {
          ...transactionSubmissionInitialState.transactionData,
          amount: "500",
        },
      },
      earn: { ...earnInitialState, withdraw: SEED },
    }}
  >
    <Routes>
      <Route path={ROUTES.earnWithdraw} element={<EarnWithdraw />} />
      <Route path={ROUTES.account} element={<div data-testid="home" />} />
    </Routes>
    <LocationProbe />
  </Wrapper>
);

const renderView = () => render(viewTree());

const isStepActive = (step: WITHDRAW_STEPS) =>
  document
    .querySelector(`[data-step="${step}"]`)
    ?.getAttribute("aria-hidden") === "false";

/** What the submit thunk leaves behind when the network rejects it. */
const rejectSubmission = () =>
  act(() => {
    getTestStore()!.dispatch(
      submitFreighterSorobanTransaction.rejected(
        null,
        "req-1",
        {
          publicKey: TEST_PUBLIC_KEY,
          signedXDR: "AAAA-built",
          networkDetails: TESTNET_NETWORK_DETAILS,
        },
        { errorMessage: "tx_bad_auth" },
      ),
    );
  });

const expectHomeAndReset = () => {
  expect(screen.getByTestId("location-probe")).toHaveTextContent(
    ROUTES.account,
  );
  const state = getTestStore()!.getState();
  expect(state.earn.withdraw).toBeNull();
  expect(state.transactionSubmission.transactionData.amount).toBe(
    transactionSubmissionInitialState.transactionData.amount,
  );
};

describe("EarnWithdraw", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("moves to processing on Confirm, with the transaction and amount Review confirmed", () => {
    renderView();

    expect(isStepActive(WITHDRAW_STEPS.AMOUNT)).toBe(true);
    expect(screen.queryByTestId("stub-withdraw-submit")).toBeNull();

    fireEvent.click(screen.getByTestId("stub-confirm"));

    expect(isStepActive(WITHDRAW_STEPS.CONFIRM)).toBe(true);
    expect(isStepActive(WITHDRAW_STEPS.AMOUNT)).toBe(false);
    expect(mockSubmitMounts).toHaveBeenCalledWith({
      xdr: "AAAA-built",
      amount: "500",
      fee: BUILT_FEE,
    });
  });

  it("returns to the amount with a banner and the amount kept, without resubmitting", async () => {
    renderView();
    fireEvent.click(screen.getByTestId("stub-confirm"));

    rejectSubmission();
    fireEvent.click(screen.getByTestId("stub-fail"));

    expect(isStepActive(WITHDRAW_STEPS.AMOUNT)).toBe(true);
    expect(screen.getByTestId("stub-failure")).toHaveTextContent(
      "Transaction failed. Try again.",
    );
    // No read came back with it, so the screen keeps its own figure.
    expect(screen.getByTestId("stub-liquidity").textContent).toBe("");
    // The terminal is gone rather than hidden, so nothing can remount it.
    expect(screen.queryByTestId("stub-withdraw-submit")).toBeNull();
    const state = getTestStore()!.getState();
    expect(state.earn.lastSubmitFailed).toBe(true);
    expect(state.transactionSubmission.submitStatus).toBe(ActionStatus.IDLE);
    expect(state.transactionSubmission.transactionData.amount).toBe("500");
    expect(mockAmountMounts).toHaveBeenCalledTimes(1);

    // Give a loop a chance to run.
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(mockSubmitMounts).toHaveBeenCalledTimes(1);
  });

  it("says a liquidity failure in its own words and hands the fresh read to the amount, without resubmitting", async () => {
    renderView();
    fireEvent.click(screen.getByTestId("stub-confirm"));

    rejectSubmission();
    act(() => mockTerminal.onFailed(true, LIMITED));

    expect(isStepActive(WITHDRAW_STEPS.AMOUNT)).toBe(true);
    expect(screen.getByTestId("stub-failure")).toHaveTextContent(
      LIQUIDITY_SENTENCE,
    );
    expect(screen.getByTestId("stub-liquidity")).toHaveTextContent(
      `${LIMITED} #1`,
    );
    expect(screen.queryByTestId("stub-withdraw-submit")).toBeNull();
    const state = getTestStore()!.getState();
    expect(state.earn.lastSubmitFailed).toBe(true);
    expect(state.transactionSubmission.transactionData.amount).toBe("500");
    expect(mockAmountMounts).toHaveBeenCalledTimes(1);

    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(mockSubmitMounts).toHaveBeenCalledTimes(1);
  });

  it("hands on any read a failure brought back, each under a new key", () => {
    renderView();
    fireEvent.click(screen.getByTestId("stub-confirm"));

    // The read still covered the amount: not liquidity, but still news.
    act(() => mockTerminal.onFailed(false, PLENTY));

    expect(screen.getByTestId("stub-failure")).toHaveTextContent(
      "Transaction failed. Try again.",
    );
    expect(screen.getByTestId("stub-liquidity")).toHaveTextContent(
      `${PLENTY} #1`,
    );

    fireEvent.click(screen.getByTestId("stub-edit"));
    fireEvent.click(screen.getByTestId("stub-confirm"));
    act(() => mockTerminal.onFailed(true, LIMITED));

    expect(screen.getByTestId("stub-failure")).toHaveTextContent(
      LIQUIDITY_SENTENCE,
    );
    expect(screen.getByTestId("stub-liquidity")).toHaveTextContent(
      `${LIMITED} #2`,
    );
  });

  it("clears the failure on the first edit, and submits again on the next Confirm", () => {
    renderView();
    fireEvent.click(screen.getByTestId("stub-confirm"));
    fireEvent.click(screen.getByTestId("stub-fail"));

    fireEvent.click(screen.getByTestId("stub-edit"));

    expect(screen.getByTestId("stub-failure")).toHaveTextContent("");
    expect(getTestStore()!.getState().earn.lastSubmitFailed).toBe(false);

    fireEvent.click(screen.getByTestId("stub-confirm"));
    expect(mockSubmitMounts).toHaveBeenCalledTimes(2);
  });

  it("closes from the amount screen's X: Earn reset, then Home", () => {
    renderView();

    fireEvent.click(screen.getByTestId("stub-close"));

    expectHomeAndReset();
  });

  it("closes from the terminal's Close or Done: Earn reset, then Home", () => {
    renderView();
    fireEvent.click(screen.getByTestId("stub-confirm"));

    fireEvent.click(screen.getByTestId("stub-exit"));

    expectHomeAndReset();
  });

  it("ignores a failure that lands after the flow was closed", () => {
    renderView();
    fireEvent.click(screen.getByTestId("stub-confirm"));
    const { onFailed } = mockTerminal;
    fireEvent.click(screen.getByTestId("stub-exit"));

    rejectSubmission();
    act(() => onFailed(true, LIMITED));

    expect(screen.getByTestId("location-probe")).toHaveTextContent(
      ROUTES.account,
    );
    expect(getTestStore()!.getState().earn.lastSubmitFailed).toBe(false);
    // Left as the late rejection wrote it: the next withdrawal's seed resets
    // the submission.
    expect(getTestStore()!.getState().transactionSubmission.submitStatus).toBe(
      ActionStatus.ERROR,
    );
  });

  describe("screen views", () => {
    const AMOUNT_VIEW = ["earn_withdraw_amount", { flow: "earn" }];
    const screenViews = () => (emitScreenViewed as Mock).mock.calls;

    it("reports the amount screen once as it opens, not again as it re-renders", () => {
      const { rerender } = renderView();

      expect(screenViews()).toEqual([AMOUNT_VIEW]);

      rerender(viewTree());

      expect(screenViews()).toEqual([AMOUNT_VIEW]);
    });

    it("leaves the terminal's views to it, and reports the amount again after a failed Confirm", () => {
      renderView();

      fireEvent.click(screen.getByTestId("stub-confirm"));

      expect(isStepActive(WITHDRAW_STEPS.CONFIRM)).toBe(true);
      expect(screenViews()).toEqual([AMOUNT_VIEW]);

      fireEvent.click(screen.getByTestId("stub-fail"));

      expect(isStepActive(WITHDRAW_STEPS.AMOUNT)).toBe(true);
      expect(screenViews()).toEqual([AMOUNT_VIEW, AMOUNT_VIEW]);

      // The first edit clears the banner: the same screen, rendered again.
      fireEvent.click(screen.getByTestId("stub-edit"));

      expect(screenViews()).toEqual([AMOUNT_VIEW, AMOUNT_VIEW]);
    });
  });
});
