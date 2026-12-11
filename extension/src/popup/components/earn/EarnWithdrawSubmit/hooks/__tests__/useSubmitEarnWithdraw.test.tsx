import React from "react";
import { act, renderHook, waitFor } from "@testing-library/react";
import { StrKey } from "stellar-sdk";

import { WalletType } from "@shared/constants/hardwareWallet";
import { BLEND_FIXED_POOL_IDS } from "@shared/constants/blend";
import { NETWORKS, TESTNET_NETWORK_DETAILS } from "@shared/constants/stellar";
import { RequestState } from "constants/request";
import { EarnWithdrawSeed } from "popup/ducks/earn";
import { initialState as transactionSubmissionInitialState } from "popup/ducks/transactionSubmission";
import { TEST_PUBLIC_KEY, Wrapper } from "popup/__testHelpers__";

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
  };
};

// What a hardware wallet leaves behind: HardwareSign writes the signed
// envelope over the prepared transaction before the flow submits it.
const renderSubmit = ({
  seed = SEED,
  hardwareWalletType = WalletType.NONE,
  preparedTransaction = UNSIGNED_XDR,
}: {
  seed?: EarnWithdrawSeed;
  hardwareWalletType?: WalletType;
  preparedTransaction?: string;
} = {}) =>
  renderHook(() => useSubmitEarnWithdraw({ seed, amount: "500" }), {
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
            transactionSimulation: { response: null, preparedTransaction },
          },
        }}
      >
        {children}
      </Wrapper>
    ),
  });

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
  });

  it("fails without submitting when the signature fails", async () => {
    mockSignSoroban.mockRejectedValue(new Error("key locked"));

    const outcome = await submitWithdraw(renderSubmit());

    expect(outcome).toEqual(FAILED);
    expect(submittedXdrs()).toEqual([]);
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
});
