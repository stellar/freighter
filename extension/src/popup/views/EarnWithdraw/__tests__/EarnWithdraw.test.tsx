import React from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { Route, Routes, useLocation } from "react-router-dom";

import { ActionStatus } from "@shared/api/types";
import { TESTNET_NETWORK_DETAILS } from "@shared/constants/stellar";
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

// Counts mounts, which is the point: the terminal submits from a mount
// effect, so its mounts are its submissions, and a remounted amount screen
// would have lost what the user typed.
const mockAmountMounts = jest.fn();
const mockSubmitMounts = jest.fn();
// The latest terminal's failure callback, so a test can settle a withdrawal
// after the flow that started it is gone.
const mockTerminal: { onFailed: (isLiquidityFailure: boolean) => void } = {
  onFailed: () => undefined,
};

jest.mock("popup/components/earn/EarnWithdrawAmount", () => ({
  EarnWithdrawAmount: ({
    failureMessage,
    onClearFailure,
    onClose,
    onConfirm,
  }: {
    failureMessage: string | null;
    onClearFailure: () => void;
    onClose: () => void;
    onConfirm: (confirmed: { xdr: string; amount: string }) => void;
  }) => {
    // Required inside the factory: hoisting puts this above the react import.
    const { useEffect } = require("react");
    useEffect(() => {
      mockAmountMounts();
    }, []);
    return (
      <div data-testid="stub-withdraw-amount">
        <div data-testid="stub-failure">{failureMessage ?? ""}</div>
        <button
          data-testid="stub-confirm"
          onClick={() => onConfirm({ xdr: "AAAA-built", amount: "500" })}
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
}));

jest.mock("popup/components/earn/EarnWithdrawSubmit", () => ({
  EarnWithdrawSubmit: ({
    xdr,
    amount,
    onExit,
    onFailed,
  }: {
    xdr: string;
    amount: string;
    onExit: () => void;
    onFailed: (isLiquidityFailure: boolean) => void;
  }) => {
    const { useEffect } = require("react");
    useEffect(() => {
      mockSubmitMounts({ xdr, amount });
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
}));

const LocationProbe = () => (
  <div data-testid="location-probe">{useLocation().pathname}</div>
);

const renderView = () =>
  render(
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
    </Wrapper>,
  );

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
    jest.clearAllMocks();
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
    act(() => onFailed(false));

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
});
