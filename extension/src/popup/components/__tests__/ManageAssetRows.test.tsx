import React from "react";
import { render, waitFor, screen, fireEvent } from "@testing-library/react";

import { ManageAssetRows } from "popup/components/manageAssets/ManageAssetRows";
import { Wrapper, mockBalances } from "popup/__testHelpers__";
import {
  MAINNET_NETWORK_DETAILS,
  TESTNET_NETWORK_DETAILS,
} from "@shared/constants/stellar";

import * as ApiInternal from "@shared/api/internal";
import * as StellarSdkServer from "@shared/api/helpers/stellarSdkServer";
import * as CheckForSuspiciousAsset from "popup/helpers/checkForSuspiciousAsset";
import * as BlockaidHelpers from "popup/helpers/blockaid";
import * as GetManageAssetXDR from "popup/helpers/getManageAssetXDR";
import * as TransactionSubmission from "popup/ducks/transactionSubmission";
import * as AccountServices from "popup/ducks/accountServices";
import * as SorobanHelpers from "popup/helpers/soroban";
import { AssetType } from "@shared/api/types/account-balance";

import TransportWebHID from "@ledgerhq/hw-transport-webhid";
import LedgerApi from "@ledgerhq/hw-app-str";

import { ROUTES } from "popup/constants/routes";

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

