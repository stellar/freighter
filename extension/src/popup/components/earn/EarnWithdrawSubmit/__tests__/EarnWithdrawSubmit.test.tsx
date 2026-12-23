import type { Mock } from "vitest";
import React from "react";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { setI18n } from "react-i18next";
import { Account, Asset, Operation, TransactionBuilder } from "stellar-sdk";

import { stellarSdkServer } from "@shared/api/helpers/stellarSdkServer";
import { WalletType } from "@shared/constants/hardwareWallet";
import { TESTNET_NETWORK_DETAILS } from "@shared/constants/stellar";
import { emitMetric, emitScreenViewed } from "helpers/metrics";
import { EarnWithdrawSubmit } from "popup/components/earn/EarnWithdrawSubmit";
import {
  EarnWithdrawSeed,
  initialState as earnInitialState,
} from "popup/ducks/earn";
import { initialState as transactionSubmissionInitialState } from "popup/ducks/transactionSubmission";
import { readBlendReserveLiquidity } from "popup/helpers/blendLiquidity";
import { buildAndSimulateBlendWithdraw } from "popup/helpers/blendWithdraw";
import { liquidityRead, TEST_PUBLIC_KEY, Wrapper } from "popup/__testHelpers__";
import en from "popup/locales/en/translation.json";
import pt from "popup/locales/pt/translation.json";

const USDC_ISSUER = "GCK3D3V2XNLLKRFGFFFDEJXA4O2J4X36HET2FE446AV3M4U7DPHO3PEM";

// Two distinguishable envelopes, so the assertions can tell "what the flow was
// handed" apart from "what in-page signing produced".
const UNSIGNED_XDR = "AAAA-unsigned";
const HW_SIGNED_XDR = "AAAA-signed-by-device";
const SOFTWARE_SIGNED_XDR = "AAAA-signed-in-page";
// Another envelope in the shared store, which a software wallet must not sign.
const STORED_XDR = "AAAA-in-the-store";
// The fee the confirmed withdrawal was built with.
const FEE = "0.0123";
// A failed contract call: the network says only that it trapped.
const TRAPPED = { transaction: "tx_failed", operations: ["function_trapped"] };
// The pool can pay 280.1 USDC and offers 280: short of the 500 confirmed.
const SHORT = liquidityRead(BigInt("2800000000"), BigInt("2801000000"));

const SEED: EarnWithdrawSeed = {
  publicKey: TEST_PUBLIC_KEY,
  network: TESTNET_NETWORK_DETAILS.network,
  poolId: "CPOOL",
  poolName: "Fixed v2",
  assetId: "CUSDC",
  code: "USDC",
  issuer: USDC_ISSUER,
  decimals: 7,
  collateralTokens: "5001223000",
  suppliedTokens: "0",
  totalTokens: "5001223000",
  priceUsd: 1,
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
// The details sheet reads the date and fee from Horizon; nothing answers here.
vi.mock("@shared/api/helpers/stellarSdkServer", () => ({
  stellarSdkServer: vi.fn(),
}));
vi.mock("popup/helpers/blendLiquidity", async () => ({
  ...(await vi.importActual<typeof import("popup/helpers/blendLiquidity")>(
    "popup/helpers/blendLiquidity",
  )),
  readBlendReserveLiquidity: vi.fn(),
}));
vi.mock("popup/helpers/blendWithdraw", async () => ({
  ...(await vi.importActual<typeof import("popup/helpers/blendWithdraw")>(
    "popup/helpers/blendWithdraw",
  )),
  buildAndSimulateBlendWithdraw: vi.fn(),
}));
// The global mock returns keys as is, which would hide the caption's figures.
vi.mock("react-i18next", async () => ({
  ...(await vi.importActual<typeof import("react-i18next")>("react-i18next")),
  useTranslation: () => ({
    t: (key: string, values: Record<string, unknown> = {}) =>
      Object.entries(values).reduce(
        (text, [name, value]) => text.split(`{{${name}}}`).join(String(value)),
        key,
      ),
    i18n: { changeLanguage: () => Promise.resolve() },
  }),
}));

// The caption's Trans needs an i18next instance, which the test setup
// replaces with an identity mock. This real one runs over the shipped
// bundles, so the caption reads as it ships, in en and in pt.
const { createInstance } =
  await vi.importActual<typeof import("i18next")>("i18next");
const captionI18n = createInstance();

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

/** A submission that has left but not landed; settle it with the result. */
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
    fail: () =>
      settle({
        ok: false,
        json: () => Promise.resolve({ extras: { result_codes: {} } }),
      }),
  };
};

