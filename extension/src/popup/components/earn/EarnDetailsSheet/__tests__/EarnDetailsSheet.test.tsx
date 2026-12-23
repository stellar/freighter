import type { Mock } from "vitest";
import React from "react";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import {
  Account,
  Asset,
  Keypair,
  Networks,
  Operation,
  TransactionBuilder,
} from "stellar-sdk";

import { EARN_REQUEST_TIMEOUT_MS } from "@shared/constants/blend";
import { TESTNET_NETWORK_DETAILS } from "@shared/constants/stellar";
import { stellarSdkServer } from "@shared/api/helpers/stellarSdkServer";
import { EarnDetailsSheet } from "popup/components/earn/EarnDetailsSheet";
import { Wrapper } from "popup/__testHelpers__";

vi.mock("@shared/api/helpers/stellarSdkServer", () => ({
  stellarSdkServer: vi.fn(),
}));
vi.mock("popup/helpers/navigate", async () => ({
  ...(await vi.importActual<typeof import("popup/helpers/navigate")>(
    "popup/helpers/navigate",
  )),
  openTab: vi.fn(),
}));

const source = Keypair.random().publicKey();
const ENVELOPE = new TransactionBuilder(new Account(source, "1"), {
  fee: "100",
  networkPassphrase: Networks.TESTNET,
})
  .addOperation(
    Operation.payment({
      destination: Keypair.random().publicKey(),
      asset: Asset.native(),
      amount: "1",
    }),
  )
  .setTimeout(0)
  .build()
  .toXDR();

/** Horizon answers the by-hash read with this record, or never. */
const mockHorizon = (record: Record<string, unknown> | null) => {
  (stellarSdkServer as Mock).mockReturnValue({
    transactions: () => ({
      transaction: () => ({
        call: () =>
          record ? Promise.resolve(record) : new Promise(() => undefined),
      }),
    }),
  });
};

/** Horizon fails the by-hash read. */
const mockHorizonFailure = () => {
  (stellarSdkServer as Mock).mockReturnValue({
    transactions: () => ({
      transaction: () => ({
        call: () => Promise.reject(new Error("Not Found")),
      }),
    }),
  });
};

const renderSheet = (props = {}) =>
  render(
    <Wrapper state={{}} routes={["/"]}>
      <EarnDetailsSheet
        amount="500"
        assetCode="USDC"
        assetIcons={{}}
        poolName="Fixed v2.1"
        transactionHash="abc"
        networkDetails={TESTNET_NETWORK_DETAILS}
        onClose={vi.fn()}
        {...props}
      />
    </Wrapper>,
  );

