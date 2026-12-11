import React from "react";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Account, TransactionBuilder } from "stellar-sdk";

import { MAINNET_NETWORK_DETAILS, NETWORKS } from "@shared/constants/stellar";
import { BLEND_FIXED_POOL_IDS } from "@shared/constants/blend";
import {
  BlendRequestType,
  buildBlendRequestScVal,
  buildBlendSubmitOp,
} from "@shared/helpers/soroban/blend";
import { RequestState, State } from "constants/request";
import { SimulateTxData } from "types/transactions";
import { EarnReview } from "popup/components/earn/EarnReview";
import { initialState as transactionSubmissionInitialState } from "popup/ducks/transactionSubmission";
import { Wrapper } from "popup/__testHelpers__";

// The global mock returns keys as is, which would hide the figures and the
// pool's name this checks.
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

const TEST_PUBLIC_KEY =
  "GBNZILSTVQZ4R7IKQDGHYGY2QXL5QOFJYQMXPKWRRM5PAV7Y4M67AQUA";
const POOL_ID = BLEND_FIXED_POOL_IDS[NETWORKS.PUBLIC]!;
const USDC_SAC = "CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75";

// Mainnet throughout, as in the Blockaid tests: the verdict and the
// unable-to-scan banner are mainnet-only, and the warning state has to keep
// both away.
const { networkPassphrase } = MAINNET_NETWORK_DETAILS;

// A real envelope, since the review parses it for its details pane.
const buildWithdrawXdr = () =>
  new TransactionBuilder(new Account(TEST_PUBLIC_KEY, "1"), {
    fee: "100",
    networkPassphrase,
  })
    .addOperation(
      buildBlendSubmitOp({
        poolId: POOL_ID,
        publicKey: TEST_PUBLIC_KEY,
        requests: [
          buildBlendRequestScVal({
            assetId: USDC_SAC,
            amount: "5000000000",
            requestType: BlendRequestType.WithdrawCollateral,
            networkPassphrase,
          }),
        ],
        networkPassphrase,
      }),
    )
    .setTimeout(180)
    .build()
    .toXDR();

const BENIGN_SCAN = { validation: { result_type: "Benign" } };
const MALICIOUS_SCAN = { validation: { result_type: "Malicious" } };

const built = (scanResult: unknown = BENIGN_SCAN) =>
  ({
    state: RequestState.SUCCESS,
    data: {
      transactionXdr: buildWithdrawXdr(),
      scanResult,
      inclusionFee: "0.00001",
      resourceFee: "0.0546",
    },
    error: null,
  }) as unknown as State<SimulateTxData, string>;

const NOTHING_BUILT: State<SimulateTxData, string> = {
  state: RequestState.IDLE,
  data: null,
  error: null,
};

const LIMITED = {
  availableText: "280.00",
  totalText: "500.00",
  isUnavailable: false,
};

type ReviewProps = React.ComponentProps<typeof EarnReview>;

const renderReview = (props: Partial<ReviewProps> = {}) => {
  const handlers = {
    onCancel: jest.fn(),
    onConfirm: jest.fn(),
    onEditSettings: jest.fn(),
    onTransactionDetailsOpen: jest.fn(),
  };
  render(
    <Wrapper
      routes={["/"]}
      state={{
        settings: { networkDetails: MAINNET_NETWORK_DETAILS },
        transactionSubmission: { ...transactionSubmissionInitialState },
      }}
    >
      <EarnReview
        variant="withdraw"
        poolName="Fixed v2"
        assetCode="USDC"
        assetIssuer={USDC_SAC}
        assetIcon={null}
        amount="500"
        amountUsd="500.02"
        apy={null}
        currentPosition="500"
        currentPositionUsd="500.02"
        simulationState={built()}
        isBuildCurrent
        networkDetails={MAINNET_NETWORK_DETAILS}
        {...handlers}
        {...props}
      />
    </Wrapper>,
  );
  return handlers;
};

/* eslint-disable no-bitwise */
const isBefore = (first: HTMLElement, second: HTMLElement) =>
  Boolean(
    first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING,
  );
/* eslint-enable no-bitwise */

