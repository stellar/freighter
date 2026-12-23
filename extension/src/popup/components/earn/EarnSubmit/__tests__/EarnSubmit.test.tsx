import type { Mock } from "vitest";
import React from "react";
import {
  act,
  render,
  renderHook,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Account, Asset, Operation, TransactionBuilder } from "stellar-sdk";

import * as StellarSdkServer from "@shared/api/helpers/stellarSdkServer";
import { WalletType } from "@shared/constants/hardwareWallet";
import { TESTNET_NETWORK_DETAILS, NETWORKS } from "@shared/constants/stellar";
import { BLEND_FIXED_POOL_IDS } from "@shared/constants/blend";
import { RequestState } from "constants/request";
import { EarnSubmit } from "popup/components/earn/EarnSubmit";
import { useSubmitEarnTxData } from "popup/components/earn/EarnSubmit/hooks/useSubmitEarnTxData";
import { EarnSource } from "popup/constants/earn";
import * as EarnDuck from "popup/ducks/earn";
import { initialState as earnInitialState } from "popup/ducks/earn";
import {
  initialState as transactionSubmissionInitialState,
  ShowOverlayStatus,
} from "popup/ducks/transactionSubmission";
import { METRIC_NAMES } from "popup/constants/metricsNames";
import { Wrapper } from "popup/__testHelpers__";

const TEST_PUBLIC_KEY =
  "GBTYAFHGNZSTE4VBWZYAGB3SRGJEPTI5I4Y22KZ4JTVAN56LESB6JZOF";
const USDC_ISSUER = "GCK3D3V2XNLLKRFGFFFDEJXA4O2J4X36HET2FE446AV3M4U7DPHO3PEM";
const USDC = `USDC:${USDC_ISSUER}`;
const POOL_ID = BLEND_FIXED_POOL_IDS[NETWORKS.PUBLIC]!;

// Two distinguishable envelopes, so the assertions can tell "what the flow was
// handed" apart from "what in-page signing produced".
const HW_SIGNED_XDR = "AAAA-signed-by-device";
const SOFTWARE_SIGNED_XDR = "AAAA-signed-in-page";

const mockSignSoroban = vi.hoisted(() => vi.fn());
const mockGetTokenPrices = vi.hoisted(() => vi.fn());
const mockFetchBalances = vi.hoisted(() =>
  vi.fn().mockResolvedValue({ balances: {} }),
);

vi.mock("@shared/api/internal", async () => ({
  ...(await vi.importActual<typeof import("@shared/api/internal")>(
    "@shared/api/internal",
  )),
  signFreighterSorobanTransaction: (...args: unknown[]) =>
    mockSignSoroban(...args),
  getTokenPrices: (...args: unknown[]) => mockGetTokenPrices(...args),
}));

vi.mock("helpers/hooks/useGetBalances", async () => ({
  ...(await vi.importActual<typeof import("helpers/hooks/useGetBalances")>(
    "helpers/hooks/useGetBalances",
  )),
  useGetBalances: () => ({ fetchData: mockFetchBalances }),
}));

vi.mock("helpers/metrics", async () => ({
  ...(await vi.importActual<typeof import("helpers/metrics")>(
    "helpers/metrics",
  )),
  emitMetric: vi.fn(),
  emitScreenViewed: vi.fn(),
}));

const mockFetch = vi.fn();

const { emitMetric, emitScreenViewed } = await import("helpers/metrics");

const emittedMetricNames = () =>
  (emitMetric as Mock).mock.calls.map(([name]) => name);

const emittedProps = (eventName: string): Record<string, unknown> => {
  const call = (emitMetric as Mock).mock.calls.find(
    ([name]) => name === eventName,
  );
  expect(call).toBeDefined();
  return call![1];
};

/**
 * A submission that has left but not landed, which is the only window in which
 * Close is offered. Resolve the returned deferred to settle it.
 */
