import React from "react";
import { act, renderHook, waitFor } from "@testing-library/react";
import { captureException } from "@sentry/browser";
import { StrKey } from "stellar-sdk";

import { WalletType } from "@shared/constants/hardwareWallet";
import { BLEND_FIXED_POOL_IDS } from "@shared/constants/blend";
import { NETWORKS, TESTNET_NETWORK_DETAILS } from "@shared/constants/stellar";
import { BlendRequestType } from "@shared/helpers/soroban/blend";
import { RequestState } from "constants/request";
import * as ConfirmationPriceSnapshot from "helpers/confirmationPriceSnapshot";
import { emitMetric } from "helpers/metrics";
import { EarnWithdrawSeed } from "popup/ducks/earn";
import { initialState as transactionSubmissionInitialState } from "popup/ducks/transactionSubmission";
import { readBlendReserveLiquidity } from "popup/helpers/blendLiquidity";
import {
  buildAndSimulateBlendWithdraw,
  UnexpectedWithdrawTransactionError,
} from "popup/helpers/blendWithdraw";
import { setDevLiquidityMode } from "popup/helpers/devLiquiditySwitch";
import {
  getTestStore,
  liquidityRead,
  TEST_PUBLIC_KEY,
  Wrapper,
} from "popup/__testHelpers__";

import {
  useSubmitEarnWithdraw,
  WithdrawOutcome,
} from "../useSubmitEarnWithdraw";

const USDC_ISSUER = "GCK3D3V2XNLLKRFGFFFDEJXA4O2J4X36HET2FE446AV3M4U7DPHO3PEM";

// Two distinguishable envelopes, so the assertions can tell "what the flow was
// handed" apart from "what in-page signing produced".
const HW_SIGNED_XDR = "AAAA-signed-by-device";
const SOFTWARE_SIGNED_XDR = "AAAA-signed-in-page";
const UNSIGNED_XDR = "AAAA-unsigned";

// 1,000 USDC, all of it collateral.
const SEED: EarnWithdrawSeed = {
  publicKey: TEST_PUBLIC_KEY,
  network: TESTNET_NETWORK_DETAILS.network,
  poolId: BLEND_FIXED_POOL_IDS[NETWORKS.TESTNET]!,
  poolName: "Fixed Pool v2",
  assetId: StrKey.encodeContract(Buffer.alloc(32, 1)),
  code: "USDC",
  issuer: USDC_ISSUER,
  decimals: 7,
  collateralTokens: "10000000000",
  suppliedTokens: "0",
  totalTokens: "10000000000",
  priceUsd: 1,
};

// The fee the confirmed withdrawal was built with, and the timeout saved with
// it. Neither is the store's default (no fee saved, 180 s), so the
// re-simulation's arguments show where they came from.
const CONFIRMED_FEE = "0.0123";
const SAVED_TIMEOUT = 300;

// A failed contract call: the network says only that it trapped.
const TRAPPED = { transaction: "tx_failed", operations: ["function_trapped"] };
// The pool can pay 280.1 USDC and offers 280: short of the 500 these
// withdrawals confirm.
const SHORT = liquidityRead(BigInt("2800000000"), BigInt("2801000000"));
// Exactly the 500 confirmed.
const EXACT = liquidityRead(BigInt("5000000000"));
// The read offers 499.95 USDC, but the pool can still pay the 500 confirmed.
const ABOVE_OFFER = liquidityRead(BigInt("4999500000"), BigInt("5000000000"));
const UTIL_RATE_ERROR = "HostError: Error(Contract, #1207)";

const FAILED: WithdrawOutcome = { status: "failed", isLiquidityFailure: false };

const mockSignSoroban = jest.fn();
const mockGetTokenPrices = jest.fn();
const mockFetchBalances = jest.fn();
const mockFetch = jest.fn();

jest.mock("@shared/api/internal", () => ({
  ...jest.requireActual("@shared/api/internal"),
  signFreighterSorobanTransaction: (...args: unknown[]) =>
    mockSignSoroban(...args),
  getTokenPrices: (...args: unknown[]) => mockGetTokenPrices(...args),
}));

jest.mock("helpers/hooks/useGetBalances", () => ({
  ...jest.requireActual("helpers/hooks/useGetBalances"),
  useGetBalances: () => ({ fetchData: mockFetchBalances }),
}));

