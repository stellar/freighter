import type { Mock } from "vitest";
import React from "react";
import { act, renderHook } from "@testing-library/react";
import { captureException } from "@sentry/browser";

import { WalletType } from "@shared/constants/hardwareWallet";
import { TESTNET_NETWORK_DETAILS } from "@shared/constants/stellar";
import * as ConfirmationPriceSnapshot from "helpers/confirmationPriceSnapshot";
import { initialState as transactionSubmissionInitialState } from "popup/ducks/transactionSubmission";
import { TEST_PUBLIC_KEY, Wrapper } from "popup/__testHelpers__";

import {
  SignAndSubmitEarnTxResult,
  useSignAndSubmitEarnTx,
} from "../useSignAndSubmitEarnTx";

const USDC_ISSUER = "GCK3D3V2XNLLKRFGFFFDEJXA4O2J4X36HET2FE446AV3M4U7DPHO3PEM";
const USDC = `USDC:${USDC_ISSUER}`;

// Two distinguishable envelopes, so the assertions can tell "what the flow was
// handed" apart from "what in-page signing produced".
const HW_SIGNED_XDR = "AAAA-signed-by-device";
const SOFTWARE_SIGNED_XDR = "AAAA-signed-in-page";
const UNSIGNED_XDR = "AAAA-unsigned";

const SUBMITTED = { status: "PENDING", hash: "abc123" };
const REJECTED = {
  status: 400,
  title: "Transaction Failed",
  extras: {
    result_codes: { transaction: "tx_failed", operations: ["op_underfunded"] },
  },
};

const mockSignSoroban = vi.hoisted(() => vi.fn());
const mockGetTokenPrices = vi.hoisted(() => vi.fn());
const mockFetchBalances = vi.hoisted(() => vi.fn());
const mockFetch = vi.fn();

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

vi.mock("@sentry/browser", () => ({
  captureException: vi.fn(),
}));

const { emitMetric } = await import("helpers/metrics");

const emittedMetricNames = () =>
  (emitMetric as Mock).mock.calls.map(([name]) => name);

const submittedXdrs = () =>
  mockFetch.mock.calls
    .filter(([url]) => String(url).includes("/submit-tx"))
    .map(([, options]) => JSON.parse(options.body).signed_xdr);

const answerSubmit = (response: { ok: boolean; body: unknown }) =>
  mockFetch.mockImplementation((url: string) =>
    Promise.resolve(
      String(url).includes("/submit-tx")
        ? { ok: response.ok, json: () => Promise.resolve(response.body) }
        : { ok: true, json: () => Promise.resolve({}) },
    ),
  );

// What a hardware wallet leaves behind: HardwareSign writes the signed
// envelope over the prepared transaction before the flow submits it.
const renderCore = ({
  isHardwareWallet = false,
  preparedTransaction = UNSIGNED_XDR,
}: {
  isHardwareWallet?: boolean;
  preparedTransaction?: string;
} = {}) =>
  renderHook(
    () =>
      useSignAndSubmitEarnTx({
        isHardwareWallet,
        networkDetails: TESTNET_NETWORK_DETAILS,
        publicKey: TEST_PUBLIC_KEY,
      }),
    {
      wrapper: ({ children }: { children: React.ReactNode }) => (
        <Wrapper
          routes={["/"]}
          state={{
            auth: {
              allAccounts: [
                {
                  publicKey: TEST_PUBLIC_KEY,
                  hardwareWalletType: isHardwareWallet
                    ? WalletType.LEDGER
                    : WalletType.NONE,
                },
              ],
              publicKey: TEST_PUBLIC_KEY,
            },
            settings: { networkDetails: TESTNET_NETWORK_DETAILS },
            transactionSubmission: {
              ...transactionSubmissionInitialState,
              transactionSimulation: { response: null, preparedTransaction },
            },
          }}
        >
          {children}
        </Wrapper>
      ),
    },
  );

const signAndSubmit = async (
  hook: ReturnType<typeof renderCore>,
  xdr = UNSIGNED_XDR,
  asset = USDC,
) => {
  let result: SignAndSubmitEarnTxResult | undefined;
  await act(async () => {
    result = await hook.result.current.signAndSubmit({
      xdr,
      asset,
      amount: "0.5",
    });
  });
  return result!;
};

// The withdrawal's or deposit's USD volume: the amount as shown, priced by
// the fetch started right before the submit.
const USDC_VOLUME = {
  identity: { code: "USDC", issuer: USDC_ISSUER, type: "classic" },
  amount: 0.5,
  usdProps: {
    amount_usd_status: "ok",
    amount_usd: 0.5,
    amount_usd_rate: 0.9998,
    amount_usd_source: "token_prices_v2",
    amount_usd_price_freshness: "confirmation_fetch",
  },
};