interface RenderParams {
  seed?: EarnWithdrawSeed;
  hardwareWalletType?: WalletType;
  /** What HardwareSign leaves in the store; the flow's prop predates it. */
  preparedTransaction?: string;
  lastSubmitFailed?: boolean;
  onExit?: () => void;
  onFailed?: (isLiquidityFailure: boolean, available?: bigint) => void;
  isStrict?: boolean;
}

const renderSubmit = ({
  seed = SEED,
  hardwareWalletType = WalletType.NONE,
  preparedTransaction = UNSIGNED_XDR,
  lastSubmitFailed = false,
  onExit = vi.fn(),
  onFailed = vi.fn(),
  isStrict = false,
}: RenderParams = {}) => {
  const screenUnderTest = (
    <EarnWithdrawSubmit
      seed={seed}
      amount="500"
      xdr={UNSIGNED_XDR}
      fee={FEE}
      onExit={onExit}
      onFailed={onFailed}
    />
  );
  return render(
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
        earn: { ...earnInitialState, withdraw: seed, lastSubmitFailed },
      }}
    >
      {isStrict ? (
        <React.StrictMode>{screenUnderTest}</React.StrictMode>
      ) : (
        screenUnderTest
      )}
    </Wrapper>,
  );
};

const captionVerbs = () =>
  Array.from(
    screen
      .getByTestId("earn-withdraw-submit-caption")
      .querySelectorAll(".TransactionStatus__caption-verb"),
  ).map((verb) => verb.textContent);