jest.mock("helpers/metrics", () => ({
  ...jest.requireActual("helpers/metrics"),
  emitMetric: jest.fn(),
  emitScreenViewed: jest.fn(),
}));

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

const readMock = readBlendReserveLiquidity as jest.Mock;
const buildMock = buildAndSimulateBlendWithdraw as jest.Mock;

const submittedXdrs = () =>
  mockFetch.mock.calls
    .filter(([url]) => String(url).includes("/submit-tx"))
    .map(([, options]) => JSON.parse(options.body).signed_xdr);

const answerSubmit = (isOk: boolean) =>
  mockFetch.mockImplementation((url: string) =>
    Promise.resolve(
      String(url).includes("/submit-tx")
        ? {
            ok: isOk,
            json: () =>
              Promise.resolve(
                isOk
                  ? { status: "PENDING", hash: "abc123" }
                  : { extras: { result_codes: {} } },
              ),
          }
        : { ok: true, json: () => Promise.resolve({}) },
    ),
  );

/** The network refused the withdrawal with these result codes. */
const refuseSubmit = (resultCodes: {
  transaction: string;
  operations?: string[];
}) =>
  mockFetch.mockImplementation((url: string) =>
    Promise.resolve(
      String(url).includes("/submit-tx")
        ? {
            ok: false,
            json: () =>
              Promise.resolve({ extras: { result_codes: resultCodes } }),
          }
        : { ok: true, json: () => Promise.resolve({}) },
    ),
  );

/**
 * A submission that has left but not landed. Resolve the returned deferred to
 * settle it.
 */
const holdSubmission = () => {
  let settle: (value: unknown) => void = () => {};
  mockFetch.mockImplementation((url: string) =>
    String(url).includes("/submit-tx")
      ? new Promise((resolve) => {
          settle = resolve;
        })
      : Promise.resolve({ ok: true, json: () => Promise.resolve({}) }),
  );
  return {
    succeed: () =>
      settle({
        ok: true,
        json: () => Promise.resolve({ status: "PENDING", hash: "abc123" }),
      }),
    refuse: () =>
      settle({
        ok: false,
        json: () =>
          Promise.resolve({
            extras: { result_codes: { transaction: "tx_bad_seq" } },
          }),
      }),
  };
};

// What a hardware wallet leaves behind: HardwareSign writes the signed
// envelope over the prepared transaction before the flow submits it.
const renderSubmit = ({
  seed = SEED,
  amount = "500",
  hardwareWalletType = WalletType.NONE,
  preparedTransaction = UNSIGNED_XDR,
}: {
  seed?: EarnWithdrawSeed;
  amount?: string;
  hardwareWalletType?: WalletType;
  preparedTransaction?: string;
} = {}) =>
  renderHook(
    () => useSubmitEarnWithdraw({ seed, amount, fee: CONFIRMED_FEE }),
    {
      wrapper: ({ children }: { children: React.ReactNode }) => (
        <Wrapper
          routes={["/"]}
          state={{
            auth: {
              allAccounts: [{ publicKey: TEST_PUBLIC_KEY, hardwareWalletType }],
              publicKey: TEST_PUBLIC_KEY,
              bipPath: "44'/148'/0'",
            },
            settings: {
              networkDetails: TESTNET_NETWORK_DETAILS,
              isHashSigningEnabled: false,
            },
            transactionSubmission: {
              ...transactionSubmissionInitialState,
              transactionData: {
                ...transactionSubmissionInitialState.transactionData,
                transactionTimeout: SAVED_TIMEOUT,
              },
              transactionSimulation: { response: null, preparedTransaction },
            },
          }}
        >
          {children}
        </Wrapper>
      ),
    },
  );

const submitWithdraw = async (
  hook: ReturnType<typeof renderSubmit>,
  xdr = UNSIGNED_XDR,
) => {
  let outcome: WithdrawOutcome | undefined;
  await act(async () => {
    outcome = await hook.result.current.submitWithdraw(xdr);
  });
  return outcome!;
};

const expectNoRead = () => {
  expect(readMock).not.toHaveBeenCalled();
  expect(buildMock).not.toHaveBeenCalled();
};

/**
 * A fault in the shared steps, which throw nothing by design: the price fetch
 * throws as it starts, once the withdrawal is signed and before it's
 * submitted, with the token's issuer in its message. Restore the returned spy
 * once the withdrawal ends.
 */