const holdSubmission = () => {
  let settle: (value: unknown) => void = () => {};
  mockFetch.mockImplementation((url: string) => {
    if (!String(url).includes("/submit-tx")) {
      return Promise.resolve({ ok: true, json: () => Promise.resolve({}) });
    }
    return new Promise((resolve) => {
      settle = resolve;
    });
  });
  return {
    succeed: () =>
      settle({
        ok: true,
        json: () => Promise.resolve({ status: "PENDING", hash: "abc123" }),
      }),
    fail: () =>
      settle({
        ok: false,
        json: () => Promise.resolve({ extras: { result_codes: {} } }),
      }),
  };
};

/**
 * The store the flow hands this screen: an amount and asset already chosen, the
 * prepared envelope parked on `transactionSimulation`. Shared with the hook-level
 * tests below, which render the hook against the same state the component sees.
 */
const makeState = ({
  xdr,
  hardwareWalletType = WalletType.NONE,
  hwStatus = ShowOverlayStatus.IDLE,
  lastSubmitFailed = false,
  source = earnInitialState.source,
  reviewedAmount = null,
  currentPositionTokens = "100",
}: {
  xdr: string;
  hardwareWalletType?: WalletType;
  hwStatus?: ShowOverlayStatus;
  lastSubmitFailed?: boolean;
  source?: EarnSource;
  reviewedAmount?: string | null;
  currentPositionTokens?: string | null;
}) => ({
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
      amount: "0.5",
      asset: USDC,
    },
    transactionSimulation: { response: null, preparedTransaction: xdr },
    hardwareWalletData: {
      status: hwStatus,
      transactionXDR: hwStatus === ShowOverlayStatus.IDLE ? "" : xdr,
      shouldSubmit: true,
    },
  },
  earn: {
    ...earnInitialState,
    pool: { id: POOL_ID },
    selectedAssetId: "CUSDC",
    currentPositionTokens,
    lastSubmitFailed,
    source,
    reviewedAmount,
  },
});

const renderSubmit = ({
  xdr,
  // Defaults to `xdr`; pass separately to model the render the flow actually
  // performs, where the prop was captured before the device signed.
  xdrProp = xdr,
  ...stateOverrides
}: {
  xdr: string;
  xdrProp?: string;
  hardwareWalletType?: WalletType;
  hwStatus?: ShowOverlayStatus;
  lastSubmitFailed?: boolean;
  source?: EarnSource;
  reviewedAmount?: string | null;
}) =>
  render(
    <Wrapper routes={["/"]} state={makeState({ xdr, ...stateOverrides })}>
      <EarnSubmit xdr={xdrProp} onExit={vi.fn()} />
    </Wrapper>,
  );

const submittedXdrs = () =>
  mockFetch.mock.calls
    .filter(([url]) => String(url).includes("/submit-tx"))
    .map(([, options]) => JSON.parse(options.body).signed_xdr);