describe("EarnWithdrawSubmit", () => {
  const originalFetch = global.fetch;

  beforeAll(async () => {
    await captionI18n.init({
      lng: "en",
      fallbackLng: "en",
      resources: { en: { translation: en }, pt: { translation: pt } },
    });
    setI18n(captionI18n);
  });

  beforeEach(() => {
    vi.clearAllMocks();
    mockGetTokenPrices.mockResolvedValue({});
    mockSignSoroban.mockResolvedValue({
      signedTransaction: SOFTWARE_SIGNED_XDR,
    });
    mockFetchBalances.mockResolvedValue({ balances: {} });
    (stellarSdkServer as Mock).mockReturnValue({
      transactions: () => ({
        transaction: () => ({ call: () => new Promise(() => undefined) }),
      }),
    });
    answerSubmit(true);
    global.fetch = mockFetch as unknown as typeof global.fetch;
  });

  afterAll(() => {
    global.fetch = originalFetch;
  });

  it("signs in the popup and submits once per mount, even when effects run twice", async () => {
    // StrictMode runs the mount effect twice; the screen must post once.
    renderSubmit({ isStrict: true, preparedTransaction: STORED_XDR });

    await screen.findByTestId("earn-withdraw-submit-done");
    expect(submittedXdrs()).toEqual([SOFTWARE_SIGNED_XDR]);
    expect(mockSignSoroban).toHaveBeenCalledTimes(1);
    expect(mockSignSoroban).toHaveBeenCalledWith(
      expect.objectContaining({ transactionXDR: UNSIGNED_XDR }),
    );
  });

  it("submits the device-signed envelope without signing again", async () => {
    renderSubmit({
      hardwareWalletType: WalletType.LEDGER,
      preparedTransaction: HW_SIGNED_XDR,
    });

    await waitFor(() => expect(submittedXdrs()).toEqual([HW_SIGNED_XDR]));
    expect(mockSignSoroban).not.toHaveBeenCalled();
  });

  it("shows the withdrawal in progress, then complete", async () => {
    const submission = holdSubmission();
    renderSubmit();

    await waitFor(() => expect(submittedXdrs()).toHaveLength(1));
    const view = screen.getByTestId("earn-withdraw-submit");
    expect(view).toHaveTextContent("Withdraw in progress");
    expect(
      screen.getByTestId("earn-withdraw-submit-caption"),
    ).toHaveTextContent("Withdrawing 500.00 USDC from Fixed v2 Pool");
    expect(captionVerbs()).toEqual(["Withdrawing", "from"]);
    expect(view).toHaveTextContent(
      "You can close this screen, your transaction should be complete in less than a minute.",
    );
    expect(
      screen.getByTestId("earn-withdraw-submit-close"),
    ).toBeInTheDocument();
    expect(
      screen.queryByTestId("earn-withdraw-submit-done"),
    ).not.toBeInTheDocument();

    await act(async () => {
      submission.succeed();
    });

    await screen.findByTestId("earn-withdraw-submit-done");
    expect(view).toHaveTextContent("Withdraw complete");
    expect(
      screen.getByTestId("earn-withdraw-submit-caption"),
    ).toHaveTextContent("Withdrew 500.00 USDC from Fixed v2 Pool");
    expect(captionVerbs()).toEqual(["Withdrew", "from"]);
    expect(
      screen.queryByTestId("earn-withdraw-submit-close"),
    ).not.toBeInTheDocument();
  });

  it("reads as a sentence in pt, the amount first once complete", async () => {
    await captionI18n.changeLanguage("pt");
    try {
      const submission = holdSubmission();
      // A name that already ends with Pool reads the same in either language.
      renderSubmit({ seed: { ...SEED, poolName: "YieldBlox Pool" } });

      await waitFor(() => expect(submittedXdrs()).toHaveLength(1));
      expect(
        screen.getByTestId("earn-withdraw-submit-caption"),
      ).toHaveTextContent("Sacando 500.00 USDC de YieldBlox Pool");
      expect(captionVerbs()).toEqual(["Sacando", "de"]);

      await act(async () => {
        submission.succeed();
      });

      await screen.findByTestId("earn-withdraw-submit-done");
      expect(
        screen.getByTestId("earn-withdraw-submit-caption"),
      ).toHaveTextContent("500.00 USDC sacado de YieldBlox Pool");
      expect(captionVerbs()).toEqual(["sacado de"]);
    } finally {
      await captionI18n.changeLanguage("en");
    }
  });

  it("shows the pool's name as it is, even with characters markup escapes", async () => {
    renderSubmit({ seed: { ...SEED, poolName: "A/B & Co's <b>Pool</b>" } });

    await screen.findByTestId("earn-withdraw-submit-done");
    expect(
      screen.getByTestId("earn-withdraw-submit-caption"),
    ).toHaveTextContent(
      "Withdrew 500.00 USDC from A/B & Co's <b>Pool</b> Pool",
    );
    expect(captionVerbs()).toEqual(["Withdrew", "from"]);
  });

  it("leaves with Close while in flight and with Done once complete", async () => {
    const submission = holdSubmission();
    const onExit = vi.fn();
    renderSubmit({ onExit });

    fireEvent.click(await screen.findByTestId("earn-withdraw-submit-close"));
    expect(onExit).toHaveBeenCalledTimes(1);

    await act(async () => {
      submission.succeed();
    });
    fireEvent.click(await screen.findByTestId("earn-withdraw-submit-done"));
    expect(onExit).toHaveBeenCalledTimes(2);
  });

  // The second click of a double click on Review's Confirm lands on Close,
  // which takes Confirm's place under the pointer.
  it("stays open for the second click of a double click", async () => {
    const submission = holdSubmission();
    const onExit = vi.fn();
    renderSubmit({ onExit });
    const close = await screen.findByTestId("earn-withdraw-submit-close");

    fireEvent.click(close, { detail: 2 });

    expect(onExit).not.toHaveBeenCalled();
    expect(
      (emitMetric as Mock).mock.calls.filter(
        ([name]) => name === "earn.withdraw_processing_dismissed",
      ),
    ).toEqual([]);
    expect(screen.getByTestId("earn-withdraw-submit")).toHaveTextContent(
      "Withdraw in progress",
    );

    // A click of its own still closes.
    fireEvent.click(close, { detail: 1 });

    expect(onExit).toHaveBeenCalledTimes(1);
    expect(
      (emitMetric as Mock).mock.calls.filter(
        ([name]) => name === "earn.withdraw_processing_dismissed",
      ),
    ).toHaveLength(1);

    await act(async () => {
      submission.succeed();
    });
  });

  it("opens the withdrawal's own record from View transaction", async () => {
    renderSubmit();

    fireEvent.click(await screen.findByTestId("earn-withdraw-submit-view-tx"));

    const sheet = screen.getByTestId("earn-withdraw-details");
    expect(sheet.closest(".SlideupModal")).toHaveClass("open");
    expect(sheet).toHaveTextContent("Withdrew USDC");
    expect(screen.getByTestId("earn-withdraw-details-pool")).toHaveTextContent(
      "Fixed v2 Pool",
    );
    expect(
      screen.getByTestId("earn-withdraw-details-amount"),
    ).toHaveTextContent("500.00 USDC");
  });

  it("refreshes the balances once the withdrawal lands", async () => {
    renderSubmit();

    await screen.findByTestId("earn-withdraw-submit-done");
    expect(mockFetchBalances).toHaveBeenCalledTimes(1);
  });

  it("hands a failure back to the flow, not as a liquidity one", async () => {
    answerSubmit(false);
    const onFailed = vi.fn();
    renderSubmit({ onFailed });

    await waitFor(() =>
      expect(onFailed).toHaveBeenCalledWith(false, undefined),
    );
    expect(onFailed).toHaveBeenCalledTimes(1);
    expect(
      screen.queryByTestId("earn-withdraw-submit-done"),
    ).not.toBeInTheDocument();
  });

  it("hands back a failure that lands after the screen is gone", async () => {
    // Close leaves the screen, not the withdrawal: it was already submitted.
    const submission = holdSubmission();
    const onFailed = vi.fn();
    const { unmount } = renderSubmit({ onFailed });

    await waitFor(() => expect(submittedXdrs()).toHaveLength(1));
    unmount();
    await act(async () => {
      submission.fail();
    });

    await waitFor(() =>
      expect(onFailed).toHaveBeenCalledWith(false, undefined),
    );
  });

  it("hands a liquidity failure back with what the pool's fresh read offers", async () => {
    refuseSubmit(TRAPPED);
    (readBlendReserveLiquidity as Mock).mockResolvedValue(SHORT);
    const onFailed = vi.fn();
    renderSubmit({ onFailed });

    await waitFor(() =>
      expect(onFailed).toHaveBeenCalledWith(true, SHORT.available),
    );
    expect(onFailed).toHaveBeenCalledTimes(1);
  });

  it("asks the pool again with the fee the withdrawal was confirmed with", async () => {
    refuseSubmit(TRAPPED);
    (readBlendReserveLiquidity as Mock).mockResolvedValue(null);
    (buildAndSimulateBlendWithdraw as Mock).mockRejectedValue(
      new Error("HostError: Error(Contract, #1207)"),
    );
    const onFailed = vi.fn();
    renderSubmit({ onFailed });

    await waitFor(() => expect(onFailed).toHaveBeenCalledWith(true, undefined));
    expect(buildAndSimulateBlendWithdraw).toHaveBeenCalledWith(
      expect.objectContaining({ transactionFee: FEE }),
    );
  });

  it("does not resubmit an envelope the network already rejected", async () => {
    renderSubmit({ lastSubmitFailed: true });

    expect(screen.getByTestId("earn-withdraw-submit")).toBeInTheDocument();
    await act(async () => {});
    expect(submittedXdrs()).toEqual([]);
    expect(mockSignSoroban).not.toHaveBeenCalled();
  });

  describe("analytics", () => {
    const PROCESSING_VIEW = [
      "earn_withdraw_processing",
      { flow: "earn", step: "processing" },
    ];
    const SUCCESS_VIEW = [
      "earn_withdraw_success",
      { flow: "earn", step: "success" },
    ];
    const screenViews = () => (emitScreenViewed as Mock).mock.calls;
    const viewsOf = (screenName: string) =>
      screenViews().filter(([name]) => name === screenName);
    const eventsNamed = (eventName: string) =>
      (emitMetric as Mock).mock.calls.filter(([name]) => name === eventName);

    it("reports in progress once per mount, even when effects run twice, then complete once", async () => {
      const submission = holdSubmission();
      renderSubmit({ isStrict: true });

      await waitFor(() => expect(submittedXdrs()).toHaveLength(1));
      expect(screenViews()).toEqual([PROCESSING_VIEW]);

      await act(async () => {
        submission.succeed();
      });
      await screen.findByTestId("earn-withdraw-submit-done");

      expect(screenViews()).toEqual([PROCESSING_VIEW, SUCCESS_VIEW]);

      // Renders again as the record's sheet opens and closes.
      fireEvent.click(screen.getByTestId("earn-withdraw-submit-view-tx"));
      fireEvent.keyDown(document, { key: "Escape" });

      expect(viewsOf("earn_withdraw_processing")).toEqual([PROCESSING_VIEW]);
      expect(viewsOf("earn_withdraw_success")).toEqual([SUCCESS_VIEW]);
    });

    it("reports the transaction's details each time the record opens them, and not the record itself", async () => {
      const DETAILS_VIEW = [
        "earn_withdraw_transaction_details",
        { flow: "earn" },
      ];
      // An envelope the record can decode, so it offers Transaction details.
      const signedEnvelope = new TransactionBuilder(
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
      mockSignSoroban.mockResolvedValue({ signedTransaction: signedEnvelope });
      renderSubmit();

      fireEvent.click(
        await screen.findByTestId("earn-withdraw-submit-view-tx"),
      );

      expect(
        screen.getByTestId("earn-withdraw-details").closest(".SlideupModal"),
      ).toHaveClass("open");
      expect(viewsOf("earn_withdraw_transaction_details")).toEqual([]);

      fireEvent.click(screen.getByTestId("earn-withdraw-details-btn"));

      expect(
        screen.getByTestId("earn-withdraw-details-pane"),
      ).toBeInTheDocument();
      expect(viewsOf("earn_withdraw_transaction_details")).toEqual([
        DETAILS_VIEW,
      ]);

      // Back to the record, then into its details again.
      fireEvent.click(screen.getByTestId("earn-withdraw-details-close"));
      fireEvent.click(screen.getByTestId("earn-withdraw-details-btn"));

      expect(viewsOf("earn_withdraw_transaction_details")).toEqual([
        DETAILS_VIEW,
        DETAILS_VIEW,
      ]);
    });

    it("reports Close while in flight as a dismissal, and the outcome still once", async () => {
      const submission = holdSubmission();
      const onExit = vi.fn();
      renderSubmit({ onExit });

      fireEvent.click(await screen.findByTestId("earn-withdraw-submit-close"));

      expect(onExit).toHaveBeenCalledTimes(1);
      expect(eventsNamed("earn.withdraw_processing_dismissed")).toEqual([
        [
          "earn.withdraw_processing_dismissed",
          { protocol: "blend", asset_code: "USDC", pool_id: "CPOOL" },
        ],
      ]);

      await act(async () => {
        submission.succeed();
      });

      await waitFor(() =>
        expect(eventsNamed("earn.withdraw_completed")).toHaveLength(1),
      );
      expect(eventsNamed("earn.withdraw_failed")).toEqual([]);
    });
  });
});