const breakSharedSteps = () =>
  jest
    .spyOn(ConfirmationPriceSnapshot, "startConfirmationPriceSnapshot")
    .mockImplementationOnce(() => {
      throw new Error(`No price source for USDC:${USDC_ISSUER}`);
    });

describe("useSubmitEarnWithdraw", () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    jest.clearAllMocks();
    mockGetTokenPrices.mockResolvedValue({});
    mockSignSoroban.mockResolvedValue({
      signedTransaction: SOFTWARE_SIGNED_XDR,
    });
    mockFetchBalances.mockResolvedValue({ balances: {} });
    answerSubmit(true);
    global.fetch = mockFetch as unknown as typeof global.fetch;
  });

  afterAll(() => {
    global.fetch = originalFetch;
  });

  it("signs in the popup and submits once for a software wallet", async () => {
    const hook = renderSubmit();

    const outcome = await submitWithdraw(hook);

    expect(mockSignSoroban).toHaveBeenCalledTimes(1);
    expect(submittedXdrs()).toEqual([SOFTWARE_SIGNED_XDR]);
    expect(outcome).toEqual({
      status: "success",
      hash: "abc123",
      signedXdr: SOFTWARE_SIGNED_XDR,
    });
    expect(hook.result.current.state).toEqual({
      state: RequestState.SUCCESS,
      data: outcome,
      error: null,
    });
  });

  it("submits the device-signed envelope without signing again", async () => {
    // The `xdr` handed over predates the device's signature; the signed
    // envelope is the one HardwareSign wrote to the store.
    const outcome = await submitWithdraw(
      renderSubmit({
        hardwareWalletType: WalletType.LEDGER,
        preparedTransaction: HW_SIGNED_XDR,
      }),
    );

    expect(mockSignSoroban).not.toHaveBeenCalled();
    expect(submittedXdrs()).toEqual([HW_SIGNED_XDR]);
    expect(outcome).toEqual(
      expect.objectContaining({ status: "success", signedXdr: HW_SIGNED_XDR }),
    );
  });

  it("refreshes the balances once the withdrawal lands", async () => {
    await submitWithdraw(renderSubmit());

    expect(mockFetchBalances).toHaveBeenCalledWith(
      TEST_PUBLIC_KEY,
      false,
      TESTNET_NETWORK_DETAILS,
      false,
    );
  });

  describe("once the withdrawal lands", () => {
    const NOW = 1_765_400_000_000;
    let now: jest.SpyInstance;

    beforeEach(() => {
      now = jest.spyOn(Date, "now").mockReturnValue(NOW);
    });

    afterEach(() => {
      now.mockRestore();
    });

    // Positions trail the ledger, so the withdrawal hands Home what to wait
    // for: the position shown (500) less half the amount (500), for 30 s.
    it("tells Home which withdrawal to wait for, before refreshing the balances", async () => {
      const awaitedChange = () =>
        getTestStore()!.getState().earn.awaitedPositionChange;
      const awaitedAtRefresh: unknown[] = [];
      mockFetchBalances.mockImplementation(() => {
        awaitedAtRefresh.push(awaitedChange());
        return Promise.resolve({ balances: {} });
      });

      await submitWithdraw(
        renderSubmit({
          seed: {
            ...SEED,
            collateralTokens: "5000000000",
            totalTokens: "5000000000",
          },
          amount: "500",
        }),
      );

      const expected = {
        kind: "withdraw",
        publicKey: TEST_PUBLIC_KEY,
        network: TESTNET_NETWORK_DETAILS.network,
        poolId: SEED.poolId,
        assetId: SEED.assetId,
        maxTokens: "250",
        expiresAt: NOW + 30_000,
      };
      expect(awaitedChange()).toEqual(expected);
      // Already saved when the one balances refresh starts.
      expect(awaitedAtRefresh).toEqual([expected]);
    });
  });

  it("fails, and not for liquidity, when the network rejects it", async () => {
    answerSubmit(false);
    const hook = renderSubmit();

    const outcome = await submitWithdraw(hook);

    expect(outcome).toEqual(FAILED);
    expect(hook.result.current.state).toEqual({
      state: RequestState.ERROR,
      data: null,
      error: FAILED,
    });
    expect(mockFetchBalances).not.toHaveBeenCalled();
    expect(getTestStore()!.getState().earn.awaitedPositionChange).toBeNull();
    expectNoRead();
  });

  it("fails without submitting, or reading the pool, when the signature fails", async () => {
    mockSignSoroban.mockRejectedValue(new Error("key locked"));

    const outcome = await submitWithdraw(renderSubmit());

    expect(outcome).toEqual(FAILED);
    expect(submittedXdrs()).toEqual([]);
    expectNoRead();
  });

  it("reports a fault to Sentry, scrubbed, and fails without submitting or reading the pool", async () => {
    const fault = breakSharedSteps();

    const outcome = await submitWithdraw(renderSubmit());
    fault.mockRestore();

    expect(outcome).toEqual(FAILED);
    expect(captureException).toHaveBeenCalledTimes(1);
    expect(captureException).toHaveBeenCalledWith(
      "Failed to submit an Earn withdrawal - No price source for USDC:G***",
    );
    expect(mockSignSoroban).toHaveBeenCalledTimes(1);
    expect(submittedXdrs()).toEqual([]);
    expectNoRead();
  });

  it("withdraws a token Positions can't name", async () => {
    // No issuer to name it by: its contract stands in for the price and
    // identity lookups, which mustn't stop the withdrawal.
    const contract = StrKey.encodeContract(Buffer.alloc(32, 7));

    const outcome = await submitWithdraw(
      renderSubmit({
        seed: {
          ...SEED,
          assetId: contract,
          code: `${contract.slice(0, 4)}…`,
          issuer: undefined,
        },
      }),
    );

    expect(submittedXdrs()).toEqual([SOFTWARE_SIGNED_XDR]);
    expect(outcome).toEqual(expect.objectContaining({ status: "success" }));
  });

  it("lands the outcome after the screen is gone", async () => {
    // Close leaves the screen, not the withdrawal: it was already submitted.
    const submission = holdSubmission();
    const hook = renderSubmit();

    let pending: Promise<WithdrawOutcome> | undefined;
    await act(async () => {
      pending = hook.result.current.submitWithdraw(UNSIGNED_XDR);
    });
    await waitFor(() => expect(submittedXdrs()).toHaveLength(1));
    hook.unmount();

    await act(async () => {
      submission.succeed();
    });

    await expect(pending).resolves.toEqual({
      status: "success",
      hash: "abc123",
      signedXdr: SOFTWARE_SIGNED_XDR,
    });
    expect(mockFetchBalances).toHaveBeenCalledTimes(1);
  });

  describe("a withdrawal the network refused", () => {
    it.each([
      ["a stale sequence", { transaction: "tx_bad_seq" }],
      [
        "a call that ran out of resources",
        { transaction: "tx_failed", operations: ["resource_limit_exceeded"] },
      ],
    ])(
      "isn't a liquidity failure for %s, and reads nothing",
      async (_, resultCodes) => {
        refuseSubmit(resultCodes);

        const outcome = await submitWithdraw(renderSubmit());

        expect(outcome).toEqual(FAILED);
        expectNoRead();
      },
    );

    it("is a liquidity failure, with what the fresh read offers, when the pool can no longer pay a trapped call's amount", async () => {
      refuseSubmit(TRAPPED);
      readMock.mockResolvedValue(SHORT);
      const hook = renderSubmit();

      const outcome = await submitWithdraw(hook);

      const expected = {
        status: "failed",
        isLiquidityFailure: true,
        available: SHORT.available,
      };
      expect(outcome).toEqual(expected);
      expect(hook.result.current.state).toEqual({
        state: RequestState.ERROR,
        data: null,
        error: expected,
      });
      expect(readMock).toHaveBeenCalledTimes(1);
      expect(readMock).toHaveBeenCalledWith({
        poolId: SEED.poolId,
        assetId: SEED.assetId,
        publicKey: TEST_PUBLIC_KEY,
        networkDetails: TESTNET_NETWORK_DETAILS,
      });
      // The read decides: the pool isn't asked again.
      expect(buildMock).not.toHaveBeenCalled();
    });

    it("isn't a liquidity failure when the fresh read still covers the amount, and passes the read on", async () => {
      refuseSubmit(TRAPPED);
      readMock.mockResolvedValue(EXACT);

      const outcome = await submitWithdraw(renderSubmit());

      expect(outcome).toEqual({
        status: "failed",
        isLiquidityFailure: false,
        available: EXACT.available,
      });
      expect(buildMock).not.toHaveBeenCalled();
    });

    // What the app offers sits a margin below what the pool can pay, and the
    // amount in between still fits: a figure below it would hold back the
    // very amount the pool can still pay.
    it("isn't a liquidity failure when the pool can still pay the amount, though the read offers less, and leaves the screen's figure", async () => {
      refuseSubmit(TRAPPED);
      readMock.mockResolvedValue(ABOVE_OFFER);

      const outcome = await submitWithdraw(renderSubmit());

      expect(outcome).toEqual(FAILED);
      expect(buildMock).not.toHaveBeenCalled();
    });

    it.each([
      // The position exactly: enough for what was shown, though short of the
      // 0.5% more the transaction asked for.
      ["the position shown", BigInt("10000000000"), false],
      ["a unit short of the position", BigInt("9999999999"), true],
    ])(
      "weighs a read of %s against a withdraw-everything amount as shown, not the over-ask",
      async (_, available, isLiquidityFailure) => {
        refuseSubmit(TRAPPED);
        readMock.mockResolvedValue(liquidityRead(available));

        const outcome = await submitWithdraw(renderSubmit({ amount: "1000" }));

        expect(outcome).toEqual({
          status: "failed",
          isLiquidityFailure,
          available,
        });
      },
    );

    it.each([
      [
        "refuses it with #1207",
        () => buildMock.mockRejectedValue(new Error(UTIL_RATE_ERROR)),
        true,
      ],
      [
        "refuses it for another reason",
        () =>
          buildMock.mockRejectedValue(
            new Error("HostError: Error(Contract, #1205)"),
          ),
        false,
      ],
      [
        "can't be reached",
        () =>
          buildMock.mockRejectedValue(
            new Error("Earn withdraw simulation timed out"),
          ),
        false,
      ],
      [
        "would take it now",
        () =>
          buildMock.mockResolvedValue({
            preparedTransaction: "AAAA-prepared",
            simulationResponse: {},
          }),
        false,
      ],
    ])(
      "asks the pool again when the read is unknown, and it %s",
      async (_, answerWith, isLiquidityFailure) => {
        refuseSubmit(TRAPPED);
        readMock.mockResolvedValue(null);
        answerWith();

        const outcome = await submitWithdraw(renderSubmit());

        expect(outcome).toEqual({ status: "failed", isLiquidityFailure });
        expect(buildMock).toHaveBeenCalledTimes(1);
        expect(captureException).not.toHaveBeenCalled();
      },
    );

    it.each([
      [
        "part of the position",
        "500",
        [
          {
            requestType: BlendRequestType.WithdrawCollateral,
            amount: BigInt("5000000000"),
          },
        ],
      ],
      [
        "all of it, over-ask included,",
        "1000",
        [
          {
            requestType: BlendRequestType.WithdrawCollateral,
            amount: BigInt("10050000000"),
          },
        ],
      ],
    ])(
      "asks again for %s with the confirmed fee and the saved timeout",
      async (_, amount, requests) => {
        refuseSubmit(TRAPPED);
        readMock.mockResolvedValue(null);
        buildMock.mockRejectedValue(new Error(UTIL_RATE_ERROR));

        await submitWithdraw(renderSubmit({ amount }));

        // No fee is saved in the store: the re-simulation's is the one the
        // confirmed withdrawal was built with, never "" or 0.
        expect(
          getTestStore()!.getState().transactionSubmission.transactionData
            .transactionFee,
        ).toBe("");
        expect(buildMock).toHaveBeenCalledWith({
          publicKey: TEST_PUBLIC_KEY,
          poolId: SEED.poolId,
          assetId: SEED.assetId,
          requests,
          networkDetails: TESTNET_NETWORK_DETAILS,
          transactionFee: CONFIRMED_FEE,
          transactionTimeout: SAVED_TIMEOUT,
        });
      },
    );

    it("reports a re-simulation the signing guard refused, and doesn't call it liquidity", async () => {
      refuseSubmit(TRAPPED);
      readMock.mockResolvedValue(null);
      buildMock.mockRejectedValue(new UnexpectedWithdrawTransactionError());

      const outcome = await submitWithdraw(renderSubmit());

      expect(outcome).toEqual(FAILED);
      expect(captureException).toHaveBeenCalledTimes(1);
      expect(captureException).toHaveBeenCalledWith(
        "Re-simulated Earn withdrawal failed the signing guard - The prepared withdrawal is not the transaction that was built",
      );
    });

    // Dev builds only: the Debug page's switch shapes the read that
    // classifies a refusal, and can stand in for the pool's #1207.
    describe("with the dev liquidity switch", () => {
      afterEach(() => {
        setDevLiquidityMode("off");
      });

      it.each([
        // Half the 1,000 USDC position: exactly the amount.
        ["half the position", "500", false],
        ["a unit above half the position", "500.0000001", true],
      ])(
        "weighs %s against half the position under limited",
        async (_, amount, isLiquidityFailure) => {
          setDevLiquidityMode("limited");
          refuseSubmit(TRAPPED);
          // The real read can pay only 280.1 USDC.
          readMock.mockResolvedValue(SHORT);

          const outcome = await submitWithdraw(renderSubmit({ amount }));

          expect(outcome).toEqual({
            status: "failed",
            isLiquidityFailure,
            available: BigInt("5000000000"),
          });
          expect(buildMock).not.toHaveBeenCalled();
        },
      );

      it("calls it liquidity without asking the pool again under refused_at_review", async () => {
        setDevLiquidityMode("refused_at_review");
        refuseSubmit(TRAPPED);
        // The real read covers the amount; the switch's read is unknown, and
        // its re-simulation is the pool's #1207.
        readMock.mockResolvedValue(EXACT);

        const outcome = await submitWithdraw(renderSubmit());

        expect(outcome).toEqual({ status: "failed", isLiquidityFailure: true });
        expect(buildMock).not.toHaveBeenCalled();
        expect(captureException).not.toHaveBeenCalled();
      });
    });
  });

  // The outcome is reported here, once per submission: this closure outlives
  // the screen, so it still lands after Close.
  describe("analytics", () => {
    const USDC = `USDC:${USDC_ISSUER}`;
    // A position of exactly 500 USDC, withdrawn in full: its requests ask
    // 0.5% more (502.5) than the 500 shown.
    const SEED_500: EarnWithdrawSeed = {
      ...SEED,
      collateralTokens: "5000000000",
      totalTokens: "5000000000",
    };
    // The 500 shown, at the $2 the fetch before the submit answers.
    const VOLUME_PROPS = {
      asset_issuer: USDC_ISSUER,
      asset_type: "classic",
      amount: 500,
      amount_usd_status: "ok",
      amount_usd: 1000,
      amount_usd_rate: 2,
      amount_usd_source: "token_prices_v2",
      amount_usd_price_freshness: "confirmation_fetch",
    };
    const IDS = { protocol: "blend", asset_code: "USDC", pool_id: SEED.poolId };

    const eventsNamed = (eventName: string) =>
      (emitMetric as jest.Mock).mock.calls.filter(
        ([name]) => name === eventName,
      );
    /** The properties of the one event of this name. */
    const theOne = (eventName: string) => {
      const events = eventsNamed(eventName);
      expect(events).toHaveLength(1);
      return events[0][1];
    };

    beforeEach(() => {
      mockGetTokenPrices.mockResolvedValue({ [USDC]: { currentPrice: "2" } });
    });

    it("reports a withdraw-everything as the 500 shown, priced before the submit", async () => {
      await submitWithdraw(renderSubmit({ seed: SEED_500, amount: "500" }));

      expect(mockGetTokenPrices.mock.calls[0][0]).toEqual([USDC]);
      // Exactly these: no apy, via_swap or source, which describe a deposit.
      expect(theOne("earn.withdraw_completed")).toEqual({
        ...IDS,
        ...VOLUME_PROPS,
      });
      expect(eventsNamed("earn.withdraw_failed")).toEqual([]);
    });

    // The backend's symbol for the token isn't an asset code the SDK takes.
    // Only the volume reads the code, and it can't stop the signature.
    it("withdraws a token whose code the SDK refuses, its volume unpriced", async () => {
      await submitWithdraw(
        renderSubmit({ seed: { ...SEED_500, code: "USDC.e" }, amount: "500" }),
      );

      expect(submittedXdrs()).toEqual([SOFTWARE_SIGNED_XDR]);
      expect(mockGetTokenPrices).not.toHaveBeenCalled();
      expect(theOne("earn.withdraw_completed")).toEqual({
        ...IDS,
        asset_code: "USDC.e",
        asset_issuer: USDC_ISSUER,
        asset_type: "classic",
        amount: 500,
        amount_usd_status: "no_price",
      });
      expect(eventsNamed("earn.withdraw_failed")).toEqual([]);
    });

    it("reports a failed signature without volume, and not as liquidity", async () => {
      mockSignSoroban.mockRejectedValue(new Error("key locked"));

      await submitWithdraw(renderSubmit());

      expect(theOne("earn.withdraw_failed")).toEqual({
        ...IDS,
        reason_code: "key locked",
        liquidity_failure: false,
      });
      expect(eventsNamed("earn.withdraw_completed")).toEqual([]);
    });

    it("reports a stale sequence with its volume and kind, and not as liquidity", async () => {
      refuseSubmit({ transaction: "tx_bad_seq" });

      await submitWithdraw(renderSubmit({ seed: SEED_500 }));

      expect(theOne("earn.withdraw_failed")).toEqual({
        ...IDS,
        ...VOLUME_PROPS,
        reason_code: "tx_bad_seq",
        liquidity_failure: false,
        failure_category: "sequence",
      });
    });

    it("reports a trapped call the fresh read can't cover as a liquidity failure", async () => {
      refuseSubmit(TRAPPED);
      readMock.mockResolvedValue(SHORT);

      await submitWithdraw(renderSubmit({ seed: SEED_500 }));

      expect(theOne("earn.withdraw_failed")).toEqual({
        ...IDS,
        ...VOLUME_PROPS,
        reason_code: "function_trapped",
        liquidity_failure: true,
        failure_category: "protocol_other",
      });
    });

    it("reports a trapped call the pool refuses again with #1207 as a liquidity failure, and no failed simulation", async () => {
      refuseSubmit(TRAPPED);
      readMock.mockResolvedValue(null);
      buildMock.mockRejectedValue(new Error(UTIL_RATE_ERROR));

      await submitWithdraw(renderSubmit({ seed: SEED_500 }));

      // The pool was asked for the 502.5 the withdrawal requested; the event
      // reports the 500 shown.
      expect(buildMock).toHaveBeenCalledWith(
        expect.objectContaining({
          requests: [
            {
              requestType: BlendRequestType.WithdrawCollateral,
              amount: BigInt("5025000000"),
            },
          ],
        }),
      );
      expect(theOne("earn.withdraw_failed")).toEqual({
        ...IDS,
        ...VOLUME_PROPS,
        reason_code: "function_trapped",
        liquidity_failure: true,
        failure_category: "protocol_other",
      });
      expect(eventsNamed("earn.withdraw_simulation_failed")).toEqual([]);
    });

    it("reports a fault once, by its scrubbed message, without volume", async () => {
      const fault = breakSharedSteps();

      await submitWithdraw(renderSubmit());
      fault.mockRestore();

      expect(theOne("earn.withdraw_failed")).toEqual({
        ...IDS,
        reason_code: "No price source for USDC:G***",
        liquidity_failure: false,
      });
      expect(eventsNamed("earn.withdraw_completed")).toEqual([]);
    });

    it.each([
      ["lands", "succeed", "earn.withdraw_completed", "earn.withdraw_failed"],
      [
        "is refused",
        "refuse",
        "earn.withdraw_failed",
        "earn.withdraw_completed",
      ],
    ] as const)(
      "reports a withdrawal that %s after the screen is gone, once",
      async (_, settle, reported, notReported) => {
        const submission = holdSubmission();
        const hook = renderSubmit();

        let pending: Promise<WithdrawOutcome> | undefined;
        await act(async () => {
          pending = hook.result.current.submitWithdraw(UNSIGNED_XDR);
        });
        await waitFor(() => expect(submittedXdrs()).toHaveLength(1));
        hook.unmount();
        expect(eventsNamed(reported)).toEqual([]);

        await act(async () => {
          submission[settle]();
        });
        await pending;

        expect(eventsNamed(reported)).toHaveLength(1);
        expect(eventsNamed(notReported)).toEqual([]);
      },
    );
  });
});