describe("EarnSubmit", () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    vi.clearAllMocks();
    mockGetTokenPrices.mockResolvedValue({});
    mockSignSoroban.mockResolvedValue({
      signedTransaction: SOFTWARE_SIGNED_XDR,
    });
    mockFetch.mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ status: "PENDING", hash: "abc123" }),
    });
    global.fetch = mockFetch as unknown as typeof global.fetch;
  });

  afterAll(() => {
    global.fetch = originalFetch;
  });

  it("signs in the popup and submits once for a software wallet", async () => {
    renderSubmit({ xdr: "AAAA-unsigned" });

    await waitFor(() => expect(submittedXdrs()).toEqual([SOFTWARE_SIGNED_XDR]));
    expect(mockSignSoroban).toHaveBeenCalledTimes(1);
  });

  it("reports the signature as an internal signing approval", async () => {
    // The same event Send and Swap report for a wallet-composed transaction.
    renderSubmit({ xdr: "AAAA-unsigned" });

    await waitFor(() =>
      expect(emitMetric).toHaveBeenCalledWith(
        "signing.transaction_approved",
        expect.objectContaining({ source: "internal" }),
      ),
    );
  });

  it("reports a signature that failed", async () => {
    mockSignSoroban.mockRejectedValue(new Error("key locked"));
    renderSubmit({ xdr: "AAAA-unsigned" });

    await waitFor(() =>
      expect(emitMetric).toHaveBeenCalledWith(
        "signing.transaction_failed",
        expect.objectContaining({ source: "internal" }),
      ),
    );
    expect(emittedMetricNames()).not.toContain("signing.transaction_approved");
    expect(submittedXdrs()).toEqual([]);
  });

  it("leaves a device signature to the device overlay to report", async () => {
    renderSubmit({
      xdr: HW_SIGNED_XDR,
      hardwareWalletType: WalletType.LEDGER,
    });

    await waitFor(() => expect(submittedXdrs()).toEqual([HW_SIGNED_XDR]));
    expect(
      emittedMetricNames().filter((name: string) =>
        name.startsWith("signing."),
      ),
    ).toEqual([]);
  });

  it("submits the device-signed envelope without signing again", async () => {
    // The signed envelope arrives through transactionSimulation, written there
    // by the review's HardwareSign overlay. Re-signing it in the popup is
    // impossible for a hardware account, so the hook must not try — and it must
    // read the envelope from redux, not from a prop that predates the signature.
    renderSubmit({
      xdr: HW_SIGNED_XDR,
      xdrProp: "AAAA-unsigned",
      hardwareWalletType: WalletType.LEDGER,
    });

    await waitFor(() => expect(submittedXdrs()).toEqual([HW_SIGNED_XDR]));
    expect(mockSignSoroban).not.toHaveBeenCalled();
  });

  it("never renders a second device overlay", async () => {
    // HardwareSign defers closeHwOverlay by 300ms while calling onSubmit
    // immediately, so this screen mounts while the status is still IN_PROGRESS.
    // An overlay here would auto-sign on mount and prompt the device twice.
    renderSubmit({
      xdr: HW_SIGNED_XDR,
      hardwareWalletType: WalletType.LEDGER,
      hwStatus: ShowOverlayStatus.IN_PROGRESS,
    });

    await waitFor(() => expect(submittedXdrs()).toEqual([HW_SIGNED_XDR]));
    expect(screen.queryByTestId("HardwareSign__internal")).toBeNull();
    expect(screen.getByTestId("earn-submit")).toBeDefined();
  });

  it("still reports the outcome of a deposit the user stopped watching", async () => {
    // Close navigates back to the account view; it does not close the popup, so
    // this hook's continuation keeps running. The dismissal is a UX signal, and
    // the completion that follows it is the truth — the deposit did land.
    const submission = holdSubmission();
    const { unmount } = renderSubmit({ xdr: "AAAA-unsigned" });

    const close = await screen.findByTestId("earn-submit-close");
    await userEvent.click(close);
    // What the Earn view does with onExit: this screen goes away.
    unmount();

    expect(emittedMetricNames()).toContain(METRIC_NAMES.earnDepositDismissed);
    expect(emittedMetricNames()).not.toContain(
      METRIC_NAMES.earnDepositCompleted,
    );

    await act(async () => {
      submission.succeed();
    });

    await waitFor(() =>
      expect(emittedMetricNames()).toContain(METRIC_NAMES.earnDepositCompleted),
    );
    expect(
      emittedMetricNames().filter(
        (name) => name === METRIC_NAMES.earnDepositCompleted,
      ),
    ).toHaveLength(1);
  });

  it("reports a failure that lands after the screen is gone", async () => {
    // The gap this closes: the Earn view owned earn.deposit_failed, and it
    // unmounts on close — so a post-close failure was silent while a post-close
    // success was not, biasing the funnel toward success.
    const submission = holdSubmission();
    const { unmount } = renderSubmit({ xdr: "AAAA-unsigned" });

    await userEvent.click(await screen.findByTestId("earn-submit-close"));
    unmount();

    await act(async () => {
      submission.fail();
    });

    await waitFor(() =>
      expect(emittedMetricNames()).toContain(METRIC_NAMES.earnDepositFailed),
    );
    expect(emittedMetricNames()).not.toContain(
      METRIC_NAMES.earnDepositCompleted,
    );
  });

  // The deposit's volume is the amount Review showed and Confirm signed, not
  // the field, which keeps the amount as typed.
  it("reports the amount Review showed as the deposit's volume", async () => {
    renderSubmit({ xdr: "AAAA-unsigned", reviewedAmount: "0.4" });

    await waitFor(() =>
      expect(emittedMetricNames()).toContain(METRIC_NAMES.earnDepositCompleted),
    );
    expect(emittedProps(METRIC_NAMES.earnDepositCompleted)).toEqual(
      expect.objectContaining({
        asset_code: "USDC",
        asset_issuer: USDC_ISSUER,
        amount: 0.4,
      }),
    );
  });

  it("does not resubmit an envelope the network already rejected", async () => {
    // Second layer under the Earn view's step teardown: if anything remounts
    // this screen while a failure still stands, it must not replay the request.
    renderSubmit({ xdr: "AAAA-unsigned", lastSubmitFailed: true });

    await waitFor(() =>
      expect(screen.getByTestId("earn-submit")).toBeDefined(),
    );
    expect(submittedXdrs()).toEqual([]);
    expect(mockSignSoroban).not.toHaveBeenCalled();
  });

  it("reports the transaction's details each time the record opens them, and not the record itself", async () => {
    const DETAILS_VIEW = ["earn_deposit_transaction_details", { flow: "earn" }];
    const detailsViews = () =>
      (emitScreenViewed as Mock).mock.calls.filter(
        ([name]) => name === "earn_deposit_transaction_details",
      );
    // Horizon's read stays in flight; the record has the envelope already.
    const horizon = vi
      .spyOn(StellarSdkServer, "stellarSdkServer")
      .mockReturnValue({
        transactions: () => ({
          transaction: () => ({ call: () => new Promise(() => undefined) }),
        }),
      } as any);
    try {
      // An envelope the record can decode, so it offers Transaction details.
      const envelope = new TransactionBuilder(
        new Account(TEST_PUBLIC_KEY, "1"),
        {
          fee: "100",
          networkPassphrase: TESTNET_NETWORK_DETAILS.networkPassphrase,
        },
      )
        .addOperation(
          Operation.payment({
            destination: USDC_ISSUER,
            asset: Asset.native(),
            amount: "1",
          }),
        )
        .setTimeout(0)
        .build()
        .toXDR();
      renderSubmit({ xdr: envelope });

      await userEvent.click(await screen.findByTestId("earn-submit-view-tx"));

      expect(
        screen.getByTestId("earn-deposit-details").closest(".SlideupModal"),
      ).toHaveClass("open");
      expect(detailsViews()).toEqual([]);

      await userEvent.click(screen.getByTestId("earn-deposit-details-btn"));

      expect(
        screen.getByTestId("earn-deposit-details-pane"),
      ).toBeInTheDocument();
      expect(detailsViews()).toEqual([DETAILS_VIEW]);

      // Back to the record, then into its details again.
      await userEvent.click(screen.getByTestId("earn-deposit-details-close"));
      await userEvent.click(screen.getByTestId("earn-deposit-details-btn"));

      expect(detailsViews()).toEqual([DETAILS_VIEW, DETAILS_VIEW]);
      expect(
        (emitScreenViewed as Mock).mock.calls.filter(
          ([name]) => name === "earn_withdraw_transaction_details",
        ),
      ).toEqual([]);
    } finally {
      // Restored even if an assertion fails, so later tests get Horizon back.
      horizon.mockRestore();
    }
  });

  it("attributes a completed deposit to where the flow started", async () => {
    // The submit hook is two screens and one resetSubmission() away from
    // wherever the flow began, so it reads `source` off the earn slice rather
    // than receiving it as a prop — see ducks/earn's `source` field.
    renderSubmit({ xdr: "AAAA-unsigned", source: "position_row" });

    await waitFor(() =>
      expect(emitMetric).toHaveBeenCalledWith(
        METRIC_NAMES.earnDepositCompleted,
        expect.objectContaining({ source: "position_row" }),
      ),
    );
  });
});
/**
 * The screen ands the hook's state together with redux `submitStatus`, and the
 * Earn view unmounts this step outright on a failure — so a wrong state here is
 * invisible through the DOM. These drive the hook directly to assert the signal
 * itself, which is what the screen's guards would otherwise be covering for.
 */
