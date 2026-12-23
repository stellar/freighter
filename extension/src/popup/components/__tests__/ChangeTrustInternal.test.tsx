import React from "react";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";

import { ChangeTrustInternal } from "popup/components/manageAssets/ManageAssetRows/ChangeTrustInternal";
import { Wrapper, mockBalances } from "popup/__testHelpers__";
import { TESTNET_NETWORK_DETAILS } from "@shared/constants/stellar";

import * as GetManageAssetXDR from "popup/helpers/getManageAssetXDR";
import * as ApiInternal from "@shared/api/internal";
import * as CheckForSuspiciousAsset from "popup/helpers/checkForSuspiciousAsset";
import * as BlockaidHelpers from "popup/helpers/blockaid";
import * as StellarSdkServer from "@shared/api/helpers/stellarSdkServer";

const TEST_TX = {
  signatureBase: () => "signatureBase",
  toXdr: () => "toXDR",
  _networkPassphrase: "Test SDF Network ; September 2015",
  _tx: {},
  signatures: [],
  fee: "100",
  _envelopeType: { name: "envelopeTypeTx", value: 2 },
  _memo: {},
  _sequence: "2457228099452961",
  _source: "GBKWMR7TJ7BBICOOXRY2SWXKCWPTOHZPI6MP4LNNE5A73VP3WADGG3CH",
  _timeBounds: { minTime: "0", maxTime: "0" },
  operations: [
    {
      type: "changeTrust",
      line: {
        code: "USDC",
        issuer: "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
      },
      limit: "922337203685.4775807",
    },
  ],
};

vi.mock("stellar-sdk", async () => {
  const original =
    await vi.importActual<typeof import("stellar-sdk")>("stellar-sdk");
  return {
    Asset: original.Asset,
    BASE_FEE: original.BASE_FEE,
    Operation: original.Operation,
    Networks: original.Networks,
    Horizon: original.Horizon,
    rpc: original.rpc,
    StrKey: {
      ...original.StrKey,
      encodeEd25519PublicKey: () =>
        "GBKWMR7TJ7BBICOOXRY2SWXKCWPTOHZPI6MP4LNNE5A73VP3WADGG3CH",
    },
    TransactionBuilder: {
      fromXdr: () => TEST_TX as any,
    },
    Keypair: {
      fromPublicKey: () => ({
        // v17: xdr.SignatureHint is a 4-byte, hex-encoding BytesValue that
        // validates its input — a placeholder string throws "invalid hex
        // input" rather than passing through as it did on v16.
        signatureHint: () => new Uint8Array([1, 2, 3, 4]),
      }),
    },
    xdr: {
      DecoratedSignature: original.xdr.DecoratedSignature,
      encodeBytes: original.xdr.encodeBytes,
      decodeBytes: original.xdr.decodeBytes,
    },
  };
});

vi.mock("@ledgerhq/hw-transport-webhid", async () => {
  const original = await vi.importActual<
    typeof import("@ledgerhq/hw-transport-webhid")
  >("@ledgerhq/hw-transport-webhid");
  return {
    default: {
      ...original,
      create: () => Promise.resolve({ close: () => Promise.resolve() }),
      list: () => Promise.resolve([{ close: () => Promise.resolve() }]),
      request: () => Promise.resolve({ close: () => Promise.resolve() }),
    },
  };
});

vi.mock("@ledgerhq/hw-app-str", () => {
  return {
    default: vi.fn().mockImplementation(function () {
      return {
        getPublicKey: () =>
          Promise.resolve({
            rawPublicKey: vi.fn(),
          }),
        // v17: xdr.Signature validates its input too, so hand back bytes.
        signTransaction: () =>
          Promise.resolve({ signature: new Uint8Array(64).fill(1) }),
      };
    }),
  };
});

// Ledger account matching keys used by ManageAssetRows tests
const LEDGER_PUBLIC_KEY =
  "GBKWMR7TJ7BBICOOXRY2SWXKCWPTOHZPI6MP4LNNE5A73VP3WADGG3CH";