describe("useSignAndSubmitEarnTx", () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    vi.clearAllMocks();
    mockGetTokenPrices.mockResolvedValue({
      [USDC]: { currentPrice: "0.9998" },
    });
    mockSignSoroban.mockResolvedValue({
      signedTransaction: SOFTWARE_SIGNED_XDR,
    });
    mockFetchBalances.mockResolvedValue({ balances: {} });
    answerSubmit({ ok: true, body: SUBMITTED });
    global.fetch = mockFetch as unknown as typeof global.fetch;
  });

  afterEach(() => vi.restoreAllMocks());

  afterAll(() => {
    global.fetch = originalFetch;
  });

  it("signs in the popup and submits the signature for a software wallet", async () => {
    const result = await signAndSubmit(renderCore());

    expect(mockSignSoroban).toHaveBeenCalledTimes(1);
    expect(mockSignSoroban.mock.calls[0][0]).toEqual(
      expect.objectContaining({ transactionXDR: UNSIGNED_XDR }),
    );
    expect(submittedXdrs()).toEqual([SOFTWARE_SIGNED_XDR]);
    expect(result).toEqual({
      status: "success",
      signedXdr: SOFTWARE_SIGNED_XDR,
      response: SUBMITTED,
      volume: USDC_VOLUME,
    });
    expect(emitMetric).toHaveBeenCalledWith(
      "signing.transaction_approved",
      expect.objectContaining({ source: "internal" }),
    );
  });

  it("submits the device-signed envelope without signing again", async () => {
    const result = await signAndSubmit(
      renderCore({
        isHardwareWallet: true,
        preparedTransaction: HW_SIGNED_XDR,
      }),
    );

    expect(mockSignSoroban).not.toHaveBeenCalled();
    expect(submittedXdrs()).toEqual([HW_SIGNED_XDR]);
    expect(result).toEqual(
      expect.objectContaining({
        status: "success",
        signedXdr: HW_SIGNED_XDR,
      }),
    );
    // The device overlay reports its own signature.
    expect(
      emittedMetricNames().filter((name: string) =>
        name.startsWith("signing."),
      ),
    ).toEqual([]);
  });

  it("stops at a failed signature, reported, with nothing submitted or priced", async () => {
    mockSignSoroban.mockRejectedValue(new Error("key locked"));

    const result = await signAndSubmit(renderCore());

    expect(result).toEqual({
      status: "signing_failed",
      error: { errorMessage: "key locked" },
    });
    expect(submittedXdrs()).toEqual([]);
    expect(mockGetTokenPrices).not.toHaveBeenCalled();
    expect(emitMetric).toHaveBeenCalledWith(
      "signing.transaction_failed",
      expect.objectContaining({ source: "internal" }),
    );
  });

  it("hands back a rejected submission with its volume", async () => {
    answerSubmit({ ok: false, body: REJECTED });

    const result = await signAndSubmit(renderCore());

    expect(result).toEqual({
      status: "submit_failed",
      error: { errorMessage: REJECTED, response: REJECTED },
      volume: USDC_VOLUME,
    });
  });

  // The SDK refuses the code, but only analytics reads it: the transaction
  // goes on, and the volume can't be priced.
  it("signs and submits a token whose code the SDK refuses, its volume unpriced", async () => {
    const result = await signAndSubmit(
      renderCore(),
      UNSIGNED_XDR,
      `USDC.e:${USDC_ISSUER}`,
    );

    expect(submittedXdrs()).toEqual([SOFTWARE_SIGNED_XDR]);
    expect(result).toEqual({
      status: "success",
      signedXdr: SOFTWARE_SIGNED_XDR,
      response: SUBMITTED,
      volume: {
        identity: { code: "USDC.e", issuer: USDC_ISSUER, type: "classic" },
        amount: 0.5,
        usdProps: { amount_usd_status: "no_price" },
      },
    });
    expect(mockGetTokenPrices).not.toHaveBeenCalled();
    expect(captureException).toHaveBeenCalledWith(
      expect.stringContaining("Failed to classify an earn transaction's token"),
    );
  });

  it("reports a token the SDK refuses with its StrKeys scrubbed", async () => {
    const unreadableIssuer = `G${"A".repeat(55)}`;

    const result = await signAndSubmit(
      renderCore(),
      UNSIGNED_XDR,
      `USDC:${unreadableIssuer}`,
    );

    expect(result.status).toBe("success");
    expect(captureException).toHaveBeenCalledTimes(1);
    expect(captureException).toHaveBeenCalledWith(
      "Failed to classify an earn transaction's token - Error: invalid asset canonical id: USDC:G*** TESTNET",
    );
  });

  it("drops the price fetch when something throws, and throws on", async () => {
    const cancel = vi.fn();
    vi.spyOn(
      ConfirmationPriceSnapshot,
      "startConfirmationPriceSnapshot",
    ).mockReturnValue({
      resolve: () => {
        throw new Error("snapshot broke");
      },
      cancel,
    });
    const hook = renderCore();

    await act(async () => {
      await expect(
        hook.result.current.signAndSubmit({
          xdr: UNSIGNED_XDR,
          asset: USDC,
          amount: "0.5",
        }),
      ).rejects.toThrow("snapshot broke");
    });

    expect(cancel).toHaveBeenCalledTimes(1);
  });

  describe("refetchBalances", () => {
    it("refreshes the account's balances", async () => {
      const hook = renderCore();

      await act(async () => {
        await hook.result.current.refetchBalances("withdraw");
      });

      expect(mockFetchBalances).toHaveBeenCalledWith(
        TEST_PUBLIC_KEY,
        false,
        TESTNET_NETWORK_DETAILS,
        false,
      );
    });

    // The transaction has landed; a failed refresh must never undo that.
    it("logs a failed refresh rather than throwing it", async () => {
      mockFetchBalances.mockRejectedValue(new Error("network down"));
      const hook = renderCore();

      await act(async () => {
        await hook.result.current.refetchBalances("withdraw");
      });

      expect(captureException).toHaveBeenCalledWith(
        `Failed to fetch balances after earn withdraw - Error: network down ${TESTNET_NETWORK_DETAILS.network}`,
      );
    });
  });
});
