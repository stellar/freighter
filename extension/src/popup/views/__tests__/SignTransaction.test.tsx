import React from "react";
import { render, waitFor, screen, fireEvent } from "@testing-library/react";
import { useLocation } from "react-router-dom";
import BigNumber from "bignumber.js";
import {
  Account,
  Asset,
  Keypair,
  Memo,
  Networks,
  Operation,
  Transaction,
  TransactionBuilder,
} from "stellar-sdk";

import * as Stellar from "helpers/stellar";
import * as ApiInternal from "@shared/api/internal";
import * as TokenListHelpers from "@shared/api/helpers/token-list";

import { SignTransaction } from "../SignTransaction";
import {
  Wrapper,
  mockBalances,
  mockAccounts,
  TEST_REMOTE_CONFIG,
} from "../../__testHelpers__";
import { ROUTES } from "popup/constants/routes";
import { Balances } from "@shared/api/types/backend-api";
import { APPLICATION_STATE } from "@shared/constants/applicationState";
import {
  DEFAULT_NETWORKS,
  FUTURENET_NETWORK_DETAILS,
} from "@shared/constants/stellar";
import { SettingsState } from "@shared/api/types";
import { DEFAULT_ASSETS_LISTS } from "@shared/constants/soroban/asset-list";
import { DEFAULT_AUTO_LOCK_TIMEOUT_MINUTES } from "@shared/constants/autoLock";
import * as UseIsDomainAllowed from "popup/helpers/useIsDomainListedAllowed";
import * as SignTxDataHooks from "../SignTransaction/hooks/useGetSignTxData";
import { RequestState } from "constants/request";
import { TRANSACTION_WARNING } from "constants/transaction";
import { AppDataType } from "helpers/hooks/useGetAppData";
import * as SigningFlowHooks from "popup/helpers/useSetupSigningFlow";
import * as BlockaidHelpers from "popup/helpers/blockaid";
import { ShowOverlayStatus } from "popup/ducks/transactionSubmission";
import { WalletType } from "@shared/constants/hardwareWallet";
import { sortBalances } from "popup/helpers/account";
import { defaultBlockaidScanAssetResult } from "@shared/helpers/stellar";

jest.setTimeout(20000);

jest.mock("react-router-dom", () => ({
  ...jest.requireActual("react-router-dom"),
  useLocation: jest.fn(),
}));

jest
  .spyOn(ApiInternal, "getHiddenAssets")
  .mockImplementation(() =>
    Promise.resolve({ hiddenAssets: {}, networkName: "", error: "" }),
  );

jest
  .spyOn(ApiInternal, "getAccountBalances")
  .mockImplementation(() => Promise.resolve(mockBalances));

jest
  .spyOn(ApiInternal, "getAssetIcons")
  .mockImplementation(() => Promise.resolve({}));

jest
  .spyOn(TokenListHelpers, "getCombinedAssetListData")
  .mockImplementation(() => Promise.resolve([]));

jest.spyOn(ApiInternal, "loadAccount").mockImplementation(() =>
  Promise.resolve({
    hasPrivateKey: true,
    publicKey: mockAccounts[0].publicKey,
    applicationState: APPLICATION_STATE.MNEMONIC_PHRASE_CONFIRMED,
    allAccounts: mockAccounts,
    bipPath: "bip-path",
    tokenIdList: [],
  }),
);

jest.spyOn(ApiInternal, "loadSettings").mockImplementation(() =>
  Promise.resolve({
    networkDetails: FUTURENET_NETWORK_DETAILS,
    networksList: DEFAULT_NETWORKS,
    hiddenAssets: {},
    allowList: ApiInternal.DEFAULT_ALLOW_LIST,
    error: "",
    isDataSharingAllowed: false,
    isMemoValidationEnabled: false,
    isHideDustEnabled: true,
    isOpenSidebarByDefault: false,
    settingsState: SettingsState.SUCCESS,
    isSorobanPublicEnabled: false,
    isRpcHealthy: true,
    userNotification: {
      enabled: false,
      message: "",
    },
    isExperimentalModeEnabled: false,
    isHashSigningEnabled: false,
    isNonSSLEnabled: false,
    experimentalFeaturesState: SettingsState.SUCCESS,
    assetsLists: DEFAULT_ASSETS_LISTS,
    autoLockTimeoutMinutes: DEFAULT_AUTO_LOCK_TIMEOUT_MINUTES,
  }),
);

jest
  .spyOn(UseIsDomainAllowed, "useIsDomainListedAllowed")
  .mockImplementation(({}: { domain: string }) => ({
    isDomainListedAllowed: true,
  }));

jest.mock("helpers/metrics", () => ({
  storeAccountMetricsData: jest.fn(),
  registerHandler: jest.fn(),
  storeBalanceMetricData: jest.fn(),
  emitMetric: jest.fn(),
  initAmplitude: jest.fn(),
  metricsMiddleware: jest.fn(),
}));

const defaultSettingsState = {
  networkDetails: {
    isTestnet: false,
    network: "",
    networkName: "",
    otherNetworkName: "",
    networkUrl: "",
    networkPassphrase: "foo",
  },
};

const mockTransactionInfo = {
  accountToSign: "",
  transaction: {
    _networkPassphrase: Networks.TESTNET,
    _operations: [
      {
        flags: {
          authorized: true,
          authorizedToMaintainLiabilities: false,
          clawbackEnabled: undefined,
        },
      },
    ],
    _fee: 0.001,
  },
  transactionXdr: "",
  domain: "",
  domainTitle: "",
  isHttpsDomain: true,
  operations: [],
  operationTypes: [],
  isDomainListedAllowed: true,
  flaggedKeys: { test: { tags: [""] } },
  uuid: "mock-uuid",
};

const transactions = {
  classic:
    "AAAAAgAAAACCMXQVfkjpO2gAJQzKsUsPfdBCyfrvy7sr8+35cOxOSwAAAGQABqQMAAAAAQAAAAEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAACCMXQVfkjpO2gAJQzKsUsPfdBCyfrvy7sr8+35cOxOSwAAAAAAmJaAAAAAAAAAAAFw7E5LAAAAQBu4V+/lttEONNM6KFwdSf5TEEogyEBy0jTOHJKuUzKScpLHyvDJGY+xH9Ri4cIuA7AaB8aL+VdlucCfsNYpKAY=",
  sorobanTransfer:
    "AAAAAgAAAACM6IR9GHiRoVVAO78JJNksy2fKDQNs2jBn8bacsRLcrDucaFsAAAWIAAAAMQAAAAEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAGAAAAAAAAAABHkEVdJ+UfDnWpBr/qF582IEoDQ0iW0WPzO9CEUdvvh8AAAAIdHJhbnNmZXIAAAADAAAAEgAAAAAAAAAAjOiEfRh4kaFVQDu/CSTZLMtnyg0DbNowZ/G2nLES3KwAAAASAAAAAAAAAADoFl2ACT9HZkbCeuaT9MAIdStpdf58wM3P24nl738AnQAAAAoAAAAAAAAAAAAAAAAAAAAFAAAAAQAAAAAAAAAAAAAAAR5BFXSflHw51qQa/6hefNiBKA0NIltFj8zvQhFHb74fAAAACHRyYW5zZmVyAAAAAwAAABIAAAAAAAAAAIzohH0YeJGhVUA7vwkk2SzLZ8oNA2zaMGfxtpyxEtysAAAAEgAAAAAAAAAA6BZdgAk/R2ZGwnrmk/TACHUraXX+fMDNz9uJ5e9/AJ0AAAAKAAAAAAAAAAAAAAAAAAAABQAAAAAAAAABAAAAAAAAAAIAAAAGAAAAAR5BFXSflHw51qQa/6hefNiBKA0NIltFj8zvQhFHb74fAAAAFAAAAAEAAAAHa35L+/RxV6EuJOVk78H5rCN+eubXBWtsKrRxeLnnpRAAAAACAAAABgAAAAEeQRV0n5R8OdakGv+oXnzYgSgNDSJbRY/M70IRR2++HwAAABAAAAABAAAAAgAAAA8AAAAHQmFsYW5jZQAAAAASAAAAAAAAAACM6IR9GHiRoVVAO78JJNksy2fKDQNs2jBn8bacsRLcrAAAAAEAAAAGAAAAAR5BFXSflHw51qQa/6hefNiBKA0NIltFj8zvQhFHb74fAAAAEAAAAAEAAAACAAAADwAAAAdCYWxhbmNlAAAAABIAAAAAAAAAAOgWXYAJP0dmRsJ65pP0wAh1K2l1/nzAzc/bieXvfwCdAAAAAQBkcwsAACBwAAABKAAAAAAAAB1kAAAAAA==",
  sorobanMint:
    "AAAAAgAAAACM6IR9GHiRoVVAO78JJNksy2fKDQNs2jBn8bacsRLcrDucQIQAAAWIAAAAMQAAAAEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAGAAAAAAAAAABHkEVdJ+UfDnWpBr/qF582IEoDQ0iW0WPzO9CEUdvvh8AAAAEbWludAAAAAIAAAASAAAAAAAAAADoFl2ACT9HZkbCeuaT9MAIdStpdf58wM3P24nl738AnQAAAAoAAAAAAAAAAAAAAAAAAAAFAAAAAQAAAAAAAAAAAAAAAR5BFXSflHw51qQa/6hefNiBKA0NIltFj8zvQhFHb74fAAAABG1pbnQAAAACAAAAEgAAAAAAAAAA6BZdgAk/R2ZGwnrmk/TACHUraXX+fMDNz9uJ5e9/AJ0AAAAKAAAAAAAAAAAAAAAAAAAABQAAAAAAAAABAAAAAAAAAAIAAAAGAAAAAR5BFXSflHw51qQa/6hefNiBKA0NIltFj8zvQhFHb74fAAAAFAAAAAEAAAAHa35L+/RxV6EuJOVk78H5rCN+eubXBWtsKrRxeLnnpRAAAAABAAAABgAAAAEeQRV0n5R8OdakGv+oXnzYgSgNDSJbRY/M70IRR2++HwAAABAAAAABAAAAAgAAAA8AAAAHQmFsYW5jZQAAAAASAAAAAAAAAADoFl2ACT9HZkbCeuaT9MAIdStpdf58wM3P24nl738AnQAAAAEAYpBIAAAfrAAAAJQAAAAAAAAdYwAAAAA=",
};

// The source account of `transactions.classic`. It pays the fee.
const CLASSIC_TX_SOURCE =
  "GCBDC5AVPZEOSO3IAASQZSVRJMHX3UCCZH5O7S53FPZ636LQ5RHEW65H";

