import React from "react";
import {
  render,
  screen,
  waitFor,
  fireEvent,
  within,
} from "@testing-library/react";

import { ChangeTrustInternal } from "popup/components/manageAssets/ManageAssetRows/ChangeTrustInternal";
import { Wrapper, mockBalances } from "popup/__testHelpers__";
import { TESTNET_NETWORK_DETAILS } from "@shared/constants/stellar";
import { truncateString } from "helpers/stellar";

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

jest.mock("stellar-sdk", () => {
  const original = jest.requireActual("stellar-sdk");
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

jest.mock("@ledgerhq/hw-transport-webhid", () => {
  const original = jest.requireActual("@ledgerhq/hw-transport-webhid");
  return {
    ...original,
    create: () => Promise.resolve({ close: () => Promise.resolve() }),
    list: () => Promise.resolve([{ close: () => Promise.resolve() }]),
    request: () => Promise.resolve({ close: () => Promise.resolve() }),
  };
});

jest.mock("@ledgerhq/hw-app-str", () => {
  return jest.fn().mockImplementation(() => {
    return {
      getPublicKey: () =>
        Promise.resolve({
          rawPublicKey: jest.fn(),
        }),
      // v17: xdr.Signature validates its input too, so hand back bytes.
      signTransaction: () =>
        Promise.resolve({ signature: new Uint8Array(64).fill(1) }),
    };
  });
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
        onCancel={jest.fn()}
        {...props}
      />
    </Wrapper>,
  );

describe("ChangeTrustInternal", () => {
  jest
    .spyOn(GetManageAssetXDR, "getManageAssetXDR")
    .mockImplementation(() =>
      Promise.resolve(
        "AAAAAgAAAABVZkfzT8IUCc68cala6hWfNx8vR5j+La0nQf3V+7AGYwAAAGQACLrWAAAAIQAAAAEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAEAAAAAAAAABgAAAAFVU0RDAAAAAEI+fQXy7K+/7BkrIVo/G+lq7bjY5wJUq+NBPgIH3layf/////////8AAAAAAAAAAA==",
      ),
    );

  jest
    .spyOn(CheckForSuspiciousAsset, "checkForSuspiciousAsset")
    .mockImplementation(() =>
      Promise.resolve({ isRevocable: false, isInvalidDomain: false }),
    );

  jest.spyOn(BlockaidHelpers, "scanAsset").mockImplementation(() =>
    Promise.resolve({
      result_type: "Benign",
      address: "",
      chain: "stellar",
      attack_types: {},
      fees: {},
    } as any),
  );

  jest.spyOn(StellarSdkServer, "stellarSdkServer").mockImplementation(
    () =>
      ({
        accounts: {
          accountId: () => ({
            call: () => Promise.resolve({ balances: [] }),
          }),
        },
      }) as any,
  );

  jest
    .spyOn(ApiInternal, "getAccountBalances")
    .mockImplementation(() => Promise.resolve(mockBalances));

  afterEach(() => {
    jest.clearAllMocks();
  });

  it("calls onSuccess (not onCancel) after a successful submit", async () => {
    const onSuccess = jest.fn();
    const onCancel = jest.fn();

    jest.spyOn(global, "fetch").mockImplementation(() =>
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

    jest.spyOn(ApiInternal, "getHiddenAssets").mockImplementation(() =>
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
    jest
      .spyOn(global, "fetch")
      .mockImplementation(() => Promise.resolve(SUCCESSFUL_SUBMIT_RESPONSE));
    jest.spyOn(ApiInternal, "getHiddenAssets").mockImplementation(() =>
      Promise.resolve({
        hiddenAssets: { [`${ASSET.code}:${ASSET.issuer}`]: "hidden" },
        error: "",
      }),
    );
    const changeVisibility = jest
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
    jest
      .spyOn(global, "fetch")
      .mockImplementation(() => Promise.resolve(SUCCESSFUL_SUBMIT_RESPONSE));
    jest.spyOn(ApiInternal, "getHiddenAssets").mockImplementation(() =>
      Promise.resolve({
        hiddenAssets: { [`${ASSET.code}:${ASSET.issuer}`]: "hidden" },
        error: "",
      }),
    );
    let finishWrite = () => {};
    const changeVisibility = jest
      .spyOn(ApiInternal, "changeAssetVisibility")
      .mockImplementation(
        () =>
          new Promise((resolve) => {
            finishWrite = () => resolve({ hiddenAssets: {}, error: "" });
          }),
      );
    const onTransactionSuccess = jest.fn();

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
    jest
      .spyOn(global, "fetch")
      .mockImplementation(() => Promise.resolve(SUCCESSFUL_SUBMIT_RESPONSE));
    const getHidden = jest
      .spyOn(ApiInternal, "getHiddenAssets")
      .mockImplementation(() =>
        Promise.resolve({ hiddenAssets: {}, error: "" }),
      );
    const changeVisibility = jest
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
    jest
      .spyOn(global, "fetch")
      .mockImplementation(() => Promise.resolve(SUCCESSFUL_SUBMIT_RESPONSE));
    jest
      .spyOn(ApiInternal, "getHiddenAssets")
      .mockImplementation(() =>
        Promise.resolve({ hiddenAssets: {}, error: "" }),
      );
    const changeVisibility = jest
      .spyOn(ApiInternal, "changeAssetVisibility")
      .mockImplementation(() =>
        Promise.resolve({ hiddenAssets: {}, error: "" }),
      );

    renderComponent({ addTrustline: false });
    await submitAndAwaitSuccess();

    expect(changeVisibility).not.toHaveBeenCalled();
  });

  it("calls onCancel on Done when onSuccess is not provided (backward-compatible default)", async () => {
    const onCancel = jest.fn();

    jest.spyOn(global, "fetch").mockImplementation(() =>
      Promise.resolve({
        ok: true,
        json: async () => ({
          envelope_xdr: "AAAAAgAAAA==",
          hash: "hash",
          successful: true,
        }),
      } as any),
    );

    jest.spyOn(ApiInternal, "getHiddenAssets").mockImplementation(() =>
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

  it("keeps Manage Assets' own summary by default", async () => {
    renderComponent();

    await waitFor(() =>
      expect(
        screen.getByTestId("ChangeTrustInternal__Body"),
      ).toBeInTheDocument(),
    );

    expect(
      screen.getByTestId("ChangeTrustInternal__TitleRow"),
    ).toHaveTextContent("Confirm Transaction");
    expect(
      screen.getByTestId("ChangeTrustInternal__TitleRow__Domain"),
    ).toHaveTextContent("centre.io");
    expect(
      screen.getByTestId("SignTransaction__TrustlineRow__Asset"),
    ).toHaveTextContent("USDC");
    expect(
      screen.queryByTestId("ChangeTrustInternal__AddTrustline"),
    ).not.toBeInTheDocument();
  });

  // The add-token sheet a position opens for a token whose trustline the
  // account removed: this same review, with the sheet's own summary.
  describe("with the add-trustline summary", () => {
    // Testnet USDC's contract, which its code and issuer derive.
    const USDC_SAC = "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA";
    // A position carries no home domain, and no contract: the token is classic.
    const POSITION_ASSET = { ...ASSET, domain: null, contract: undefined };

    const renderAddTrustline = async (props: Record<string, unknown> = {}) => {
      renderComponent({
        asset: POSITION_ASSET,
        summaryLayout: "addTrustline",
        ...props,
      });
      return screen.findByTestId("ChangeTrustInternal__AddTrustline");
    };

    // CopyText copies through copy-to-clipboard, which puts the text in a span
    // on <body> and runs execCommand("copy"); jsdom has no execCommand.
    const mockCopy = jest.fn();
    const originalExecCommand = document.execCommand;
    beforeAll(() => {
      document.execCommand = jest.fn((command: string) => {
        if (command === "copy") {
          mockCopy(document.body.lastElementChild?.textContent);
        }
        return true;
      });
    });
    afterAll(() => {
      document.execCommand = originalExecCommand;
    });

    it("shows the token, what adding it creates and costs, and its contract", async () => {
      const summary = await renderAddTrustline();

      expect(
        within(summary).getByTestId("ChangeTrustInternal__AddTrustline__Title"),
      ).toHaveTextContent("Add token");
      expect(
        within(summary).getByTestId("ChangeTrustInternal__AddTrustline__Code"),
      ).toHaveTextContent("USDC");
      // The default summary's title and domain line make way for it.
      expect(
        screen.queryByTestId("ChangeTrustInternal__TitleRow"),
      ).not.toBeInTheDocument();
      expect(screen.queryByText("Confirm Transaction")).not.toBeInTheDocument();

      const createTrustline = within(summary).getByTestId(
        "ChangeTrustInternal__AddTrustline__CreateTrustline",
      );
      expect(createTrustline).toHaveTextContent("Create trustline");
      expect(createTrustline).toHaveTextContent("USDC");
      expect(
        within(summary).getByTestId(
          "ChangeTrustInternal__AddTrustline__Reserve",
        ),
      ).toHaveTextContent("0.5 XLM is required as a reserve");
      const account = within(summary).getByTestId(
        "ChangeTrustInternal__AddTrustline__Account",
      );
      expect(account).toHaveTextContent("Account");
      expect(account).toHaveTextContent(truncateString(LEDGER_PUBLIC_KEY));
      const fee = within(summary).getByTestId(
        "ChangeTrustInternal__AddTrustline__Fee",
      );
      expect(fee).toHaveTextContent("Fee");
      // The base fee, in XLM.
      expect(fee).toHaveTextContent("0.00001 XLM");

      const address = within(summary).getByTestId(
        "ChangeTrustInternal__AddTrustline__TokenAddress",
      );
      expect(address).toHaveTextContent("Token address");
      expect(address).toHaveTextContent("CBIE…DAMA");
      fireEvent.click(within(address).getByRole("button"));
      expect(mockCopy).toHaveBeenCalledWith(USDC_SAC);
    });

    it("explains the reserve in place of the summary, and comes back to it", async () => {
      const summary = await renderAddTrustline();

      fireEvent.click(
        within(summary).getByTestId(
          "ChangeTrustInternal__AddTrustline__Reserve",
        ),
      );

      expect(screen.getByTestId("trustline-info-sheet")).toHaveTextContent(
        "This will add a trustline to {{code}}",
      );
      expect(
        screen.queryByTestId("ChangeTrustInternal__AddTrustline"),
      ).not.toBeInTheDocument();
      // Its own X and Got it stand in for the review's actions.
      expect(
        screen.queryByRole("button", { name: "Confirm" }),
      ).not.toBeInTheDocument();

      fireEvent.click(screen.getByTestId("trustline-info-sheet-close"));

      expect(
        screen.getByTestId("ChangeTrustInternal__AddTrustline"),
      ).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Confirm" })).toBeEnabled();
    });

    it("keeps the token scan's banner, and Confirm anyway behind it", async () => {
      jest.spyOn(BlockaidHelpers, "scanAsset").mockImplementationOnce(() =>
        Promise.resolve({
          result_type: "Warning",
          address: "",
          chain: "stellar",
          attack_types: {},
          fees: {},
          features: [],
        } as any),
      );

      const summary = await renderAddTrustline();

      expect(
        within(summary).getByTestId("blockaid-banner-change-trust"),
      ).toHaveTextContent("This token was flagged as suspicious");
      expect(screen.getByText("Confirm anyway")).toBeInTheDocument();
      expect(
        screen.queryByRole("button", { name: "Confirm" }),
      ).not.toBeInTheDocument();
    });

    it("adds the trustline as Manage Assets adds a classic token, and says so once", async () => {
      jest
        .spyOn(global, "fetch")
        .mockImplementation(() => Promise.resolve(SUCCESSFUL_SUBMIT_RESPONSE));
      jest
        .spyOn(ApiInternal, "getHiddenAssets")
        .mockImplementation(() =>
          Promise.resolve({ hiddenAssets: {}, error: "" }),
        );
      const addTokenIdSpy = jest
        .spyOn(ApiInternal, "addTokenId")
        .mockImplementation(() => Promise.resolve({} as any));
      const onTransactionSuccess = jest.fn();

      await renderAddTrustline({ onTransactionSuccess });
      await submitAndAwaitSuccess();

      // A changeTrust for the token's code and issuer: no contract, so not the
      // contract-token path, which only records an id.
      expect(GetManageAssetXDR.getManageAssetXDR).toHaveBeenLastCalledWith(
        expect.objectContaining({
          publicKey: LEDGER_PUBLIC_KEY,
          assetCode: "USDC",
          assetIssuer: ASSET.issuer,
          addTrustline: true,
        }),
      );
      expect(addTokenIdSpy).not.toHaveBeenCalled();
      await waitFor(() =>
        expect(onTransactionSuccess).toHaveBeenCalledTimes(1),
      );
    });
  });
});
