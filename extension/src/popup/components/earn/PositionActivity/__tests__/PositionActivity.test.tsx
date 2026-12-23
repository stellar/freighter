import type { Mock } from "vitest";
import React from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import {
  Account,
  Asset,
  Keypair,
  Networks,
  Operation,
  TransactionBuilder,
} from "stellar-sdk";

import { TESTNET_NETWORK_DETAILS } from "@shared/constants/stellar";
import { stellarSdkServer } from "@shared/api/helpers/stellarSdkServer";
import { emitScreenViewed } from "helpers/metrics";
import { PositionActivity } from "popup/components/earn/PositionActivity";
import {
  PositionActivityItem,
  PositionActivityType,
} from "popup/components/earn/helpers/positionActivity";
import { usePositionActivity } from "popup/components/earn/PositionActivity/hooks/usePositionActivity";
import {
  trackPositionActivityDetailsActionSelected,
  trackPositionActivityRowSelected,
} from "popup/metrics/positions";
import { Wrapper } from "popup/__testHelpers__";

vi.mock(
  "popup/components/earn/PositionActivity/hooks/usePositionActivity",
  () => ({ usePositionActivity: vi.fn() }),
);
vi.mock("@shared/api/helpers/stellarSdkServer", () => ({
  stellarSdkServer: vi.fn(),
}));
vi.mock("popup/metrics/positions", () => ({
  trackPositionActivityRowSelected: vi.fn(),
  trackPositionActivityDetailsActionSelected: vi.fn(),
}));
vi.mock("helpers/metrics", async () => ({
  ...(await vi.importActual<typeof import("helpers/metrics")>(
    "helpers/metrics",
  )),
  emitScreenViewed: vi.fn(),
}));
vi.mock("popup/helpers/navigate", async () => ({
  ...(await vi.importActual<typeof import("popup/helpers/navigate")>(
    "popup/helpers/navigate",
  )),
  openTab: vi.fn(),
}));

/** History's copy of a transaction's envelope. */
const ENVELOPE = new TransactionBuilder(
  new Account(Keypair.random().publicKey(), "1"),
  { fee: "100", networkPassphrase: Networks.TESTNET },
)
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

const item = (over: Partial<PositionActivityItem>): PositionActivityItem => ({
  id: "1:0",
  protocol: "blend",
  positionId: "CPOOL",
  assetId: "CUSDC",
  type: PositionActivityType.DEPOSIT,
  amount: "6200000000",
  occurredAt: "2026-08-28T14:33:00Z",
  txHash: "deposit-hash",
  envelopeXdr: ENVELOPE,
  feeCharged: "44663",
  usdValueAtEvent: null,
  ...over,
});

const ITEMS = [
  item({
    id: "2:0",
    type: PositionActivityType.WITHDRAW,
    amount: "1200000000",
    txHash: "withdraw-hash",
  }),
  item({}),
  // A type this client has no row for yet: listed, but nothing to open.
  item({ id: "3:0", type: "claim", txHash: "claim-hash" }),
];

const renderList = (decimals: number | null = 7) =>
  render(
    <Wrapper state={{}} routes={["/"]}>
      <PositionActivity
        poolId="CPOOL"
        assetId="CUSDC"
        code="USDC"
        decimals={decimals}
        assetIcons={{}}
        poolName="Fixed v2.1"
        networkDetails={TESTNET_NETWORK_DETAILS}
      />
    </Wrapper>,
  );