describe("SignTransactions", () => {
  beforeEach(() => {
    jest.spyOn(global, "fetch").mockImplementation(() =>
      Promise.resolve({
        json: async () => ({
          decimals: 7,
        }),
      } as any),
    );
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  let currentSignTxDataMock = {
    state: {
      state: RequestState.SUCCESS,
      data: {
        type: AppDataType.RESOLVED,
        scanResult: {
          simualtion: null,
          validation: null,
          request_id: "1",
        },
        icons: {},
        balances: {
          balances: sortBalances(mockBalances.balances),
          isFunded: true,
          subentryCount: 0,
        },
        publicKey: mockAccounts[0].publicKey,
        signFlowState: {
          allAccounts: mockAccounts,
          accountNotFound: false,
          currentAccount: mockAccounts[0],
        },
        applicationState: APPLICATION_STATE.MNEMONIC_PHRASE_CONFIRMED,
        networkDetails: {
          ...defaultSettingsState.networkDetails,
          networkPassphrase: FUTURENET_NETWORK_DETAILS.networkPassphrase,
        },
        siteScanData: null,
        blockaidOverrideState: null,
      },
      error: null,
    },
    fetchData: jest.fn(),
  } as ReturnType<typeof SignTxDataHooks.useGetSignTxData>;
  jest.spyOn(SigningFlowHooks, "useSetupSigningFlow").mockReturnValue({
    isConfirming: false,
    isHardwareWallet: false,
    isPasswordRequired: false,
    handleApprove: jest.fn(),
    hwStatus: ShowOverlayStatus.IDLE,
    rejectAndClose: jest.fn(),
    setIsPasswordRequired: jest.fn(),
    verifyPasswordThenSign: jest.fn(),
    hardwareWalletType: WalletType.LEDGER,
  });
  jest
    .spyOn(SignTxDataHooks, "useGetSignTxData")
    .mockReturnValue(currentSignTxDataMock);

  const searchObject = {
    accountToSign: mockAccounts[0].publicKey,
    url: "https://laboratory.stellar.org",
    transaction: {
      _fee: "0.000001",
      _networkPassphrase: Networks.FUTURENET,
    },
    transactionXdr: transactions.sorobanMint,
    flaggedKeys: [],
    tab: { title: "Test Transaction" },
  };

  const jsonString = JSON.stringify(searchObject);
  const base64 = btoa(unescape(encodeURIComponent(jsonString)));
  const encodedSearch = `?${base64}`;

  (useLocation as jest.Mock).mockReturnValue({
    pathname: "/sign-transaction",
    search: encodedSearch,
    hash: "",
    state: null,
    key: "test-key",
  });

  jest
    .spyOn(ApiInternal, "getAccountBalances")
    .mockImplementation(() => Promise.resolve(mockBalances));

  it("renders", async () => {
    render(
      <Wrapper
        routes={[ROUTES.signTransaction]}
        state={{
          auth: {
            allAccounts: mockAccounts,
            publicKey: mockAccounts[0].publicKey,
          },
          settings: {
            isExperimentalModeEnabled: true,
            networkDetails: {
              ...defaultSettingsState.networkDetails,
              networkPassphrase: FUTURENET_NETWORK_DETAILS.networkPassphrase,
            },
            hiddenAssets: {},
          },
        }}
      >
        <SignTransaction />
      </Wrapper>,
    );
    await waitFor(() =>
      expect(screen.getByTestId("SignTransaction")).toBeInTheDocument(),
    );
  });

  it("shows non-https domain error on Mainnet", async () => {
    let currentSignTxDataMock = {
      state: {
        state: RequestState.SUCCESS,
        data: {
          type: AppDataType.RESOLVED,
          scanResult: {
            simualtion: null,
            validation: null,
            request_id: "1",
          },
          icons: {},
          balances: {
            balances: sortBalances(mockBalances.balances),
            isFunded: true,
            subentryCount: 0,
          },
          publicKey: mockAccounts[0].publicKey,
          signFlowState: {
            allAccounts: mockAccounts,
            accountNotFound: false,
            currentAccount: mockAccounts[0],
          },
          applicationState: APPLICATION_STATE.MNEMONIC_PHRASE_CONFIRMED,
          networkDetails: {
            ...defaultSettingsState.networkDetails,
            networkPassphrase: "Public Global Stellar Network ; September 2015",
          },
          siteScanData: null,
          blockaidOverrideState: null,
        },
        error: null,
      },
      fetchData: jest.fn(),
    } as ReturnType<typeof SignTxDataHooks.useGetSignTxData>;
    jest
      .spyOn(SignTxDataHooks, "useGetSignTxData")
      .mockReturnValue(currentSignTxDataMock);
    jest.spyOn(ApiInternal, "loadSettings").mockImplementation(() =>
      Promise.resolve({
        networkDetails: {
          ...defaultSettingsState.networkDetails,
          networkPassphrase: "Public Global Stellar Network ; September 2015",
        },
        networksList: DEFAULT_NETWORKS,
        hiddenAssets: {},
        allowList: ApiInternal.DEFAULT_ALLOW_LIST,
        error: "",
        isDataSharingAllowed: false,
        isMemoValidationEnabled: false,
        isHideDustEnabled: true,
        isOpenSidebarByDefault: false,
        settingsState: SettingsState.SUCCESS,
        isSorobanPublicEnabled: false,
        isRpcHealthy: true,
        userNotification: {
          enabled: false,
          message: "",
        },
        isExperimentalModeEnabled: false,
        isHashSigningEnabled: false,
        isNonSSLEnabled: false,
        experimentalFeaturesState: SettingsState.SUCCESS,
        assetsLists: DEFAULT_ASSETS_LISTS,
        autoLockTimeoutMinutes: DEFAULT_AUTO_LOCK_TIMEOUT_MINUTES,
      }),
    );

    const transaction = TransactionBuilder.fromXdr(
      transactions.classic,
      Networks.PUBLIC,
    ) as Transaction;
    const op = transaction.operations[0];
    jest.spyOn(Stellar, "getTransactionInfo").mockImplementation(() => ({
      ...mockTransactionInfo,
      transactionXdr: transactions.classic,
      transaction: {
        ...mockTransactionInfo.transaction,
        _networkPassphrase: Networks.PUBLIC,
        _operations: [op],
      },
      isHttpsDomain: false,
      uuid: "123-123-123-123-123",
    }));
    render(
      <Wrapper
        routes={[ROUTES.signTransaction]}
        state={{
          auth: {
            allAccounts: mockAccounts,
            publicKey: mockAccounts[0].publicKey,
          },
          settings: {
            isExperimentalModeEnabled: false,
            networkDetails: {
              ...defaultSettingsState.networkDetails,
              networkPassphrase:
                "Public Global Stellar Network ; September 2015",
            },
          },
        }}
      >
        <SignTransaction />
      </Wrapper>,
    );
    await waitFor(() => screen.getByTestId("WarningMessage"));
    expect(screen.queryByTestId("SignTransaction")).toBeNull();
    expect(screen.getByTestId("WarningMessage")).toHaveTextContent(
      "WEBSITE CONNECTION IS NOT SECURE",
    );
  });

  it("does not show non-https domain error on Testnet", async () => {
    let currentSignTxDataMock = {
      state: {
        state: RequestState.SUCCESS,
        data: {
          type: AppDataType.RESOLVED,
          scanResult: {
            simualtion: null,
            validation: null,
            request_id: "1",
          },
          icons: {},
          balances: {
            balances: sortBalances(mockBalances.balances),
            isFunded: true,
            subentryCount: 0,
          },
          publicKey: mockAccounts[0].publicKey,
          signFlowState: {
            allAccounts: mockAccounts,
            accountNotFound: false,
            currentAccount: mockAccounts[0],
          },
          applicationState: APPLICATION_STATE.MNEMONIC_PHRASE_CONFIRMED,
          networkDetails: {
            ...defaultSettingsState.networkDetails,
            networkPassphrase: "Test SDF Network ; September 2015",
          },
          siteScanData: null,
          blockaidOverrideState: null,
        },
        error: null,
      },
      fetchData: jest.fn(),
    } as ReturnType<typeof SignTxDataHooks.useGetSignTxData>;
    jest
      .spyOn(SignTxDataHooks, "useGetSignTxData")
      .mockReturnValue(currentSignTxDataMock);
    jest.spyOn(ApiInternal, "loadSettings").mockImplementation(() =>
      Promise.resolve({
        networkDetails: {
          ...defaultSettingsState.networkDetails,
          networkPassphrase: "Test SDF Network ; September 2015",
          networkName: "Test Net",
        },
        networksList: DEFAULT_NETWORKS,
        hiddenAssets: {},
        allowList: {
          "Test Net": {
            [mockAccounts[0].publicKey]: ["laboratory.stellar.org"],
          },
        },
        error: "",
        isDataSharingAllowed: false,
        isMemoValidationEnabled: false,
        isHideDustEnabled: true,
        isOpenSidebarByDefault: false,
        settingsState: SettingsState.SUCCESS,
        isSorobanPublicEnabled: false,
        isRpcHealthy: true,
        userNotification: {
          enabled: false,
          message: "",
        },
        isExperimentalModeEnabled: false,
        isHashSigningEnabled: false,
        isNonSSLEnabled: false,
        experimentalFeaturesState: SettingsState.SUCCESS,
        assetsLists: DEFAULT_ASSETS_LISTS,
        autoLockTimeoutMinutes: DEFAULT_AUTO_LOCK_TIMEOUT_MINUTES,
      }),
    );
    const transaction = TransactionBuilder.fromXdr(
      transactions.classic,
      Networks.TESTNET,
    ) as Transaction;
    const op = transaction.operations[0];
    jest.spyOn(Stellar, "getTransactionInfo").mockImplementation(() => ({
      ...mockTransactionInfo,
      transactionXdr: transactions.classic,
      transaction: {
        ...mockTransactionInfo.transaction,
        _networkPassphrase: Networks.TESTNET,
        _operations: [op],
      },
      isHttpsDomain: false,
      domain: "laboratory.stellar.org",
      uuid: "123-123-123-123-123",
    }));
    render(
      <Wrapper
        routes={[ROUTES.signTransaction]}
        state={{
          auth: {
            allAccounts: mockAccounts,
            publicKey: mockAccounts[0].publicKey,
          },
          settings: {
            allowList: {
              "Test Net": {
                [mockAccounts[0].publicKey]: ["laboratory.stellar.org"],
              },
            },
            isExperimentalModeEnabled: false,
            networkDetails: {
              ...defaultSettingsState.networkDetails,
              networkPassphrase: "Test SDF Network ; September 2015",
              networkName: "Test Net",
            },
          },
        }}
      >
        <SignTransaction />
      </Wrapper>,
    );
    await waitFor(() => screen.getByTestId("SignTransaction"));
    expect(screen.queryByTestId("WarningMessage")).toBeNull();
  });

  it("does not require a memo when the inner transaction of a fee bump has one", async () => {
    let currentSignTxDataMock = {
      state: {
        state: RequestState.SUCCESS,
        data: {
          type: AppDataType.RESOLVED,
          scanResult: {
            simualtion: null,
            validation: null,
            request_id: "1",
          },
          icons: {},
          balances: {
            balances: sortBalances(mockBalances.balances),
            isFunded: true,
            subentryCount: 0,
          },
          publicKey: mockAccounts[1].publicKey,
          signFlowState: {
            allAccounts: mockAccounts,
            accountNotFound: false,
            currentAccount: mockAccounts[0],
          },
          applicationState: APPLICATION_STATE.MNEMONIC_PHRASE_CONFIRMED,
          networkDetails: {
            ...defaultSettingsState.networkDetails,
            networkPassphrase: "Test SDF Network ; September 2015",
          },
          siteScanData: null,
          blockaidOverrideState: null,
        },
        error: null,
      },
      fetchData: jest.fn(),
    } as ReturnType<typeof SignTxDataHooks.useGetSignTxData>;
    jest
      .spyOn(SignTxDataHooks, "useGetSignTxData")
      .mockReturnValue(currentSignTxDataMock);
    jest.spyOn(ApiInternal, "loadSettings").mockImplementation(() =>
      Promise.resolve({
        networkDetails: {
          ...defaultSettingsState.networkDetails,
          networkPassphrase: "Test SDF Network ; September 2015",
          networkName: "Test Net",
        },
        networksList: DEFAULT_NETWORKS,
        hiddenAssets: {},
        allowList: {
          "Test Net": {
            [mockAccounts[0].publicKey]: ["laboratory.stellar.org"],
          },
        },
        error: "",
        isDataSharingAllowed: false,
        isMemoValidationEnabled: false,
        isHideDustEnabled: true,
        isOpenSidebarByDefault: false,
        settingsState: SettingsState.SUCCESS,
        isSorobanPublicEnabled: false,
        isRpcHealthy: true,
        userNotification: {
          enabled: false,
          message: "",
        },
        isExperimentalModeEnabled: false,
        isHashSigningEnabled: false,
        isNonSSLEnabled: false,
        experimentalFeaturesState: SettingsState.SUCCESS,
        assetsLists: DEFAULT_ASSETS_LISTS,
        autoLockTimeoutMinutes: DEFAULT_AUTO_LOCK_TIMEOUT_MINUTES,
      }),
    );
    // A fee bump: the memo is in the inner transaction, not the outer one.
    const destination = Keypair.random().publicKey();
    const innerBuilder = new TransactionBuilder(
      new Account(Keypair.random().publicKey(), "1"),
      { fee: "100", networkPassphrase: Networks.TESTNET },
    ).addOperation(
      Operation.payment({
        destination,
        asset: Asset.native(),
        amount: "1",
      }),
    );
    innerBuilder.addMemo(Memo.text("123"));
    const innerTx = innerBuilder.setTimeout(0).build();
    const feeBumpXdr = TransactionBuilder.buildFeeBumpTransaction(
      Keypair.random(),
      "200",
      innerTx,
      Networks.TESTNET,
    ).toXDR();
    jest.spyOn(Stellar, "getTransactionInfo").mockImplementation(() => ({
      ...mockTransactionInfo,
      transactionXdr: feeBumpXdr,
      transaction: {
        ...mockTransactionInfo.transaction,
        _networkPassphrase: Networks.TESTNET,
        _operations: [{ type: "payment" }],
      },
      flaggedKeys: {
        [destination]: { tags: [TRANSACTION_WARNING.memoRequired] },
      },
      isHttpsDomain: true,
      domain: "laboratory.stellar.org",
      uuid: "123-123-123-123-123",
    }));
    render(
      <Wrapper
        routes={[ROUTES.signTransaction]}
        state={{
          auth: {
            allAccounts: mockAccounts,
            publicKey: mockAccounts[0].publicKey,
          },
          settings: {
            allowList: {
              "Test Net": {
                [mockAccounts[0].publicKey]: ["laboratory.stellar.org"],
              },
            },
            isExperimentalModeEnabled: false,
            networkDetails: {
              ...defaultSettingsState.networkDetails,
              networkPassphrase: "Test SDF Network ; September 2015",
              networkName: "Test Net",
            },
          },
        }}
      >
        <SignTransaction />
      </Wrapper>,
    );
    await waitFor(() => screen.getByTestId("SignTransaction"));
    expect(screen.queryByTestId("memo-required-label")).toBeNull();
    expect(screen.getByTestId("sign-transaction-sign")).not.toBeDisabled();

    // The details pane shows the memo of the inner tx.
    fireEvent.click(screen.getByText("Transaction details"));
    expect(screen.getByTestId("MemoBlock")).toHaveTextContent("123");
    expect(screen.getByTestId("MemoBlock")).toHaveTextContent("(MEMO_TEXT)");
  });

  it("keeps Confirm off until the flags have loaded", async () => {
    let currentSignTxDataMock = {
      state: {
        state: RequestState.SUCCESS,
        data: {
          type: AppDataType.RESOLVED,
          scanResult: {
            simualtion: null,
            validation: null,
            request_id: "1",
          },
          icons: {},
          balances: {
            balances: sortBalances(mockBalances.balances),
            isFunded: true,
            subentryCount: 0,
          },
          publicKey: mockAccounts[1].publicKey,
          signFlowState: {
            allAccounts: mockAccounts,
            accountNotFound: false,
            currentAccount: mockAccounts[0],
          },
          applicationState: APPLICATION_STATE.MNEMONIC_PHRASE_CONFIRMED,
          networkDetails: {
            ...defaultSettingsState.networkDetails,
            networkPassphrase: "Test SDF Network ; September 2015",
          },
          siteScanData: null,
          blockaidOverrideState: null,
        },
        error: null,
      },
      fetchData: jest.fn(),
    } as ReturnType<typeof SignTxDataHooks.useGetSignTxData>;
    jest
      .spyOn(SignTxDataHooks, "useGetSignTxData")
      .mockReturnValue(currentSignTxDataMock);
    jest.spyOn(ApiInternal, "loadSettings").mockImplementation(() =>
      Promise.resolve({
        networkDetails: {
          ...defaultSettingsState.networkDetails,
          networkPassphrase: "Test SDF Network ; September 2015",
          networkName: "Test Net",
        },
        networksList: DEFAULT_NETWORKS,
        hiddenAssets: {},
        allowList: {
          "Test Net": {
            [mockAccounts[0].publicKey]: ["laboratory.stellar.org"],
          },
        },
        error: "",
        isDataSharingAllowed: false,
        isMemoValidationEnabled: false,
        isHideDustEnabled: true,
        isOpenSidebarByDefault: false,
        settingsState: SettingsState.SUCCESS,
        isSorobanPublicEnabled: false,
        isRpcHealthy: true,
        userNotification: {
          enabled: false,
          message: "",
        },
        isExperimentalModeEnabled: false,
        isHashSigningEnabled: false,
        isNonSSLEnabled: false,
        experimentalFeaturesState: SettingsState.SUCCESS,
        assetsLists: DEFAULT_ASSETS_LISTS,
        autoLockTimeoutMinutes: DEFAULT_AUTO_LOCK_TIMEOUT_MINUTES,
      }),
    );
    // A fee bump: the memo is in the inner transaction, not the outer one.
    const destination = Keypair.random().publicKey();
    const innerBuilder = new TransactionBuilder(
      new Account(Keypair.random().publicKey(), "1"),
      { fee: "100", networkPassphrase: Networks.TESTNET },
    ).addOperation(
      Operation.payment({
        destination,
        asset: Asset.native(),
        amount: "1",
      }),
    );
    innerBuilder.addMemo(Memo.text("123"));
    const innerTx = innerBuilder.setTimeout(0).build();
    const feeBumpXdr = TransactionBuilder.buildFeeBumpTransaction(
      Keypair.random(),
      "200",
      innerTx,
      Networks.TESTNET,
    ).toXDR();
    jest.spyOn(Stellar, "getTransactionInfo").mockImplementation(() => ({
      ...mockTransactionInfo,
      transactionXdr: feeBumpXdr,
      transaction: {
        ...mockTransactionInfo.transaction,
        _networkPassphrase: Networks.TESTNET,
        _operations: [{ type: "payment" }],
      },
      flaggedKeys: {
        [destination]: { tags: [TRANSACTION_WARNING.memoRequired] },
      },
      isHttpsDomain: true,
      domain: "laboratory.stellar.org",
      uuid: "123-123-123-123-123",
    }));
    render(
      <Wrapper
        routes={[ROUTES.signTransaction]}
        state={{
          remoteConfig: { ...TEST_REMOTE_CONFIG, isInitialized: false },
          auth: {
            allAccounts: mockAccounts,
            publicKey: mockAccounts[0].publicKey,
          },
          settings: {
            allowList: {
              "Test Net": {
                [mockAccounts[0].publicKey]: ["laboratory.stellar.org"],
              },
            },
            isExperimentalModeEnabled: false,
            networkDetails: {
              ...defaultSettingsState.networkDetails,
              networkPassphrase: "Test SDF Network ; September 2015",
              networkName: "Test Net",
            },
          },
        }}
      >
        <SignTransaction />
      </Wrapper>,
    );
    await waitFor(() => screen.getByTestId("SignTransaction"));
    expect(screen.getByTestId("sign-transaction-sign")).toBeDisabled();
  });

  it("requires a memo when the inner transaction of a fee bump has none", async () => {
    let currentSignTxDataMock = {
      state: {
        state: RequestState.SUCCESS,
        data: {
          type: AppDataType.RESOLVED,
          scanResult: {
            simualtion: null,
            validation: null,
            request_id: "1",
          },
          icons: {},
          balances: {
            balances: sortBalances(mockBalances.balances),
            isFunded: true,
            subentryCount: 0,
          },
          publicKey: mockAccounts[1].publicKey,
          signFlowState: {
            allAccounts: mockAccounts,
            accountNotFound: false,
            currentAccount: mockAccounts[0],
          },
          applicationState: APPLICATION_STATE.MNEMONIC_PHRASE_CONFIRMED,
          networkDetails: {
            ...defaultSettingsState.networkDetails,
            networkPassphrase: "Test SDF Network ; September 2015",
          },
          siteScanData: null,
          blockaidOverrideState: null,
        },
        error: null,
      },
      fetchData: jest.fn(),
    } as ReturnType<typeof SignTxDataHooks.useGetSignTxData>;
    jest
      .spyOn(SignTxDataHooks, "useGetSignTxData")
      .mockReturnValue(currentSignTxDataMock);
    jest.spyOn(ApiInternal, "loadSettings").mockImplementation(() =>
      Promise.resolve({
        networkDetails: {
          ...defaultSettingsState.networkDetails,
          networkPassphrase: "Test SDF Network ; September 2015",
          networkName: "Test Net",
        },
        networksList: DEFAULT_NETWORKS,
        hiddenAssets: {},
        allowList: {
          "Test Net": {
            [mockAccounts[0].publicKey]: ["laboratory.stellar.org"],
          },
        },
        error: "",
        isDataSharingAllowed: false,
        isMemoValidationEnabled: false,
        isHideDustEnabled: true,
        isOpenSidebarByDefault: false,
        settingsState: SettingsState.SUCCESS,
        isSorobanPublicEnabled: false,
        isRpcHealthy: true,
        userNotification: {
          enabled: false,
          message: "",
        },
        isExperimentalModeEnabled: false,
        isHashSigningEnabled: false,
        isNonSSLEnabled: false,
        experimentalFeaturesState: SettingsState.SUCCESS,
        assetsLists: DEFAULT_ASSETS_LISTS,
        autoLockTimeoutMinutes: DEFAULT_AUTO_LOCK_TIMEOUT_MINUTES,
      }),
    );
    // A fee bump: the memo is in the inner transaction, not the outer one.
    const destination = Keypair.random().publicKey();
    const innerBuilder = new TransactionBuilder(
      new Account(Keypair.random().publicKey(), "1"),
      { fee: "100", networkPassphrase: Networks.TESTNET },
    ).addOperation(
      Operation.payment({
        destination,
        asset: Asset.native(),
        amount: "1",
      }),
    );
    const innerTx = innerBuilder.setTimeout(0).build();
    const feeBumpXdr = TransactionBuilder.buildFeeBumpTransaction(
      Keypair.random(),
      "200",
      innerTx,
      Networks.TESTNET,
    ).toXDR();
    jest.spyOn(Stellar, "getTransactionInfo").mockImplementation(() => ({
      ...mockTransactionInfo,
      transactionXdr: feeBumpXdr,
      transaction: {
        ...mockTransactionInfo.transaction,
        _networkPassphrase: Networks.TESTNET,
        _operations: [{ type: "payment" }],
      },
      flaggedKeys: {
        [destination]: { tags: [TRANSACTION_WARNING.memoRequired] },
      },
      isHttpsDomain: true,
      domain: "laboratory.stellar.org",
      uuid: "123-123-123-123-123",
    }));
    render(
      <Wrapper
        routes={[ROUTES.signTransaction]}
        state={{
          auth: {
            allAccounts: mockAccounts,
            publicKey: mockAccounts[0].publicKey,
          },
          settings: {
            allowList: {
              "Test Net": {
                [mockAccounts[0].publicKey]: ["laboratory.stellar.org"],
              },
            },
            isExperimentalModeEnabled: false,
            networkDetails: {
              ...defaultSettingsState.networkDetails,
              networkPassphrase: "Test SDF Network ; September 2015",
              networkName: "Test Net",
            },
          },
        }}
      >
        <SignTransaction />
      </Wrapper>,
    );
    await waitFor(() => screen.getByTestId("SignTransaction"));
    expect(screen.getByTestId("memo-required-label")).toBeInTheDocument();
    expect(screen.getByTestId("sign-transaction-sign")).toBeDisabled();

    // The details pane shows no memo.
    fireEvent.click(screen.getByText("Transaction details"));
    expect(screen.queryByTestId("MemoBlock")).toBeNull();
  });

  it("shows unfunded warning when signer has no XLM", async () => {
    const mockBalancesEmpty = {
      ...mockBalances,
      balances: {
        native: {
          token: { type: "native", code: "XLM" },
          total: new BigNumber("0"),
          available: new BigNumber("0"),
          blockaidData: defaultBlockaidScanAssetResult,
        },
      } as any as Balances,
    };
    let currentSignTxDataMock = {
      state: {
        state: RequestState.SUCCESS,
        data: {
          type: AppDataType.RESOLVED,
          scanResult: {
            simualtion: null,
            validation: null,
            request_id: "1",
          },
          icons: {},
          balances: {
            balances: sortBalances(mockBalancesEmpty.balances),
            isFunded: true,
            subentryCount: 0,
          },
          publicKey: CLASSIC_TX_SOURCE,
          signFlowState: {
            allAccounts: mockAccounts,
            accountNotFound: false,
            currentAccount: mockAccounts[0],
          },
          applicationState: APPLICATION_STATE.MNEMONIC_PHRASE_CONFIRMED,
          networkDetails: {
            ...defaultSettingsState.networkDetails,
            networkPassphrase: FUTURENET_NETWORK_DETAILS.networkPassphrase,
          },
          siteScanData: null,
          blockaidOverrideState: null,
        },
        error: null,
      },
      fetchData: jest.fn(),
    } as ReturnType<typeof SignTxDataHooks.useGetSignTxData>;
    jest.spyOn(SigningFlowHooks, "useSetupSigningFlow").mockReturnValue({
      isConfirming: false,
      isHardwareWallet: false,
      isPasswordRequired: false,
      handleApprove: jest.fn(),
      hwStatus: ShowOverlayStatus.IDLE,
      rejectAndClose: jest.fn(),
      setIsPasswordRequired: jest.fn(),
      verifyPasswordThenSign: jest.fn(),
      hardwareWalletType: WalletType.LEDGER,
    });
    jest
      .spyOn(SignTxDataHooks, "useGetSignTxData")
      .mockReturnValue(currentSignTxDataMock);
    jest
      .spyOn(ApiInternal, "getAccountBalances")
      .mockImplementation(() => Promise.resolve(mockBalancesEmpty));

    jest.spyOn(ApiInternal, "loadSettings").mockImplementation(() =>
      Promise.resolve({
        networkDetails: {
          ...defaultSettingsState.networkDetails,
          networkPassphrase: FUTURENET_NETWORK_DETAILS.networkPassphrase,
        },
        networksList: DEFAULT_NETWORKS,
        hiddenAssets: {},
        allowList: ApiInternal.DEFAULT_ALLOW_LIST,
        error: "",
        isDataSharingAllowed: false,
        isMemoValidationEnabled: false,
        isHideDustEnabled: true,
        isOpenSidebarByDefault: false,
        settingsState: SettingsState.SUCCESS,
        isSorobanPublicEnabled: false,
        isRpcHealthy: true,
        userNotification: {
          enabled: false,
          message: "",
        },
        isExperimentalModeEnabled: false,
        isHashSigningEnabled: false,
        isNonSSLEnabled: false,
        experimentalFeaturesState: SettingsState.SUCCESS,
        assetsLists: DEFAULT_ASSETS_LISTS,
        autoLockTimeoutMinutes: DEFAULT_AUTO_LOCK_TIMEOUT_MINUTES,
      }),
    );

    const transaction = TransactionBuilder.fromXdr(
      transactions.classic,
      Networks.PUBLIC,
    ) as Transaction;
    const op = transaction.operations[0];
    jest.spyOn(Stellar, "getTransactionInfo").mockImplementation(() => ({
      ...mockTransactionInfo,
      transactionXdr: transactions.classic,
      transaction: {
        ...mockTransactionInfo.transaction,
        _networkPassphrase: Networks.FUTURENET,
        _operations: [op],
      },
      isHttpsDomain: false,
      uuid: "123-123-123-123-123",
    }));

    render(
      <Wrapper
        routes={[ROUTES.signTransaction]}
        state={{
          auth: {
            allAccounts: mockAccounts,
            publicKey: mockAccounts[0].publicKey,
          },
          settings: {
            isExperimentalModeEnabled: true,
            networkDetails: {
              ...defaultSettingsState.networkDetails,
              networkPassphrase: FUTURENET_NETWORK_DETAILS.networkPassphrase,
            },
          },
        }}
      >
        <SignTransaction />
      </Wrapper>,
    );
    await waitFor(() => screen.getByTestId("InsufficientBalanceWarning"));
  });
  it("does not show unfunded warning when another account pays the fee", async () => {
    // The selected account (mockAccounts[0]) signs, but the tx source pays the fee.
    const mockBalancesEmpty = {
      ...mockBalances,
      balances: {
        native: {
          token: { type: "native", code: "XLM" },
          total: new BigNumber("0"),
          available: new BigNumber("0"),
          blockaidData: defaultBlockaidScanAssetResult,
        },
      } as any as Balances,
    };
    let currentSignTxDataMock = {
      state: {
        state: RequestState.SUCCESS,
        data: {
          type: AppDataType.RESOLVED,
          scanResult: {
            simualtion: null,
            validation: null,
            request_id: "1",
          },
          icons: {},
          balances: {
            balances: sortBalances(mockBalancesEmpty.balances),
            isFunded: true,
            subentryCount: 0,
          },
          publicKey: mockAccounts[0].publicKey,
          signFlowState: {
            allAccounts: mockAccounts,
            accountNotFound: false,
            currentAccount: mockAccounts[0],
          },
          applicationState: APPLICATION_STATE.MNEMONIC_PHRASE_CONFIRMED,
          networkDetails: {
            ...defaultSettingsState.networkDetails,
            networkPassphrase: FUTURENET_NETWORK_DETAILS.networkPassphrase,
          },
          siteScanData: null,
          blockaidOverrideState: null,
        },
        error: null,
      },
      fetchData: jest.fn(),
    } as ReturnType<typeof SignTxDataHooks.useGetSignTxData>;
    jest.spyOn(SigningFlowHooks, "useSetupSigningFlow").mockReturnValue({
      isConfirming: false,
      isHardwareWallet: false,
      isPasswordRequired: false,
      handleApprove: jest.fn(),
      hwStatus: ShowOverlayStatus.IDLE,
      rejectAndClose: jest.fn(),
      setIsPasswordRequired: jest.fn(),
      verifyPasswordThenSign: jest.fn(),
      hardwareWalletType: WalletType.LEDGER,
    });
    jest
      .spyOn(SignTxDataHooks, "useGetSignTxData")
      .mockReturnValue(currentSignTxDataMock);
    jest
      .spyOn(ApiInternal, "getAccountBalances")
      .mockImplementation(() => Promise.resolve(mockBalancesEmpty));

    jest.spyOn(ApiInternal, "loadSettings").mockImplementation(() =>
      Promise.resolve({
        networkDetails: {
          ...defaultSettingsState.networkDetails,
          networkPassphrase: FUTURENET_NETWORK_DETAILS.networkPassphrase,
        },
        networksList: DEFAULT_NETWORKS,
        hiddenAssets: {},
        allowList: ApiInternal.DEFAULT_ALLOW_LIST,
        error: "",
        isDataSharingAllowed: false,
        isMemoValidationEnabled: false,
        isHideDustEnabled: true,
        isOpenSidebarByDefault: false,
        settingsState: SettingsState.SUCCESS,
        isSorobanPublicEnabled: false,
        isRpcHealthy: true,
        userNotification: {
          enabled: false,
          message: "",
        },
        isExperimentalModeEnabled: false,
        isHashSigningEnabled: false,
        isNonSSLEnabled: false,
        experimentalFeaturesState: SettingsState.SUCCESS,
        assetsLists: DEFAULT_ASSETS_LISTS,
        autoLockTimeoutMinutes: DEFAULT_AUTO_LOCK_TIMEOUT_MINUTES,
      }),
    );

    const transaction = TransactionBuilder.fromXdr(
      transactions.classic,
      Networks.PUBLIC,
    ) as Transaction;
    const op = transaction.operations[0];
    jest.spyOn(Stellar, "getTransactionInfo").mockImplementation(() => ({
      ...mockTransactionInfo,
      transactionXdr: transactions.classic,
      transaction: {
        ...mockTransactionInfo.transaction,
        _networkPassphrase: Networks.FUTURENET,
        _operations: [op],
      },
      isHttpsDomain: false,
      uuid: "123-123-123-123-123",
    }));

    render(
      <Wrapper
        routes={[ROUTES.signTransaction]}
        state={{
          auth: {
            allAccounts: mockAccounts,
            publicKey: mockAccounts[0].publicKey,
          },
          settings: {
            isExperimentalModeEnabled: true,
            networkDetails: {
              ...defaultSettingsState.networkDetails,
              networkPassphrase: FUTURENET_NETWORK_DETAILS.networkPassphrase,
            },
          },
        }}
      >
        <SignTransaction />
      </Wrapper>,
    );
    await waitFor(() => screen.getByTestId("SignTransaction"));
    expect(screen.queryByTestId("InsufficientBalanceWarning")).toBeNull();
  });
  it("renders blockaid scan label when tx expected to fail", async () => {
    let currentSignTxDataMock = {
      state: {
        state: RequestState.SUCCESS,
        data: {
          type: AppDataType.RESOLVED,
          scanResult: {
            simulation: {
              status: "Error" as any,
              error: "This transaction is expected to fail" as any,
            },
            validation: null,
            request_id: "1",
          },
          icons: {},
          balances: {
            balances: sortBalances(mockBalances.balances),
            isFunded: true,
            subentryCount: 0,
          },
          publicKey: mockAccounts[0].publicKey,
          signFlowState: {
            allAccounts: mockAccounts,
            accountNotFound: false,
            currentAccount: mockAccounts[0],
          },
          applicationState: APPLICATION_STATE.MNEMONIC_PHRASE_CONFIRMED,
          networkDetails: {
            ...defaultSettingsState.networkDetails,
            networkPassphrase: "Test SDF Network ; September 2015",
          },
          siteScanData: null,
          blockaidOverrideState: null,
        },
        error: null,
      },
      fetchData: jest.fn(),
    } as ReturnType<typeof SignTxDataHooks.useGetSignTxData>;
    jest
      .spyOn(SignTxDataHooks, "useGetSignTxData")
      .mockReturnValue(currentSignTxDataMock);
    jest.spyOn(ApiInternal, "loadSettings").mockImplementation(() =>
      Promise.resolve({
        networkDetails: {
          ...defaultSettingsState.networkDetails,
          networkPassphrase: "Test SDF Network ; September 2015",
          networkName: "Test Net",
        },
        networksList: DEFAULT_NETWORKS,
        hiddenAssets: {},
        allowList: {
          "Test Net": {
            [mockAccounts[0].publicKey]: ["laboratory.stellar.org"],
          },
        },
        error: "",
        isDataSharingAllowed: false,
        isMemoValidationEnabled: false,
        isHideDustEnabled: true,
        isOpenSidebarByDefault: false,
        settingsState: SettingsState.SUCCESS,
        isSorobanPublicEnabled: false,
        isRpcHealthy: true,
        userNotification: {
          enabled: false,
          message: "",
        },
        isExperimentalModeEnabled: false,
        isHashSigningEnabled: false,
        isNonSSLEnabled: false,
        experimentalFeaturesState: SettingsState.SUCCESS,
        assetsLists: DEFAULT_ASSETS_LISTS,
        autoLockTimeoutMinutes: DEFAULT_AUTO_LOCK_TIMEOUT_MINUTES,
      }),
    );
    const transaction = TransactionBuilder.fromXdr(
      transactions.classic,
      Networks.TESTNET,
    ) as Transaction;
    const op = transaction.operations[0];
    jest.spyOn(Stellar, "getTransactionInfo").mockImplementation(() => ({
      ...mockTransactionInfo,
      transactionXdr: transactions.classic,
      transaction: {
        ...mockTransactionInfo.transaction,
        _networkPassphrase: Networks.TESTNET,
        _operations: [op],
      },
      isHttpsDomain: false,
      domain: "laboratory.stellar.org",
      uuid: "123-123-123-123-123",
    }));
    render(
      <Wrapper
        routes={[ROUTES.signTransaction]}
        state={{
          auth: {
            allAccounts: mockAccounts,
            publicKey: mockAccounts[0].publicKey,
          },
          settings: {
            allowList: {
              "Test Net": {
                [mockAccounts[0].publicKey]: ["laboratory.stellar.org"],
              },
            },
            isExperimentalModeEnabled: false,
            networkDetails: {
              ...defaultSettingsState.networkDetails,
              networkPassphrase: "Test SDF Network ; September 2015",
              networkName: "Test Net",
            },
          },
        }}
      >
        <SignTransaction />
      </Wrapper>,
    );
    await waitFor(() => screen.getByTestId("SignTransaction"));
    expect(screen.getByTestId("sign-tx-blockaid-banner")).toHaveTextContent(
      "This transaction is likely to fail",
    );
    expect(screen.getByText("Confirm anyway")).toBeDefined();
  });
  it("keeps the malicious site verdict in the details sheet when a benign tx is expected to fail", async () => {
    const getSiteSecurityStatesSpy = jest
      .spyOn(BlockaidHelpers, "getSiteSecurityStates")
      .mockReturnValue({
        isMalicious: true,
        isSuspicious: false,
        isUnableToScan: false,
      });
    let currentSignTxDataMock = {
      state: {
        state: RequestState.SUCCESS,
        data: {
          type: AppDataType.RESOLVED,
          scanResult: {
            simulation: {
              status: "Error" as any,
              error: "This transaction is expected to fail" as any,
            },
            validation: null,
            request_id: "1",
          },
          icons: {},
          balances: {
            balances: sortBalances(mockBalances.balances),
            isFunded: true,
            subentryCount: 0,
          },
          publicKey: mockAccounts[0].publicKey,
          signFlowState: {
            allAccounts: mockAccounts,
            accountNotFound: false,
            currentAccount: mockAccounts[0],
          },
          applicationState: APPLICATION_STATE.MNEMONIC_PHRASE_CONFIRMED,
          networkDetails: {
            ...defaultSettingsState.networkDetails,
            networkPassphrase: "Test SDF Network ; September 2015",
          },
          siteScanData: null,
          blockaidOverrideState: null,
        },
        error: null,
      },
      fetchData: jest.fn(),
    } as ReturnType<typeof SignTxDataHooks.useGetSignTxData>;
    jest
      .spyOn(SignTxDataHooks, "useGetSignTxData")
      .mockReturnValue(currentSignTxDataMock);
    jest.spyOn(ApiInternal, "loadSettings").mockImplementation(() =>
      Promise.resolve({
        networkDetails: {
          ...defaultSettingsState.networkDetails,
          networkPassphrase: "Test SDF Network ; September 2015",
          networkName: "Test Net",
        },
        networksList: DEFAULT_NETWORKS,
        hiddenAssets: {},
        allowList: {
          "Test Net": {
            [mockAccounts[0].publicKey]: ["laboratory.stellar.org"],
          },
        },
        error: "",
        isDataSharingAllowed: false,
        isMemoValidationEnabled: false,
        isHideDustEnabled: true,
        isOpenSidebarByDefault: false,
        settingsState: SettingsState.SUCCESS,
        isSorobanPublicEnabled: false,
        isRpcHealthy: true,
        userNotification: {
          enabled: false,
          message: "",
        },
        isExperimentalModeEnabled: false,
        isHashSigningEnabled: false,
        isNonSSLEnabled: false,
        experimentalFeaturesState: SettingsState.SUCCESS,
        assetsLists: DEFAULT_ASSETS_LISTS,
        autoLockTimeoutMinutes: DEFAULT_AUTO_LOCK_TIMEOUT_MINUTES,
      }),
    );
    const transaction = TransactionBuilder.fromXdr(
      transactions.classic,
      Networks.TESTNET,
    ) as Transaction;
    const op = transaction.operations[0];
    jest.spyOn(Stellar, "getTransactionInfo").mockImplementation(() => ({
      ...mockTransactionInfo,
      transactionXdr: transactions.classic,
      transaction: {
        ...mockTransactionInfo.transaction,
        _networkPassphrase: Networks.TESTNET,
        _operations: [op],
      },
      isHttpsDomain: false,
      domain: "laboratory.stellar.org",
      uuid: "123-123-123-123-123",
    }));
    render(
      <Wrapper
        routes={[ROUTES.signTransaction]}
        state={{
          auth: {
            allAccounts: mockAccounts,
            publicKey: mockAccounts[0].publicKey,
          },
          settings: {
            allowList: {
              "Test Net": {
                [mockAccounts[0].publicKey]: ["laboratory.stellar.org"],
              },
            },
            isExperimentalModeEnabled: false,
            networkDetails: {
              ...defaultSettingsState.networkDetails,
              networkPassphrase: "Test SDF Network ; September 2015",
              networkName: "Test Net",
            },
          },
        }}
      >
        <SignTransaction />
      </Wrapper>,
    );
    await waitFor(() => screen.getByTestId("SignTransaction"));
    fireEvent.click(screen.getByTestId("sign-tx-blockaid-banner"));
    await waitFor(() => screen.getByText("Do not proceed"));
    expect(screen.queryByText("Likely to fail")).toBeNull();
    expect(
      screen.getByText("This site was flagged as malicious"),
    ).toBeDefined();
    expect(
      screen.getByText("This transaction is expected to fail"),
    ).toBeDefined();
    getSiteSecurityStatesSpy.mockRestore();
  });
  it("renders blockaid scan label when tx is malicious", async () => {
    let currentSignTxDataMock = {
      state: {
        state: RequestState.SUCCESS,
        data: {
          type: AppDataType.RESOLVED,
          scanResult: {
            simulation: {} as any,
            validation: {
              result_type: "Malicious",
            } as any,
            request_id: "1",
          },
          icons: {},
          balances: {
            balances: sortBalances(mockBalances.balances),
            isFunded: true,
            subentryCount: 0,
          },
          publicKey: mockAccounts[0].publicKey,
          signFlowState: {
            allAccounts: mockAccounts,
            accountNotFound: false,
            currentAccount: mockAccounts[0],
          },
          applicationState: APPLICATION_STATE.MNEMONIC_PHRASE_CONFIRMED,
          networkDetails: {
            ...defaultSettingsState.networkDetails,
            networkPassphrase: "Test SDF Network ; September 2015",
          },
          siteScanData: null,
          blockaidOverrideState: null,
        },
        error: null,
      },
      fetchData: jest.fn(),
    } as ReturnType<typeof SignTxDataHooks.useGetSignTxData>;
    jest
      .spyOn(SignTxDataHooks, "useGetSignTxData")
      .mockReturnValue(currentSignTxDataMock);
    jest.spyOn(ApiInternal, "loadSettings").mockImplementation(() =>
      Promise.resolve({
        networkDetails: {
          ...defaultSettingsState.networkDetails,
          networkPassphrase: "Test SDF Network ; September 2015",
          networkName: "Test Net",
        },
        networksList: DEFAULT_NETWORKS,
        hiddenAssets: {},
        allowList: {
          "Test Net": {
            [mockAccounts[0].publicKey]: ["laboratory.stellar.org"],
          },
        },
        error: "",
        isDataSharingAllowed: false,
        isMemoValidationEnabled: false,
        isHideDustEnabled: true,
        isOpenSidebarByDefault: false,
        settingsState: SettingsState.SUCCESS,
        isSorobanPublicEnabled: false,
        isRpcHealthy: true,
        userNotification: {
          enabled: false,
          message: "",
        },
        isExperimentalModeEnabled: false,
        isHashSigningEnabled: false,
        isNonSSLEnabled: false,
        experimentalFeaturesState: SettingsState.SUCCESS,
        assetsLists: DEFAULT_ASSETS_LISTS,
        autoLockTimeoutMinutes: DEFAULT_AUTO_LOCK_TIMEOUT_MINUTES,
      }),
    );
    const transaction = TransactionBuilder.fromXdr(
      transactions.classic,
      Networks.TESTNET,
    ) as Transaction;
    const op = transaction.operations[0];
    jest.spyOn(Stellar, "getTransactionInfo").mockImplementation(() => ({
      ...mockTransactionInfo,
      transactionXdr: transactions.classic,
      transaction: {
        ...mockTransactionInfo.transaction,
        _networkPassphrase: Networks.TESTNET,
        _operations: [op],
      },
      isHttpsDomain: false,
      domain: "laboratory.stellar.org",
      uuid: "123-123-123-123-123",
    }));
    render(
      <Wrapper
        routes={[ROUTES.signTransaction]}
        state={{
          auth: {
            allAccounts: mockAccounts,
            publicKey: mockAccounts[0].publicKey,
          },
          settings: {
            allowList: {
              "Test Net": {
                [mockAccounts[0].publicKey]: ["laboratory.stellar.org"],
              },
            },
            isExperimentalModeEnabled: false,
            networkDetails: {
              ...defaultSettingsState.networkDetails,
              networkPassphrase: "Test SDF Network ; September 2015",
              networkName: "Test Net",
            },
          },
        }}
      >
        <SignTransaction />
      </Wrapper>,
    );
    await waitFor(() => screen.getByTestId("SignTransaction"));
    expect(screen.getByTestId("sign-tx-blockaid-banner")).toHaveTextContent(
      "This transaction was flagged as malicious",
    );
    expect(screen.getByText("Confirm anyway")).toBeDefined();
  });
  it("renders blockaid scan label when tx is flagged as warning", async () => {
    let currentSignTxDataMock = {
      state: {
        state: RequestState.SUCCESS,
        data: {
          type: AppDataType.RESOLVED,
          scanResult: {
            simulation: {} as any,
            validation: {
              result_type: "Warning",
            } as any,
            request_id: "1",
          },
          icons: {},
          balances: {
            balances: sortBalances(mockBalances.balances),
            isFunded: true,
            subentryCount: 0,
          },
          publicKey: mockAccounts[0].publicKey,
          signFlowState: {
            allAccounts: mockAccounts,
            accountNotFound: false,
            currentAccount: mockAccounts[0],
          },
          applicationState: APPLICATION_STATE.MNEMONIC_PHRASE_CONFIRMED,
          networkDetails: {
            ...defaultSettingsState.networkDetails,
            networkPassphrase: "Test SDF Network ; September 2015",
          },
          siteScanData: null,
          blockaidOverrideState: null,
        },
        error: null,
      },
      fetchData: jest.fn(),
    } as ReturnType<typeof SignTxDataHooks.useGetSignTxData>;
    jest
      .spyOn(SignTxDataHooks, "useGetSignTxData")
      .mockReturnValue(currentSignTxDataMock);
    jest.spyOn(ApiInternal, "loadSettings").mockImplementation(() =>
      Promise.resolve({
        networkDetails: {
          ...defaultSettingsState.networkDetails,
          networkPassphrase: "Test SDF Network ; September 2015",
          networkName: "Test Net",
        },
        networksList: DEFAULT_NETWORKS,
        hiddenAssets: {},
        allowList: {
          "Test Net": {
            [mockAccounts[0].publicKey]: ["laboratory.stellar.org"],
          },
        },
        error: "",
        isDataSharingAllowed: false,
        isMemoValidationEnabled: false,
        isHideDustEnabled: true,
        isOpenSidebarByDefault: false,
        settingsState: SettingsState.SUCCESS,
        isSorobanPublicEnabled: false,
        isRpcHealthy: true,
        userNotification: {
          enabled: false,
          message: "",
        },
        isExperimentalModeEnabled: false,
        isHashSigningEnabled: false,
        isNonSSLEnabled: false,
        experimentalFeaturesState: SettingsState.SUCCESS,
        assetsLists: DEFAULT_ASSETS_LISTS,
        autoLockTimeoutMinutes: DEFAULT_AUTO_LOCK_TIMEOUT_MINUTES,
      }),
    );
    const transaction = TransactionBuilder.fromXdr(
      transactions.classic,
      Networks.TESTNET,
    ) as Transaction;
    const op = transaction.operations[0];
    jest.spyOn(Stellar, "getTransactionInfo").mockImplementation(() => ({
      ...mockTransactionInfo,
      transactionXdr: transactions.classic,
      transaction: {
        ...mockTransactionInfo.transaction,
        _networkPassphrase: Networks.TESTNET,
        _operations: [op],
      },
      isHttpsDomain: false,
      domain: "laboratory.stellar.org",
      uuid: "123-123-123-123-123",
    }));
    render(
      <Wrapper
        routes={[ROUTES.signTransaction]}
        state={{
          auth: {
            allAccounts: mockAccounts,
            publicKey: mockAccounts[0].publicKey,
          },
          settings: {
            allowList: {
              "Test Net": {
                [mockAccounts[0].publicKey]: ["laboratory.stellar.org"],
              },
            },
            isExperimentalModeEnabled: false,
            networkDetails: {
              ...defaultSettingsState.networkDetails,
              networkPassphrase: "Test SDF Network ; September 2015",
              networkName: "Test Net",
            },
          },
        }}
      >
        <SignTransaction />
      </Wrapper>,
    );
    await waitFor(() => screen.getByTestId("SignTransaction"));
    expect(screen.getByTestId("sign-tx-blockaid-banner")).toHaveTextContent(
      "This transaction was flagged as suspicious",
    );
    expect(screen.getByText("Confirm anyway")).toBeDefined();
  });
  it("renders when blockaid scan fails", async () => {
    let currentSignTxDataMock = {
      state: {
        state: RequestState.SUCCESS,
        data: {
          type: AppDataType.RESOLVED,
          scanResult: null,
          icons: {},
          balances: {
            balances: sortBalances(mockBalances.balances),
            isFunded: true,
            subentryCount: 0,
          },
          publicKey: mockAccounts[0].publicKey,
          signFlowState: {
            allAccounts: mockAccounts,
            accountNotFound: false,
            currentAccount: mockAccounts[0],
          },
          applicationState: APPLICATION_STATE.MNEMONIC_PHRASE_CONFIRMED,
          networkDetails: {
            ...defaultSettingsState.networkDetails,
            networkPassphrase: "Test SDF Network ; September 2015",
          },
          siteScanData: null,
          blockaidOverrideState: null,
        },
        error: null,
      },
      fetchData: jest.fn(),
    } as ReturnType<typeof SignTxDataHooks.useGetSignTxData>;
    jest
      .spyOn(SignTxDataHooks, "useGetSignTxData")
      .mockReturnValue(currentSignTxDataMock);
    jest.spyOn(ApiInternal, "loadSettings").mockImplementation(() =>
      Promise.resolve({
        networkDetails: {
          ...defaultSettingsState.networkDetails,
          networkPassphrase: "Test SDF Network ; September 2015",
          networkName: "Test Net",
        },
        networksList: DEFAULT_NETWORKS,
        hiddenAssets: {},
        allowList: {
          "Test Net": {
            [mockAccounts[0].publicKey]: ["laboratory.stellar.org"],
          },
        },
        error: "",
        isDataSharingAllowed: false,
        isMemoValidationEnabled: false,
        isHideDustEnabled: true,
        isOpenSidebarByDefault: false,
        settingsState: SettingsState.SUCCESS,
        isSorobanPublicEnabled: false,
        isRpcHealthy: true,
        userNotification: {
          enabled: false,
          message: "",
        },
        isExperimentalModeEnabled: false,
        isHashSigningEnabled: false,
        isNonSSLEnabled: false,
        experimentalFeaturesState: SettingsState.SUCCESS,
        assetsLists: DEFAULT_ASSETS_LISTS,
        autoLockTimeoutMinutes: DEFAULT_AUTO_LOCK_TIMEOUT_MINUTES,
      }),
    );
    const transaction = TransactionBuilder.fromXdr(
      transactions.classic,
      Networks.TESTNET,
    ) as Transaction;
    const op = transaction.operations[0];
    jest.spyOn(Stellar, "getTransactionInfo").mockImplementation(() => ({
      ...mockTransactionInfo,
      transactionXdr: transactions.classic,
      transaction: {
        ...mockTransactionInfo.transaction,
        _networkPassphrase: Networks.TESTNET,
        _operations: [op],
      },
      isHttpsDomain: false,
      domain: "laboratory.stellar.org",
      uuid: "123-123-123-123-123",
    }));
    render(
      <Wrapper
        routes={[ROUTES.signTransaction]}
        state={{
          auth: {
            allAccounts: mockAccounts,
            publicKey: mockAccounts[0].publicKey,
          },
          settings: {
            allowList: {
              "Test Net": {
                [mockAccounts[0].publicKey]: ["laboratory.stellar.org"],
              },
            },
            isExperimentalModeEnabled: false,
            networkDetails: {
              ...defaultSettingsState.networkDetails,
              networkPassphrase: "Test SDF Network ; September 2015",
              networkName: "Test Net",
            },
          },
        }}
      >
        <SignTransaction />
      </Wrapper>,
    );
    await waitFor(() => screen.getByTestId("SignTransaction"));
    expect(screen.queryByTestId("blockaid-miss-label")).toBeNull();
    expect(screen.queryByTestId("blockaid-malicious-label")).toBeNull();
  });

  it("renders sign transaction view without insufficient balance warning when balances are unavailable", async () => {
    let currentSignTxDataMock = {
      state: {
        state: RequestState.SUCCESS,
        data: {
          type: AppDataType.RESOLVED,
          scanResult: {
            simulation: null,
            validation: null,
            request_id: "1",
          },
          siteScanData: null,
          blockaidOverrideState: null,
          icons: {},
          balances: null, // Balances unavailable due to fetch failure
          publicKey: mockAccounts[0].publicKey,
          signFlowState: {
            allAccounts: mockAccounts,
            accountNotFound: false,
            currentAccount: mockAccounts[0],
          },
          applicationState: APPLICATION_STATE.MNEMONIC_PHRASE_CONFIRMED,
          networkDetails: {
            ...defaultSettingsState.networkDetails,
            networkPassphrase: FUTURENET_NETWORK_DETAILS.networkPassphrase,
          },
        },
        error: null,
      },
      fetchData: jest.fn(),
    } as ReturnType<typeof SignTxDataHooks.useGetSignTxData>;
    jest.spyOn(SigningFlowHooks, "useSetupSigningFlow").mockReturnValue({
      isConfirming: false,
      isHardwareWallet: false,
      isPasswordRequired: false,
      handleApprove: jest.fn(),
      hwStatus: ShowOverlayStatus.IDLE,
      rejectAndClose: jest.fn(),
      setIsPasswordRequired: jest.fn(),
      verifyPasswordThenSign: jest.fn(),
      hardwareWalletType: WalletType.LEDGER,
    });
    jest
      .spyOn(SignTxDataHooks, "useGetSignTxData")
      .mockReturnValue(currentSignTxDataMock);

    jest.spyOn(ApiInternal, "loadSettings").mockImplementation(() =>
      Promise.resolve({
        networkDetails: {
          ...defaultSettingsState.networkDetails,
          networkPassphrase: FUTURENET_NETWORK_DETAILS.networkPassphrase,
        },
        networksList: DEFAULT_NETWORKS,
        hiddenAssets: {},
        allowList: ApiInternal.DEFAULT_ALLOW_LIST,
        error: "",
        isDataSharingAllowed: false,
        isMemoValidationEnabled: false,
        isHideDustEnabled: true,
        isOpenSidebarByDefault: false,
        settingsState: SettingsState.SUCCESS,
        isSorobanPublicEnabled: false,
        isRpcHealthy: true,
        userNotification: {
          enabled: false,
          message: "",
        },
        isExperimentalModeEnabled: false,
        isHashSigningEnabled: false,
        isNonSSLEnabled: false,
        experimentalFeaturesState: SettingsState.SUCCESS,
        assetsLists: DEFAULT_ASSETS_LISTS,
        autoLockTimeoutMinutes: DEFAULT_AUTO_LOCK_TIMEOUT_MINUTES,
      }),
    );

    const transaction = TransactionBuilder.fromXdr(
      transactions.classic,
      Networks.PUBLIC,
    ) as Transaction;
    const op = transaction.operations[0];
    jest.spyOn(Stellar, "getTransactionInfo").mockImplementation(() => ({
      ...mockTransactionInfo,
      transactionXdr: transactions.classic,
      transaction: {
        ...mockTransactionInfo.transaction,
        _networkPassphrase: Networks.FUTURENET,
        _operations: [op],
      },
      isHttpsDomain: false,
      uuid: "123-123-123-123-123",
    }));

    render(
      <Wrapper
        routes={[ROUTES.signTransaction]}
        state={{
          auth: {
            allAccounts: mockAccounts,
            publicKey: mockAccounts[0].publicKey,
          },
          settings: {
            isExperimentalModeEnabled: true,
            networkDetails: {
              ...defaultSettingsState.networkDetails,
              networkPassphrase: FUTURENET_NETWORK_DETAILS.networkPassphrase,
            },
          },
        }}
      >
        <SignTransaction />
      </Wrapper>,
    );

    // Should render the sign transaction view without crashing
    await waitFor(() => screen.getByTestId("SignTransaction"));
    // Should NOT show the insufficient balance warning when balances are unavailable
    expect(screen.queryByTestId("InsufficientBalanceWarning")).toBeNull();
  });

  it("renders SEP-41 asset diffs with correct decimals", async () => {
    let currentSignTxDataMock = {
      state: {
        state: RequestState.SUCCESS,
        data: {
          type: AppDataType.RESOLVED,
          scanResult: {
            simulation: {
              status: "Success",
              assets_diffs: {
                [mockAccounts[0].publicKey]: [
                  {
                    asset_type: "SEP41",
                    asset: {
                      symbol: "E2E",
                      address:
                        "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
                      decimals: 3,
                      name: "E2E Token",
                      type: "CONTRACT",
                    },
                    in: null,
                    out: {
                      raw_value: 500,
                      value: "0.5",
                      usd_price: "0",
                    },
                  },
                ],
              },
            } as any,
            validation: null,
            request_id: "1",
          },
          icons: {},
          balances: {
            balances: sortBalances(mockBalances.balances),
            isFunded: true,
            subentryCount: 0,
          },
          publicKey: mockAccounts[0].publicKey,
          signFlowState: {
            allAccounts: mockAccounts,
            accountNotFound: false,
            currentAccount: mockAccounts[0],
          },
          applicationState: APPLICATION_STATE.MNEMONIC_PHRASE_CONFIRMED,
          networkDetails: {
            ...defaultSettingsState.networkDetails,
            networkPassphrase: "Test SDF Network ; September 2015",
          },
          siteScanData: null,
          blockaidOverrideState: null,
        },
        error: null,
      },
      fetchData: jest.fn(),
    } as ReturnType<typeof SignTxDataHooks.useGetSignTxData>;
    jest
      .spyOn(SignTxDataHooks, "useGetSignTxData")
      .mockReturnValue(currentSignTxDataMock);
    jest.spyOn(ApiInternal, "loadSettings").mockImplementation(() =>
      Promise.resolve({
        networkDetails: {
          ...defaultSettingsState.networkDetails,
          networkPassphrase: "Test SDF Network ; September 2015",
          networkName: "Test Net",
        },
        networksList: DEFAULT_NETWORKS,
        hiddenAssets: {},
        allowList: {
          "Test Net": {
            [mockAccounts[0].publicKey]: ["laboratory.stellar.org"],
          },
        },
        error: "",
        isDataSharingAllowed: false,
        isMemoValidationEnabled: false,
        isHideDustEnabled: true,
        isOpenSidebarByDefault: false,
        settingsState: SettingsState.SUCCESS,
        isSorobanPublicEnabled: false,
        isRpcHealthy: true,
        userNotification: {
          enabled: false,
          message: "",
        },
        isExperimentalModeEnabled: false,
        isHashSigningEnabled: false,
        isNonSSLEnabled: false,
        experimentalFeaturesState: SettingsState.SUCCESS,
        assetsLists: DEFAULT_ASSETS_LISTS,
        autoLockTimeoutMinutes: DEFAULT_AUTO_LOCK_TIMEOUT_MINUTES,
      }),
    );
    const transaction = TransactionBuilder.fromXdr(
      transactions.classic,
      Networks.TESTNET,
    ) as Transaction;
    const op = transaction.operations[0];
    jest.spyOn(Stellar, "getTransactionInfo").mockImplementation(() => ({
      ...mockTransactionInfo,
      transactionXdr: transactions.classic,
      transaction: {
        ...mockTransactionInfo.transaction,
        _networkPassphrase: Networks.TESTNET,
        _operations: [op],
      },
      isHttpsDomain: false,
      domain: "laboratory.stellar.org",
      uuid: "123-123-123-123-123",
    }));
    render(
      <Wrapper
        routes={[ROUTES.signTransaction]}
        state={{
          auth: {
            allAccounts: mockAccounts,
            publicKey: mockAccounts[0].publicKey,
          },
          settings: {
            allowList: {
              "Test Net": {
                [mockAccounts[0].publicKey]: ["laboratory.stellar.org"],
              },
            },
            isExperimentalModeEnabled: false,
            networkDetails: {
              ...defaultSettingsState.networkDetails,
              networkPassphrase: "Test SDF Network ; September 2015",
              networkName: "Test Net",
            },
          },
        }}
      >
        <SignTransaction />
      </Wrapper>,
    );
    await waitFor(() => screen.getByTestId("SignTransaction"));
    // With decimals=3, raw_value=500 should display as 0.5, not 0.00005
    expect(screen.getByText("-0.5")).toBeInTheDocument();
    expect(screen.getByText("E2E")).toBeInTheDocument();
  });

  it("skips asset diffs when blockaid payload fields are not the expected type", async () => {
    let currentSignTxDataMock = {
      state: {
        state: RequestState.SUCCESS,
        data: {
          type: AppDataType.RESOLVED,
          scanResult: {
            simulation: {
              status: "Success",
              assets_diffs: {
                [mockAccounts[0].publicKey]: [
                  {
                    // invalid: symbol and code are not strings — should be skipped
                    asset_type: "ASSET",
                    asset: {
                      symbol: 42,
                      code: null,
                      issuer: "GBXYZ",
                    },
                    in: null,
                    out: {
                      raw_value: 1000000,
                      value: "1",
                      usd_price: "0",
                    },
                  },
                  {
                    // invalid: issuer and address are not strings — should be skipped
                    asset_type: "ASSET",
                    asset: {
                      code: "USDC",
                      issuer: 99,
                      address: null,
                    },
                    in: {
                      raw_value: 5000000,
                      value: "5",
                      usd_price: "0",
                    },
                    out: null,
                  },
                  {
                    // valid SEP-41 entry — should render
                    asset_type: "SEP41",
                    asset: {
                      symbol: "E2E",
                      address:
                        "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
                      decimals: 3,
                      name: "E2E Token",
                      type: "CONTRACT",
                    },
                    in: null,
                    out: {
                      raw_value: 500,
                      value: "0.5",
                      usd_price: "0",
                    },
                  },
                ],
              },
            } as any,
            validation: null,
            request_id: "1",
          },
          icons: {},
          balances: {
            balances: sortBalances(mockBalances.balances),
            isFunded: true,
            subentryCount: 0,
          },
          publicKey: mockAccounts[0].publicKey,
          signFlowState: {
            allAccounts: mockAccounts,
            accountNotFound: false,
            currentAccount: mockAccounts[0],
          },
          applicationState: APPLICATION_STATE.MNEMONIC_PHRASE_CONFIRMED,
          networkDetails: {
            ...defaultSettingsState.networkDetails,
            networkPassphrase: "Test SDF Network ; September 2015",
          },
          siteScanData: null,
          blockaidOverrideState: null,
        },
        error: null,
      },
      fetchData: jest.fn(),
    } as ReturnType<typeof SignTxDataHooks.useGetSignTxData>;
    jest
      .spyOn(SignTxDataHooks, "useGetSignTxData")
      .mockReturnValue(currentSignTxDataMock);
    jest.spyOn(ApiInternal, "loadSettings").mockImplementation(() =>
      Promise.resolve({
        networkDetails: {
          ...defaultSettingsState.networkDetails,
          networkPassphrase: "Test SDF Network ; September 2015",
          networkName: "Test Net",
        },
        networksList: DEFAULT_NETWORKS,
        hiddenAssets: {},
        allowList: {
          "Test Net": {
            [mockAccounts[0].publicKey]: ["laboratory.stellar.org"],
          },
        },
        error: "",
        isDataSharingAllowed: false,
        isMemoValidationEnabled: false,
        isHideDustEnabled: true,
        isOpenSidebarByDefault: false,
        settingsState: SettingsState.SUCCESS,
        isSorobanPublicEnabled: false,
        isRpcHealthy: true,
        userNotification: {
          enabled: false,
          message: "",
        },
        isExperimentalModeEnabled: false,
        isHashSigningEnabled: false,
        isNonSSLEnabled: false,
        experimentalFeaturesState: SettingsState.SUCCESS,
        assetsLists: DEFAULT_ASSETS_LISTS,
        autoLockTimeoutMinutes: DEFAULT_AUTO_LOCK_TIMEOUT_MINUTES,
      }),
    );
    const transaction = TransactionBuilder.fromXdr(
      transactions.classic,
      Networks.TESTNET,
    ) as Transaction;
    const op = transaction.operations[0];
    jest.spyOn(Stellar, "getTransactionInfo").mockImplementation(() => ({
      ...mockTransactionInfo,
      transactionXdr: transactions.classic,
      transaction: {
        ...mockTransactionInfo.transaction,
        _networkPassphrase: Networks.TESTNET,
        _operations: [op],
      },
      isHttpsDomain: false,
      domain: "laboratory.stellar.org",
      uuid: "123-123-123-123-123",
    }));
    render(
      <Wrapper
        routes={[ROUTES.signTransaction]}
        state={{
          auth: {
            allAccounts: mockAccounts,
            publicKey: mockAccounts[0].publicKey,
          },
          settings: {
            allowList: {
              "Test Net": {
                [mockAccounts[0].publicKey]: ["laboratory.stellar.org"],
              },
            },
            isExperimentalModeEnabled: false,
            networkDetails: {
              ...defaultSettingsState.networkDetails,
              networkPassphrase: "Test SDF Network ; September 2015",
              networkName: "Test Net",
            },
          },
        }}
      >
        <SignTransaction />
      </Wrapper>,
    );
    await waitFor(() => screen.getByTestId("SignTransaction"));
    // Invalid entries (non-string code or non-string issuer/address) should be skipped
    expect(screen.queryByText("+1")).not.toBeInTheDocument();
    expect(screen.queryByText("+5")).not.toBeInTheDocument();
    expect(screen.queryByText("USDC")).not.toBeInTheDocument();
    // Valid SEP-41 entry should still render
    expect(screen.getByText("E2E")).toBeInTheDocument();
    expect(screen.getByText("-0.5")).toBeInTheDocument();
  });

  it("skips asset diffs when decimals is not a valid number", async () => {
    let currentSignTxDataMock = {
      state: {
        state: RequestState.SUCCESS,
        data: {
          type: AppDataType.RESOLVED,
          scanResult: {
            simulation: {
              status: "Success",
              assets_diffs: {
                [mockAccounts[0].publicKey]: [
                  {
                    // invalid: decimals is a string — should be skipped
                    asset_type: "SEP41",
                    asset: {
                      symbol: "BAD",
                      address:
                        "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
                      decimals: "not-a-number",
                      name: "Bad Token",
                      type: "CONTRACT",
                    },
                    in: {
                      raw_value: 1000,
                      value: "1",
                      usd_price: "0",
                    },
                    out: null,
                  },
                  {
                    // valid SEP-41 entry — should render
                    asset_type: "SEP41",
                    asset: {
                      symbol: "GOOD",
                      address:
                        "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
                      decimals: 3,
                      name: "Good Token",
                      type: "CONTRACT",
                    },
                    in: null,
                    out: {
                      raw_value: 500,
                      value: "0.5",
                      usd_price: "0",
                    },
                  },
                ],
              },
            },
            validation: null,
            request_id: "1",
          } as any,
          icons: {},
          balances: {
            balances: sortBalances(mockBalances.balances),
            isFunded: true,
            subentryCount: 0,
          },
          publicKey: mockAccounts[0].publicKey,
          signFlowState: {
            allAccounts: mockAccounts,
            accountNotFound: false,
            currentAccount: mockAccounts[0],
          },
          applicationState: APPLICATION_STATE.MNEMONIC_PHRASE_CONFIRMED,
          networkDetails: {
            ...defaultSettingsState.networkDetails,
            networkPassphrase: "Test SDF Network ; September 2015",
          },
          siteScanData: null,
          blockaidOverrideState: null,
        },
        error: null,
      },
      fetchData: jest.fn(),
    } as ReturnType<typeof SignTxDataHooks.useGetSignTxData>;
    jest
      .spyOn(SignTxDataHooks, "useGetSignTxData")
      .mockReturnValue(currentSignTxDataMock);
    jest.spyOn(ApiInternal, "loadSettings").mockImplementation(() =>
      Promise.resolve({
        networkDetails: {
          ...defaultSettingsState.networkDetails,
          networkPassphrase: "Test SDF Network ; September 2015",
          networkName: "Test Net",
        },
        networksList: DEFAULT_NETWORKS,
        hiddenAssets: {},
        allowList: {
          "Test Net": {
            [mockAccounts[0].publicKey]: ["laboratory.stellar.org"],
          },
        },
        error: "",
        isDataSharingAllowed: false,
        isMemoValidationEnabled: false,
        isHideDustEnabled: true,
        isOpenSidebarByDefault: false,
        settingsState: SettingsState.SUCCESS,
        isSorobanPublicEnabled: false,
        isRpcHealthy: true,
        userNotification: {
          enabled: false,
          message: "",
        },
        isExperimentalModeEnabled: false,
        isHashSigningEnabled: false,
        isNonSSLEnabled: false,
        experimentalFeaturesState: SettingsState.SUCCESS,
        assetsLists: DEFAULT_ASSETS_LISTS,
        autoLockTimeoutMinutes: DEFAULT_AUTO_LOCK_TIMEOUT_MINUTES,
      }),
    );
    const transaction = TransactionBuilder.fromXdr(
      transactions.classic,
      Networks.TESTNET,
    ) as Transaction;
    const op = transaction.operations[0];
    jest.spyOn(Stellar, "getTransactionInfo").mockImplementation(() => ({
      ...mockTransactionInfo,
      transactionXdr: transactions.classic,
      transaction: {
        ...mockTransactionInfo.transaction,
        _networkPassphrase: Networks.TESTNET,
        _operations: [op],
      },
      isHttpsDomain: false,
      domain: "laboratory.stellar.org",
      uuid: "123-123-123-123-123",
    }));
    render(
      <Wrapper
        routes={[ROUTES.signTransaction]}
        state={{
          auth: {
            allAccounts: mockAccounts,
            publicKey: mockAccounts[0].publicKey,
          },
          settings: {
            allowList: {
              "Test Net": {
                [mockAccounts[0].publicKey]: ["laboratory.stellar.org"],
              },
            },
            isExperimentalModeEnabled: false,
            networkDetails: {
              ...defaultSettingsState.networkDetails,
              networkPassphrase: "Test SDF Network ; September 2015",
              networkName: "Test Net",
            },
          },
        }}
      >
        <SignTransaction />
      </Wrapper>,
    );
    await waitFor(() => screen.getByTestId("SignTransaction"));
    // Invalid entry (non-numeric decimals) should be skipped
    expect(screen.queryByText("BAD")).not.toBeInTheDocument();
    expect(screen.queryByText("+1")).not.toBeInTheDocument();
    // Valid entry should still render
    expect(screen.getByText("GOOD")).toBeInTheDocument();
    expect(screen.getByText("-0.5")).toBeInTheDocument();
  });
  it("only shows trustline changes for the selected account", async () => {
    const selectedAccount = Keypair.random().publicKey();
    let currentSignTxDataMock = {
      state: {
        state: RequestState.SUCCESS,
        data: {
          type: AppDataType.RESOLVED,
          scanResult: {
            simualtion: null,
            validation: null,
            request_id: "1",
          },
          icons: {},
          balances: {
            balances: sortBalances(mockBalances.balances),
            isFunded: true,
            subentryCount: 0,
          },
          publicKey: selectedAccount,
          signFlowState: {
            allAccounts: mockAccounts,
            accountNotFound: false,
            currentAccount: mockAccounts[0],
          },
          applicationState: APPLICATION_STATE.MNEMONIC_PHRASE_CONFIRMED,
          networkDetails: {
            ...defaultSettingsState.networkDetails,
            networkPassphrase: "Test SDF Network ; September 2015",
          },
          siteScanData: null,
          blockaidOverrideState: null,
        },
        error: null,
      },
      fetchData: jest.fn(),
    } as ReturnType<typeof SignTxDataHooks.useGetSignTxData>;
    jest
      .spyOn(SignTxDataHooks, "useGetSignTxData")
      .mockReturnValue(currentSignTxDataMock);
    jest.spyOn(ApiInternal, "loadSettings").mockImplementation(() =>
      Promise.resolve({
        networkDetails: {
          ...defaultSettingsState.networkDetails,
          networkPassphrase: "Test SDF Network ; September 2015",
          networkName: "Test Net",
        },
        networksList: DEFAULT_NETWORKS,
        hiddenAssets: {},
        allowList: {
          "Test Net": {
            [mockAccounts[0].publicKey]: ["laboratory.stellar.org"],
          },
        },
        error: "",
        isDataSharingAllowed: false,
        isMemoValidationEnabled: false,
        isHideDustEnabled: true,
        isOpenSidebarByDefault: false,
        settingsState: SettingsState.SUCCESS,
        isSorobanPublicEnabled: false,
        isRpcHealthy: true,
        userNotification: {
          enabled: false,
          message: "",
        },
        isExperimentalModeEnabled: false,
        isHashSigningEnabled: false,
        isNonSSLEnabled: false,
        experimentalFeaturesState: SettingsState.SUCCESS,
        assetsLists: DEFAULT_ASSETS_LISTS,
        autoLockTimeoutMinutes: DEFAULT_AUTO_LOCK_TIMEOUT_MINUTES,
      }),
    );
    // Two accounts add a trustline to the same asset in one transaction.
    // Only the trustline of the selected account must show.
    const aqua = new Asset("AQUA", Keypair.random().publicKey());
    const otherAccount = Keypair.random().publicKey();
    const trustlineXdr = new TransactionBuilder(
      new Account(selectedAccount, "1"),
      { fee: "100", networkPassphrase: Networks.TESTNET },
    )
      .addOperation(Operation.changeTrust({ asset: aqua }))
      .addOperation(
        Operation.changeTrust({ asset: aqua, source: otherAccount }),
      )
      .setTimeout(0)
      .build()
      .toXDR();
    jest.spyOn(Stellar, "getTransactionInfo").mockImplementation(() => ({
      ...mockTransactionInfo,
      transactionXdr: trustlineXdr,
      transaction: {
        ...mockTransactionInfo.transaction,
        _networkPassphrase: Networks.TESTNET,
        _operations: [{ type: "changeTrust" }, { type: "changeTrust" }],
      },
      isHttpsDomain: true,
      domain: "laboratory.stellar.org",
      uuid: "123-123-123-123-123",
    }));
    render(
      <Wrapper
        routes={[ROUTES.signTransaction]}
        state={{
          auth: {
            allAccounts: mockAccounts,
            publicKey: mockAccounts[0].publicKey,
          },
          settings: {
            allowList: {
              "Test Net": {
                [mockAccounts[0].publicKey]: ["laboratory.stellar.org"],
              },
            },
            isExperimentalModeEnabled: false,
            networkDetails: {
              ...defaultSettingsState.networkDetails,
              networkPassphrase: "Test SDF Network ; September 2015",
              networkName: "Test Net",
            },
          },
        }}
      >
        <SignTransaction />
      </Wrapper>,
    );
    await waitFor(() => screen.getByTestId("SignTransaction"));
    const trustlineRows = screen.getAllByTestId(
      "SignTransaction__TrustlineRow__Asset",
    );
    expect(trustlineRows).toHaveLength(1);
    expect(trustlineRows[0]).toHaveTextContent("AQUA");
  });

  it("renders the trustline changes of a fee bump transaction", async () => {
    const selectedAccount = Keypair.random().publicKey();
    let currentSignTxDataMock = {
      state: {
        state: RequestState.SUCCESS,
        data: {
          type: AppDataType.RESOLVED,
          scanResult: {
            simualtion: null,
            validation: null,
            request_id: "1",
          },
          icons: {},
          balances: {
            balances: sortBalances(mockBalances.balances),
            isFunded: true,
            subentryCount: 0,
          },
          publicKey: selectedAccount,
          signFlowState: {
            allAccounts: mockAccounts,
            accountNotFound: false,
            currentAccount: mockAccounts[0],
          },
          applicationState: APPLICATION_STATE.MNEMONIC_PHRASE_CONFIRMED,
          networkDetails: {
            ...defaultSettingsState.networkDetails,
            networkPassphrase: "Test SDF Network ; September 2015",
          },
          siteScanData: null,
          blockaidOverrideState: null,
        },
        error: null,
      },
      fetchData: jest.fn(),
    } as ReturnType<typeof SignTxDataHooks.useGetSignTxData>;
    jest
      .spyOn(SignTxDataHooks, "useGetSignTxData")
      .mockReturnValue(currentSignTxDataMock);
    jest.spyOn(ApiInternal, "loadSettings").mockImplementation(() =>
      Promise.resolve({
        networkDetails: {
          ...defaultSettingsState.networkDetails,
          networkPassphrase: "Test SDF Network ; September 2015",
          networkName: "Test Net",
        },
        networksList: DEFAULT_NETWORKS,
        hiddenAssets: {},
        allowList: {
          "Test Net": {
            [mockAccounts[0].publicKey]: ["laboratory.stellar.org"],
          },
        },
        error: "",
        isDataSharingAllowed: false,
        isMemoValidationEnabled: false,
        isHideDustEnabled: true,
        isOpenSidebarByDefault: false,
        settingsState: SettingsState.SUCCESS,
        isSorobanPublicEnabled: false,
        isRpcHealthy: true,
        userNotification: {
          enabled: false,
          message: "",
        },
        isExperimentalModeEnabled: false,
        isHashSigningEnabled: false,
        isNonSSLEnabled: false,
        experimentalFeaturesState: SettingsState.SUCCESS,
        assetsLists: DEFAULT_ASSETS_LISTS,
        autoLockTimeoutMinutes: DEFAULT_AUTO_LOCK_TIMEOUT_MINUTES,
      }),
    );
    // Two accounts add a trustline to the same asset in one transaction.
    // Only the trustline of the selected account must show.
    const aqua = new Asset("AQUA", Keypair.random().publicKey());
    const otherAccount = Keypair.random().publicKey();
    const innerTx = new TransactionBuilder(new Account(selectedAccount, "1"), {
      fee: "100",
      networkPassphrase: Networks.TESTNET,
    })
      .addOperation(Operation.changeTrust({ asset: aqua }))
      .addOperation(
        Operation.changeTrust({ asset: aqua, source: otherAccount }),
      )
      .setTimeout(0)
      .build();
    // Another account pays the fee. The operations are in the inner tx.
    const trustlineXdr = TransactionBuilder.buildFeeBumpTransaction(
      Keypair.random(),
      "200",
      innerTx,
      Networks.TESTNET,
    ).toXDR();
    jest.spyOn(Stellar, "getTransactionInfo").mockImplementation(() => ({
      ...mockTransactionInfo,
      transactionXdr: trustlineXdr,
      transaction: {
        ...mockTransactionInfo.transaction,
        _networkPassphrase: Networks.TESTNET,
        _operations: [{ type: "changeTrust" }, { type: "changeTrust" }],
      },
      isHttpsDomain: true,
      domain: "laboratory.stellar.org",
      uuid: "123-123-123-123-123",
    }));
    render(
      <Wrapper
        routes={[ROUTES.signTransaction]}
        state={{
          auth: {
            allAccounts: mockAccounts,
            publicKey: mockAccounts[0].publicKey,
          },
          settings: {
            allowList: {
              "Test Net": {
                [mockAccounts[0].publicKey]: ["laboratory.stellar.org"],
              },
            },
            isExperimentalModeEnabled: false,
            networkDetails: {
              ...defaultSettingsState.networkDetails,
              networkPassphrase: "Test SDF Network ; September 2015",
              networkName: "Test Net",
            },
          },
        }}
      >
        <SignTransaction />
      </Wrapper>,
    );
    await waitFor(() => screen.getByTestId("SignTransaction"));
    const trustlineRows = screen.getAllByTestId(
      "SignTransaction__TrustlineRow__Asset",
    );
    expect(trustlineRows).toHaveLength(1);
    expect(trustlineRows[0]).toHaveTextContent("AQUA");
  });
});