describe("EarnReview, withdrawing", () => {
  it("reviews the withdrawal from its pool, then the token, then the position", async () => {
    const { onConfirm } = renderReview();

    const review = screen.getByTestId("earn-review");
    expect(review).toHaveTextContent("Review withdraw");
    expect(review).toHaveTextContent("You are withdrawing");
    expect(review).not.toHaveTextContent("Review deposit");

    const pool = screen.getByTestId("earn-review-pool");
    expect(pool).toHaveTextContent("Fixed v2 Pool");
    expect(pool.previousElementSibling).toHaveTextContent("From");
    const amount = screen.getByTestId("earn-review-amount");
    expect(amount).toHaveTextContent("500.00 USDC");
    expect(screen.getByTestId("earn-review-amount-usd")).toHaveTextContent(
      "$500.02",
    );
    expect(isBefore(pool, amount)).toBe(true);

    expect(screen.getByTestId("earn-review-position")).toHaveTextContent(
      "500.00 → 0.00 USDC",
    );
    expect(screen.queryByTestId("earn-review-apy")).not.toBeInTheDocument();
    expect(screen.queryByTestId("earn-review-monthly")).not.toBeInTheDocument();
    expect(screen.queryByTestId("earn-review-yearly")).not.toBeInTheDocument();

    expect(screen.getByTestId("earn-review-cancel")).toHaveTextContent(
      "Cancel",
    );
    const confirm = screen.getByTestId("earn-review-confirm");
    expect(confirm).toBeEnabled();
    await userEvent.click(confirm);
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it("keeps Confirm off while the staged build isn't the current one", () => {
    renderReview({ isBuildCurrent: false });

    expect(screen.getByTestId("earn-review-confirm")).toBeDisabled();
  });

  it("subtracts a part of the position, and never reads below zero", () => {
    renderReview({ currentPosition: "500.1223", amount: "280" });
    expect(screen.getByTestId("earn-review-position")).toHaveTextContent(
      "500.1223 → 220.1223 USDC",
    );
  });

  it("reads zero after an amount above the position", () => {
    renderReview({ currentPosition: "500", amount: "500.5" });
    expect(screen.getByTestId("earn-review-position")).toHaveTextContent(
      "500.00 → 0.00 USDC",
    );
  });

  it("leaves the fiat line out for a token with no price", () => {
    renderReview({ amountUsd: null, currentPositionUsd: null });

    expect(screen.getByTestId("earn-review-amount")).toHaveTextContent(
      "500.00 USDC",
    );
    expect(
      screen.queryByTestId("earn-review-amount-usd"),
    ).not.toBeInTheDocument();
    // Not the deposit's "--" either.
    expect(screen.getByTestId("earn-review")).not.toHaveTextContent("--");
  });

  it("shows the transaction's Blockaid verdict, as a deposit does", () => {
    renderReview({ simulationState: built(MALICIOUS_SCAN) });

    expect(
      screen.getByTestId("earn-review-blockaid-warning"),
    ).toHaveTextContent("This transaction was flagged as malicious");
  });

  it("reports the details pane as it opens, then shows it", async () => {
    const { onTransactionDetailsOpen } = renderReview();
    expect(onTransactionDetailsOpen).not.toHaveBeenCalled();

    await userEvent.click(screen.getByTestId("earn-review-details-btn"));

    expect(onTransactionDetailsOpen).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("earn-review-details-pane")).toBeInTheDocument();
  });

  describe("in its warning state", () => {
    it("says how much is left to withdraw, and links to why it's limited", () => {
      renderReview({ liquidityAlert: LIMITED });

      expect(
        screen.getByTestId("earn-review-liquidity-alert-title"),
      ).toHaveTextContent("Available liquidity changed");
      const body = screen.getByTestId("earn-review-liquidity-alert-body");
      expect(body).toHaveTextContent(
        "Only 280.00 USDC is available to withdraw right now. Please try a smaller amount.",
      );
      // The link sits on its own line, under the body.
      const link = screen.getByTestId("earn-review-liquidity-alert-link");
      expect(link).toHaveTextContent("Why is my withdrawal limited?");
      expect(body).not.toContainElement(link);
    });

    it("asks why nothing can be withdrawn when none is left", () => {
      renderReview({
        liquidityAlert: {
          ...LIMITED,
          availableText: "0.00",
          isUnavailable: true,
        },
      });

      expect(
        screen.getByTestId("earn-review-liquidity-alert-body"),
      ).toHaveTextContent("Only 0.00 USDC is available to withdraw right now.");
      expect(
        screen.getByTestId("earn-review-liquidity-alert-link"),
      ).toHaveTextContent("Why can't I withdraw?");
    });

    it("has nothing to confirm, and offers Back to edit as the way on", async () => {
      // A build from an earlier tap is still staged, and flagged: none of it
      // belongs to this review.
      const { onCancel, onConfirm, onEditSettings } = renderReview({
        liquidityAlert: LIMITED,
        simulationState: built(MALICIOUS_SCAN),
      });

      const confirm = screen.getByTestId("earn-review-confirm");
      expect(confirm).toBeDisabled();
      await userEvent.click(confirm);
      expect(onConfirm).not.toHaveBeenCalled();

      const back = screen.getByTestId("earn-review-cancel");
      expect(back).toHaveTextContent("Back to edit");
      expect(back).toHaveClass("Button--secondary");
      await userEvent.click(back);
      expect(onCancel).toHaveBeenCalledTimes(1);

      expect(
        screen.queryByTestId("earn-review-details-btn"),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByTestId("earn-review-blockaid-warning"),
      ).not.toBeInTheDocument();
      expect(back.parentElement?.className).not.toMatch(
        /cancel-(malicious|caution)/,
      );

      // The gear stays.
      await userEvent.click(screen.getByTestId("earn-review-settings-btn"));
      expect(onEditSettings).toHaveBeenCalledTimes(1);
    });

    it("shows no scan banner with nothing built", () => {
      renderReview({
        liquidityAlert: LIMITED,
        simulationState: NOTHING_BUILT,
      });

      expect(screen.getByTestId("earn-review")).toBeInTheDocument();
      expect(
        screen.queryByTestId("earn-review-blockaid-warning"),
      ).not.toBeInTheDocument();
      expect(screen.getByTestId("earn-review-confirm")).toBeDisabled();
    });

    it("explains the limit in place of the review, with both figures, and Got it returns", async () => {
      renderReview({ liquidityAlert: LIMITED });

      await userEvent.click(screen.getByTestId("earn-review-liquidity-alert"));

      const sheet = screen.getByTestId("withdraw-info-sheet-limited");
      expect(sheet).toHaveClass("InfoSheet--inline");
      expect(sheet.closest(".SlideupModal")).toBeNull();
      expect(screen.queryByTestId("earn-review")).not.toBeInTheDocument();
      expect(
        within(sheet).getByTestId("withdraw-info-sheet-total"),
      ).toHaveTextContent("500.00 USDC");
      expect(
        within(sheet).getByTestId("withdraw-info-sheet-available"),
      ).toHaveTextContent("280.00 USDC");

      await userEvent.click(screen.getByTestId("withdraw-info-sheet-action"));

      expect(screen.getByTestId("earn-review")).toBeInTheDocument();
      expect(
        screen.getByTestId("earn-review-liquidity-alert"),
      ).toBeInTheDocument();
    });

    it("explains why none is left when none is", async () => {
      renderReview({
        liquidityAlert: {
          ...LIMITED,
          availableText: "0.00",
          isUnavailable: true,
        },
      });

      await userEvent.click(screen.getByTestId("earn-review-liquidity-alert"));

      expect(
        screen.getByTestId("withdraw-info-sheet-available"),
      ).toHaveTextContent("0.00 USDC");
      expect(
        screen.getByTestId("withdraw-info-sheet-unavailable"),
      ).toBeInTheDocument();
    });

    it("reports each tap that opens the explanation, once", async () => {
      const onInfoOpen = jest.fn();
      renderReview({ liquidityAlert: { ...LIMITED, onInfoOpen } });
      expect(onInfoOpen).not.toHaveBeenCalled();

      await userEvent.click(screen.getByTestId("earn-review-liquidity-alert"));
      expect(onInfoOpen).toHaveBeenCalledTimes(1);

      await userEvent.click(screen.getByTestId("withdraw-info-sheet-action"));
      expect(onInfoOpen).toHaveBeenCalledTimes(1);

      await userEvent.click(screen.getByTestId("earn-review-liquidity-alert"));
      expect(onInfoOpen).toHaveBeenCalledTimes(2);
    });
  });
});

describe("EarnReview, depositing", () => {
  it("still reads the token, then the pool it goes to, with the earnings rows", () => {
    renderReview({
      variant: undefined,
      apy: 0.05,
      amount: "100",
      currentPosition: "500",
    });

    const review = screen.getByTestId("earn-review");
    expect(review).toHaveTextContent("Review deposit");
    expect(review).toHaveTextContent("You are depositing");

    const amount = screen.getByTestId("earn-review-amount");
    const pool = screen.getByTestId("earn-review-pool");
    expect(pool).toHaveTextContent("Fixed v2 Pool");
    expect(pool.previousElementSibling).toHaveTextContent("To");
    expect(isBefore(amount, pool)).toBe(true);

    expect(screen.getByTestId("earn-review-position")).toHaveTextContent(
      "500.00 → 600.00 USDC",
    );
    expect(screen.getByTestId("earn-review-apy")).toBeInTheDocument();
    expect(screen.getByTestId("earn-review-monthly")).toBeInTheDocument();
    expect(screen.getByTestId("earn-review-yearly")).toBeInTheDocument();
  });

  it("still says -- for a deposit of a token with no price", () => {
    renderReview({ variant: undefined, amountUsd: null });

    expect(screen.getByTestId("earn-review-amount-usd")).toHaveTextContent(
      "--",
    );
  });
});
