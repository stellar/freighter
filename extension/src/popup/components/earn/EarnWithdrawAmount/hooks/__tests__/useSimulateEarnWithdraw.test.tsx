import React from "react";
import { act, renderHook } from "@testing-library/react";
import { captureException } from "@sentry/browser";

import { TESTNET_NETWORK_DETAILS } from "@shared/constants/stellar";
import { BlendRequestType } from "@shared/helpers/soroban/blend";
import { RequestState } from "constants/request";
import { EarnWithdrawSeed } from "popup/ducks/earn";
import * as TransactionSubmission from "popup/ducks/transactionSubmission";
import { initialState as transactionSubmissionInitialState } from "popup/ducks/transactionSubmission";
import { readBlendReserveLiquidity } from "popup/helpers/blendLiquidity";
import {
  buildAndSimulateBlendWithdraw,
  UnexpectedWithdrawTransactionError,
} from "popup/helpers/blendWithdraw";
import { useScanTx } from "popup/helpers/blockaid";
import { setDevLiquidityMode } from "popup/helpers/devLiquiditySwitch";
import {
  getTestStore,
  liquidityRead,
  TEST_PUBLIC_KEY,
  Wrapper,
} from "popup/__testHelpers__";

import {
  ReviewTapResult,
  useSimulateEarnWithdraw,
} from "../useSimulateEarnWithdraw";

jest.mock("popup/helpers/blendWithdraw", () => ({
  ...jest.requireActual("popup/helpers/blendWithdraw"),
  buildAndSimulateBlendWithdraw: jest.fn(),
}));
jest.mock("popup/helpers/blendLiquidity", () => ({
  ...jest.requireActual("popup/helpers/blendLiquidity"),
  readBlendReserveLiquidity: jest.fn(),
}));
jest.mock("popup/helpers/blockaid", () => ({
  useScanTx: jest.fn(),
}));
jest.mock("@sentry/browser", () => ({
  captureException: jest.fn(),
}));
// The global mock returns keys as is, which would hide the token's code.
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
const POOL_ID = "CPOOL";
const ASSET_ID = "CUSDC";

/** Every Sentry report, with its level when it has one. */
const sentryReports = () => (captureException as jest.Mock).mock.calls;
/** A pool's own refusal: a warning, not an error. */
const reportedAsWarning = (reason: string) => [
  [`Failed to simulate an Earn withdrawal - ${reason}`, { level: "warning" }],
];

// 1,000 USDC of collateral and 500.1223 USDC supplied: 1,500.1223 in all.
const SEED: EarnWithdrawSeed = {
  publicKey: TEST_PUBLIC_KEY,
  network: TESTNET_NETWORK_DETAILS.network,
  poolId: POOL_ID,
  poolName: "Fixed Pool v2",
  assetId: ASSET_ID,
  code: "USDC",
  issuer: USDC_ISSUER,
  decimals: 7,
  collateralTokens: "10000000000",
  suppliedTokens: "5001223000",
  totalTokens: "15001223000",
  priceUsd: 1,
};

const PREPARED = "AAAA-prepared-withdrawal";
// 0.0546 XLM, about what a Blend submit's resources cost.
const SIMULATION = { minResourceFee: "546000" };
// The prepared envelope's resource fee, 15% above the simulation's: 0.06279
// XLM. It's what gets signed, so the fee checks and Review read it.
const RESOURCE_FEE = "627900";
const SCAN = { simulation: { status: "Success" } };
const PLENTY = liquidityRead(BigInt("1000000000000"));
// The pool can pay 280.1 USDC and offers 280: short of the 300 these taps ask
// for.
const SHORT = liquidityRead(BigInt("2800000000"), BigInt("2801000000"));
// The read offers 299.95 USDC, but the pool can still pay the 300 asked.
const ABOVE_OFFER = liquidityRead(BigInt("2999500000"), BigInt("3000000000"));

const TRY_LATER =
  "The pool can't process this withdrawal right now. Try again later.";
const SMALLER =
  "The pool can't process this withdrawal right now. Please try again with a smaller amount.";

const tap = (
  over: Partial<
    Parameters<ReturnType<typeof useSimulateEarnWithdraw>["reviewWithdraw"]>[0]
  > = {},
) => ({
  amount: "300",
  inclusionFee: "0.00001",
  timeout: 180,
  spendableXlmBeforeFee: "10",
  spendableXlm: "9.99999",
  isCurrent: () => true,
  ...over,
});

const mockScanTx = jest.fn();
const readMock = readBlendReserveLiquidity as jest.Mock;
const buildMock = buildAndSimulateBlendWithdraw as jest.Mock;