describe("useSubmitEarnTxData", () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    vi.clearAllMocks();
    mockGetTokenPrices.mockResolvedValue({});
    mockSignSoroban.mockResolvedValue({
      signedTransaction: SOFTWARE_SIGNED_XDR,
    });
    global.fetch = mockFetch as unknown as typeof global.fetch;
  });

  afterAll(() => {
    global.fetch = originalFetch;
  });

  const renderSubmitHook = (
    xdr: string,
    stateOverrides: Partial<Parameters<typeof makeState>[0]> = {},
  ) =>
    renderHook(
      () =>
        useSubmitEarnTxData({
          isHardwareWallet: false,
          networkDetails: TESTNET_NETWORK_DETAILS,
          publicKey: TEST_PUBLIC_KEY,
          xdr,
          asset: USDC,
          amount: "0.5",
          assetCode: "USDC",
          poolId: POOL_ID,
          apy: 0.05,
          viaSwap: false,
        }),
      {
        wrapper: ({ children }: { children: React.ReactNode }) => (
          <Wrapper routes={["/"]} state={makeState({ xdr, ...stateOverrides })}>
            {children}
          </Wrapper>
        ),
      },
    );

  it("reports an error state when the network rejects the submission", async () => {
    mockFetch.mockResolvedValue({
      ok: false,
      json: () => Promise.resolve({ extras: { result_codes: {} } }),
    });
    const { result } = renderSubmitHook("AAAA-unsigned");

    await act(async () => {
      await result.current.fetchData();
    });

    expect(result.current.state.state).toBe(RequestState.ERROR);
  });

  it("reports a success state when the submission lands", async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ status: "PENDING", hash: "abc123" }),
    });
    const { result } = renderSubmitHook("AAAA-unsigned");

    await act(async () => {
      await result.current.fetchData();
    });

    expect(result.current.state.state).toBe(RequestState.SUCCESS);
  });

  // Positions trail the ledger, so the deposit hands Home what to wait for
  // rather than reading them itself: the position before it (100) plus half
  // the 0.5 deposited.
  it("tells Home which deposit to wait for once it lands", async () => {
    const saveAwaitedPositionChange = vi.spyOn(
      EarnDuck,
      "saveAwaitedPositionChange",
    );
    mockFetch.mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ status: "PENDING", hash: "abc123" }),
    });
    const { result } = renderSubmitHook("AAAA-unsigned");

    await act(async () => {
      await result.current.fetchData();
    });

    expect(saveAwaitedPositionChange).toHaveBeenCalledWith({
      kind: "deposit",
      publicKey: TEST_PUBLIC_KEY,
      network: TESTNET_NETWORK_DETAILS.network,
      poolId: POOL_ID,
      assetId: "CUSDC",
      minTokens: "100.25",
      expiresAt: expect.any(Number),
    });
    expect(mockFetchBalances).toHaveBeenCalled();
  });

  it("sets no bar for Home when the balance before the deposit is unknown", async () => {
    // Its read failed. A bar from 0 would pass on the old balance at Home's
    // first read, so Home re-reads until the wait runs out instead.
    const saveAwaitedPositionChange = vi.spyOn(
      EarnDuck,
      "saveAwaitedPositionChange",
    );
    mockFetch.mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ status: "PENDING", hash: "abc123" }),
    });
    const { result } = renderSubmitHook("AAAA-unsigned", {
      currentPositionTokens: null,
    });

    await act(async () => {
      await result.current.fetchData();
    });

    expect(saveAwaitedPositionChange).toHaveBeenCalledWith(
      expect.objectContaining({ assetId: "CUSDC", minTokens: null }),
    );
  });

  it("leaves Home nothing to wait for when the network rejects the deposit", async () => {
    const saveAwaitedPositionChange = vi.spyOn(
      EarnDuck,
      "saveAwaitedPositionChange",
    );
    mockFetch.mockResolvedValue({
      ok: false,
      json: () => Promise.resolve({ extras: { result_codes: {} } }),
    });
    const { result } = renderSubmitHook("AAAA-unsigned");

    await act(async () => {
      await result.current.fetchData();
    });

    expect(saveAwaitedPositionChange).not.toHaveBeenCalled();
    expect(mockFetchBalances).not.toHaveBeenCalled();
  });

  // The balance fetch throws on failure. The deposit has already landed, so
  // that must not turn into an error state, which would leave the success
  // screen waiting forever.
  it("reports a success state when the balance refresh after it fails", async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ status: "PENDING", hash: "abc123" }),
    });
    mockFetchBalances.mockRejectedValueOnce(
      new Error("Failed to fetch balances - network down"),
    );
    const { result } = renderSubmitHook("AAAA-unsigned");

    await act(async () => {
      await result.current.fetchData();
    });

    expect(mockFetchBalances).toHaveBeenCalled();
    expect(result.current.state.state).toBe(RequestState.SUCCESS);
  });

  // The deposit's USD volume, measured as Send measures a payment's: priced
  // by a fetch started once signing succeeds, right before the submit.
  describe("deposit volume", () => {
    const submitDeposit = async () => {
      const { result } = renderSubmitHook("AAAA-unsigned");
      await act(async () => {
        await result.current.fetchData();
      });
    };

    beforeEach(() => {
      mockGetTokenPrices.mockResolvedValue({
        [USDC]: { currentPrice: "0.9998" },
      });
    });

    it("reports a completed deposit's amount and USD value", async () => {
      mockFetch.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ status: "PENDING", hash: "abc123" }),
      });

      await submitDeposit();

      expect(mockGetTokenPrices.mock.calls[0][0]).toEqual([USDC]);
      expect(emittedProps(METRIC_NAMES.earnDepositCompleted)).toEqual({
        protocol: "blend",
        asset_code: "USDC",
        asset_issuer: USDC_ISSUER,
        asset_type: "classic",
        pool_id: POOL_ID,
        apy: 0.05,
        via_swap: false,
        source: "home",
        amount: 0.5,
        amount_usd_status: "ok",
        amount_usd: 0.5,
        amount_usd_rate: 0.9998,
        amount_usd_source: "token_prices_v2",
        amount_usd_price_freshness: "confirmation_fetch",
      });
    });

    it("reports a rejected deposit's volume and the kind of failure", async () => {
      mockFetch.mockResolvedValue({
        ok: false,
        json: () =>
          Promise.resolve({
            status: 400,
            title: "Transaction Failed",
            extras: {
              result_codes: {
                transaction: "tx_failed",
                operations: ["op_underfunded"],
              },
            },
          }),
      });

      await submitDeposit();

      expect(emittedProps(METRIC_NAMES.earnDepositFailed)).toEqual({
        protocol: "blend",
        asset_code: "USDC",
        asset_issuer: USDC_ISSUER,
        asset_type: "classic",
        pool_id: POOL_ID,
        reason_code: "op_underfunded",
        failure_category: "balance",
        source: "home",
        amount: 0.5,
        amount_usd_status: "ok",
        amount_usd: 0.5,
        amount_usd_rate: 0.9998,
        amount_usd_source: "token_prices_v2",
        amount_usd_price_freshness: "confirmation_fetch",
      });
    });

    // reason_code falls back to the error's text, but the category reads only
    // result codes, as payment.failed's does.
    it("counts a submit that never got an answer as a transport failure", async () => {
      mockFetch.mockRejectedValue(new Error("Failed to fetch"));

      await submitDeposit();

      expect(emittedProps(METRIC_NAMES.earnDepositFailed)).toEqual(
        expect.objectContaining({
          reason_code: "Failed to fetch",
          failure_category: "transport",
          amount_usd_status: "ok",
        }),
      );
    });

    it("reports a failed signature without volume, and fetches no price", async () => {
      mockSignSoroban.mockRejectedValue(new Error("key locked"));

      await submitDeposit();

      const props = emittedProps(METRIC_NAMES.earnDepositFailed);
      expect(props).not.toHaveProperty("amount");
      expect(props).not.toHaveProperty("amount_usd_status");
      expect(props).not.toHaveProperty("failure_category");
      expect(mockGetTokenPrices).not.toHaveBeenCalled();
    });
  });
});