describe("PositionActivity", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (usePositionActivity as Mock).mockReturnValue(ITEMS);
    // Horizon never answers: the sheet's own tests cover what it brings.
    (stellarSdkServer as Mock).mockReturnValue({
      transactions: () => ({
        transaction: () => ({ call: () => new Promise(() => undefined) }),
      }),
    });
  });

  // The rows keep their signs; the sheet drops them.
  it("signs the rows: deposits in, withdrawals out", () => {
    renderList();

    const [withdraw, deposit] = screen.getAllByTestId("position-activity-row");
    expect(withdraw).toHaveTextContent("-120.00 USDC");
    expect(deposit).toHaveTextContent("+620.00 USDC");
  });

  it("reads an amount it can't know as --, rather than a guess", () => {
    (usePositionActivity as Mock).mockReturnValue([
      item({ id: "4:0", type: PositionActivityType.WITHDRAW, amount: null }),
    ]);
    renderList();

    expect(screen.getByTestId("position-activity-row")).toHaveTextContent("--");
    expect(screen.getByTestId("position-activity-row")).not.toHaveTextContent(
      "USDC",
    );
  });

  it("reads every amount as -- for a token of unknown scale", () => {
    renderList(null);

    const [withdraw, deposit] = screen.getAllByTestId("position-activity-row");
    expect(withdraw).not.toHaveTextContent("USDC");
    expect(deposit).not.toHaveTextContent("USDC");
  });

  it("opens a withdrawal's details, unsigned", () => {
    renderList();

    fireEvent.click(screen.getAllByTestId("position-activity-row")[0]);

    const sheet = screen.getByTestId("earn-withdraw-details");
    expect(sheet).toHaveTextContent("Withdrew {{code}}");
    expect(
      within(sheet).getByTestId("earn-withdraw-details-amount"),
    ).toHaveTextContent(/^120\.00 USDC$/);
  });

  it("opens a deposit's details", () => {
    renderList();

    fireEvent.click(screen.getAllByTestId("position-activity-row")[1]);

    expect(screen.getByTestId("earn-deposit-details-amount")).toHaveTextContent(
      /^620\.00 USDC$/,
    );
  });

  // The row hands over History's copy of the transaction, so the record is
  // whole without asking Horizon.
  it("opens a record from History's copy, with no Horizon read", () => {
    renderList();
    (stellarSdkServer as Mock).mockClear();

    fireEvent.click(screen.getAllByTestId("position-activity-row")[1]);

    expect(screen.getByTestId("earn-deposit-details-fee")).toHaveTextContent(
      "0.0044663 XLM",
    );
    expect(screen.getByTestId("earn-deposit-details-btn")).toBeInTheDocument();
    expect(stellarSdkServer).not.toHaveBeenCalled();
  });

  it("leaves a row without a details sheet untappable", () => {
    renderList();

    const generic = screen.getAllByTestId("position-activity-row")[2];
    expect(generic.tagName).toBe("DIV");
    fireEvent.click(generic);
    expect(screen.queryByTestId("earn-deposit-details")).toBeNull();
    expect(screen.queryByTestId("earn-withdraw-details")).toBeNull();
  });

  it("reports a row tap with what the row was", () => {
    renderList();

    fireEvent.click(screen.getAllByTestId("position-activity-row")[0]);

    expect(trackPositionActivityRowSelected).toHaveBeenCalledWith({
      poolId: "CPOOL",
      protocol: "blend",
      assetCode: "USDC",
      activityType: PositionActivityType.WITHDRAW,
    });
  });

  it("reports nothing for a row it cannot open", () => {
    renderList();

    fireEvent.click(screen.getAllByTestId("position-activity-row")[2]);

    expect(trackPositionActivityRowSelected).not.toHaveBeenCalled();
  });

  it("reports the details sheet's explorer link for that row", () => {
    renderList();

    fireEvent.click(screen.getAllByTestId("position-activity-row")[1]);
    fireEvent.click(screen.getByTestId("earn-deposit-details-explorer"));

    expect(trackPositionActivityDetailsActionSelected).toHaveBeenCalledWith({
      poolId: "CPOOL",
      protocol: "blend",
      assetCode: "USDC",
      activityType: PositionActivityType.DEPOSIT,
      action: "explorer",
    });
  });

  describe("Transaction details", () => {
    // Every screen view, so a record's details never count as the other
    // flow's.
    const detailsViews = () => (emitScreenViewed as Mock).mock.calls;

    // The same view Review and the receipt send for a withdrawal's details,
    // as mobile sends it from Activity too.
    it("reports a withdrawal's as the withdrawal details view, once", () => {
      renderList();

      fireEvent.click(screen.getAllByTestId("position-activity-row")[0]);
      expect(detailsViews()).toEqual([]);
      fireEvent.click(screen.getByTestId("earn-withdraw-details-btn"));

      expect(detailsViews()).toEqual([
        ["earn_withdraw_transaction_details", { flow: "earn" }],
      ]);
      expect(trackPositionActivityDetailsActionSelected).toHaveBeenCalledWith({
        poolId: "CPOOL",
        protocol: "blend",
        assetCode: "USDC",
        activityType: PositionActivityType.WITHDRAW,
        action: "transaction_details",
      });
    });

    // Deposit's own view, as Review and the receipt send it.
    it("reports a deposit's as the deposit details view, once", () => {
      renderList();

      fireEvent.click(screen.getAllByTestId("position-activity-row")[1]);
      expect(detailsViews()).toEqual([]);
      fireEvent.click(screen.getByTestId("earn-deposit-details-btn"));

      expect(detailsViews()).toEqual([
        ["earn_deposit_transaction_details", { flow: "earn" }],
      ]);
      expect(trackPositionActivityDetailsActionSelected).toHaveBeenCalledWith({
        poolId: "CPOOL",
        protocol: "blend",
        assetCode: "USDC",
        activityType: PositionActivityType.DEPOSIT,
        action: "transaction_details",
      });
    });
  });
});
