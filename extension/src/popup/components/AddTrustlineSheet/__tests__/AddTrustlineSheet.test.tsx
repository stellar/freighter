import React, { useState } from "react";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";

import { MAINNET_NETWORK_DETAILS } from "@shared/constants/stellar";
import { emitMetric } from "helpers/metrics";
import { Wrapper, mockBalances } from "popup/__testHelpers__";
import { AddTrustlineSheet } from "popup/components/AddTrustlineSheet";
import { METRIC_NAMES } from "popup/constants/metricsNames";

import * as GetManageAssetXDR from "popup/helpers/getManageAssetXDR";
import * as ApiInternal from "@shared/api/internal";
import * as CheckForSuspiciousAsset from "popup/helpers/checkForSuspiciousAsset";
import * as BlockaidHelpers from "popup/helpers/blockaid";
import * as StellarSdkServer from "@shared/api/helpers/stellarSdkServer";

// The review builds and signs the changeTrust as Manage Assets does: the same
// stubs as ChangeTrustInternal's suite, which signs with a Ledger. A literal
// throughout, so jest.mock's hoisted factory may read it.
const TEST_TX = {
  signatureBase: () => "signatureBase",
  toXdr: () => "toXDR",
  _networkPassphrase: "Public Global Stellar Network ; September 2015",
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
        issuer: "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN",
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

jest.mock("@ledgerhq/hw-app-str", () =>
  jest.fn().mockImplementation(() => ({
    getPublicKey: () => Promise.resolve({ rawPublicKey: jest.fn() }),
    signTransaction: () =>
      Promise.resolve({ signature: new Uint8Array(64).fill(1) }),
  })),
);

jest.mock("helpers/metrics", () => ({
  ...jest.requireActual("helpers/metrics"),
  emitMetric: jest.fn(),
}));

const LEDGER_PUBLIC_KEY =
  "GBKWMR7TJ7BBICOOXRY2SWXKCWPTOHZPI6MP4LNNE5A73VP3WADGG3CH";
const USDC_ISSUER = "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";
// What a position knows of its token: no home domain, no contract.
const USDC = { code: "USDC", issuer: USDC_ISSUER, image: null };

const STATE = {
  auth: {
    hasPrivateKey: true,
    allAccounts: [
      {
        hardwareWalletType: "Ledger",
        imported: true,
        name: "Ledger 1",
        publicKey: LEDGER_PUBLIC_KEY,
      },
    ],
    publicKey: LEDGER_PUBLIC_KEY,
  },
  settings: { networkDetails: MAINNET_NETWORK_DETAILS },
};

const SUCCESSFUL_SUBMIT_RESPONSE = {
  ok: true,
  json: async () => ({
    envelope_xdr:
      "AAAAAgAAAABngBTmbmUycqG2cAMHcomSR80dRzGtKzxM6gb3yySD5AAPQkAAAYjdAAAA9gAAAAEAAAAAAAAAAAAAAABmXjffAAAAAAAAAAEAAAAAAAAABgAAAAFVU0RDAAAAACYFzNOyHT8GgwiyzcOOhwLtCctwM/RiSnrFp7JOe8xeAAAAAAAAAAAAAAAAAAAAAcskg+QAAABAA/rRMU+KKsxCX1pDBuCvYDz+eQTCsY9bzgPU4J+Xe3vOWUa8YOzWlL3N3zlxHVx9hsB7a8dpSXMSAINjjsY4Dg==",
    hash: "hash",
    successful: true,
  }),
} as any;

const rejections = () =>
  (emitMetric as jest.Mock).mock.calls.filter(
    ([name]) => name === METRIC_NAMES.signingTransactionRejected,
  );

/** Opens the sheet as a token screen does, and closes it when it asks. */
const Host = ({
  onAdded,
  onClose,
  isInitiallyOpen = true,
}: {
  onAdded: () => void;
  onClose?: () => void;
  isInitiallyOpen?: boolean;
}) => {
  const [isOpen, setIsOpen] = useState(isInitiallyOpen);
  return (
    <AddTrustlineSheet
      isOpen={isOpen}
      asset={USDC}
      onClose={() => {
        onClose?.();
        setIsOpen(false);
      }}
      onAdded={onAdded}
    />
  );
};

const renderSheet = (
  props: Partial<React.ComponentProps<typeof Host>> = {},
) => {
  const onAdded = jest.fn();
  const onClose = jest.fn();
  render(
    <Wrapper state={STATE} routes={["/"]}>
      <Host onAdded={onAdded} onClose={onClose} {...props} />
    </Wrapper>,
  );
  return { onAdded, onClose };
};

/** The review's body, once its transaction is built and scanned. */
const findReview = () => screen.findByTestId("ChangeTrustInternal__Body");

/** Lets the slide-out end, after which the closed sheet drops its review. */
const waitForSlideOut = () =>
  waitFor(() =>
    expect(screen.queryByTestId("ChangeTrustInternal")).not.toBeInTheDocument(),
  );

describe("AddTrustlineSheet", () => {
  beforeEach(() => {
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
    jest
      .spyOn(ApiInternal, "getHiddenAssets")
      .mockImplementation(() =>
        Promise.resolve({ hiddenAssets: {}, error: "" }),
      );
    jest
      .spyOn(global, "fetch")
      .mockImplementation(() => Promise.resolve(SUCCESSFUL_SUBMIT_RESPONSE));
  });

  afterEach(() => {
    // Unmount first: a review left open reports its rejection as it unmounts,
    // which belongs to this test, not the next one's count.
    cleanup();
    jest.clearAllMocks();
  });

  it("reviews adding the token for the account and network in view, with the add-token summary", async () => {
    renderSheet();
    await findReview();

    const summary = screen.getByTestId("ChangeTrustInternal__AddTrustline");
    expect(
      within(summary).getByTestId("ChangeTrustInternal__AddTrustline__Title"),
    ).toHaveTextContent("Add token");
    expect(
      within(summary).getByTestId("ChangeTrustInternal__AddTrustline__Code"),
    ).toHaveTextContent("USDC");
    // Mainnet USDC's contract, from its code and issuer.
    expect(
      within(summary).getByTestId(
        "ChangeTrustInternal__AddTrustline__TokenAddress",
      ),
    ).toHaveTextContent("CCW6…MI75");
    expect(GetManageAssetXDR.getManageAssetXDR).toHaveBeenCalledWith(
      expect.objectContaining({
        publicKey: LEDGER_PUBLIC_KEY,
        assetCode: "USDC",
        assetIssuer: USDC_ISSUER,
        addTrustline: true,
        networkDetails: MAINNET_NETWORK_DETAILS,
      }),
    );
    expect(screen.getByRole("dialog")).toHaveAccessibleName("Add token");
  });

  it("mounts no review while closed, so it reports nothing", async () => {
    renderSheet({ isInitiallyOpen: false });

    expect(screen.queryByTestId("ChangeTrustInternal")).not.toBeInTheDocument();
    expect(GetManageAssetXDR.getManageAssetXDR).not.toHaveBeenCalled();
    expect(rejections()).toHaveLength(0);
  });

  it("reports one rejection when Cancel leaves the review undecided", async () => {
    const { onAdded, onClose } = renderSheet();
    await findReview();

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onClose).toHaveBeenCalledTimes(1);
    await waitForSlideOut();

    expect(rejections()).toHaveLength(1);
    expect(onAdded).not.toHaveBeenCalled();
  });

  it("reports one rejection when the sheet is dismissed undecided", async () => {
    const { onClose } = renderSheet();
    await findReview();

    // As the backdrop does.
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
    await waitForSlideOut();

    expect(rejections()).toHaveLength(1);
  });

  it("says once that the token was added, and closes from Done without a rejection", async () => {
    const { onAdded, onClose } = renderSheet();
    await findReview();

    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    await screen.findByTestId("SubmitTransaction__Title__Success");
    await waitFor(() => expect(onAdded).toHaveBeenCalledTimes(1));
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.click(screen.getByText("Done"));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    await waitForSlideOut();

    expect(onAdded).toHaveBeenCalledTimes(1);
    expect(rejections()).toHaveLength(0);
  });
});