const renderSimulate = () =>
  renderHook(() => useSimulateEarnWithdraw({ seed: SEED }), {
    wrapper: ({ children }: { children: React.ReactNode }) => (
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
        {children}
      </Wrapper>
    ),
  });

const reviewWithdraw = async (params = tap()) => {
  const hook = renderSimulate();
  let result: ReviewTapResult | undefined;
  await act(async () => {
    result = await hook.result.current.reviewWithdraw(params);
  });
  return { result: result!, hook };
};

const savedSubmission = () => getTestStore()!.getState().transactionSubmission;

const expectNothingSaved = () => {
  expect(savedSubmission().transactionSimulation).toEqual(
    transactionSubmissionInitialState.transactionSimulation,
  );
  expect(savedSubmission().transactionData.amount).toBe(
    transactionSubmissionInitialState.transactionData.amount,
  );
};

describe("useSimulateEarnWithdraw", () => {
  let saveSimulation: jest.SpyInstance;

  beforeEach(() => {
    saveSimulation = jest.spyOn(TransactionSubmission, "saveSimulation");
    (useScanTx as jest.Mock).mockReturnValue({ scanTx: mockScanTx });
    mockScanTx.mockResolvedValue(SCAN);
    readMock.mockResolvedValue(PLENTY);
    buildMock.mockResolvedValue({
      preparedTransaction: PREPARED,
      resourceFee: RESOURCE_FEE,
      simulationResponse: SIMULATION,
    });
  });
  afterEach(() => {
    jest.clearAllMocks();
    jest.restoreAllMocks();
  });

  it("asks for XLM before reading anything when none is left for the fee", async () => {
    const { result } = await reviewWithdraw(
      tap({ spendableXlmBeforeFee: "0" }),
    );

    expect(result).toEqual({ kind: "needs_xlm", reason: "no_xlm" });
    expect(readMock).not.toHaveBeenCalled();
    expect(buildMock).not.toHaveBeenCalled();
  });

  it("opens the warning, with what the read offers, without building when the pool can't pay the amount now", async () => {
    readMock.mockResolvedValue(SHORT);

    const { result } = await reviewWithdraw();

    expect(readMock).toHaveBeenCalledWith({
      poolId: POOL_ID,
      assetId: ASSET_ID,
      publicKey: TEST_PUBLIC_KEY,
      networkDetails: TESTNET_NETWORK_DETAILS,
    });
    expect(result).toEqual({ kind: "warning", available: SHORT.available });
    expect(buildMock).not.toHaveBeenCalled();
    expectNothingSaved();
  });

  // What the app offers sits a margin below what the pool can pay, and an
  // amount in between still fits.
  it("builds, and saves it for Review, when the read offers less than the amount but the pool can still pay it", async () => {
    readMock.mockResolvedValue(ABOVE_OFFER);

    const { result } = await reviewWithdraw();

    expect(buildMock).toHaveBeenCalledTimes(1);
    expect(result).toEqual({ kind: "ready" });
    expect(savedSubmission().transactionSimulation.preparedTransaction).toBe(
      PREPARED,
    );
  });

  it("builds when the read can't tell what the pool holds", async () => {
    readMock.mockResolvedValue(null);

    const { result } = await reviewWithdraw();

    expect(buildMock).toHaveBeenCalledTimes(1);
    expect(result).toEqual({ kind: "ready" });
  });

  it("saves the builder's own transaction, scanned", async () => {
    const { result, hook } = await reviewWithdraw();

    expect(result).toEqual({ kind: "ready" });
    // Scanned as the deposit is: the prepared envelope, with no dApp behind it.
    expect(mockScanTx).toHaveBeenCalledWith(
      PREPARED,
      "internal",
      TESTNET_NETWORK_DETAILS,
    );
    expect(saveSimulation).toHaveBeenCalledWith({
      preparedTransaction: PREPARED,
      response: SIMULATION,
    });
    expect(savedSubmission().transactionSimulation).toEqual({
      preparedTransaction: PREPARED,
      response: SIMULATION,
    });
    expect(hook.result.current.simulationState).toEqual({
      state: RequestState.SUCCESS,
      error: null,
      data: {
        transactionXdr: PREPARED,
        scanResult: SCAN,
        inclusionFee: "0.00001",
        resourceFee: "0.06279",
      },
    });
  });

  it("leaves the stored amount as the user typed it while the tap ran", async () => {
    // A keystroke that keeps the value ("100" to "100.") doesn't end the tap;
    // the tap must not write its starting amount back over it.
    buildMock.mockImplementation(async () => {
      getTestStore()!.dispatch(TransactionSubmission.saveAmount("100."));
      return {
        preparedTransaction: PREPARED,
        resourceFee: RESOURCE_FEE,
        simulationResponse: SIMULATION,
      };
    });

    const { result } = await reviewWithdraw(tap({ amount: "100" }));

    expect(result).toEqual({ kind: "ready" });
    expect(savedSubmission().transactionData.amount).toBe("100.");
  });

  it("asks for XLM, and saves nothing, when the fee isn't covered", async () => {
    // 0.06 XLM left: enough for the simulation's 0.0546 XLM, short of the
    // 0.06279 XLM the envelope declares.
    const { result, hook } = await reviewWithdraw(
      tap({ spendableXlm: "0.06" }),
    );

    expect(result).toEqual({ kind: "needs_xlm", reason: "fee_not_covered" });
    expect(saveSimulation).not.toHaveBeenCalled();
    expectNothingSaved();
    expect(hook.result.current.simulationState.data).toBeNull();
  });

  it("is ready when the spendable XLM covers the envelope's fee exactly", async () => {
    const { result } = await reviewWithdraw(tap({ spendableXlm: "0.06279" }));

    expect(result).toEqual({ kind: "ready" });
  });

  it("opens the warning when the pool refuses and a fresh read is short", async () => {
    const message = "HostError: Error(Contract, #1207)";
    readMock.mockResolvedValueOnce(PLENTY).mockResolvedValueOnce(SHORT);
    buildMock.mockRejectedValue(new Error(message));

    const { result } = await reviewWithdraw();

    expect(readMock).toHaveBeenCalledTimes(2);
    expect(result).toEqual({
      kind: "warning",
      available: SHORT.available,
      simulationFailed: message,
    });
    // A contract code is the pool's answer: a warning, not a fault.
    expect(sentryReports()).toEqual(reportedAsWarning(message));
    expectNothingSaved();
  });

  it.each([
    ["can't tell what the pool holds", null],
    ["shows enough", PLENTY],
    // Compared as the first read is: with what the pool can pay.
    ["offers less, though the pool can still pay it", ABOVE_OFFER],
  ])(
    "asks for a smaller amount when the pool refuses and a fresh read %s",
    async (_label, fresh) => {
      const message = "HostError: Error(Contract, #1207)";
      readMock.mockResolvedValueOnce(PLENTY).mockResolvedValueOnce(fresh);
      buildMock.mockRejectedValue(new Error(message));

      const { result } = await reviewWithdraw();

      expect(result).toEqual({
        kind: "failed",
        message: SMALLER,
        simulationFailed: message,
      });
      expect(sentryReports()).toEqual(reportedAsWarning(message));
    },
  );

  it("asks to add the token when its trustline is missing", async () => {
    const message = "HostError: Error(Contract, #13)";
    buildMock.mockRejectedValue(new Error(message));

    const { result } = await reviewWithdraw();

    expect(result).toEqual({
      kind: "failed",
      message: "Add USDC to your wallet to withdraw it.",
      simulationFailed: message,
    });
    expect(sentryReports()).toEqual(reportedAsWarning(message));
  });

  it("refuses a prepared transaction that isn't the one built, and reports it", async () => {
    buildMock.mockRejectedValue(new UnexpectedWithdrawTransactionError());

    const { result, hook } = await reviewWithdraw();

    expect(result).toEqual({
      kind: "failed",
      message: TRY_LATER,
      simulationFailed: "unexpected_transaction",
    });
    // The guard's refusal is a fault: an error.
    expect(sentryReports()).toEqual([
      [
        "Failed to simulate an Earn withdrawal - The prepared withdrawal is not the transaction that was built",
      ],
    ]);
    expect(mockScanTx).not.toHaveBeenCalled();
    expect(saveSimulation).not.toHaveBeenCalled();
    expectNothingSaved();
    expect(hook.result.current.simulationState.state).toBe(RequestState.ERROR);
  });

  it("says to try again later for any other failure, and reports it", async () => {
    // The account in the reason is scrubbed before it's reported anywhere.
    const message = `Failed to fetch for ${TEST_PUBLIC_KEY}`;
    buildMock.mockRejectedValue(new Error(message));

    const { result } = await reviewWithdraw();

    expect(result).toEqual({
      kind: "failed",
      message: TRY_LATER,
      simulationFailed: "Failed to fetch for G***",
    });
    // Without a contract code it's a fault: an error.
    expect(sentryReports()).toEqual([
      ["Failed to simulate an Earn withdrawal - Failed to fetch for G***"],
    ]);
  });

  it("saves nothing once the amount has changed", async () => {
    let isCurrent = true;
    buildMock.mockImplementation(async () => {
      // The user edits the amount while the withdrawal builds.
      isCurrent = false;
      return {
        preparedTransaction: PREPARED,
        resourceFee: RESOURCE_FEE,
        simulationResponse: SIMULATION,
      };
    });

    const { result } = await reviewWithdraw(
      tap({ isCurrent: () => isCurrent }),
    );

    expect(result).toEqual({ kind: "stale" });
    expect(saveSimulation).not.toHaveBeenCalled();
    expectNothingSaved();
  });

  it("still reports a failed simulation once the amount has changed", async () => {
    const message = "HostError: Error(Contract, #1207)";
    let isCurrent = true;
    buildMock.mockImplementation(async () => {
      isCurrent = false;
      throw new Error(message);
    });

    const { result } = await reviewWithdraw(
      tap({ isCurrent: () => isCurrent }),
    );

    expect(result).toEqual({ kind: "stale", simulationFailed: message });
    expect(sentryReports()).toEqual(reportedAsWarning(message));
  });

  describe("the requests it builds", () => {
    const builtRequests = () => buildMock.mock.calls[0][0].requests;

    it("builds for the seed's pool and token, with the fee and timeout given", async () => {
      await reviewWithdraw();

      expect(buildMock).toHaveBeenCalledWith(
        expect.objectContaining({
          publicKey: TEST_PUBLIC_KEY,
          poolId: POOL_ID,
          assetId: ASSET_ID,
          networkDetails: TESTNET_NETWORK_DETAILS,
          transactionFee: "0.00001",
          transactionTimeout: 180,
        }),
      );
    });

    it("takes collateral first, then the rest, for an amount as typed", async () => {
      await reviewWithdraw(tap({ amount: "1,234.5" }));

      expect(builtRequests()).toEqual([
        {
          requestType: BlendRequestType.WithdrawCollateral,
          amount: BigInt("10000000000"),
        },
        {
          requestType: BlendRequestType.Withdraw,
          amount: BigInt("2345000000"),
        },
      ]);
    });

    it("asks a little over each bucket for the whole position", async () => {
      await reviewWithdraw(tap({ amount: "1500.1223" }));

      expect(builtRequests()).toEqual([
        {
          requestType: BlendRequestType.WithdrawCollateral,
          amount: BigInt("10050000000"),
        },
        {
          requestType: BlendRequestType.Withdraw,
          amount: BigInt("5026229115"),
        },
      ]);
    });
  });

  // Dev builds only: the Debug page's switch shapes the tap's reads, and can
  // stand in for the pool refusing the simulation. Off, every test above
  // runs as it always did.
  describe("with the dev liquidity switch", () => {
    afterEach(() => {
      setDevLiquidityMode("off");
    });

    it("opens the warning with half the amount, building nothing, under drops_at_review", async () => {
      setDevLiquidityMode("drops_at_review");

      const { result } = await reviewWithdraw();

      // Half the 300 asked, though the real read has plenty.
      expect(result).toEqual({
        kind: "warning",
        available: BigInt("1500000000"),
      });
      expect(buildMock).not.toHaveBeenCalled();
      expectNothingSaved();
    });

    it("opens the warning with half the position for an amount above it, under limited", async () => {
      setDevLiquidityMode("limited");

      const { result } = await reviewWithdraw(tap({ amount: "1000" }));

      // Half of 1,500.1223 USDC: short of the 1,000 asked.
      expect(result).toEqual({
        kind: "warning",
        available: BigInt("7500611500"),
      });
      expect(buildMock).not.toHaveBeenCalled();
    });

    it("refuses the simulation as the pool's #1207 without building, and asks for a smaller amount, under refused_at_review", async () => {
      setDevLiquidityMode("refused_at_review");
      // Real reads short of the amount: the switch's reads say nothing, so
      // neither the tap nor the read after the refusal opens the warning.
      readMock.mockResolvedValue(SHORT);

      const { result, hook } = await reviewWithdraw();

      expect(result).toEqual({
        kind: "failed",
        message: SMALLER,
        simulationFailed: "HostError: Error(Contract, #1207)",
      });
      expect(buildMock).not.toHaveBeenCalled();
      expect(mockScanTx).not.toHaveBeenCalled();
      // The tap's read and the read after the refusal.
      expect(readMock).toHaveBeenCalledTimes(2);
      // Reported as the pool's own answer would be: a warning.
      expect(sentryReports()).toEqual(
        reportedAsWarning("HostError: Error(Contract, #1207)"),
      );
      expectNothingSaved();
      expect(hook.result.current.simulationState.state).toBe(
        RequestState.ERROR,
      );
    });
  });
});