describe("EarnDetailsSheet", () => {
  beforeEach(() => {
    (stellarSdkServer as Mock).mockClear();
    mockHorizon(null);
  });

  // The title says which way the money moved, so the amount carries no sign.
  it("reads a deposit with an unsigned amount", () => {
    renderSheet({ xdr: ENVELOPE });

    expect(screen.getByTestId("earn-deposit-details")).toHaveTextContent(
      "Deposited {{code}}",
    );
    expect(screen.getByText("To")).toBeInTheDocument();
    expect(screen.getByText("Deposited")).toBeInTheDocument();
    expect(screen.getByTestId("earn-deposit-details-amount")).toHaveTextContent(
      /^500\.00 USDC$/,
    );
  });

  it("reads a withdrawal: from the pool, unsigned", () => {
    renderSheet({ type: "withdraw", xdr: ENVELOPE });

    expect(screen.getByTestId("earn-withdraw-details")).toHaveTextContent(
      "Withdrew {{code}}",
    );
    expect(screen.getByText("From")).toBeInTheDocument();
    expect(screen.getByText("Withdrew")).toBeInTheDocument();
    expect(
      screen.getByTestId("earn-withdraw-details-amount"),
    ).toHaveTextContent(/^500\.00 USDC$/);
  });

  it("shows the event's date before Horizon answers", () => {
    renderSheet({ occurredAt: "2026-08-28T14:33:00Z" });

    expect(
      screen.getByTestId("earn-deposit-details-date"),
    ).not.toHaveTextContent("--");
  });

  // Without an envelope in hand, Horizon's, from the same read as the date and
  // fee, backs "Transaction details".
  it("takes the envelope from Horizon when none is passed", async () => {
    mockHorizon({
      created_at: "2026-08-28T14:33:00Z",
      fee_charged: "51234",
      envelope_xdr: ENVELOPE,
    });
    renderSheet({ type: "withdraw" });

    expect(
      await screen.findByTestId("earn-withdraw-details-btn"),
    ).toBeInTheDocument();
    expect(
      screen.queryByTestId("earn-withdraw-details-btn-pending"),
    ).toBeNull();
    expect(screen.getByTestId("earn-withdraw-details-fee")).toHaveTextContent(
      "0.0051234 XLM",
    );
  });

  // The sheet sizes itself to its content as it slides up: a button that
  // lands later would make it grow a second time.
  it("holds Transaction details' place while Horizon is on its way", async () => {
    renderSheet();

    await waitFor(() =>
      expect(
        screen.getByTestId("earn-deposit-details-amount"),
      ).toBeInTheDocument(),
    );
    expect(screen.queryByTestId("earn-deposit-details-btn")).toBeNull();
    expect(screen.getByTestId("earn-deposit-details-btn-pending")).toHaveClass(
      "EarnDetailsSheet__pending",
    );
  });

  it("lets the held place go when Horizon fails", async () => {
    mockHorizonFailure();
    renderSheet();

    await waitFor(() =>
      expect(
        screen.queryByTestId("earn-deposit-details-btn-pending"),
      ).toBeNull(),
    );
    expect(screen.queryByTestId("earn-deposit-details-btn")).toBeNull();
    expect(screen.getByTestId("earn-deposit-details-fee")).toHaveTextContent(
      "--",
    );
  });

  it("lets the held place go when Horizon never answers", async () => {
    vi.useFakeTimers();
    try {
      // mockHorizon(null): the read never settles.
      renderSheet();
      expect(
        screen.getByTestId("earn-deposit-details-btn-pending"),
      ).toBeInTheDocument();

      await act(async () => {
        await vi.advanceTimersByTimeAsync(EARN_REQUEST_TIMEOUT_MS);
      });

      expect(
        screen.queryByTestId("earn-deposit-details-btn-pending"),
      ).toBeNull();
      expect(screen.getByTestId("earn-deposit-details-fee")).toHaveTextContent(
        "--",
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it("holds no place when the envelope is in hand", () => {
    renderSheet({ xdr: ENVELOPE });

    expect(screen.getByTestId("earn-deposit-details-btn")).toBeInTheDocument();
    expect(screen.queryByTestId("earn-deposit-details-btn-pending")).toBeNull();
  });

  // Activity passes History's copy of the transaction: its envelope, fee and
  // date are all the record needs.
  it("reads nothing from Horizon when History's copy is in hand", () => {
    renderSheet({
      xdr: ENVELOPE,
      feeCharged: "44663",
      occurredAt: "2026-08-28T14:33:00Z",
    });

    expect(stellarSdkServer).not.toHaveBeenCalled();
    expect(screen.getByTestId("earn-deposit-details-fee")).toHaveTextContent(
      "0.0044663 XLM",
    );
    expect(
      screen.getByTestId("earn-deposit-details-date"),
    ).not.toHaveTextContent("--");
    expect(screen.getByTestId("earn-deposit-details-btn")).toBeInTheDocument();
  });

  // A copy with no readable fee is read as the deposit flow's sheet is.
  it("asks Horizon for the fee when History's is unreadable", async () => {
    mockHorizon({
      created_at: "2026-08-28T14:33:00Z",
      fee_charged: "51234",
      envelope_xdr: ENVELOPE,
    });
    renderSheet({
      xdr: ENVELOPE,
      feeCharged: null,
      occurredAt: "2026-08-28T14:33:00Z",
    });

    expect(stellarSdkServer).toHaveBeenCalled();
    expect(await screen.findByText("0.0051234 XLM")).toBeInTheDocument();
  });

  it("tells the caller which action was tapped", () => {
    const onAction = vi.fn();
    renderSheet({ xdr: ENVELOPE, onAction });

    fireEvent.click(screen.getByTestId("earn-deposit-details-explorer"));
    expect(onAction).toHaveBeenLastCalledWith("explorer");

    fireEvent.click(screen.getByTestId("earn-deposit-details-btn"));
    expect(onAction).toHaveBeenLastCalledWith("transaction_details");
  });

  it("works without an action callback, as the deposit flow opens it", () => {
    renderSheet({ xdr: ENVELOPE });

    expect(() =>
      fireEvent.click(screen.getByTestId("earn-deposit-details-btn")),
    ).not.toThrow();
  });
});