const PRELOADED_STATE = {
  auth: {
    hasPrivateKey: true,
    allAccounts: [
      {
        hardwareWalletType: "",
        imported: false,
        name: "Account 1",
        publicKey: "G1",
      },
      {
        hardwareWalletType: "",
        imported: true,
        name: "Account 2",
        publicKey: "G2",
      },
      {
        hardwareWalletType: "Ledger",
        imported: true,
        name: "Ledger 1",
        publicKey: LEDGER_PUBLIC_KEY,
      },
    ],
    publicKey: LEDGER_PUBLIC_KEY,
  },
  settings: {
    networkDetails: TESTNET_NETWORK_DETAILS,
  },
};

const ASSET = {
  code: "USDC",
  issuer: "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
  image: null,
  domain: "centre.io",
  contract: "",
};

const renderComponent = (props: Record<string, unknown> = {}) =>
  render(
    <Wrapper state={PRELOADED_STATE} routes={["/"]}>
      <ChangeTrustInternal
        asset={ASSET}
        addTrustline
        publicKey={LEDGER_PUBLIC_KEY}
        networkDetails={TESTNET_NETWORK_DETAILS}
        onCancel={vi.fn()}
        {...props}
      />
    </Wrapper>,
  );

describe("ChangeTrustInternal", () => {
  vi.spyOn(GetManageAssetXDR, "getManageAssetXDR").mockImplementation(() =>
    Promise.resolve(
      "AAAAAgAAAABVZkfzT8IUCc68cala6hWfNx8vR5j+La0nQf3V+7AGYwAAAGQACLrWAAAAIQAAAAEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAEAAAAAAAAABgAAAAFVU0RDAAAAAEI+fQXy7K+/7BkrIVo/G+lq7bjY5wJUq+NBPgIH3layf/////////8AAAAAAAAAAA==",
    ),
  );

  vi.spyOn(
    CheckForSuspiciousAsset,
    "checkForSuspiciousAsset",
  ).mockImplementation(() =>
    Promise.resolve({ isRevocable: false, isInvalidDomain: false }),
  );

  vi.spyOn(BlockaidHelpers, "scanAsset").mockImplementation(() =>
    Promise.resolve({
      result_type: "Benign",
      address: "",
      chain: "stellar",
      attack_types: {},
      fees: {},
    } as any),
  );

  vi.spyOn(StellarSdkServer, "stellarSdkServer").mockImplementation(
    () =>
      ({
        accounts: {
          accountId: () => ({
            call: () => Promise.resolve({ balances: [] }),
          }),
        },
      }) as any,
  );

  vi.spyOn(ApiInternal, "getAccountBalances").mockImplementation(() =>
    Promise.resolve(mockBalances),
  );

  afterEach(() => {
    vi.clearAllMocks();
  });

  it("calls onSuccess (not onCancel) after a successful submit", async () => {
    const onSuccess = vi.fn();
    const onCancel = vi.fn();

    vi.spyOn(global, "fetch").mockImplementation(() =>
      Promise.resolve({
        ok: true,
        json: async () => ({
          envelope_xdr:
            "AAAAAgAAAABngBTmbmUycqG2cAMHcomSR80dRzGtKzxM6gb3yySD5AAPQkAAAYjdAAAA9gAAAAEAAAAAAAAAAAAAAABmXjffAAAAAAAAAAEAAAAAAAAABgAAAAFVU0RDAAAAACYFzNOyHT8GgwiyzcOOhwLtCctwM/RiSnrFp7JOe8xeAAAAAAAAAAAAAAAAAAAAAcskg+QAAABAA/rRMU+KKsxCX1pDBuCvYDz+eQTCsY9bzgPU4J+Xe3vOWUa8YOzWlL3N3zlxHVx9hsB7a8dpSXMSAINjjsY4Dg==",
          hash: "hash",
          successful: true,
        }),
      } as any),
    );

    vi.spyOn(ApiInternal, "getHiddenAssets").mockImplementation(() =>
      Promise.resolve({
        hiddenAssets: {},
        error: "",
      }),
    );

    renderComponent({ onSuccess, onCancel });

    await waitFor(() =>
      expect(
        screen.getByTestId("ChangeTrustInternal__Body"),
      ).toBeInTheDocument(),
    );

    fireEvent.click(screen.getByText("Confirm"));

    await waitFor(() =>
      expect(screen.getByTestId("SubmitTransaction__Title")).toHaveTextContent(
        "Submitting",
      ),
    );

    await waitFor(() =>
      expect(
        screen.getByTestId("SubmitTransaction__Title__Success"),
      ).toBeInTheDocument(),
    );

    fireEvent.click(screen.getByText("Done"));

    await waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1));
    expect(onCancel).not.toHaveBeenCalled();
  });

  const SUCCESSFUL_SUBMIT_RESPONSE = {
    ok: true,
    json: async () => ({
      envelope_xdr:
        "AAAAAgAAAABngBTmbmUycqG2cAMHcomSR80dRzGtKzxM6gb3yySD5AAPQkAAAYjdAAAA9gAAAAEAAAAAAAAAAAAAAABmXjffAAAAAAAAAAEAAAAAAAAABgAAAAFVU0RDAAAAACYFzNOyHT8GgwiyzcOOhwLtCctwM/RiSnrFp7JOe8xeAAAAAAAAAAAAAAAAAAAAAcskg+QAAABAA/rRMU+KKsxCX1pDBuCvYDz+eQTCsY9bzgPU4J+Xe3vOWUa8YOzWlL3N3zlxHVx9hsB7a8dpSXMSAINjjsY4Dg==",
      hash: "hash",
      successful: true,
    }),
  } as any;

  const submitAndAwaitSuccess = async () => {
    await waitFor(() =>
      expect(
        screen.getByTestId("ChangeTrustInternal__Body"),
      ).toBeInTheDocument(),
    );

    fireEvent.click(screen.getByText("Confirm"));

    await waitFor(() =>
      expect(
        screen.getByTestId("SubmitTransaction__Title__Success"),
      ).toBeInTheDocument(),
    );
  };

  it("clears a stored hidden flag for the asset after a successful add", async () => {
    vi.spyOn(global, "fetch").mockImplementation(() =>
      Promise.resolve(SUCCESSFUL_SUBMIT_RESPONSE),
    );
    vi.spyOn(ApiInternal, "getHiddenAssets").mockImplementation(() =>
      Promise.resolve({
        hiddenAssets: { [`${ASSET.code}:${ASSET.issuer}`]: "hidden" },
        error: "",
      }),
    );
    const changeVisibility = vi
      .spyOn(ApiInternal, "changeAssetVisibility")
      .mockImplementation(() =>
        Promise.resolve({ hiddenAssets: {}, error: "" }),
      );

    renderComponent({ addTrustline: true });
    await submitAndAwaitSuccess();

    await waitFor(() => expect(changeVisibility).toHaveBeenCalledTimes(1));
    expect(changeVisibility).toHaveBeenCalledWith({
      assetIssuer: `${ASSET.code}:${ASSET.issuer}`,
      assetVisibility: "visible",
      activePublicKey: LEDGER_PUBLIC_KEY,
      network: TESTNET_NETWORK_DETAILS.network,
    });
  });

  it("notifies the caller only once the hidden flag is cleared", async () => {
    vi.spyOn(global, "fetch").mockImplementation(() =>
      Promise.resolve(SUCCESSFUL_SUBMIT_RESPONSE),
    );
    vi.spyOn(ApiInternal, "getHiddenAssets").mockImplementation(() =>
      Promise.resolve({
        hiddenAssets: { [`${ASSET.code}:${ASSET.issuer}`]: "hidden" },
        error: "",
      }),
    );
    let finishWrite = () => {};
    const changeVisibility = vi
      .spyOn(ApiInternal, "changeAssetVisibility")
      .mockImplementation(
        () =>
          new Promise((resolve) => {
            finishWrite = () => resolve({ hiddenAssets: {}, error: "" });
          }),
      );
    const onTransactionSuccess = vi.fn();

    renderComponent({ addTrustline: true, onTransactionSuccess });
    await submitAndAwaitSuccess();

    await waitFor(() => expect(changeVisibility).toHaveBeenCalledTimes(1));
    // The dApp request must not resolve (and close the popup) while the
    // cleanup write is still in flight.
    expect(onTransactionSuccess).not.toHaveBeenCalled();

    finishWrite();

    await waitFor(() => expect(onTransactionSuccess).toHaveBeenCalledTimes(1));
  });

  it("leaves the hidden map alone when the added asset was not hidden", async () => {
    vi.spyOn(global, "fetch").mockImplementation(() =>
      Promise.resolve(SUCCESSFUL_SUBMIT_RESPONSE),
    );
    const getHidden = vi
      .spyOn(ApiInternal, "getHiddenAssets")
      .mockImplementation(() =>
        Promise.resolve({ hiddenAssets: {}, error: "" }),
      );
    const changeVisibility = vi
      .spyOn(ApiInternal, "changeAssetVisibility")
      .mockImplementation(() =>
        Promise.resolve({ hiddenAssets: {}, error: "" }),
      );

    renderComponent({ addTrustline: true });
    await submitAndAwaitSuccess();

    await waitFor(() => expect(getHidden).toHaveBeenCalled());
    expect(changeVisibility).not.toHaveBeenCalled();
  });

  it("leaves the hidden map alone after a successful remove", async () => {
    vi.spyOn(global, "fetch").mockImplementation(() =>
      Promise.resolve(SUCCESSFUL_SUBMIT_RESPONSE),
    );
    vi.spyOn(ApiInternal, "getHiddenAssets").mockImplementation(() =>
      Promise.resolve({ hiddenAssets: {}, error: "" }),
    );
    const changeVisibility = vi
      .spyOn(ApiInternal, "changeAssetVisibility")
      .mockImplementation(() =>
        Promise.resolve({ hiddenAssets: {}, error: "" }),
      );

    renderComponent({ addTrustline: false });
    await submitAndAwaitSuccess();

    expect(changeVisibility).not.toHaveBeenCalled();
  });

  it("calls onCancel on Done when onSuccess is not provided (backward-compatible default)", async () => {
    const onCancel = vi.fn();

    vi.spyOn(global, "fetch").mockImplementation(() =>
      Promise.resolve({
        ok: true,
        json: async () => ({
          envelope_xdr: "AAAAAgAAAA==",
          hash: "hash",
          successful: true,
        }),
      } as any),
    );

    vi.spyOn(ApiInternal, "getHiddenAssets").mockImplementation(() =>
      Promise.resolve({
        hiddenAssets: {},
        error: "",
      }),
    );

    renderComponent({ onCancel });

    await waitFor(() =>
      expect(
        screen.getByTestId("ChangeTrustInternal__Body"),
      ).toBeInTheDocument(),
    );

    fireEvent.click(screen.getByText("Confirm"));

    await waitFor(() =>
      expect(
        screen.getByTestId("SubmitTransaction__Title__Success"),
      ).toBeInTheDocument(),
    );

    fireEvent.click(screen.getByText("Done"));

    await waitFor(() => expect(onCancel).toHaveBeenCalledTimes(1));
  });

  it("defaults the fee to the base fee in XLM when no initialFee is given", async () => {
    renderComponent();

    await waitFor(() =>
      expect(
        screen.getByTestId("ChangeTrustInternal__Body"),
      ).toBeInTheDocument(),
    );

    const feeValue = screen.getByTestId(
      "ChangeTrustInternal__Metadata__Value__Fee",
    );
    // baseFeeStroops = stroopToXlm(BASE_FEE) = "0.00001"
    expect(feeValue).toHaveTextContent("0.00001 XLM");
  });

  it("displays the provided initialFee (the disclosed fee == the charged fee)", async () => {
    renderComponent({ initialFee: "0.0011234" });

    await waitFor(() =>
      expect(
        screen.getByTestId("ChangeTrustInternal__Body"),
      ).toBeInTheDocument(),
    );

    const feeValue = screen.getByTestId(
      "ChangeTrustInternal__Metadata__Value__Fee",
    );
    expect(feeValue).toHaveTextContent("0.0011234 XLM");
    // Guards the old unit bug: a stroops-denominated value rendered as XLM.
    expect(feeValue).not.toHaveTextContent("100 XLM");
  });
});
