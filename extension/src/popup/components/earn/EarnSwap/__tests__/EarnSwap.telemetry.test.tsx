import type { Mock } from "vitest";
import React from "react";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { TESTNET_NETWORK_DETAILS } from "@shared/constants/stellar";
import { emitMetric, emitScreenViewed } from "helpers/metrics";
import { EarnSwap } from "popup/components/earn/EarnSwap";
import {
  initialState as transactionSubmissionInitialState,
  submitFreighterTransaction,
} from "popup/ducks/transactionSubmission";
import { getTestStore, Wrapper } from "popup/__testHelpers__";

const USDC_ISSUER = "GCK3D3V2XNLLKRFGFFFDEJXA4O2J4X36HET2FE446AV3M4U7DPHO3PEM";
const USDC = `USDC:${USDC_ISSUER}`;

// The steps' own events are covered with the shared components; stub them so
// these tests are about what the sheet itself reports.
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
  // A row for XLM, the token the user picks.
  SwapAsset: ({
    onClickAsset,
    onAssetHiddenOrRemoved,
  }: {
    onClickAsset: (
      canonical: string,
      isContract: boolean,
      details?: { source?: string },
    ) => void;
    onAssetHiddenOrRemoved?: (canonical: string) => void;
  }) => (
    <>
      <button
        type="button"
        data-testid="stub-asset"
        onClick={() => onClickAsset("native", false)}
      />
      {/* The same row, matched by a search. */}
      <button
        type="button"
        data-testid="stub-asset-search"
        onClick={() => onClickAsset("native", false, { source: "search" })}
      />
      {/* A held contract token with no code. */}
      <button
        type="button"
        data-testid="stub-asset-codeless"
        onClick={() =>
          onClickAsset(
            "CBI7…IHRV:CBI7UCH5KGSVQRO5H4SUCZUTZABCITZLRHQQZTWL2TK4RZ72TAR6IHRV",
            true,
          )
        }
      />
      {/* Hide from the row's details sheet. */}
      <button
        type="button"
        data-testid="stub-hide"
        onClick={() => onAssetHiddenOrRemoved?.("native")}
      />
    </>
  ),
}));

vi.mock("helpers/metrics", async () => ({
  ...(await vi.importActual<typeof import("helpers/metrics")>(
    "helpers/metrics",
  )),
  emitMetric: vi.fn(),
  emitScreenViewed: vi.fn(),
}));

const emitScreenViewedMock = emitScreenViewed as Mock;
const callsFor = (screenName: string) =>
  emitScreenViewedMock.mock.calls.filter(([name]) => name === screenName);

const renderSheet = () =>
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
        onDone={vi.fn()}
        onCancel={vi.fn()}
      />
    </Wrapper>,
  );

const submitArgs = {
  publicKey: "G123",
  signedXDR: "AAAA-signed",
  networkDetails: TESTNET_NETWORK_DETAILS,
};

describe("EarnSwap telemetry", () => {
  afterEach(() => vi.clearAllMocks());

  it("reports the swap's screens as the Swap route does, tagged as Earn's", () => {
    renderSheet();

    expect(emitScreenViewedMock).toHaveBeenCalledWith("swap_amount", {
      flow: "swap",
      source: "earn",
    });
    expect(callsFor("earn_swap_amount")).toHaveLength(0);
  });

  it("tags the swap's own events as Earn's", () => {
    renderSheet();

    // Read by the shared swap components (confirm, quote expiry, outcome).
    expect(
      getTestStore()!.getState().transactionSubmission.transactionData
        .swapSource,
    ).toBe("earn");
  });

  it("reports the source picker", async () => {
    renderSheet();

    await userEvent.click(screen.getByTestId("stub-amount"));

    expect(emitScreenViewedMock).toHaveBeenCalledWith("swap_from_asset", {
      flow: "swap",
      source: "earn",
    });
  });

  it("reports the token picked, from which list, as Earn's", async () => {
    renderSheet();

    await userEvent.click(screen.getByTestId("stub-amount"));
    await userEvent.click(screen.getByTestId("stub-asset"));

    expect(emitMetric).toHaveBeenCalledWith("swap.source_selected", {
      asset_code: "XLM",
      asset_issuer: undefined,
      list: "balances",
      source: "earn",
    });
  });

  it("reports a pick matched by a search as from the search list", async () => {
    renderSheet();

    await userEvent.click(screen.getByTestId("stub-amount"));
    await userEvent.click(screen.getByTestId("stub-asset-search"));

    expect(emitMetric).toHaveBeenCalledWith(
      "swap.source_selected",
      expect.objectContaining({ list: "search", source: "earn" }),
    );
  });

  it("names a code-less contract token by its full contract id", async () => {
    renderSheet();

    await userEvent.click(screen.getByTestId("stub-amount"));
    await userEvent.click(screen.getByTestId("stub-asset-codeless"));

    expect(emitMetric).toHaveBeenCalledWith(
      "swap.source_selected",
      expect.objectContaining({
        asset_code: "CBI7UCH5KGSVQRO5H4SUCZUTZABCITZLRHQQZTWL2TK4RZ72TAR6IHRV",
      }),
    );
  });

  it("drops a source hidden from the picker's details sheet", async () => {
    renderSheet();

    await userEvent.click(screen.getByTestId("stub-amount"));
    await userEvent.click(screen.getByTestId("stub-hide"));

    expect(
      getTestStore()!.getState().transactionSubmission.transactionData.asset,
    ).toBe("");
  });

  it("reports processing, then success, once each", () => {
    renderSheet();

    act(() => {
      getTestStore()!.dispatch(
        submitFreighterTransaction.pending("req-1", submitArgs),
      );
    });
    act(() => {
      getTestStore()!.dispatch(
        submitFreighterTransaction.fulfilled({} as never, "req-1", submitArgs),
      );
    });

    expect(callsFor("swap_processing")).toEqual([
      ["swap_processing", { flow: "swap", step: "processing", source: "earn" }],
    ]);
    expect(callsFor("swap_success")).toEqual([
      ["swap_success", { flow: "swap", step: "success", source: "earn" }],
    ]);
  });
});
