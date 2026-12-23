import type { Mock } from "vitest";
import React from "react";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { ActionStatus } from "@shared/api/types";
import { TESTNET_NETWORK_DETAILS } from "@shared/constants/stellar";
import { EarnSwap } from "popup/components/earn/EarnSwap";
import {
  initialState as transactionSubmissionInitialState,
  submitFreighterTransaction,
} from "popup/ducks/transactionSubmission";
import { getTestStore, Wrapper } from "popup/__testHelpers__";

const USDC_ISSUER = "GCK3D3V2XNLLKRFGFFFDEJXA4O2J4X36HET2FE446AV3M4U7DPHO3PEM";
const USDC = `USDC:${USDC_ISSUER}`;

// The sheet's steps are irrelevant to what a dismissal means; stub them so the
// test is about the X and nothing else.
vi.mock("popup/components/InternalTransaction/SubmitTransaction", () => ({
  TransactionConfirm: () => <div data-testid="stub-confirm" />,
}));

vi.mock("popup/components/swap/SwapAmount", () => ({
  // Its token pill opens the source picker.
  SwapAmount: ({ goToEditSrc }: { goToEditSrc: () => void }) => (
    <button type="button" data-testid="stub-amount" onClick={goToEditSrc} />
  ),
}));

vi.mock("popup/components/swap/SwapAsset", () => ({
  SwapAsset: () => <div data-testid="stub-asset" />,
}));

vi.mock("helpers/metrics", async () => ({
  ...(await vi.importActual<typeof import("helpers/metrics")>(
    "helpers/metrics",
  )),
  emitMetric: vi.fn(),
  emitScreenViewed: vi.fn(),
}));

const renderSheet = ({ onDone, onCancel }: { onDone: Mock; onCancel: Mock }) =>
  render(
    <Wrapper
      routes={["/earn"]}
      state={{
        settings: { networkDetails: TESTNET_NETWORK_DETAILS },
        transactionSubmission: {
          ...transactionSubmissionInitialState,
          transactionData: {
            ...transactionSubmissionInitialState.transactionData,
            asset: "native",
            destinationAsset: USDC,
          },
        },
      }}
    >
      <EarnSwap
        sourceAsset="native"
        destinationAsset={USDC}
        destinationTokenDetails={null}
        onDone={onDone}
        onCancel={onCancel}
      />
    </Wrapper>,
  );

// The sheet clears the submission on mount to seed itself, so success has to
// land after that — which is also the real ordering: the swap settles while the
// sheet is open.
const settleSwap = () =>
  act(() => {
    getTestStore()!.dispatch(
      submitFreighterTransaction.fulfilled({} as never, "req-1", {
        publicKey: "G123",
        signedXDR: "AAAA-signed",
        networkDetails: TESTNET_NETWORK_DETAILS,
      }),
    );
  });

describe("EarnSwap dismissal", () => {
  it("reports a completion when the sheet is closed after the swap succeeded", async () => {
    const onDone = vi.fn();
    const onCancel = vi.fn();
    renderSheet({ onDone, onCancel });
    settleSwap();

    expect(getTestStore()!.getState().transactionSubmission.submitStatus).toBe(
      ActionStatus.SUCCESS,
    );

    // Escape is one of the sheet's own dismissals, open on every step.
    await userEvent.keyboard("{Escape}");

    // The balance behind the sheet has changed. Treating this as a cancel is
    // what left the picker offering the token at its pre-swap balance.
    expect(onDone).toHaveBeenCalledWith(
      expect.objectContaining({ fromCode: "XLM", toCode: "USDC" }),
    );
    expect(onCancel).not.toHaveBeenCalled();
  });

  it("reports a cancellation when the sheet is closed before submitting", async () => {
    const onDone = vi.fn();
    const onCancel = vi.fn();
    renderSheet({ onDone, onCancel });

    await userEvent.keyboard("{Escape}");

    expect(onCancel).toHaveBeenCalled();
    expect(onDone).not.toHaveBeenCalled();
  });

  it("closes the amount step from the X at the top right", async () => {
    const onDone = vi.fn();
    const onCancel = vi.fn();
    renderSheet({ onDone, onCancel });

    await userEvent.click(screen.getByTestId("earn-swap-close"));

    expect(onCancel).toHaveBeenCalled();
    expect(onDone).not.toHaveBeenCalled();
  });

  it("steps back from the source picker with its arrow, not an X", async () => {
    renderSheet({ onDone: vi.fn(), onCancel: vi.fn() });

    await userEvent.click(screen.getByTestId("stub-amount"));

    expect(screen.getByTestId("stub-asset")).toBeInTheDocument();
    expect(screen.queryByTestId("earn-swap-close")).not.toBeInTheDocument();
  });
});