describe("ManageAssetRows", () => {
  vi.spyOn(ApiInternal, "getAccountBalances").mockImplementation(() =>
    Promise.resolve(mockBalances),
  );

  vi.spyOn(StellarSdkServer, "stellarSdkServer").mockImplementation(
    () =>
      ({
        accounts: {
          accountId: () => ({
            call: () => Promise.resolve({ balances: mockBalances.balances }),
          }),
        },
      }) as any,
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

  vi.spyOn(GetManageAssetXDR, "getManageAssetXDR").mockImplementation(() =>
    Promise.resolve(
      "AAAAAgAAAABVZkfzT8IUCc68cala6hWfNx8vR5j+La0nQf3V+7AGYwAAAGQACLrWAAAAIQAAAAEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAEAAAAAAAAABgAAAAFVU0RDAAAAAEI+fQXy7K+/7BkrIVo/G+lq7bjY5wJUq+NBPgIH3layf/////////8AAAAAAAAAAA==",
    ),
  );

  afterEach(() => {
    vi.clearAllMocks();
  });
  it("offers Unhide for a held asset the account hid", async () => {
    const onUnhideAsset = vi.fn();
    const usdcIssuer =
      "GCK3D3V2XNLLKRFGFFFDEJXA4O2J4X36HET2FE446AV3M4U7DPHO3PEM";

    render(
      <Wrapper
        routes={[ROUTES.manageAssets]}
        state={{
          auth: {
            hasPrivateKey: true,
            allAccounts: [
              {
                hardwareWalletType: "",
                imported: false,
                name: "Account 1",
                publicKey: "G1",
              },
            ],
            publicKey: "G1",
          },
          settings: {
            networkDetails: TESTNET_NETWORK_DETAILS,
          },
        }}
      >
        <ManageAssetRows
          balances={{
            balances: [
              mockBalances?.balances?.native as any,
              mockBalances?.balances?.[`USDC:${usdcIssuer}`] as any,
            ],
            isFunded: true,
            subentryCount: 1,
          }}
          verifiedAssetRows={[
            {
              code: "USDC",
              issuer: usdcIssuer,
              domain: "test.com",
              image: "icon.png",
            },
          ]}
          unverifiedAssetRows={[]}
          isAssetHidden={(canonical) => canonical === `USDC:${usdcIssuer}`}
          onUnhideAsset={onUnhideAsset}
        />
      </Wrapper>,
    );

    const unhide = await screen.findByTestId("ManageAssetRowButton__unhide");
    expect(unhide).toHaveTextContent("Unhide");
    expect(
      screen.queryByTestId("ManageAssetRowButton__ellipsis-USDC"),
    ).not.toBeInTheDocument();

    fireEvent.click(unhide);

    expect(onUnhideAsset).toHaveBeenCalledWith({
      code: "USDC",
      canonicalAsset: `USDC:${usdcIssuer}`,
    });
  });

  it("renders ManageAssetRows with change trust internal", async () => {
    render(
      <Wrapper
        routes={[ROUTES.manageAssets]}
        state={{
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
                publicKey:
                  "GBKWMR7TJ7BBICOOXRY2SWXKCWPTOHZPI6MP4LNNE5A73VP3WADGG3CH",
              },
            ],
            publicKey:
              "GBKWMR7TJ7BBICOOXRY2SWXKCWPTOHZPI6MP4LNNE5A73VP3WADGG3CH",
          },
          settings: {
            networkDetails: TESTNET_NETWORK_DETAILS,
          },
        }}
      >
        <ManageAssetRows
          balances={{
            balances: [mockBalances?.balances?.native as any],
            isFunded: true,
            subentryCount: 1,
          }}
          verifiedAssetRows={[
            {
              code: "USDC",
              issuer:
                "GCK3D3V2XNLLKRFGFFFDEJXA4O2J4X36HET2FE446AV3M4U7DPHO3PEM",
              domain: "test.com",
              image: "icon.png",
            },
          ]}
          unverifiedAssetRows={[]}
          header="header text"
        />
      </Wrapper>,
    );

    await waitFor(() => screen.getByTestId("ManageAssetRowButton"));
    fireEvent.click(screen.getByTestId("ManageAssetRowButton"));

    await waitFor(() => screen.getByTestId("ChangeTrustInternal__Body"));
    await waitFor(() => {
      expect(
        screen.getByTestId("ChangeTrustInternal__TitleRow"),
      ).toHaveTextContent("Confirm Transaction");
      expect(
        screen.getByTestId("ChangeTrustInternal__TitleRow__Domain"),
      ).toHaveTextContent("test.com");
      expect(
        screen.getByTestId("SignTransaction__TrustlineRow__Asset"),
      ).toHaveTextContent("USDC");
      expect(screen.getByTestId("KeyIdenticonKey")).toHaveTextContent(
        "GBKW…G3CH",
      );
      expect(
        screen.getByTestId("ChangeTrustInternal__Metadata__Label__Fee"),
      ).toHaveTextContent("Fee");
      expect(
        screen.getByTestId("ChangeTrustInternal__Metadata__Value__Fee"),
      ).toHaveTextContent("0.00001 XLM");
    });
  });
  it("renders change trust internal with hardware wallet flow and shows detect state", async () => {
    // we'll hang on detecting the device to allow us to assert on the detect state
    vi.spyOn(TransportWebHID, "list").mockImplementationOnce(
      () => new Promise(() => {}),
    );

    render(
      <Wrapper
        routes={[ROUTES.manageAssets]}
        state={{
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
                publicKey:
                  "GBKWMR7TJ7BBICOOXRY2SWXKCWPTOHZPI6MP4LNNE5A73VP3WADGG3CH",
              },
            ],
            publicKey:
              "GBKWMR7TJ7BBICOOXRY2SWXKCWPTOHZPI6MP4LNNE5A73VP3WADGG3CH",
          },
          settings: {
            networkDetails: TESTNET_NETWORK_DETAILS,
          },
        }}
      >
        <ManageAssetRows
          balances={{
            balances: [mockBalances?.balances?.native as any],
            isFunded: true,
            subentryCount: 1,
          }}
          verifiedAssetRows={[
            {
              code: "USDC",
              issuer:
                "GCK3D3V2XNLLKRFGFFFDEJXA4O2J4X36HET2FE446AV3M4U7DPHO3PEM",
              domain: "test.com",
              image: "icon.png",
            },
          ]}
          unverifiedAssetRows={[]}
          header="header text"
        />
      </Wrapper>,
    );

    await waitFor(() => screen.getByTestId("ManageAssetRowButton"));
    fireEvent.click(screen.getByTestId("ManageAssetRowButton"));

    await waitFor(() => screen.getByTestId("ChangeTrustInternal__Body"));
    await waitFor(() => {
      expect(
        screen.getByTestId("ChangeTrustInternal__TitleRow"),
      ).toHaveTextContent("Confirm Transaction");
      expect(
        screen.getByTestId("ChangeTrustInternal__TitleRow__Domain"),
      ).toHaveTextContent("test.com");
      expect(
        screen.getByTestId("SignTransaction__TrustlineRow__Asset"),
      ).toHaveTextContent("USDC");
      expect(screen.getByTestId("KeyIdenticonKey")).toHaveTextContent(
        "GBKW…G3CH",
      );
      expect(
        screen.getByTestId("ChangeTrustInternal__Metadata__Label__Fee"),
      ).toHaveTextContent("Fee");
      expect(
        screen.getByTestId("ChangeTrustInternal__Metadata__Value__Fee"),
      ).toHaveTextContent("0.00001 XLM");
    });

    fireEvent.click(screen.getByText("Confirm"));

    await waitFor(() => {
      expect(
        screen.getByTestId("HardwareSign__connect-text"),
      ).toHaveTextContent("Connect device to computer");
      expect(
        screen.getByTestId("HardwareSign__detect-device-button"),
      ).toHaveTextContent("Detecting");
    });
  });
  it("renders change trust internal with hardware wallet flow and shows connect state", async () => {
    // we'll hang on detecting the device to allow us to assert on the connect state
    // @ts-ignore
    LedgerApi.mockImplementationOnce(() => {
      return {
        getPublicKey: () =>
          Promise.resolve({
            rawPublicKey: vi.fn(),
          }),
        signTransaction: new Promise(() => {}),
      };
    });

    render(
      <Wrapper
        routes={[ROUTES.manageAssets]}
        state={{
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
                publicKey:
                  "GBKWMR7TJ7BBICOOXRY2SWXKCWPTOHZPI6MP4LNNE5A73VP3WADGG3CH",
              },
            ],
            publicKey:
              "GBKWMR7TJ7BBICOOXRY2SWXKCWPTOHZPI6MP4LNNE5A73VP3WADGG3CH",
          },
          settings: {
            networkDetails: TESTNET_NETWORK_DETAILS,
          },
        }}
      >
        <ManageAssetRows
          balances={{
            balances: [mockBalances?.balances?.native as any],
            isFunded: true,
            subentryCount: 1,
          }}
          verifiedAssetRows={[
            {
              code: "USDC",
              issuer:
                "GCK3D3V2XNLLKRFGFFFDEJXA4O2J4X36HET2FE446AV3M4U7DPHO3PEM",
              domain: "test.com",
              image: "icon.png",
            },
          ]}
          unverifiedAssetRows={[]}
          header="header text"
        />
      </Wrapper>,
    );

    await waitFor(() => screen.getByTestId("ManageAssetRowButton"));
    fireEvent.click(screen.getByTestId("ManageAssetRowButton"));

    await waitFor(() => screen.getByTestId("ChangeTrustInternal__Body"));
    await waitFor(() => {
      expect(
        screen.getByTestId("ChangeTrustInternal__TitleRow"),
      ).toHaveTextContent("Confirm Transaction");
      expect(
        screen.getByTestId("ChangeTrustInternal__TitleRow__Domain"),
      ).toHaveTextContent("test.com");
      expect(
        screen.getByTestId("SignTransaction__TrustlineRow__Asset"),
      ).toHaveTextContent("USDC");
      expect(screen.getByTestId("KeyIdenticonKey")).toHaveTextContent(
        "GBKW…G3CH",
      );
      expect(
        screen.getByTestId("ChangeTrustInternal__Metadata__Label__Fee"),
      ).toHaveTextContent("Fee");
      expect(
        screen.getByTestId("ChangeTrustInternal__Metadata__Value__Fee"),
      ).toHaveTextContent("0.00001 XLM");
    });

    fireEvent.click(screen.getByText("Confirm"));

    await waitFor(() => {
      expect(
        screen.getByTestId("HardwareSign__connect-text"),
      ).toHaveTextContent("Connect device to computer");
    });
  });
  it("renders change trust internal with hardware wallet flow and shows submitting state", async () => {
    // we'll hang on the /submit-tx endpoint to allow us to assert on the submitting state
    vi.spyOn(global, "fetch").mockImplementation(() =>
      Promise.resolve({} as any),
    );

    render(
      <Wrapper
        routes={[ROUTES.manageAssets]}
        state={{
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
                publicKey:
                  "GBKWMR7TJ7BBICOOXRY2SWXKCWPTOHZPI6MP4LNNE5A73VP3WADGG3CH",
              },
            ],
            publicKey:
              "GBKWMR7TJ7BBICOOXRY2SWXKCWPTOHZPI6MP4LNNE5A73VP3WADGG3CH",
          },
          settings: {
            networkDetails: TESTNET_NETWORK_DETAILS,
          },
        }}
      >
        <ManageAssetRows
          balances={{
            balances: [mockBalances?.balances?.native as any],
            isFunded: true,
            subentryCount: 1,
          }}
          verifiedAssetRows={[
            {
              code: "USDC",
              issuer:
                "GCK3D3V2XNLLKRFGFFFDEJXA4O2J4X36HET2FE446AV3M4U7DPHO3PEM",
              domain: "test.com",
              image: "icon.png",
            },
          ]}
          unverifiedAssetRows={[]}
          header="header text"
        />
      </Wrapper>,
    );

    await waitFor(() => screen.getByTestId("ManageAssetRowButton"));
    fireEvent.click(screen.getByTestId("ManageAssetRowButton"));

    await waitFor(() => screen.getByTestId("ChangeTrustInternal__Body"));
    await waitFor(() => {
      expect(
        screen.getByTestId("ChangeTrustInternal__TitleRow"),
      ).toHaveTextContent("Confirm Transaction");
      expect(
        screen.getByTestId("ChangeTrustInternal__TitleRow__Domain"),
      ).toHaveTextContent("test.com");
      expect(
        screen.getByTestId("SignTransaction__TrustlineRow__Asset"),
      ).toHaveTextContent("USDC");
      expect(screen.getByTestId("KeyIdenticonKey")).toHaveTextContent(
        "GBKW…G3CH",
      );
      expect(
        screen.getByTestId("ChangeTrustInternal__Metadata__Label__Fee"),
      ).toHaveTextContent("Fee");
      expect(
        screen.getByTestId("ChangeTrustInternal__Metadata__Value__Fee"),
      ).toHaveTextContent("0.00001 XLM");
    });

    fireEvent.click(screen.getByText("Confirm"));

    await waitFor(() => {
      expect(screen.getByTestId("SubmitTransaction__Title")).toHaveTextContent(
        "Submitting",
      );
    });
  });
  it("renders change trust internal with hardware wallet flow and submits trustline change successfully", async () => {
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

    const getAccountBalancesSpy = vi
      .spyOn(ApiInternal, "getAccountBalances")
      .mockImplementation(() => Promise.resolve(mockBalances));

    const resetSubmissionSpy = vi.spyOn(
      TransactionSubmission,
      "resetSubmission",
    );

    vi.spyOn(ApiInternal, "getHiddenAssets").mockImplementation(() => {
      return Promise.resolve({
        hiddenAssets: {},
        networkName: "",
        error: "",
      });
    });

    render(
      <Wrapper
        routes={[ROUTES.manageAssets]}
        state={{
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
                publicKey:
                  "GBKWMR7TJ7BBICOOXRY2SWXKCWPTOHZPI6MP4LNNE5A73VP3WADGG3CH",
              },
            ],
            publicKey:
              "GBKWMR7TJ7BBICOOXRY2SWXKCWPTOHZPI6MP4LNNE5A73VP3WADGG3CH",
          },
          settings: {
            networkDetails: TESTNET_NETWORK_DETAILS,
          },
        }}
      >
        <ManageAssetRows
          balances={{
            balances: [mockBalances?.balances?.native as any],
            isFunded: true,
            subentryCount: 1,
          }}
          verifiedAssetRows={[
            {
              code: "USDC",
              issuer:
                "GCK3D3V2XNLLKRFGFFFDEJXA4O2J4X36HET2FE446AV3M4U7DPHO3PEM",
              domain: "test.com",
              image: "icon.png",
            },
          ]}
          unverifiedAssetRows={[]}
          header="header text"
        />
      </Wrapper>,
    );

    await waitFor(() => screen.getByTestId("ManageAssetRowButton"));
    fireEvent.click(screen.getByTestId("ManageAssetRowButton"));

    await waitFor(() => screen.getByTestId("ChangeTrustInternal__Body"));
    await waitFor(() => {
      expect(
        screen.getByTestId("ChangeTrustInternal__TitleRow"),
      ).toHaveTextContent("Confirm Transaction");
      expect(
        screen.getByTestId("ChangeTrustInternal__TitleRow__Domain"),
      ).toHaveTextContent("test.com");
      expect(
        screen.getByTestId("SignTransaction__TrustlineRow__Asset"),
      ).toHaveTextContent("USDC");
      expect(screen.getByTestId("KeyIdenticonKey")).toHaveTextContent(
        "GBKW…G3CH",
      );
      expect(
        screen.getByTestId("ChangeTrustInternal__Metadata__Label__Fee"),
      ).toHaveTextContent("Fee");
      expect(
        screen.getByTestId("ChangeTrustInternal__Metadata__Value__Fee"),
      ).toHaveTextContent("0.00001 XLM");
    });

    fireEvent.click(screen.getByText("Confirm"));

    await waitFor(() => {
      expect(screen.getByTestId("SubmitTransaction__Title")).toHaveTextContent(
        "Submitting",
      );
    });

    await waitFor(() => {
      expect(
        screen.getByTestId("SubmitTransaction__Title__Success"),
      ).toBeInTheDocument();

      fireEvent.click(screen.getByText("Done"));

      expect(resetSubmissionSpy).toHaveBeenCalled();
      expect(getAccountBalancesSpy).toHaveBeenCalled();
    });

    await waitFor(() => {
      expect(screen.queryByText(" Add USDC trustline")).not.toBeInTheDocument();
    });
  });
  it("renders change trust internal with hardware wallet flow and fails to submit", async () => {
    vi.spyOn(global, "fetch").mockImplementation(() =>
      Promise.resolve({
        ok: false,
        json: async () => ({}),
      } as any),
    );

    const resetSubmissionSpy = vi.spyOn(
      TransactionSubmission,
      "resetSubmission",
    );

    const getAccountBalancesSpy = vi
      .spyOn(ApiInternal, "getAccountBalances")
      .mockImplementation(() => Promise.resolve(mockBalances));

    vi.spyOn(ApiInternal, "getHiddenAssets").mockImplementation(() => {
      return Promise.resolve({
        hiddenAssets: {},
        networkName: "",
        error: "",
      });
    });

    render(
      <Wrapper
        routes={[ROUTES.manageAssets]}
        state={{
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
                publicKey:
                  "GBKWMR7TJ7BBICOOXRY2SWXKCWPTOHZPI6MP4LNNE5A73VP3WADGG3CH",
              },
            ],
            publicKey:
              "GBKWMR7TJ7BBICOOXRY2SWXKCWPTOHZPI6MP4LNNE5A73VP3WADGG3CH",
          },
          settings: {
            networkDetails: TESTNET_NETWORK_DETAILS,
          },
        }}
      >
        <ManageAssetRows
          balances={{
            balances: [mockBalances?.balances?.native as any],
            isFunded: true,
            subentryCount: 1,
          }}
          verifiedAssetRows={[
            {
              code: "USDC",
              issuer:
                "GCK3D3V2XNLLKRFGFFFDEJXA4O2J4X36HET2FE446AV3M4U7DPHO3PEM",
              domain: "test.com",
              image: "icon.png",
            },
          ]}
          unverifiedAssetRows={[]}
          header="header text"
        />
      </Wrapper>,
    );

    await waitFor(() => screen.getByTestId("ManageAssetRowButton"));
    fireEvent.click(screen.getByTestId("ManageAssetRowButton"));

    await waitFor(() => screen.getByTestId("ChangeTrustInternal__Body"));
    await waitFor(() => {
      expect(
        screen.getByTestId("ChangeTrustInternal__TitleRow"),
      ).toHaveTextContent("Confirm Transaction");
      expect(
        screen.getByTestId("ChangeTrustInternal__TitleRow__Domain"),
      ).toHaveTextContent("test.com");
      expect(
        screen.getByTestId("SignTransaction__TrustlineRow__Asset"),
      ).toHaveTextContent("USDC");
      expect(screen.getByTestId("KeyIdenticonKey")).toHaveTextContent(
        "GBKW…G3CH",
      );
      expect(
        screen.getByTestId("ChangeTrustInternal__Metadata__Label__Fee"),
      ).toHaveTextContent("Fee");
      expect(
        screen.getByTestId("ChangeTrustInternal__Metadata__Value__Fee"),
      ).toHaveTextContent("0.00001 XLM");
    });

    fireEvent.click(screen.getByText("Confirm"));

    await waitFor(() => {
      expect(screen.getByTestId("SubmitTransaction__Title")).toHaveTextContent(
        "Failed!",
      );
    });

    // On a failed submit the dismiss button reads "Cancel" (paired with Retry),
    // not "Done".
    fireEvent.click(screen.getByText("Cancel"));

    expect(resetSubmissionSpy).toHaveBeenCalled();
    expect(getAccountBalancesSpy).not.toHaveBeenCalled();
  });

  it("renders change trust internal for SAC assets (searched by contract ID)", async () => {
    vi.spyOn(SorobanHelpers, "isAssetSac").mockImplementation(() => true);
    const addTokenIdSpy = vi.spyOn(AccountServices, "addTokenId");

    vi.spyOn(global, "fetch").mockImplementation(() =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            envelope_xdr:
              "AAAAAgAAAABngBTmbmUycqG2cAMHcomSR80dRzGtKzxM6gb3yySD5AAPQkAAAYjdAAAA9gAAAAEAAAAAAAAAAAAAAABmXjffAAAAAAAAAAEAAAAAAAAABgAAAAFVU0RDAAAAACYFzNOyHT8GgwiyzcOOhwLtCctwM/RiSnrFp7JOe8xeAAAAAAAAAAAAAAAAAAAAAcskg+QAAABAA/rRMU+KKsxCX1pDBuCvYDz+eQTCsY9bzgPU4J+Xe3vOWUa8YOzWlL3N3zlxHVx9hsB7a8dpSXMSAINjjsY4Dg==",
            hash: "hash",
            successful: true,
          }),
          { status: 200 },
        ),
      ),
    );

    render(
      <Wrapper
        routes={[ROUTES.manageAssets]}
        state={{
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
                publicKey:
                  "GBKWMR7TJ7BBICOOXRY2SWXKCWPTOHZPI6MP4LNNE5A73VP3WADGG3CH",
              },
            ],
            publicKey:
              "GBKWMR7TJ7BBICOOXRY2SWXKCWPTOHZPI6MP4LNNE5A73VP3WADGG3CH",
          },
          settings: {
            networkDetails: TESTNET_NETWORK_DETAILS,
          },
        }}
      >
        <ManageAssetRows
          balances={{
            balances: [mockBalances.balances!.native as unknown as AssetType],
            isFunded: true,
            subentryCount: 1,
          }}
          verifiedAssetRows={[
            {
              code: "USDC",
              // SAC assets have both issuer AND contract field
              issuer:
                "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
              contract:
                "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
              domain: "centre.io",
              image: "icon.png",
            },
          ]}
          unverifiedAssetRows={[]}
          header="header text"
        />
      </Wrapper>,
    );

    await waitFor(() => screen.getByTestId("ManageAssetRowButton"));
    fireEvent.click(screen.getByTestId("ManageAssetRowButton"));

    // Verify ChangeTrustInternal is shown (not addTokenId for SEP-41 tokens)
    await waitFor(() => screen.getByTestId("ChangeTrustInternal__Body"));
    await waitFor(() => {
      expect(
        screen.getByTestId("ChangeTrustInternal__TitleRow"),
      ).toHaveTextContent("Confirm Transaction");
      expect(
        screen.getByTestId("SignTransaction__TrustlineRow__Asset"),
      ).toHaveTextContent("USDC");
    });

    fireEvent.click(screen.getByText("Confirm"));

    await waitFor(() => {
      expect(
        screen.getByTestId("SubmitTransaction__Title"),
      ).toBeInTheDocument();
    });

    // SAC assets should submit trustline transactions,
    // not just add token IDs like SEP-41 tokens do
    expect(addTokenIdSpy).not.toHaveBeenCalled();
  });

  it("shows 'unable to scan' warning on mainnet when scan returns null", async () => {
    vi.spyOn(BlockaidHelpers, "scanAsset").mockResolvedValueOnce(null);

    render(
      <Wrapper
        routes={[ROUTES.manageAssets]}
        state={{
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
                publicKey:
                  "GBKWMR7TJ7BBICOOXRY2SWXKCWPTOHZPI6MP4LNNE5A73VP3WADGG3CH",
              },
            ],
            publicKey:
              "GBKWMR7TJ7BBICOOXRY2SWXKCWPTOHZPI6MP4LNNE5A73VP3WADGG3CH",
          },
          settings: {
            networkDetails: MAINNET_NETWORK_DETAILS,
          },
        }}
      >
        <ManageAssetRows
          balances={{
            balances: [mockBalances?.balances?.native as any],
            isFunded: true,
            subentryCount: 1,
          }}
          verifiedAssetRows={[
            {
              code: "USDC",
              issuer:
                "GCK3D3V2XNLLKRFGFFFDEJXA4O2J4X36HET2FE446AV3M4U7DPHO3PEM",
              domain: "test.com",
              image: "icon.png",
            },
          ]}
          unverifiedAssetRows={[]}
          header="header text"
        />
      </Wrapper>,
    );

    await waitFor(() => screen.getByTestId("ManageAssetRowButton"));
    fireEvent.click(screen.getByTestId("ManageAssetRowButton"));

    await waitFor(() => screen.getByTestId("ChangeTrustInternal__Body"));
    await waitFor(() => {
      expect(screen.getByText("Proceed with caution")).toBeInTheDocument();
      expect(screen.getByText("Confirm anyway")).toBeInTheDocument();
    });
  });

  it("does not show 'unable to scan' warning on testnet when scan returns null", async () => {
    vi.spyOn(BlockaidHelpers, "scanAsset").mockResolvedValueOnce(null);

    render(
      <Wrapper
        routes={[ROUTES.manageAssets]}
        state={{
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
                publicKey:
                  "GBKWMR7TJ7BBICOOXRY2SWXKCWPTOHZPI6MP4LNNE5A73VP3WADGG3CH",
              },
            ],
            publicKey:
              "GBKWMR7TJ7BBICOOXRY2SWXKCWPTOHZPI6MP4LNNE5A73VP3WADGG3CH",
          },
          settings: {
            networkDetails: TESTNET_NETWORK_DETAILS,
          },
        }}
      >
        <ManageAssetRows
          balances={{
            balances: [mockBalances?.balances?.native as any],
            isFunded: true,
            subentryCount: 1,
          }}
          verifiedAssetRows={[
            {
              code: "USDC",
              issuer:
                "GCK3D3V2XNLLKRFGFFFDEJXA4O2J4X36HET2FE446AV3M4U7DPHO3PEM",
              domain: "test.com",
              image: "icon.png",
            },
          ]}
          unverifiedAssetRows={[]}
          header="header text"
        />
      </Wrapper>,
    );

    await waitFor(() => screen.getByTestId("ManageAssetRowButton"));
    fireEvent.click(screen.getByTestId("ManageAssetRowButton"));

    await waitFor(() => screen.getByTestId("ChangeTrustInternal__Body"));
    await waitFor(() => {
      expect(
        screen.queryByText("Proceed with caution"),
      ).not.toBeInTheDocument();
      // Should show the normal "Confirm" button, not "Confirm anyway"
      expect(screen.getByText("Confirm")).toBeInTheDocument();
      expect(screen.queryByText("Confirm anyway")).not.toBeInTheDocument();
    });
  });

  describe("custom token remove affordance", () => {
    const TOKEN_CONTRACT =
      "CDMLFMKMMD7MWZP3FKUBZPVHTUEDLSX4BYGYKH4GCESXYHS3IHQ4EIG4";

    const tokenBalance = {
      token: { code: "TKN", issuer: { key: TOKEN_CONTRACT } },
      contractId: TOKEN_CONTRACT,
      total: "0",
      available: "0",
      symbol: "TKN",
      name: "My Token",
      decimals: 7,
    } as unknown as AssetType;

    const renderTokenRow = (localOnlyTokenIds?: string[]) => {
      vi.spyOn(SorobanHelpers, "isAssetSac").mockImplementation(() => false);

      render(
        <Wrapper
          routes={[ROUTES.manageAssets]}
          state={{
            auth: {
              hasPrivateKey: true,
              allAccounts: [
                {
                  hardwareWalletType: "",
                  imported: false,
                  name: "Account 1",
                  publicKey:
                    "GBKWMR7TJ7BBICOOXRY2SWXKCWPTOHZPI6MP4LNNE5A73VP3WADGG3CH",
                },
              ],
              publicKey:
                "GBKWMR7TJ7BBICOOXRY2SWXKCWPTOHZPI6MP4LNNE5A73VP3WADGG3CH",
            },
            settings: {
              networkDetails: TESTNET_NETWORK_DETAILS,
            },
          }}
        >
          <ManageAssetRows
            balances={{
              balances: [mockBalances?.balances?.native as any, tokenBalance],
              isFunded: true,
              subentryCount: 1,
              localOnlyTokenIds,
            }}
            verifiedAssetRows={[
              {
                code: "TKN",
                issuer: TOKEN_CONTRACT,
                contract: TOKEN_CONTRACT,
                domain: "token.com",
                image: "icon.png",
              },
            ]}
            unverifiedAssetRows={[]}
            header="header text"
          />
        </Wrapper>,
      );
    };

    it("offers Remove asset for a token held only in the local list", async () => {
      renderTokenRow([TOKEN_CONTRACT]);

      // an added asset shows the ellipsis menu rather than the Add button
      await waitFor(() =>
        screen.getByTestId("ManageAssetRowButton__ellipsis-TKN"),
      );
      fireEvent.click(screen.getByTestId("ManageAssetRowButton__ellipsis-TKN"));

      await waitFor(() => {
        expect(screen.getByText("Copy address")).toBeInTheDocument();
        expect(screen.getByText("Remove asset")).toBeInTheDocument();
      });
    });

    it("hides Remove asset for a token the backend returns on its own", async () => {
      // Not in localOnlyTokenIds: dropping the local entry would not stop the
      // backend returning it, so the token is hide-only.
      renderTokenRow([]);

      await waitFor(() =>
        screen.getByTestId("ManageAssetRowButton__ellipsis-TKN"),
      );
      fireEvent.click(screen.getByTestId("ManageAssetRowButton__ellipsis-TKN"));

      await waitFor(() => {
        expect(screen.getByText("Copy address")).toBeInTheDocument();
      });
      expect(screen.queryByText("Remove asset")).not.toBeInTheDocument();
    });
  });
});
