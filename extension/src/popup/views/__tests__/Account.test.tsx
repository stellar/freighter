import React from "react";
import {
  act,
  render,
  waitFor,
  screen,
  fireEvent,
  within,
} from "@testing-library/react";
import BigNumber from "bignumber.js";
import * as ReactRouterDom from "react-router-dom";

import {
  APPLICATION_STATE,
  APPLICATION_STATE as ApplicationState,
} from "@shared/constants/applicationState";
import {
  TESTNET_NETWORK_DETAILS,
  DEFAULT_NETWORKS,
  MAINNET_NETWORK_DETAILS,
  FUTURENET_NETWORK_DETAILS,
  NETWORKS,
} from "@shared/constants/stellar";
import { Balances } from "@shared/api/types/backend-api";
import { BLEND_FIXED_POOL_IDS } from "@shared/constants/blend";
import { emitMetric } from "helpers/metrics";
import { METRIC_NAMES } from "popup/constants/metricsNames";
import * as ApiInternal from "@shared/api/internal";
import * as ExtensionMessaging from "@shared/api/helpers/extensionMessaging";
import { defaultBlockaidScanAssetResult } from "@shared/helpers/stellar";
import * as UseAssetDomain from "popup/helpers/useAssetDomain";
import * as BlendLiquidity from "popup/helpers/blendLiquidity";
import * as ChangeTrustInternalModule from "popup/components/manageAssets/ManageAssetRows/ChangeTrustInternal";
import { INDEXER_URL } from "@shared/constants/mercury";
import { SERVICE_TYPES } from "@shared/constants/services";
import { HorizonOperation, Response, SettingsState } from "@shared/api/types";
import * as TokenListHelpers from "@shared/api/helpers/token-list";
import * as GetIconFromTokenList from "@shared/api/helpers/getIconFromTokenList";
import * as GetIconUrlFromIssuer from "@shared/api/helpers/getIconUrlFromIssuer";
import * as RouteHelpers from "popup/helpers/route";
import { closeWindow, openTab } from "popup/helpers/navigate";
import { newTabHref } from "helpers/urls";
import * as GetLedgerKeyAccounts from "@shared/api/helpers/getLedgerKeyAccounts";
import * as UseGetCollectibles from "helpers/hooks/useGetCollectibles";
import { Toaster } from "popup/basics/shadcn/Toast";

import {
  Wrapper,
  mockBalances,
  mockAccounts,
  mockCollectibles,
  mockTestnetBalances,
  mockPrices,
  TEST_CANONICAL,
  TEST_PUBLIC_KEY,
  TEST_USDC_CANONICAL,
  TEST_REMOTE_CONFIG,
  getTestStore,
} from "../../__testHelpers__";
import { fetchFeatureFlags } from "popup/ducks/remoteConfig";
import { Account } from "../Account";
import { ROUTES } from "popup/constants/routes";
import { DEFAULT_ASSETS_LISTS } from "@shared/constants/soroban/asset-list";
import { DEFAULT_AUTO_LOCK_TIMEOUT_MINUTES } from "@shared/constants/autoLock";
import { AppDataType } from "helpers/hooks/useGetAppData";
import * as AccountDataHooks from "../../views/Account/hooks/useGetAccountData";
import { RequestState } from "helpers/hooks/fetchHookInterface";
import {
  ActiveTabProvider,
  AccountTabsContext,
  TabsList,
} from "../Account/contexts/activeTabContext";
import { onAccountValue } from "helpers/accountFunding";

const mockHistoryOperations = {
  operations: [
    {
      amount: "1",
      type: "payment",
      asset_type: "native",
      asset_issuer: "issuer",
      asset_code: "code",
      from: "G1",
      to: "G2",
      transaction_attr: { operation_count: 1, fee_charged: "" },
    },
    {
      id: "123",
      amount: "100",
      type: "payment",
      asset_type: "credit_alphanum4",
      asset_issuer: "GCK3D3V2XNLLKRFGFFFDEJXA4O2J4X36HET2FE446AV3M4U7DPHO3PEM",
      asset_code: "USDC",
      from: "G1",
      to: "G2",
      transaction_attr: { operation_count: 1, fee_charged: "" },
      created_at: "2025-10-07T12:31:45Z",
    },
  ] as HorizonOperation[],
};

jest
  .spyOn(global, "fetch")
  .mockImplementation(
    (url: string | URL | Request, _init?: RequestInit | undefined) => {
      if (
        url ===
        `${INDEXER_URL}/scan-asset-bulk?asset_ids=USDC-GCK3D3V2XNLLKRFGFFFDEJXA4O2J4X36HET2FE446AV3M4U7DPHO3PEM`
      ) {
        return Promise.resolve({
          json: async () => {
            return {
              data: {
                results: {
                  "USDC-GCK3D3V2XNLLKRFGFFFDEJXA4O2J4X36HET2FE446AV3M4U7DPHO3PEM":
                    {
                      address: "",
                      chain: "stellar",
                      attack_types: {},
                      fees: {},
                      malicious_score: "1.0",
                      metadata: {},
                      financial_stats: {},
                      trading_limits: {},
                      result_type: "Malicious",
                      features: [
                        {
                          description: "",
                          feature_id: "METADATA",
                          type: "Benign",
                        },
                      ],
                    },
                },
              },
            };
          },
        } as any);
      }

      return Promise.resolve({
        json: async () => {
          return [];
        },
      } as any);
    },
  );

jest
  .spyOn(ApiInternal, "getHiddenAssets")
  .mockImplementation(() => Promise.resolve({ hiddenAssets: {}, error: "" }));

jest
  .spyOn(ApiInternal, "getTokenPrices")
  .mockImplementation(() => Promise.resolve(mockPrices));

jest.spyOn(UseGetCollectibles, "useGetCollectibles").mockImplementation(
  () =>
    ({
      state: { collections: [] },
      fetchData: () => Promise.resolve({ collections: [] }),
    }) as any,
);

jest
  .spyOn(ExtensionMessaging, "sendMessageToBackground")
  .mockImplementation((msg) => {
    if (msg.type === SERVICE_TYPES.GET_TOKEN_IDS) {
      return Promise.resolve({ tokenIdList: [] as string[] } as Response);
    }

    return Promise.resolve({} as Response);
  });

jest.mock("stellar-sdk", () => {
  const original = jest.requireActual("stellar-sdk");
  return {
    Asset: original.Asset,
    StrKey: original.StrKey,
    Networks: original.Networks,
    Operation: original.Operation,
    Horizon: {
      Server: class {
        accounts() {
          return {
            accountId: () => ({
              call: () =>
                Promise.resolve({
                  balances: [
                    {
                      asset_code: "USDC",
                      asset_issuer:
                        "GCK3D3V2XNLLKRFGFFFDEJXA4O2J4X36HET2FE446AV3M4U7DPHO3PEM",
                      asset_type: "credit_alphanum4",
                      balance: "100.0000000",
                      buying_liabilities: "0.0000000",
                      selling_liabilities: "0.0000000",
                      limit: "1000.0000000",
                    },
                    {
                      asset_type: "native",
                      balance: "50.0000000",
                      buying_liabilities: "0.0000000",
                      selling_liabilities: "0.0000000",
                    },
                  ],
                }),
            }),
          };
        }
      },
      HorizonApi: original.Horizon.HorizonApi,
    },
    rpc: original.rpc,
    TransactionBuilder: original.TransactionBuilder,
  };
});

jest
  .spyOn(ApiInternal, "getTokenIds")
  .mockImplementation(() => Promise.resolve(["C1"]));

const resolveDefaultAccountHistory = () =>
  Promise.resolve(mockHistoryOperations.operations);
const getAccountHistorySpy = jest
  .spyOn(ApiInternal, "getAccountHistory")
  .mockImplementation(resolveDefaultAccountHistory);

jest.spyOn(UseAssetDomain, "useAssetDomain").mockImplementation(() => {
  return { assetDomain: "centre.io", error: "" };
});

jest.spyOn(ApiInternal, "getAssetIcons").mockImplementation(() =>
  Promise.resolve({
    "USDC:GCK3D3V2XNLLKRFGFFFDEJXA4O2J4X36HET2FE446AV3M4U7DPHO3PEM":
      "http://domain.com/icon.png",
  }),
);

jest.spyOn(ApiInternal, "loadAccount").mockImplementation(() =>
  Promise.resolve({
    hasPrivateKey: true,
    publicKey: TEST_PUBLIC_KEY,
    applicationState: APPLICATION_STATE.MNEMONIC_PHRASE_CONFIRMED,
    allAccounts: mockAccounts,
    bipPath: "bip-path",
    tokenIdList: [],
  }),
);

jest.spyOn(ApiInternal, "loadSettings").mockImplementation(() =>
  Promise.resolve({
    networkDetails: TESTNET_NETWORK_DETAILS,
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
  .spyOn(TokenListHelpers, "getCombinedAssetListData")
  .mockImplementation(() => Promise.resolve([]));

jest.spyOn(ApiInternal, "loadBackendSettings").mockImplementation(() =>
  Promise.resolve({
    isSorobanPublicEnabled: true,
    isRpcHealthy: true,
    userNotification: {
      enabled: false,
      message: "",
    },
  }),
);

jest.mock("helpers/accountFunding", () => ({
  onAccountValue: jest.fn(),
}));

jest.mock("helpers/metrics", () => ({
  storeAccountMetricsData: jest.fn(),
  registerHandler: jest.fn(),
  emitMetric: jest.fn(),
  initAmplitude: jest.fn(),
  metricsMiddleware: jest.fn(),
  reconcileAnalyticsUserId: jest.fn().mockResolvedValue(undefined),
}));

jest.mock("popup/ducks/accountServices", () => {
  const actual = jest.requireActual("popup/ducks/accountServices");
  return {
    ...actual,
    accountNameSelector: jest.fn(),
    allAccountsSelector: actual.allAccountsSelector,
  };
});

// A test must not open a real tab or close the jsdom window.
jest.mock("popup/helpers/navigate", () => ({
  ...jest.requireActual("popup/helpers/navigate"),
  openTab: jest.fn(),
  closeWindow: jest.fn(),
}));

describe("Account view", () => {
  afterAll(() => {
    jest.clearAllMocks();
  });
  afterEach(() => {
    jest.useRealTimers();
    jest.clearAllMocks();
    // clearAllMocks keeps implementations; a test that overrides history
    // must not hand its rejection or delay to the tests after it.
    getAccountHistorySpy.mockImplementation(resolveDefaultAccountHistory);
    // `clearAllMocks` drops recorded calls but keeps implementations, so a test
    // that hides an asset would otherwise hide it for every test after it. The
    // module-level default is "nothing hidden"; put it back.
    jest
      .spyOn(ApiInternal, "getHiddenAssets")
      .mockImplementation(() =>
        Promise.resolve({ hiddenAssets: {}, error: "" }),
      );
  });

  jest
    .spyOn(ApiInternal, "getAccountBalances")
    .mockImplementation(({ isScanSkipped }: any) => {
      if (isScanSkipped) {
        return Promise.resolve(mockTestnetBalances);
      }
      return Promise.resolve(mockBalances);
    });

  it("renders", async () => {
    render(
      <Wrapper
        routes={[ROUTES.welcome]}
        state={{
          auth: {
            error: null,
            applicationState: ApplicationState.MNEMONIC_PHRASE_CONFIRMED,
            publicKey:
              "GBTYAFHGNZSTE4VBWZYAGB3SRGJEPTI5I4Y22KZ4JTVAN56LESB6JZOF",
            allAccounts: mockAccounts,
          },
          settings: {
            networkDetails: TESTNET_NETWORK_DETAILS,
            networksList: DEFAULT_NETWORKS,
            hiddenAssets: {},
          },
        }}
      >
        <Account />
      </Wrapper>,
    );

    await waitFor(() => screen.getByTestId("account-view"));
    expect(screen.getByTestId("account-view")).toBeDefined();
  });

  it("loads accounts", async () => {
    render(
      <Wrapper
        routes={[ROUTES.account]}
        state={{
          auth: {
            error: null,
            applicationState: ApplicationState.MNEMONIC_PHRASE_CONFIRMED,
            publicKey: "G1",
            allAccounts: mockAccounts,
          },
          settings: {
            networkDetails: TESTNET_NETWORK_DETAILS,
            networksList: DEFAULT_NETWORKS,
            isSorobanPublicEnabled: true,
            isRpcHealthy: true,
            userNotification: {
              enabled: false,
              message: "",
            },
          },
        }}
      >
        <Account />
      </Wrapper>,
    );

    await waitFor(() => screen.getByTestId("account-header"));
    expect(screen.getByTestId("account-header")).toBeDefined();
    expect(
      screen.queryAllByTestId("account-view-user-notification"),
    ).toHaveLength(0);
  });

  it("pins only the top row, so the balance and tabs scroll under its fade", async () => {
    render(
      <Wrapper
        routes={[ROUTES.account]}
        state={{
          auth: {
            error: null,
            applicationState: ApplicationState.MNEMONIC_PHRASE_CONFIRMED,
            publicKey: "G1",
            allAccounts: mockAccounts,
          },
          settings: {
            networkDetails: TESTNET_NETWORK_DETAILS,
            networksList: DEFAULT_NETWORKS,
          },
        }}
      >
        <Account />
      </Wrapper>,
    );

    await waitFor(() => screen.getByTestId("account-header"));
    const pinned = screen
      .getByTestId("account-chip")
      .closest(".View__header--account");

    expect(pinned).not.toBeNull();
    expect(pinned).toContainElement(
      screen.getByTestId("account-header-qr-button"),
    );
    expect(pinned).not.toContainElement(screen.getByTestId("account-header"));
    expect(pinned).not.toContainElement(
      screen.getByTestId("account-tab-tokens"),
    );
  });
  it("keeps the pinned header solid only while a maintenance banner shows", async () => {
    const renderHome = (isBannerOn: boolean) =>
      render(
        <Wrapper
          routes={[ROUTES.account]}
          state={{
            auth: {
              error: null,
              applicationState: ApplicationState.MNEMONIC_PHRASE_CONFIRMED,
              publicKey: "G1",
              allAccounts: mockAccounts,
            },
            settings: {
              networkDetails: TESTNET_NETWORK_DETAILS,
              networksList: DEFAULT_NETWORKS,
            },
            remoteConfig: {
              isInitialized: true,
              use_balances_v2: true,
              use_token_price_history: true,
              maintenance_screen: { enabled: false, payload: undefined },
              maintenance_banner: {
                enabled: isBannerOn,
                payload: {
                  theme: "warning",
                  banner: { title: { en: "Services degraded" } },
                },
              },
            },
          }}
        >
          <Account />
        </Wrapper>,
      );
    const pinnedHeader = () =>
      screen.getByTestId("account-chip").closest(".View__header--account");

    const { unmount } = renderHome(true);
    await waitFor(() => screen.getByTestId("maintenance-banner"));
    // A class, not `:has()`: Firefox before 121 drops `:has()` rules.
    expect(pinnedHeader()).toHaveClass("View__header--solid");
    unmount();

    renderHome(false);
    await waitFor(() => screen.getByTestId("account-header"));
    expect(pinnedHeader()).not.toHaveClass("View__header--solid");
  });

  it("should show user notification if user notification is enabled", async () => {
    jest.spyOn(ApiInternal, "loadBackendSettings").mockImplementationOnce(() =>
      Promise.resolve({
        isSorobanPublicEnabled: true,
        isRpcHealthy: true,
        userNotification: {
          enabled: true,
          message: "Test notification",
        },
      }),
    );
    render(
      <Wrapper
        routes={[ROUTES.account]}
        state={{
          auth: {
            error: null,
            applicationState: ApplicationState.MNEMONIC_PHRASE_CONFIRMED,
            publicKey: "G1",
            allAccounts: mockAccounts,
          },
          settings: {
            networkDetails: TESTNET_NETWORK_DETAILS,
            networksList: DEFAULT_NETWORKS,
            isSorobanPublicEnabled: true,
            isRpcHealthy: true,
            userNotification: {
              enabled: false,
              message: "",
            },
          },
        }}
      >
        <Account />
      </Wrapper>,
    );

    await waitFor(() => {
      expect(
        screen.getByTestId("account-view-user-notification"),
      ).toBeInTheDocument();
    });
  });

  it("should show soroban rpc issue notification if soroban rpc is not supported", async () => {
    jest.spyOn(ApiInternal, "loadBackendSettings").mockImplementationOnce(() =>
      Promise.resolve({
        isSorobanPublicEnabled: false,
        isRpcHealthy: false,
        userNotification: {
          enabled: false,
          message: "",
        },
      }),
    );
    render(
      <Wrapper
        routes={[ROUTES.account]}
        state={{
          auth: {
            error: null,
            applicationState: ApplicationState.MNEMONIC_PHRASE_CONFIRMED,
            publicKey: "G1",
            allAccounts: mockAccounts,
          },
          settings: {
            networkDetails: TESTNET_NETWORK_DETAILS,
            networksList: DEFAULT_NETWORKS,
            isSorobanPublicEnabled: true,
            isRpcHealthy: true,
            userNotification: {
              enabled: false,
              message: "",
            },
          },
        }}
      >
        <Toaster />
        <Account />
      </Wrapper>,
    );

    await waitFor(() => {
      expect(
        screen.getByText("Soroban is temporarily experiencing issues"),
      ).toBeInTheDocument();
    });
  });

  it("displays balances with icons", async () => {
    const iconBalances = {
      balances: {
        ["USDC:GCK3D3V2XNLLKRFGFFFDEJXA4O2J4X36HET2FE446AV3M4U7DPHO3PEM"]: {
          token: {
            code: "USDC",
            issuer: {
              key: "GCK3D3V2XNLLKRFGFFFDEJXA4O2J4X36HET2FE446AV3M4U7DPHO3PEM",
            },
          },
          total: new BigNumber("100"),
          available: new BigNumber("100"),
          blockaidData: {},
        },
        ["FOO:GCK3D3V2XNLLKRFGFFFDEJXA4O2J4X36HET2FE446AV3M4U7DPHO3PEM"]: {
          token: {
            code: "FOO",
            issuer: {
              key: "GCK3D3V2XNLLKRFGFFFDEJXA4O2J4X36HET2FE446AV3M4U7DPHO3PEM",
            },
          },
          total: new BigNumber("100"),
          available: new BigNumber("100"),
          blockaidData: {},
        },
        ["BAZ:GCK3D3V2XNLLKRFGFFFDEJXA4O2J4X36HET2FE446AV3M4U7DPHO3PEM"]: {
          token: {
            code: "BAZ",
            issuer: {
              key: "GCK3D3V2XNLLKRFGFFFDEJXA4O2J4X36HET2FE446AV3M4U7DPHO3PEM",
            },
          },
          total: new BigNumber("100"),
          available: new BigNumber("100"),
          blockaidData: {},
        },
        native: {
          token: { type: "native", code: "XLM" },
          total: new BigNumber("50"),
          available: new BigNumber("50"),
          blockaidData: defaultBlockaidScanAssetResult,
        },
      } as any as Balances,
      isFunded: true,
      subentryCount: 1,
    };
    const getIconFromTokenListSpy = jest.spyOn(
      GetIconFromTokenList,
      "findTokenListIcon",
    );
    const getIconUrlFromIssuerSpy = jest
      .spyOn(GetIconUrlFromIssuer, "getIconUrlFromIssuer")
      .mockImplementationOnce(() =>
        Promise.resolve("http://bazdomain.com/baz.png"),
      );
    jest
      .spyOn(GetLedgerKeyAccounts, "getLedgerKeyAccounts")
      .mockImplementationOnce(() =>
        Promise.resolve({
          GCK3D3V2XNLLKRFGFFFDEJXA4O2J4X36HET2FE446AV3M4U7DPHO3PEM: {
            home_domain: "bazdomain.com",
          },
        } as any),
      );
    jest
      .spyOn(ApiInternal, "getAccountHistory")
      .mockImplementationOnce(() => Promise.resolve({ operations: [] } as any));
    jest
      .spyOn(ApiInternal, "getAccountBalances")
      .mockImplementationOnce(() => Promise.resolve(iconBalances));

    jest.spyOn(ApiInternal, "getAssetIconCache").mockImplementation(() =>
      Promise.resolve({
        icons: {
          "USDC:GCK3D3V2XNLLKRFGFFFDEJXA4O2J4X36HET2FE446AV3M4U7DPHO3PEM":
            "http://domain.com/icon.png",
        },
      }),
    );

    jest.spyOn(ApiInternal, "getAssetIcons").mockRestore();

    const assetsListsData = [
      {
        assets: [
          {
            code: "FOO",
            issuer: "GCK3D3V2XNLLKRFGFFFDEJXA4O2J4X36HET2FE446AV3M4U7DPHO3PEM",
            name: "FOO",
            icon: "http://domain.com/foo.png",
          },
        ],
      },
    ] as any;
    jest
      .spyOn(TokenListHelpers, "getCombinedAssetListData")
      .mockImplementation(() => Promise.resolve(assetsListsData));

    render(
      <Wrapper
        routes={[ROUTES.account]}
        state={{
          auth: {
            error: null,
            applicationState: ApplicationState.MNEMONIC_PHRASE_CONFIRMED,
            publicKey: "G1",
            allAccounts: mockAccounts,
          },
          settings: {
            networkDetails: TESTNET_NETWORK_DETAILS,
            networksList: DEFAULT_NETWORKS,
          },
        }}
      >
        <Account />
      </Wrapper>,
    );
    await waitFor(() => screen.getByTestId("account-header"));
    expect(screen.getByTestId("account-header")).toBeDefined();

    await waitFor(() => {
      const assetNodes = screen.getAllByTestId("account-assets-item");
      expect(assetNodes.length).toEqual(4);

      expect(screen.getByTestId("account-tab-tokens")).toBeInTheDocument();
      expect(
        screen.getByTestId("account-tab-collectibles"),
      ).toBeInTheDocument();

      // fetches and displays icon from background cache
      expect(
        screen.getByTestId("AccountAssets__asset--loading-USDC"),
      ).toContainHTML(
        "<img alt='USDC logo' src='http://domain.com/icon.png' />",
      );

      // fetches and displays icon from token list
      expect(
        screen.getByTestId("AccountAssets__asset--loading-FOO"),
      ).toContainHTML("<img alt='FOO logo' src='http://domain.com/foo.png' />");
      expect(getIconFromTokenListSpy).toHaveBeenCalledWith({
        issuerId: "GCK3D3V2XNLLKRFGFFFDEJXA4O2J4X36HET2FE446AV3M4U7DPHO3PEM",
        contractId: undefined,
        code: "FOO",
        assetsListsData: assetsListsData,
      });
      expect(getIconFromTokenListSpy).toHaveBeenCalledTimes(2);

      expect(getIconUrlFromIssuerSpy).toHaveBeenCalledTimes(1);

      // fetches and displays icon from home domain
      expect(
        screen.getByTestId("AccountAssets__asset--loading-BAZ"),
      ).toContainHTML(
        "<img alt='BAZ logo' src='http://bazdomain.com/baz.png' />",
      );
    });
  });

  it("displays balances and scam notifications on Mainnet", async () => {
    render(
      <Wrapper
        routes={[ROUTES.welcome]}
        state={{
          auth: {
            error: null,
            applicationState: ApplicationState.MNEMONIC_PHRASE_CONFIRMED,
            publicKey: "G1",
            allAccounts: mockAccounts,
          },
          settings: {
            networkDetails: MAINNET_NETWORK_DETAILS,
            networksList: DEFAULT_NETWORKS,
          },
        }}
      >
        <Account />
      </Wrapper>,
    );

    await waitFor(() => {
      const assetNodes = screen.getAllByTestId("account-assets-item");
      expect(assetNodes.length).toEqual(3);
      expect(
        screen.getByTestId("AccountAssets__asset--loading-XLM"),
      ).not.toContainElement(screen.getByTestId("ScamAssetIcon"));

      expect(
        screen.getByTestId("AccountAssets__asset--loading-USDC"),
      ).toContainElement(screen.getByTestId("ScamAssetIcon"));
      expect(screen.getAllByText("USDC")).toBeDefined();
    });
  });

  it("displays balances and scam notifications on custom Mainnet network", async () => {
    const customMainnet = {
      network: "STANDALONE",
      networkName: "Custom Network",
      networkPassphrase: MAINNET_NETWORK_DETAILS.networkPassphrase,
      networkUrl: MAINNET_NETWORK_DETAILS.networkUrl,
    };

    render(
      <Wrapper
        routes={[ROUTES.welcome]}
        state={{
          auth: {
            error: null,
            applicationState: ApplicationState.MNEMONIC_PHRASE_CONFIRMED,
            publicKey: "G1",
            allAccounts: mockAccounts,
          },
          settings: {
            networkDetails: customMainnet,
            networksList: [...DEFAULT_NETWORKS, customMainnet],
          },
        }}
      >
        <Account />
      </Wrapper>,
    );

    await waitFor(() => {
      const assetNodes = screen.getAllByTestId("account-assets-item");
      expect(assetNodes.length).toEqual(3);
      expect(
        screen.getByTestId("AccountAssets__asset--loading-XLM"),
      ).not.toContainElement(screen.getByTestId("ScamAssetIcon"));
      expect(
        screen.getByTestId("AccountAssets__asset--loading-USDC"),
      ).toContainElement(screen.getByTestId("ScamAssetIcon"));
      expect(screen.getAllByText("USDC")).toBeDefined();
    });
  });

  it("displays balances on custom TESTNET network without scam icons", async () => {
    jest
      .spyOn(ApiInternal, "getAccountBalances")
      .mockImplementation(() => Promise.resolve(mockTestnetBalances));

    const customMainnet = {
      network: "STANDALONE",
      networkName: "Custom Network",
      networkPassphrase: TESTNET_NETWORK_DETAILS.networkPassphrase,
      networkUrl: TESTNET_NETWORK_DETAILS.networkUrl,
    };

    render(
      <Wrapper
        routes={[ROUTES.welcome]}
        state={{
          auth: {
            error: null,
            applicationState: ApplicationState.MNEMONIC_PHRASE_CONFIRMED,
            publicKey: "G1",
            allAccounts: mockAccounts,
          },
          settings: {
            networkDetails: customMainnet,
            networksList: [...DEFAULT_NETWORKS, customMainnet],
          },
        }}
      >
        <Account />
      </Wrapper>,
    );

    await waitFor(() => {
      const assetNodes = screen.getAllByTestId("account-assets-item");
      expect(assetNodes.length).toEqual(3);
      expect(
        screen.getByTestId("AccountAssets__asset--loading-XLM"),
      ).toBeDefined();
      expect(
        screen.getByTestId("AccountAssets__asset--loading-USDC"),
      ).toBeDefined();
      expect(screen.getAllByText("USDC")).toBeDefined();
      expect(screen.queryByTestId("ScamAssetIcon")).toBeNull();
    });
  });

  it("does not fetch balances until the remote config flags have settled", async () => {
    const balancesSpy = jest
      .spyOn(ApiInternal, "getAccountBalances")
      .mockImplementation(() => Promise.resolve(mockBalances));

    render(
      <Wrapper
        routes={[ROUTES.account]}
        state={{
          auth: {
            error: null,
            applicationState: ApplicationState.MNEMONIC_PHRASE_CONFIRMED,
            publicKey: "G1",
            allAccounts: mockAccounts,
          },
          settings: {
            networkDetails: TESTNET_NETWORK_DETAILS,
            networksList: DEFAULT_NETWORKS,
          },
          remoteConfig: {
            isInitialized: false,
            use_balances_v2: false,
            use_token_price_history: true,
            maintenance_banner: { enabled: false, payload: undefined },
            maintenance_screen: { enabled: false, payload: undefined },
          },
        }}
      >
        <Account />
      </Wrapper>,
    );

    await act(async () => {
      await Promise.resolve();
    });
    expect(balancesSpy).not.toHaveBeenCalled();

    await act(async () => {
      getTestStore()?.dispatch({
        type: fetchFeatureFlags.fulfilled.type,
        payload: {
          isInitialized: true,
          use_balances_v2: true,
          use_token_price_history: true,
          maintenance_banner: { enabled: false, payload: undefined },
          maintenance_screen: { enabled: false, payload: undefined },
        },
      });
    });

    await waitFor(() => {
      expect(balancesSpy).toHaveBeenCalled();
    });
  });

  it("goes to account details", async () => {
    render(
      <Wrapper
        routes={[ROUTES.welcome]}
        state={{
          auth: {
            error: null,
            applicationState: ApplicationState.MNEMONIC_PHRASE_CONFIRMED,
            publicKey: "G1",
            allAccounts: mockAccounts,
          },
          settings: {
            networkDetails: TESTNET_NETWORK_DETAILS,
            networksList: DEFAULT_NETWORKS,
          },
        }}
      >
        <Account />
      </Wrapper>,
    );

    await waitFor(async () => {
      await fireEvent.click(
        screen.getByTestId("AccountAssets__asset--loading-USDC"),
      );
    });
    await waitFor(() => {
      expect(
        screen.getByTestId("asset-detail-available-copy"),
      ).toHaveTextContent("100 USDC");
    });
    fireEvent.click(screen.getByTestId("history-item"));

    await waitFor(() => {
      expect(screen.getByTestId("TransactionDetailModal")).toBeDefined();
      expect(
        screen.getByTestId("TransactionDetailModal__subtitle-date"),
      ).toHaveTextContent("Oct 07 2025");
      expect(screen.getByTestId("AssetDiff__amount-0")).toHaveTextContent(
        "100 USDC",
      );
      expect(screen.getByTestId("AssetDiff__to-from-address")).toBeDefined();
      expect(
        screen.getByTestId("TransactionDetailModal__status"),
      ).toHaveTextContent("Success");
    });
  });

  it("does not blank Home when Asset Details is closed with the X", async () => {
    // Closing through AssetDetail's own handler used to call the full
    // `fetchData`, which resets the request to LOADING with `data: null` and
    // makes Account early-return a full-screen <Loading />. Dismissing a token
    // sheet with no change must not take Home off screen.
    render(
      <Wrapper
        routes={[ROUTES.welcome]}
        state={{
          auth: {
            error: null,
            applicationState: ApplicationState.MNEMONIC_PHRASE_CONFIRMED,
            publicKey: "G1",
            allAccounts: mockAccounts,
          },
          settings: {
            networkDetails: TESTNET_NETWORK_DETAILS,
            networksList: DEFAULT_NETWORKS,
          },
        }}
      >
        <Account />
      </Wrapper>,
    );

    await waitFor(async () => {
      await fireEvent.click(
        screen.getByTestId("AccountAssets__asset--loading-USDC"),
      );
    });
    await waitFor(() => {
      expect(
        screen.getByTestId("asset-detail-available-copy"),
      ).toHaveTextContent("100 USDC");
    });

    fireEvent.click(screen.getByTestId("BackButton"));

    // Asserted in the same tick as the click, with no `waitFor` in between:
    // `fetchData` dispatches FETCH_DATA_START synchronously, so the blank
    // frame lands here and is gone again by the time a refetch settles.
    expect(screen.queryByTestId("Loading")).not.toBeInTheDocument();
    expect(screen.getAllByTestId("account-assets-item").length).toBeGreaterThan(
      0,
    );

    await waitFor(() => {
      expect(
        screen.queryByTestId("asset-detail-available-copy"),
      ).not.toBeInTheDocument();
    });
    expect(screen.queryByTestId("Loading")).not.toBeInTheDocument();
  });

  it("goes to account details and shows loading until history data is fetched", async () => {
    jest.useFakeTimers();
    jest
      .spyOn(ApiInternal, "getAccountHistory")
      .mockImplementation(
        () =>
          new Promise((resolve) =>
            setTimeout(() => resolve(mockHistoryOperations.operations), 5000),
          ),
      );

    render(
      <Wrapper
        routes={[ROUTES.welcome]}
        state={{
          auth: {
            error: null,
            applicationState: ApplicationState.MNEMONIC_PHRASE_CONFIRMED,
            publicKey: "G1",
            allAccounts: mockAccounts,
          },
          settings: {
            networkDetails: TESTNET_NETWORK_DETAILS,
            networksList: DEFAULT_NETWORKS,
          },
        }}
      >
        <Account />
      </Wrapper>,
    );

    await waitFor(async () => {
      await fireEvent.click(
        screen.getByTestId("AccountAssets__asset--loading-USDC"),
      );
    });
    await waitFor(() => {
      expect(
        screen.getByTestId("asset-detail-available-copy"),
      ).toHaveTextContent("100 USDC");
    });
    await waitFor(() => {
      expect(screen.getByTestId("AssetDetail__list__loader")).toBeDefined();
    });
    jest.advanceTimersByTime(5000);
    await waitFor(() => {
      expect(screen.getByTestId("history-item")).toHaveTextContent("100 USDC");
    });
  });

  it("shows the history error, not an endless skeleton, when the history fetch fails", async () => {
    jest
      .spyOn(ApiInternal, "getAccountHistory")
      .mockImplementation(() => Promise.reject(new Error("history down")));

    render(
      <Wrapper
        routes={[ROUTES.welcome]}
        state={{
          auth: {
            error: null,
            applicationState: ApplicationState.MNEMONIC_PHRASE_CONFIRMED,
            publicKey: "G1",
            allAccounts: mockAccounts,
          },
          settings: {
            networkDetails: TESTNET_NETWORK_DETAILS,
            networksList: DEFAULT_NETWORKS,
          },
        }}
      >
        <Account />
      </Wrapper>,
    );

    await waitFor(async () => {
      await fireEvent.click(
        screen.getByTestId("AccountAssets__asset--loading-USDC"),
      );
    });
    await waitFor(() => {
      expect(
        screen.getByTestId("asset-detail-available-copy"),
      ).toHaveTextContent("100 USDC");
    });
    await waitFor(() => {
      expect(screen.getByTestId("AssetDetail__list__error")).toHaveTextContent(
        "Unable to load history",
      );
    });
    expect(screen.queryByTestId("AssetDetail__list__loader")).toBeNull();
  });

  it("loads LP shares", async () => {
    const mockLpBalance = {
      balances: {
        ["2f0d463c05c1f99676a90f78f32f4bf6ddf7f5227dce805711c65e257434f9dd:lp"]:
          {
            total: new BigNumber("1000000000"),
            limit: new BigNumber("1000000000"),
            liquidityPoolId:
              "2f0d463c05c1f99676a90f78f32f4bf6ddf7f5227dce805711c65e257434f9dd",
            available: new BigNumber("1000000000"),
            reserves: [
              { asset: "A:foo", amount: "0.000" },
              { asset: "B:bar", amount: "0.000" },
            ],
            blockaidData: defaultBlockaidScanAssetResult,
          },
        native: {
          token: { type: "native", code: "XLM" },
          total: new BigNumber("50"),
          available: new BigNumber("50"),
          blockaidData: defaultBlockaidScanAssetResult,
        },
      } as any as Balances,
      isFunded: true,
      subentryCount: 1,
    };
    jest
      .spyOn(ApiInternal, "getAccountBalances")
      .mockImplementation(() => Promise.resolve(mockLpBalance));

    jest.spyOn(ApiInternal, "loadAccount").mockImplementation(() =>
      Promise.resolve({
        hasPrivateKey: true,
        publicKey: TEST_PUBLIC_KEY,
        applicationState: APPLICATION_STATE.MNEMONIC_PHRASE_CONFIRMED,
        allAccounts: mockAccounts,
        bipPath: "bip-path",
        tokenIdList: [],
      }),
    );

    jest.spyOn(ApiInternal, "loadSettings").mockImplementation(() =>
      Promise.resolve({
        networkDetails: TESTNET_NETWORK_DETAILS,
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

    render(
      <Wrapper
        routes={[ROUTES.welcome]}
        state={{
          auth: {
            error: null,
            applicationState: ApplicationState.MNEMONIC_PHRASE_CONFIRMED,
            publicKey: "G1",
            allAccounts: mockAccounts,
          },
          settings: {
            networkDetails: TESTNET_NETWORK_DETAILS,
            networksList: DEFAULT_NETWORKS,
          },
        }}
      >
        <Account />
      </Wrapper>,
    );
    await waitFor(() => {
      const assetNodes = screen.getAllByTestId("account-assets-item");
      expect(assetNodes.length).toEqual(2);
      expect(assetNodes[1]).toHaveTextContent("LP");
      expect(assetNodes[1]).toHaveTextContent("0");
    });
  });

  it("passes the home-total balances and prices to the funding detection", async () => {
    jest.spyOn(ApiInternal, "loadSettings").mockImplementation(() =>
      Promise.resolve({
        networkDetails: MAINNET_NETWORK_DETAILS,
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
      .spyOn(ApiInternal, "getAccountBalances")
      .mockImplementation(() => Promise.resolve(mockBalances));
    jest
      .spyOn(ApiInternal, "getTokenPrices")
      .mockImplementation(() => Promise.resolve(mockPrices));
    (onAccountValue as jest.Mock).mockClear();

    render(
      <Wrapper
        routes={[ROUTES.account]}
        state={{
          auth: {
            error: null,
            applicationState: ApplicationState.MNEMONIC_PHRASE_CONFIRMED,
            publicKey: "G1",
            allAccounts: mockAccounts,
          },
          settings: {
            networkDetails: MAINNET_NETWORK_DETAILS,
            networksList: DEFAULT_NETWORKS,
          },
        }}
      >
        <Account />
      </Wrapper>,
    );

    await waitFor(() => {
      expect(onAccountValue).toHaveBeenCalledWith(
        expect.objectContaining({
          publicKey: expect.any(String),
          networkDetails: MAINNET_NETWORK_DETAILS,
          input: expect.objectContaining({
            isFunded: true,
            tokenPrices: mockPrices,
            hasBalanceError: false,
            balances: expect.any(Array),
          }),
        }),
      );
    });
  });

  it("shows prices and deltas", async () => {
    jest.spyOn(ApiInternal, "loadSettings").mockImplementation(() =>
      Promise.resolve({
        networkDetails: MAINNET_NETWORK_DETAILS,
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
      .spyOn(ApiInternal, "getAccountBalances")
      .mockImplementation(() => Promise.resolve(mockBalances));

    jest
      .spyOn(ApiInternal, "getTokenPrices")
      .mockImplementation(() => Promise.resolve(mockPrices));

    render(
      <Wrapper
        routes={[ROUTES.account]}
        state={{
          auth: {
            error: null,
            applicationState: ApplicationState.MNEMONIC_PHRASE_CONFIRMED,
            publicKey: "G1",
            allAccounts: mockAccounts,
          },
          settings: {
            networkDetails: MAINNET_NETWORK_DETAILS,
            networksList: DEFAULT_NETWORKS,
          },
        }}
      >
        <Account />
      </Wrapper>,
    );

    await waitFor(async () => {
      const assetNodes = screen.getAllByTestId("account-assets-item");
      expect(assetNodes.length).toEqual(3);
      // Classic G-issuer asset (USDC) carries the priced-row assertion;
      // production `getTokenPrices` only returns prices for these.
      expect(
        screen.getByTestId(`asset-amount-${TEST_USDC_CANONICAL}`),
      ).toHaveTextContent("$100.00");
      expect(
        screen.getByTestId(`asset-price-delta-${TEST_USDC_CANONICAL}`),
      ).toHaveTextContent("0.50%");
      expect(screen.getByTestId(`asset-amount-native`)).toHaveTextContent(
        "$13.82",
      );
      expect(screen.getByTestId(`asset-price-delta-native`)).toHaveTextContent(
        "1.10%",
      );
      // Contract-ID issuers are filtered out by production `getTokenPrices`
      // (`@shared/api/internal.ts` → `isContractId`), so DT can never carry
      // an indexer price. The row still renders, but with no USD amount
      // node and a "--" delta.
      expect(
        screen.queryByTestId(`asset-amount-${TEST_CANONICAL}`),
      ).not.toBeInTheDocument();
      expect(
        screen.getByTestId(`asset-price-delta-${TEST_CANONICAL}`),
      ).toHaveTextContent("--");
    });
  });

  it("values a priced SEP-41 balance in whole units", async () => {
    jest.spyOn(ApiInternal, "loadSettings").mockImplementation(() =>
      Promise.resolve({
        networkDetails: MAINNET_NETWORK_DETAILS,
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
    jest.spyOn(ApiInternal, "getAccountBalances").mockImplementation(() =>
      Promise.resolve({
        ...mockBalances,
        balances: {
          ...mockBalances.balances,
          [TEST_CANONICAL]: {
            ...(mockBalances.balances as any)[TEST_CANONICAL],
            contractId:
              "CCXVDIGMR6WTXZQX2OEVD6YM6AYCYPXPQ7YYH6OZMRS7U6VD3AVHNGBJ",
          },
        },
      } as any),
    );

    jest.spyOn(ApiInternal, "getTokenPrices").mockImplementation(() =>
      Promise.resolve({
        ...mockPrices,
        // DT holds raw 1000000000 at 7 decimals = 100 DT.
        [TEST_CANONICAL]: { currentPrice: "2", percentagePriceChange24h: "0" },
      }),
    );

    render(
      <Wrapper
        routes={[ROUTES.account]}
        state={{
          auth: {
            error: null,
            applicationState: ApplicationState.MNEMONIC_PHRASE_CONFIRMED,
            publicKey: "G1",
            allAccounts: mockAccounts,
          },
          settings: {
            networkDetails: MAINNET_NETWORK_DETAILS,
            networksList: DEFAULT_NETWORKS,
          },
        }}
      >
        <Account />
      </Wrapper>,
    );

    await waitFor(() => {
      expect(
        screen.getByTestId(`asset-amount-${TEST_CANONICAL}`),
      ).toHaveTextContent(/^\$200\.00$/);
    });
    // 100 USDC + 100 DT × $2 + 50 XLM × $0.2763…
    expect(screen.getByTestId("account-view-total-balance")).toHaveTextContent(
      "$313.82",
    );
  });

  // A hidden asset must still be priced. The price map is cached per account
  // and network with no record of which assets it covers, so one built from
  // the visibility-filtered list is served as complete -- and unhiding, which
  // only writes the visibility mirror, brings the row back with no price.
  it("hides prices and deltas on token price failure", async () => {
    jest.spyOn(ApiInternal, "loadSettings").mockImplementation(() =>
      Promise.resolve({
        networkDetails: MAINNET_NETWORK_DETAILS,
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
      .spyOn(ApiInternal, "getAccountBalances")
      .mockImplementation(() => Promise.resolve(mockBalances));

    jest
      .spyOn(ApiInternal, "getTokenPrices")
      .mockRejectedValueOnce(new Error("Failed to fetch prices"));

    render(
      <Wrapper
        routes={[ROUTES.account]}
        state={{
          auth: {
            error: null,
            applicationState: ApplicationState.MNEMONIC_PHRASE_CONFIRMED,
            publicKey: "G1",
            allAccounts: mockAccounts,
          },
          settings: {
            networkDetails: MAINNET_NETWORK_DETAILS,
            networksList: DEFAULT_NETWORKS,
          },
        }}
      >
        <Account />
      </Wrapper>,
    );

    await waitFor(async () => {
      const assetNodes = screen.getAllByTestId("account-assets-item");
      expect(assetNodes.length).toEqual(3);
      // When prices are unavailable, no row renders a USD `asset-amount-*`
      // node and every row's delta reads "--".
      expect(
        screen.queryByTestId(`asset-amount-${TEST_CANONICAL}`),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByTestId(`asset-amount-${TEST_USDC_CANONICAL}`),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByTestId("asset-amount-native"),
      ).not.toBeInTheDocument();
      expect(screen.getByTestId("asset-price-delta-native")).toHaveTextContent(
        "--",
      );
      expect(
        screen.getByTestId(`asset-price-delta-${TEST_USDC_CANONICAL}`),
      ).toHaveTextContent("--");
      expect(
        screen.getByTestId(`asset-price-delta-${TEST_CANONICAL}`),
      ).toHaveTextContent("--");
      // Mainnet prices failed, so the total is unknown rather than zero —
      // the hero reports that the same way the token rows above do.
      expect(
        screen.queryByTestId("account-view-total-balance"),
      ).toHaveTextContent("--");
    });
  });

  it("orders balances by USD value descending when prices are available", async () => {
    jest.spyOn(ApiInternal, "loadSettings").mockImplementation(() =>
      Promise.resolve({
        networkDetails: MAINNET_NETWORK_DETAILS,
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
      .spyOn(ApiInternal, "getAccountBalances")
      .mockImplementation(() => Promise.resolve(mockBalances));
    // The production indexer (`getTokenPrices` in `@shared/api/internal.ts`)
    // filters out contract-ID issuers via `isContractId(asset.issuer)`, so
    // `DT` (which has a `C…` issuer in `mockBalances`) cannot be priced in
    // real usage. Price the classic G-issuer assets instead — `USDC`
    // (large value) and native `XLM` — so the ordering scenario under test
    // matches what users actually see.
    const realisticPrices = {
      ["USDC:GCK3D3V2XNLLKRFGFFFDEJXA4O2J4X36HET2FE446AV3M4U7DPHO3PEM"]: {
        currentPrice: "1.00",
        percentagePriceChange24h: "0",
      },
      native: {
        currentPrice: "0.27633884304166495",
        percentagePriceChange24h: "1.09899728516430811",
      },
    };
    jest
      .spyOn(ApiInternal, "getTokenPrices")
      .mockImplementation(() => Promise.resolve(realisticPrices));

    render(
      <Wrapper
        routes={[ROUTES.account]}
        state={{
          auth: {
            error: null,
            applicationState: ApplicationState.MNEMONIC_PHRASE_CONFIRMED,
            publicKey: "G1",
            allAccounts: mockAccounts,
          },
          settings: {
            networkDetails: MAINNET_NETWORK_DETAILS,
            networksList: DEFAULT_NETWORKS,
          },
        }}
      >
        <Account />
      </Wrapper>,
    );

    // mockBalances + realisticPrices: USDC (100 * $1 = $100), XLM
    // (50 * ~$0.276 = ~$13.81), DT (unpriced — contract-ID issuer is
    // filtered out by the production pricing API). Expected order:
    // USDC, XLM, DT (unpriced last).
    await waitFor(() => {
      const assetNodes = screen.getAllByTestId("account-assets-item");
      expect(assetNodes.length).toEqual(3);
      expect(assetNodes[0]).toHaveTextContent("USDC");
      // XLM's row shows the "Stellar Lumens" display name, not its code.
      expect(assetNodes[1]).toHaveTextContent("Stellar Lumens");
      expect(assetNodes[2]).toHaveTextContent("DT");
    });
  });

  it("preserves the default balance order when token prices fail to load", async () => {
    jest.spyOn(ApiInternal, "loadSettings").mockImplementation(() =>
      Promise.resolve({
        networkDetails: MAINNET_NETWORK_DETAILS,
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
      .spyOn(ApiInternal, "getAccountBalances")
      .mockImplementation(() => Promise.resolve(mockBalances));
    jest
      .spyOn(ApiInternal, "getTokenPrices")
      .mockRejectedValueOnce(new Error("Failed to fetch prices"));

    render(
      <Wrapper
        routes={[ROUTES.account]}
        state={{
          auth: {
            error: null,
            applicationState: ApplicationState.MNEMONIC_PHRASE_CONFIRMED,
            publicKey: "G1",
            allAccounts: mockAccounts,
          },
          settings: {
            networkDetails: MAINNET_NETWORK_DETAILS,
            networksList: DEFAULT_NETWORKS,
          },
        }}
      >
        <Account />
      </Wrapper>,
    );

    // With no prices, sortBalancesByValue is a no-op; the existing
    // sortBalances output is XLM (native unshifted to top), then DT, USDC.
    await waitFor(() => {
      const assetNodes = screen.getAllByTestId("account-assets-item");
      expect(assetNodes.length).toEqual(3);
      // XLM's row shows the "Stellar Lumens" display name, not its code.
      expect(assetNodes[0]).toHaveTextContent("Stellar Lumens");
      expect(assetNodes[1]).toHaveTextContent("DT");
      expect(assetNodes[2]).toHaveTextContent("USDC");
    });
  });

  it("polls for account balances", async () => {
    jest.useFakeTimers();
    jest.spyOn(ApiInternal, "loadSettings").mockImplementation(() =>
      Promise.resolve({
        networkDetails: MAINNET_NETWORK_DETAILS,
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
    const getAccountBalancesSpy = jest
      .spyOn(ApiInternal, "getAccountBalances")
      .mockImplementation(() => Promise.resolve(mockBalances));

    jest
      .spyOn(ApiInternal, "getTokenPrices")
      .mockRejectedValueOnce(new Error("Failed to fetch prices"));

    render(
      <Wrapper
        routes={[ROUTES.account]}
        state={{
          auth: {
            error: null,
            applicationState: ApplicationState.MNEMONIC_PHRASE_CONFIRMED,
            publicKey: "G1",
            allAccounts: mockAccounts,
          },
          settings: {
            networkDetails: MAINNET_NETWORK_DETAILS,
            networksList: DEFAULT_NETWORKS,
          },
        }}
      >
        <Account />
      </Wrapper>,
    );

    await waitFor(async () => {
      const assetNodes = screen.getAllByTestId("account-assets-item");
      expect(assetNodes.length).toEqual(3);
      expect(getAccountBalancesSpy).toHaveBeenCalledTimes(2);
    });

    // Fast-forward 30 seconds
    jest.advanceTimersByTime(30000);
    await waitFor(() => expect(getAccountBalancesSpy).toHaveBeenCalledTimes(3));
  });

  // An unfunded account holds nothing, so zero is its real total even on a
  // network that prices tokens — the dash is reserved for a total that could
  // not be read.
  it("shows $0.00 for an unfunded Mainnet account rather than a dash", async () => {
    const accountDataSpy = jest
      .spyOn(AccountDataHooks, "useGetAccountData")
      .mockReturnValue({
        state: {
          state: RequestState.SUCCESS,
          error: null,
          data: {
            type: AppDataType.RESOLVED,
            publicKey: TEST_PUBLIC_KEY,
            applicationState: ApplicationState.MNEMONIC_PHRASE_CONFIRMED,
            networkDetails: MAINNET_NETWORK_DETAILS,
            allowList: ApiInternal.DEFAULT_ALLOW_LIST,
            isScanAppended: true,
            collectibles: { collections: [] },
            // No holdings, so nothing is priced either.
            balances: { balances: [], isFunded: false, subentryCount: 0 },
            tokenPrices: {},
          },
        },
        fetchData: jest.fn(),
        refreshAppData: jest.fn(),
        refreshBalances: jest.fn(),
        refreshPositionData: jest.fn(),
      } as any);

    render(
      <Wrapper
        routes={[ROUTES.account]}
        state={{
          auth: {
            error: null,
            applicationState: ApplicationState.MNEMONIC_PHRASE_CONFIRMED,
            publicKey: TEST_PUBLIC_KEY,
            allAccounts: mockAccounts,
          },
          settings: {
            networkDetails: MAINNET_NETWORK_DETAILS,
            networksList: DEFAULT_NETWORKS,
          },
        }}
      >
        <Account />
      </Wrapper>,
    );

    await waitFor(() => {
      expect(
        screen.getByTestId("account-view-total-balance"),
      ).toBeInTheDocument();
    });

    accountDataSpy.mockRestore();

    expect(screen.getByTestId("account-view-total-balance")).toHaveTextContent(
      "$0.00",
    );
  });

  it("renders the error notification without crashing when account data is in ERROR state", async () => {
    const accountDataSpy = jest
      .spyOn(AccountDataHooks, "useGetAccountData")
      .mockReturnValue({
        state: {
          state: RequestState.ERROR,
          data: null,
          error: new Error("boom"),
        },
        fetchData: jest.fn(),
        refreshAppData: jest.fn(),
        refreshBalances: jest.fn(),
        refreshPositionData: jest.fn(),
      });

    render(
      <Wrapper
        routes={[ROUTES.account]}
        state={{
          auth: {
            error: null,
            applicationState: ApplicationState.MNEMONIC_PHRASE_CONFIRMED,
            publicKey: TEST_PUBLIC_KEY,
            allAccounts: mockAccounts,
          },
          settings: {
            networkDetails: MAINNET_NETWORK_DETAILS,
            networksList: DEFAULT_NETWORKS,
          },
        }}
      >
        <Account />
      </Wrapper>,
    );

    await waitFor(() => {
      expect(
        screen.getByText("Failed to fetch your account balances."),
      ).toBeInTheDocument();
    });

    // Restored before asserting: a failure after this point would otherwise
    // leave useGetAccountData mocked for every later test in this file.
    accountDataSpy.mockRestore();

    // Balances are unknown here, not zero, so the hero shows the same dash
    // the token rows use while the notification above carries the failure.
    expect(screen.getByTestId("account-view-total-balance")).toHaveTextContent(
      "--",
    );

    // Deliberately no identicon assertion here: jsdom has no canvas, so
    // createStellarIdenticon().toDataURL() returns the same constant for
    // every key — including "". The header's identicon fix is verified in a
    // real browser instead; a unit assertion could not fail.
  });

  // Off until the production backend serves positions.
  it("hides the Positions tab while positions_enabled is off", async () => {
    jest.spyOn(AccountDataHooks, "useGetAccountData").mockReturnValue({
      state: {
        state: RequestState.ERROR,
        data: null,
        error: new Error("boom"),
      },
      fetchData: jest.fn(),
      refreshAppData: jest.fn(),
      refreshBalances: jest.fn(),
      refreshPositionData: jest.fn(),
    });

    render(
      <Wrapper
        routes={[`${ROUTES.account}?tab=positions`]}
        state={{
          auth: {
            error: null,
            applicationState: ApplicationState.MNEMONIC_PHRASE_CONFIRMED,
            publicKey: TEST_PUBLIC_KEY,
            allAccounts: mockAccounts,
          },
          settings: {
            networkDetails: MAINNET_NETWORK_DETAILS,
            networksList: DEFAULT_NETWORKS,
          },
        }}
      >
        <ActiveTabProvider>
          <Account />
        </ActiveTabProvider>
      </Wrapper>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("account-view")).toBeInTheDocument();
    });

    expect(screen.queryByTestId("account-tab-positions")).toBeNull();
    // Even a `?tab=positions` link lands on Tokens, with no Positions content.
    await waitFor(() => {
      expect(screen.getByTestId("account-tab-tokens")).toHaveClass(
        "AccountTabs__tab-item--active",
      );
    });
    expect(screen.queryByTestId("account-positions")).toBeNull();
  });

  // AccountPositions' doc comment states the invariant: a position is money,
  // so "we could not load this" never renders as "you have none". A failed
  // account fetch discards `resolvedData` entirely (see helpers/request.ts),
  // so `resolvedData?.hasPositionsError` alone can never see the failure --
  // the view-level `hasError` has to reach AccountPositions too, or the
  // Positions tab falls through to its empty state instead.
  it("shows the positions error state rather than 'no positions' when the account fetch fails", async () => {
    const accountDataSpy = jest
      .spyOn(AccountDataHooks, "useGetAccountData")
      .mockReturnValue({
        state: {
          state: RequestState.ERROR,
          data: null,
          error: new Error("boom"),
        },
        fetchData: jest.fn(),
        refreshAppData: jest.fn(),
        refreshBalances: jest.fn(),
        refreshPositionData: jest.fn(),
      });

    render(
      <Wrapper
        routes={[ROUTES.account]}
        state={{
          auth: {
            error: null,
            applicationState: ApplicationState.MNEMONIC_PHRASE_CONFIRMED,
            publicKey: TEST_PUBLIC_KEY,
            allAccounts: mockAccounts,
          },
          settings: {
            networkDetails: MAINNET_NETWORK_DETAILS,
            networksList: DEFAULT_NETWORKS,
          },
          remoteConfig: { ...TEST_REMOTE_CONFIG, positions_enabled: true },
        }}
      >
        {/* Router supplies this in the app; without it the Positions tab
            button has no working setActiveTab to switch onto. */}
        <ActiveTabProvider>
          <Account />
        </ActiveTabProvider>
      </Wrapper>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("account-view")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByTestId("account-tab-positions"));

    await waitFor(() => {
      expect(screen.getByTestId("account-positions-error")).toBeInTheDocument();
    });

    // Restored before asserting, as the ERROR-state test above does.
    accountDataSpy.mockRestore();

    expect(
      screen.queryByTestId("account-positions-empty"),
    ).not.toBeInTheDocument();
  });

  // This view hands Home's re-read to the Positions tab, which runs it as a
  // token's screen opens. The tab's own suite takes it as a prop, so only a
  // test here sees the two stay wired.
  it("re-reads positions and Activity when a token's position screen opens", async () => {
    const poolId = BLEND_FIXED_POOL_IDS[NETWORKS.PUBLIC]!;
    const refreshPositionData = jest.fn();
    const accountDataSpy = jest
      .spyOn(AccountDataHooks, "useGetAccountData")
      .mockReturnValue({
        state: {
          state: RequestState.SUCCESS,
          error: null,
          data: {
            type: AppDataType.RESOLVED,
            publicKey: TEST_PUBLIC_KEY,
            applicationState: ApplicationState.MNEMONIC_PHRASE_CONFIRMED,
            networkDetails: MAINNET_NETWORK_DETAILS,
            allowList: ApiInternal.DEFAULT_ALLOW_LIST,
            isScanAppended: true,
            collectibles: { collections: [] },
            balances: { balances: [], isFunded: true, subentryCount: 0 },
            tokenPrices: {},
            pools: [],
            hasLoadedPositions: true,
            hasPositionsError: false,
            positions: {
              address: TEST_PUBLIC_KEY,
              totalValueUsd: 500.12,
              netApy: 0.16,
              positions: [
                {
                  protocol: "blend",
                  id: poolId,
                  name: "Fixed v2.1",
                  netUsd: 500.12,
                  suppliedUsd: 500.12,
                  borrowedUsd: 0,
                  netApy: 0.16,
                  blend: {
                    supply: [
                      {
                        assetId:
                          "CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75",
                        symbol: "USDC",
                        name: "USDC:GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN",
                        decimals: 7,
                        suppliedTokens: "0",
                        collateralTokens: "5001223000",
                        totalTokens: "5001223000",
                        usdValue: 500.12,
                        apy: 0.1694,
                        emissionsApr: 0,
                        interestEarned: "1234000",
                        interestEarnedUsd: 0.12,
                        claimableBlnd: "0",
                        claimableUsd: null,
                        priceUsd: 1,
                      },
                    ],
                    borrow: [],
                  },
                },
              ],
              backstop: [],
            },
          },
        },
        fetchData: jest.fn(),
        refreshAppData: jest.fn(),
        refreshBalances: jest.fn(),
        refreshPositionData,
      } as any);

    render(
      <Wrapper
        routes={[ROUTES.account]}
        state={{
          auth: {
            error: null,
            applicationState: ApplicationState.MNEMONIC_PHRASE_CONFIRMED,
            publicKey: TEST_PUBLIC_KEY,
            allAccounts: mockAccounts,
          },
          settings: {
            networkDetails: MAINNET_NETWORK_DETAILS,
            networksList: DEFAULT_NETWORKS,
          },
          remoteConfig: { ...TEST_REMOTE_CONFIG, positions_enabled: true },
        }}
      >
        <ActiveTabProvider>
          <Account />
        </ActiveTabProvider>
      </Wrapper>,
    );

    fireEvent.click(await screen.findByTestId("account-tab-positions"));
    fireEvent.click(await screen.findByTestId(`pool-card-${poolId}`));
    await screen.findByTestId("pool-position-screen");
    expect(refreshPositionData).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId("position-row-USDC"));
    expect(refreshPositionData).toHaveBeenCalledTimes(1);

    accountDataSpy.mockRestore();
  });

  // The token screen hands its row and pool up; only this view turns them
  // into the withdrawal it seeds and opens.
  it("opens a token's withdrawal from Withdraw, seeded for this account and network", async () => {
    const poolId = BLEND_FIXED_POOL_IDS[NETWORKS.PUBLIC]!;
    const usdcSac = "CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75";
    const usdcIssuer =
      "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";
    // Unknown liquidity holds nothing back.
    const readSpy = jest
      .spyOn(BlendLiquidity, "readBlendReserveLiquidity")
      .mockResolvedValue(null);
    const accountDataSpy = jest
      .spyOn(AccountDataHooks, "useGetAccountData")
      .mockReturnValue({
        state: {
          state: RequestState.SUCCESS,
          error: null,
          data: {
            type: AppDataType.RESOLVED,
            publicKey: TEST_PUBLIC_KEY,
            applicationState: ApplicationState.MNEMONIC_PHRASE_CONFIRMED,
            networkDetails: MAINNET_NETWORK_DETAILS,
            allowList: ApiInternal.DEFAULT_ALLOW_LIST,
            isScanAppended: true,
            collectibles: { collections: [] },
            // Its trustline, which the pool pays the withdrawal out to.
            balances: {
              balances: [
                {
                  token: {
                    type: "credit_alphanum4",
                    code: "USDC",
                    issuer: { key: usdcIssuer },
                  },
                  total: new BigNumber("0"),
                  available: new BigNumber("0"),
                  blockaidData: defaultBlockaidScanAssetResult,
                },
              ],
              isFunded: true,
              subentryCount: 1,
            },
            tokenPrices: {},
            pools: [],
            hasLoadedPositions: true,
            hasPositionsError: false,
            positions: {
              address: TEST_PUBLIC_KEY,
              totalValueUsd: 500.12,
              netApy: 0.16,
              positions: [
                {
                  protocol: "blend",
                  id: poolId,
                  name: "Fixed v2.1",
                  netUsd: 500.12,
                  suppliedUsd: 500.12,
                  borrowedUsd: 0,
                  netApy: 0.16,
                  blend: {
                    supply: [
                      {
                        assetId: usdcSac,
                        symbol: "USDC",
                        name: `USDC:${usdcIssuer}`,
                        decimals: 7,
                        suppliedTokens: "0",
                        collateralTokens: "5001223000",
                        totalTokens: "5001223000",
                        usdValue: 500.12,
                        apy: 0.1694,
                        emissionsApr: 0,
                        interestEarned: "1234000",
                        interestEarnedUsd: 0.12,
                        claimableBlnd: "0",
                        claimableUsd: null,
                        priceUsd: 1,
                      },
                    ],
                    borrow: [],
                  },
                },
              ],
              backstop: [],
            },
          },
        },
        fetchData: jest.fn(),
        refreshAppData: jest.fn(),
        refreshBalances: jest.fn(),
        refreshPositionData: jest.fn(),
      } as any);
    const LocationProbe = () => (
      <div data-testid="location-probe">
        {ReactRouterDom.useLocation().pathname}
      </div>
    );

    render(
      <Wrapper
        routes={[ROUTES.account]}
        state={{
          auth: {
            error: null,
            applicationState: ApplicationState.MNEMONIC_PHRASE_CONFIRMED,
            publicKey: TEST_PUBLIC_KEY,
            allAccounts: mockAccounts,
          },
          settings: {
            networkDetails: MAINNET_NETWORK_DETAILS,
            networksList: DEFAULT_NETWORKS,
          },
          remoteConfig: {
            ...TEST_REMOTE_CONFIG,
            positions_enabled: true,
            earn_withdraw: true,
          },
        }}
      >
        <ActiveTabProvider>
          <Account />
          <LocationProbe />
        </ActiveTabProvider>
      </Wrapper>,
    );

    fireEvent.click(await screen.findByTestId("account-tab-positions"));
    fireEvent.click(await screen.findByTestId(`pool-card-${poolId}`));
    fireEvent.click(await screen.findByTestId("position-row-USDC"));
    const withdraw = await screen.findByTestId("token-position-withdraw");
    await waitFor(() => expect(readSpy).toHaveBeenCalled());
    await waitFor(() => expect(withdraw).toBeEnabled());
    fireEvent.click(withdraw);

    expect(screen.getByTestId("location-probe")).toHaveTextContent(
      ROUTES.earnWithdraw,
    );
    expect(getTestStore()!.getState().earn.withdraw).toEqual({
      publicKey: TEST_PUBLIC_KEY,
      network: MAINNET_NETWORK_DETAILS.network,
      poolId,
      poolName: "Fixed v2.1",
      assetId: usdcSac,
      code: "USDC",
      issuer: usdcIssuer,
      decimals: 7,
      collateralTokens: "5001223000",
      suppliedTokens: "0",
      totalTokens: "5001223000",
      priceUsd: 1,
    });

    accountDataSpy.mockRestore();
    readSpy.mockRestore();
  });

  describe("a supplied token's trustline", () => {
    const poolId = BLEND_FIXED_POOL_IDS[NETWORKS.PUBLIC]!;
    const usdcIssuer =
      "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";
    const usdcTrustline = {
      token: {
        type: "credit_alphanum4",
        code: "USDC",
        issuer: { key: usdcIssuer },
      },
      total: new BigNumber("0"),
      available: new BigNumber("0"),
      blockaidData: defaultBlockaidScanAssetResult,
    };

    /** Home's data: a USDC position in Earn's pool, beside `balances`. */
    const mockAccountData = (
      balances: Record<string, unknown>,
      refreshBalances = jest.fn(),
    ) =>
      jest.spyOn(AccountDataHooks, "useGetAccountData").mockReturnValue({
        state: {
          state: RequestState.SUCCESS,
          error: null,
          data: {
            type: AppDataType.RESOLVED,
            publicKey: TEST_PUBLIC_KEY,
            applicationState: ApplicationState.MNEMONIC_PHRASE_CONFIRMED,
            networkDetails: MAINNET_NETWORK_DETAILS,
            allowList: ApiInternal.DEFAULT_ALLOW_LIST,
            isScanAppended: true,
            collectibles: { collections: [] },
            balances: { isFunded: true, subentryCount: 0, ...balances },
            tokenPrices: {},
            pools: [],
            hasLoadedPositions: true,
            hasPositionsError: false,
            positions: {
              address: TEST_PUBLIC_KEY,
              totalValueUsd: 500.12,
              netApy: 0.16,
              positions: [
                {
                  protocol: "blend",
                  id: poolId,
                  name: "Fixed v2.1",
                  netUsd: 500.12,
                  suppliedUsd: 500.12,
                  borrowedUsd: 0,
                  netApy: 0.16,
                  blend: {
                    supply: [
                      {
                        assetId:
                          "CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75",
                        symbol: "USDC",
                        name: `USDC:${usdcIssuer}`,
                        decimals: 7,
                        suppliedTokens: "0",
                        collateralTokens: "5001223000",
                        totalTokens: "5001223000",
                        usdValue: 500.12,
                        apy: 0.1694,
                        emissionsApr: 0,
                        interestEarned: "1234000",
                        interestEarnedUsd: 0.12,
                        claimableBlnd: "0",
                        claimableUsd: null,
                        priceUsd: 1,
                      },
                    ],
                    borrow: [],
                  },
                },
              ],
              backstop: [],
            },
          },
        },
        fetchData: jest.fn(),
        refreshAppData: jest.fn(),
        refreshBalances,
        refreshPositionData: jest.fn(),
      } as any);

    const renderHome = () =>
      render(
        <Wrapper
          routes={[ROUTES.account]}
          state={{
            auth: {
              error: null,
              applicationState: ApplicationState.MNEMONIC_PHRASE_CONFIRMED,
              publicKey: TEST_PUBLIC_KEY,
              allAccounts: mockAccounts,
            },
            settings: {
              networkDetails: MAINNET_NETWORK_DETAILS,
              networksList: DEFAULT_NETWORKS,
            },
            remoteConfig: {
              ...TEST_REMOTE_CONFIG,
              positions_enabled: true,
              earn_withdraw: true,
            },
          }}
        >
          <ActiveTabProvider>
            <Account />
          </ActiveTabProvider>
        </Wrapper>,
      );

    /** Home -> Positions -> the pool -> USDC's screen, its read landed. */
    const openUsdcFooter = async (readSpy: jest.SpyInstance) => {
      fireEvent.click(await screen.findByTestId("account-tab-positions"));
      fireEvent.click(await screen.findByTestId(`pool-card-${poolId}`));
      fireEvent.click(await screen.findByTestId("position-row-USDC"));
      await waitFor(() => expect(readSpy).toHaveBeenCalled());
      await act(async () => {
        await new Promise((resolve) => {
          setTimeout(resolve, 0);
        });
      });
      return screen.getByTestId("token-position-footer");
    };

    let readSpy: jest.SpyInstance;
    beforeEach(() => {
      // Unknown liquidity holds nothing back.
      readSpy = jest
        .spyOn(BlendLiquidity, "readBlendReserveLiquidity")
        .mockResolvedValue(null);
    });
    afterEach(() => {
      readSpy.mockRestore();
    });

    // Home hides a hidden token from its list, but the account still holds
    // its trustline, and the pool can pay it out.
    it("counts a token hidden from Home as held", async () => {
      const accountDataSpy = mockAccountData({
        balances: [],
        unfilteredBalances: [usdcTrustline],
      });
      renderHome();

      const footer = await openUsdcFooter(readSpy);

      expect(
        within(footer).queryByTestId("token-position-withdraw-line"),
      ).not.toBeInTheDocument();
      expect(
        within(footer).getByTestId("token-position-withdraw"),
      ).toBeEnabled();
      accountDataSpy.mockRestore();
    });

    it("says to add a removed token, and re-reads the balances once it's added", async () => {
      const refreshBalances = jest.fn();
      const accountDataSpy = mockAccountData(
        { balances: [], unfilteredBalances: [] },
        refreshBalances,
      );
      // Manage Assets' add-token review, mounted only while its sheet is
      // open; its own suites cover it.
      const sheetSpy = jest
        .spyOn(ChangeTrustInternalModule, "ChangeTrustInternal")
        .mockImplementation(({ onTransactionSuccess }) => (
          <button type="button" onClick={onTransactionSuccess}>
            trustline added
          </button>
        ));
      renderHome();

      const footer = await openUsdcFooter(readSpy);
      const line = within(footer).getByTestId("token-position-withdraw-line");
      expect(line).toHaveTextContent(
        "Add {{code}} to your wallet to withdraw it.",
      );
      expect(
        within(footer).getByTestId("token-position-withdraw"),
      ).toBeDisabled();

      fireEvent.click(line);
      fireEvent.click(screen.getByTestId("add-token-prompt-add"));
      fireEvent.click(screen.getByText("trustline added"));

      expect(refreshBalances).toHaveBeenCalledTimes(1);
      sheetSpy.mockRestore();
      accountDataSpy.mockRestore();
    });

    // Horizon's half of the read failed: the classic balances may be missing,
    // so a trustline the account holds would read as removed. Unknown, as
    // before the balances load; the Review's own check still catches it.
    it("says nothing of a trustline while Horizon couldn't read the balances", async () => {
      const accountDataSpy = mockAccountData({
        balances: [],
        unfilteredBalances: [],
        error: { horizon: "Horizon is down", soroban: null },
      });
      renderHome();

      const footer = await openUsdcFooter(readSpy);

      expect(
        within(footer).queryByTestId("token-position-withdraw-line"),
      ).not.toBeInTheDocument();
      expect(
        within(footer).getByTestId("token-position-withdraw"),
      ).toBeEnabled();
      accountDataSpy.mockRestore();
    });
  });

  // The Tokens tab dictates which button style the Collectibles tab uses, and
  // that decision lives in this view rather than in the components it feeds, so
  // it has to be pinned here: the component suites take it as a literal prop and
  // cannot catch it drifting.
  describe("Add actions across the two tabs", () => {
    const renderWithHoldings = async ({
      collections,
      isFunded,
      hasLoadedCollectibles = true,
      hasCollectiblesError = false,
      requestState = RequestState.SUCCESS,
    }: {
      collections: any[];
      isFunded: boolean;
      hasLoadedCollectibles?: boolean;
      hasCollectiblesError?: boolean;
      requestState?: RequestState;
    }) => {
      const accountDataSpy = jest
        .spyOn(AccountDataHooks, "useGetAccountData")
        .mockReturnValue({
          state:
            requestState === RequestState.ERROR
              ? {
                  state: RequestState.ERROR,
                  data: null,
                  error: new Error("boom"),
                }
              : ({
                  state: RequestState.SUCCESS,
                  error: null,
                  data: {
                    type: AppDataType.RESOLVED,
                    publicKey: TEST_PUBLIC_KEY,
                    applicationState:
                      ApplicationState.MNEMONIC_PHRASE_CONFIRMED,
                    networkDetails: MAINNET_NETWORK_DETAILS,
                    allowList: ApiInternal.DEFAULT_ALLOW_LIST,
                    isScanAppended: true,
                    collectibles: { collections },
                    hasLoadedCollectibles,
                    hasCollectiblesError,
                    // `isFunded` is the only part of this the CTA decision
                    // reads, and the list is post-normalisation here (this
                    // mocks the hook, not the network), so an empty array is
                    // enough and avoids restating the balance fixture shape.
                    balances: { balances: [], isFunded, subentryCount: 0 },
                    tokenPrices: {},
                  },
                } as any),
          fetchData: jest.fn(),
          refreshAppData: jest.fn(),
          refreshBalances: jest.fn(),
          refreshPositionData: jest.fn(),
        } as any);

      render(
        <Wrapper
          routes={[ROUTES.account]}
          state={{
            auth: {
              error: null,
              applicationState: ApplicationState.MNEMONIC_PHRASE_CONFIRMED,
              publicKey: TEST_PUBLIC_KEY,
              allAccounts: mockAccounts,
            },
            settings: {
              networkDetails: MAINNET_NETWORK_DETAILS,
              networksList: DEFAULT_NETWORKS,
            },
          }}
        >
          {/* Router supplies this in the app; without it `setActiveTab` is the
              context default no-op and the tabs cannot be switched. */}
          <ActiveTabProvider>
            <Account />
          </ActiveTabProvider>
        </Wrapper>,
      );

      await waitFor(() => {
        expect(screen.getByTestId("account-view")).toBeInTheDocument();
      });

      return accountDataSpy;
    };

    // MultiPaneSlider mounts only the active pane, so the Collectibles half has
    // to be asserted after actually switching tabs.
    const switchToCollectibles = async () => {
      fireEvent.click(screen.getByTestId("account-tab-collectibles"));
      // getAllByTestId: the view wraps AccountCollectibles in a div carrying the
      // same testid the component itself sets, so there are two matches.
      await waitFor(() => {
        expect(
          screen.getAllByTestId("account-collectibles").length,
        ).toBeGreaterThan(0);
      });
      // Both panes stay mounted for the 300ms slide, and the Tokens pane now
      // carries its own Add token button, so wait for it to leave.
      await waitFor(() => {
        expect(screen.queryByTestId("account-assets")).not.toBeInTheDocument();
        expect(screen.queryByTestId("not-funded")).not.toBeInTheDocument();
      });
    };

    // The inline buttons that end each list (as opposed to the button inside
    // the Collectibles empty state, `add-collectible-empty-btn`).
    const listEndButtonTestIds = () =>
      ["add-token-btn", "add-collectible-btn"].filter((id) =>
        screen.queryByTestId(id),
      );

    it("gives Collectibles its empty-state button while Tokens is unfunded", async () => {
      const spy = await renderWithHoldings({
        collections: [],
        isFunded: false,
      });

      // Tokens' empty state carries "Add XLM", and no Add token: adding one
      // needs a trustline, which needs XLM.
      expect(
        screen.getByTestId("not-funded").querySelectorAll("button"),
      ).toHaveLength(1);
      expect(listEndButtonTestIds()).toEqual([]);

      await switchToCollectibles();
      spy.mockRestore();

      expect(
        screen.getByTestId("add-collectible-empty-btn"),
      ).toBeInTheDocument();
      expect(listEndButtonTestIds()).toEqual([]);
    });

    // As on mobile, the empty state carries its button funded or not: with
    // nothing in the grid there is no list for an Add button to end.
    it("ends a funded token list with Add token, and keeps the empty-state button on Collectibles", async () => {
      const spy = await renderWithHoldings({ collections: [], isFunded: true });

      expect(screen.queryByTestId("not-funded")).not.toBeInTheDocument();
      expect(listEndButtonTestIds()).toEqual(["add-token-btn"]);

      await switchToCollectibles();
      spy.mockRestore();

      expect(
        screen.getByTestId("add-collectible-empty-btn"),
      ).toBeInTheDocument();
      expect(listEndButtonTestIds()).toEqual([]);
    });

    // Holding a collectible needs no funded account, so a grid with content
    // ends with Add collectible even while Tokens is unfunded.
    it("ends a populated grid with Add collectible, funded or not", async () => {
      const spy = await renderWithHoldings({
        collections: mockCollectibles,
        isFunded: false,
      });

      // Tokens is still untouched.
      expect(
        screen.getByTestId("not-funded").querySelectorAll("button"),
      ).toHaveLength(1);

      await switchToCollectibles();
      spy.mockRestore();

      expect(
        screen.queryByTestId("add-collectible-empty-btn"),
      ).not.toBeInTheDocument();
      expect(listEndButtonTestIds()).toEqual(["add-collectible-btn"]);
    });

    // Hiding the last collectible leaves that tab showing its empty state rather
    // than a blank pane, so the Add action moves into it.
    it("moves the Add action into the empty state when every collectible is hidden", async () => {
      const hidden: Record<string, string> = {};
      mockCollectibles.forEach(({ collection }) => {
        collection!.collectibles.forEach((item: { tokenId: string }) => {
          hidden[`${collection!.address}:${item.tokenId}`] = "hidden";
        });
      });
      const hiddenSpy = jest
        .spyOn(ApiInternal, "getHiddenCollectibles")
        .mockImplementation(() =>
          Promise.resolve({ hiddenCollectibles: hidden, error: "" } as any),
        );

      const spy = await renderWithHoldings({
        collections: mockCollectibles,
        isFunded: false,
      });
      await switchToCollectibles();

      // Awaited before restoring: the hidden set arrives from an async fetch.
      await waitFor(() => {
        expect(screen.getByText("Collect your first NFT")).toBeInTheDocument();
      });
      spy.mockRestore();
      hiddenSpy.mockRestore();

      expect(
        screen.getByTestId("add-collectible-empty-btn"),
      ).toBeInTheDocument();
      expect(listEndButtonTestIds()).toEqual([]);
    });

    // The collectibles request resolves after balances, and until it does an empty
    // `collections` is indistinguishable from an account that owns none. That tab
    // shows a spinner rather than an empty state claiming the latter, and offers
    // no action until it is known which kind it wants. Tokens, which never reads
    // the collectibles state, is unaffected throughout.
    it("shows a spinner and no CTA on Collectibles until the request resolves", async () => {
      const spy = await renderWithHoldings({
        collections: [],
        isFunded: false,
        hasLoadedCollectibles: false,
      });

      // Tokens still carries its own action, exactly as it does once loaded.
      expect(
        screen.getByTestId("not-funded").querySelectorAll("button"),
      ).toHaveLength(1);

      await switchToCollectibles();
      spy.mockRestore();

      expect(
        screen.getByTestId("account-collectibles-loader"),
      ).toBeInTheDocument();
      expect(
        screen.queryByText("Collect your first NFT"),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByTestId("add-collectible-empty-btn"),
      ).not.toBeInTheDocument();
      expect(listEndButtonTestIds()).toEqual([]);
    });

    // The grid filters against the hidden map, which is a separate request. If
    // the collections land first the hidden items paint for a frame and then
    // vanish, so the tab keeps spinning until the map is in.
    it("keeps spinning until the hidden-collectibles map has loaded", async () => {
      let resolveHidden: (value: unknown) => void = () => {};
      const hiddenSpy = jest
        .spyOn(ApiInternal, "getHiddenCollectibles")
        .mockImplementation(
          () =>
            new Promise((resolve) => {
              resolveHidden = resolve;
            }) as any,
        );
      const hiddenKey = `${mockCollectibles[0].collection!.address}:${
        mockCollectibles[0].collection!.collectibles[0].tokenId
      }`;

      const spy = await renderWithHoldings({
        collections: mockCollectibles,
        isFunded: true,
      });
      await switchToCollectibles();

      expect(
        screen.getByTestId("account-collectibles-loader"),
      ).toBeInTheDocument();
      expect(
        screen.queryByTestId("account-collectible-image"),
      ).not.toBeInTheDocument();

      await act(async () => {
        resolveHidden({
          hiddenCollectibles: { [hiddenKey]: "hidden" },
          error: "",
        });
      });

      await waitFor(() => {
        expect(
          screen.queryByTestId("account-collectibles-loader"),
        ).not.toBeInTheDocument();
      });
      spy.mockRestore();
      hiddenSpy.mockRestore();

      const total = mockCollectibles.reduce(
        (count, { collection }) => count + collection!.collectibles.length,
        0,
      );
      // One image per collectible; the hidden one is filtered out.
      expect(screen.getAllByTestId("account-collectible-image")).toHaveLength(
        total - 1,
      );
    });

    // The balances can load while the collectibles request alone fails; the
    // tab still can't claim the account owns none.
    it("keeps only the Collectibles Add button when only the collectibles fetch failed", async () => {
      const spy = await renderWithHoldings({
        collections: [],
        isFunded: true,
        hasCollectiblesError: true,
      });

      expect(listEndButtonTestIds()).toEqual(["add-token-btn"]);

      await switchToCollectibles();
      spy.mockRestore();

      expect(
        screen.getByTestId("add-collectible-empty-btn"),
      ).toBeInTheDocument();
      expect(
        screen.queryByText("Collect your first NFT"),
      ).not.toBeInTheDocument();
    });

    // After a failed fetch neither tab can claim the account is empty, so
    // Collectibles keeps only its Add action.
    it("keeps only the Collectibles Add button when the balances fetch failed", async () => {
      const spy = await renderWithHoldings({
        collections: [],
        isFunded: false,
        requestState: RequestState.ERROR,
      });

      expect(screen.queryByTestId("not-funded")).not.toBeInTheDocument();
      expect(listEndButtonTestIds()).toEqual([]);

      await switchToCollectibles();
      spy.mockRestore();

      // Not spinning: there is no payload to read the loaded flag from and the
      // collectibles result was discarded, so waiting would never end.
      expect(
        screen.queryByTestId("account-collectibles-loader"),
      ).not.toBeInTheDocument();
      expect(
        screen.getByTestId("add-collectible-empty-btn"),
      ).toBeInTheDocument();
      expect(
        screen.queryByText("Collect your first NFT"),
      ).not.toBeInTheDocument();
      expect(listEndButtonTestIds()).toEqual([]);
    });
  });

  // Switching to a network where Earn is unsupported while the Positions tab
  // is active must not strand the user there -- the very button that tab
  // needs to leave from is what just disappeared. Supplies
  // `AccountTabsContext` directly, rather than `ActiveTabProvider` (which
  // always starts on Tokens), so the guard's precondition -- already on
  // Positions -- holds from the first render; the effect runs identically
  // whether that became true on mount or from a later network switch.
  it("resets from Positions to Tokens on an earn-unsupported network", async () => {
    const accountDataSpy = jest
      .spyOn(AccountDataHooks, "useGetAccountData")
      .mockReturnValue({
        state: {
          state: RequestState.SUCCESS,
          error: null,
          data: {
            type: AppDataType.RESOLVED,
            publicKey: TEST_PUBLIC_KEY,
            applicationState: ApplicationState.MNEMONIC_PHRASE_CONFIRMED,
            networkDetails: FUTURENET_NETWORK_DETAILS,
            allowList: ApiInternal.DEFAULT_ALLOW_LIST,
            isScanAppended: true,
            collectibles: { collections: [] },
            balances: { balances: [], isFunded: true, subentryCount: 0 },
            tokenPrices: {},
          },
        },
        fetchData: jest.fn(),
        refreshAppData: jest.fn(),
      } as any);

    const setActiveTab = jest.fn();

    render(
      <Wrapper
        routes={[ROUTES.account]}
        state={{
          auth: {
            error: null,
            applicationState: ApplicationState.MNEMONIC_PHRASE_CONFIRMED,
            publicKey: TEST_PUBLIC_KEY,
            allAccounts: mockAccounts,
          },
          settings: {
            networkDetails: FUTURENET_NETWORK_DETAILS,
            networksList: [...DEFAULT_NETWORKS, FUTURENET_NETWORK_DETAILS],
          },
        }}
      >
        <AccountTabsContext.Provider
          value={{ activeTab: TabsList.POSITIONS, setActiveTab }}
        >
          <Account />
        </AccountTabsContext.Provider>
      </Wrapper>,
    );

    await waitFor(() => {
      expect(setActiveTab).toHaveBeenCalledWith(TabsList.TOKENS);
    });

    // Restored so the later tests in this file get the real
    // useGetAccountData.
    accountDataSpy.mockRestore();
  });

  describe("Earn's pool frozen", () => {
    // The route the tile's tap leaves the popup on.
    const LocationProbe = () => (
      <div data-testid="location-probe">
        {ReactRouterDom.useLocation().pathname}
      </div>
    );

    const renderHome = (status: string) => {
      const accountDataSpy = jest
        .spyOn(AccountDataHooks, "useGetAccountData")
        .mockReturnValue({
          state: {
            state: RequestState.SUCCESS,
            error: null,
            data: {
              type: AppDataType.RESOLVED,
              publicKey: TEST_PUBLIC_KEY,
              applicationState: ApplicationState.MNEMONIC_PHRASE_CONFIRMED,
              networkDetails: TESTNET_NETWORK_DETAILS,
              allowList: ApiInternal.DEFAULT_ALLOW_LIST,
              isScanAppended: true,
              collectibles: { collections: [] },
              balances: { balances: [], isFunded: true, subentryCount: 0 },
              tokenPrices: {},
              pools: [
                {
                  id: BLEND_FIXED_POOL_IDS[NETWORKS.TESTNET],
                  name: "Fixed v2.1",
                  status,
                  reserves: [],
                },
              ],
            },
          },
          fetchData: jest.fn(),
          refreshAppData: jest.fn(),
        } as any);

      render(
        <Wrapper
          routes={[ROUTES.account]}
          state={{
            auth: {
              error: null,
              applicationState: ApplicationState.MNEMONIC_PHRASE_CONFIRMED,
              publicKey: TEST_PUBLIC_KEY,
              allAccounts: mockAccounts,
            },
            settings: {
              networkDetails: TESTNET_NETWORK_DETAILS,
              networksList: DEFAULT_NETWORKS,
            },
            remoteConfig: { ...TEST_REMOTE_CONFIG, earn_deposit: true },
          }}
        >
          <Account />
          <LocationProbe />
        </Wrapper>,
      );
      return accountDataSpy;
    };

    it("says why on Home instead of opening Earn from its tile", async () => {
      const accountDataSpy = renderHome("FROZEN");

      fireEvent.click(await screen.findByTestId("nav-link-earn"));

      expect(screen.getByTestId("location-probe")).toHaveTextContent(
        ROUTES.account,
      );
      const sheet = screen.getByTestId("earn-pool-frozen-sheet");
      expect(sheet.closest(".SlideupModal")).toHaveClass("open");
      expect(sheet).toHaveTextContent("Deposits temporarily limited");
      expect(emitMetric).toHaveBeenCalledWith(
        METRIC_NAMES.earnPoolFrozenInfoOpened,
        expect.objectContaining({ pool_status: "FROZEN", source: "home" }),
      );

      fireEvent.click(screen.getByTestId("earn-pool-frozen-sheet-action"));
      expect(sheet.closest(".SlideupModal")).toHaveClass("closed");

      accountDataSpy.mockRestore();
    });

    it("leaves the tile opening Earn while the pool takes deposits", async () => {
      const accountDataSpy = renderHome("ACTIVE");

      fireEvent.click(await screen.findByTestId("nav-link-earn"));

      expect(screen.getByTestId("location-probe")).toHaveTextContent(
        ROUTES.earn,
      );
      expect(
        screen.getByTestId("earn-pool-frozen-sheet").closest(".SlideupModal"),
      ).toHaveClass("closed");

      accountDataSpy.mockRestore();
    });
  });

  it("handles abandoned onboarding in password created step", async () => {
    jest.spyOn(ApiInternal, "loadAccount").mockImplementation(() =>
      Promise.resolve({
        hasPrivateKey: true,
        publicKey: TEST_PUBLIC_KEY,
        applicationState: APPLICATION_STATE.PASSWORD_CREATED,
        allAccounts: mockAccounts,
        bipPath: "bip-path",
        tokenIdList: [],
      }),
    );

    const mockReRoute = jest
      .spyOn(RouteHelpers, "reRouteOnboarding")
      .mockImplementation(jest.fn());
    render(
      <Wrapper
        routes={[ROUTES.account]}
        state={{
          auth: {
            error: null,
            applicationState: ApplicationState.PASSWORD_CREATED,
            publicKey: "",
            allAccounts: [],
          },
          settings: {
            networkDetails: MAINNET_NETWORK_DETAILS,
            networksList: DEFAULT_NETWORKS,
          },
        }}
      >
        <Account />
      </Wrapper>,
    );

    await waitFor(() => {
      expect(mockReRoute).toHaveBeenCalledWith(
        expect.objectContaining({
          type: AppDataType.RESOLVED,
          applicationState: ApplicationState.PASSWORD_CREATED,
        }),
      );
    });
  });

  it("handles abandoned onboarding in failed mnemonic phrase step", async () => {
    jest.spyOn(ApiInternal, "loadAccount").mockImplementation(() =>
      Promise.resolve({
        hasPrivateKey: true,
        publicKey: TEST_PUBLIC_KEY,
        applicationState: APPLICATION_STATE.MNEMONIC_PHRASE_FAILED,
        allAccounts: mockAccounts,
        bipPath: "bip-path",
        tokenIdList: [],
      }),
    );

    const mockReRoute = jest
      .spyOn(RouteHelpers, "reRouteOnboarding")
      .mockImplementation(jest.fn());
    render(
      <Wrapper
        routes={[ROUTES.account]}
        state={{
          auth: {
            error: null,
            applicationState: ApplicationState.MNEMONIC_PHRASE_FAILED,
            publicKey: "",
            allAccounts: [],
          },
          settings: {
            networkDetails: MAINNET_NETWORK_DETAILS,
            networksList: DEFAULT_NETWORKS,
          },
        }}
      >
        <Account />
      </Wrapper>,
    );

    await waitFor(() => {
      expect(mockReRoute).toHaveBeenCalledWith(
        expect.objectContaining({
          type: AppDataType.RESOLVED,
          applicationState: ApplicationState.MNEMONIC_PHRASE_FAILED,
        }),
      );
    });
  });

  it("handles expired session unlock account routing", async () => {
    jest.spyOn(ApiInternal, "loadAccount").mockImplementation(() =>
      Promise.resolve({
        hasPrivateKey: true,
        publicKey: "",
        applicationState: APPLICATION_STATE.MNEMONIC_PHRASE_CONFIRMED,
        allAccounts: mockAccounts,
        bipPath: "bip-path",
        tokenIdList: [],
      }),
    );

    render(
      <Wrapper
        routes={[ROUTES.account]}
        state={{
          auth: {
            error: null,
            applicationState: ApplicationState.MNEMONIC_PHRASE_CONFIRMED,
            publicKey: "",
            allAccounts: [],
          },
          settings: {
            networkDetails: MAINNET_NETWORK_DETAILS,
            networksList: DEFAULT_NETWORKS,
          },
        }}
      >
        <ReactRouterDom.Routes>
          <ReactRouterDom.Route path={ROUTES.account} element={<Account />} />
          <ReactRouterDom.Route
            path={ROUTES.unlockAccount}
            element={<div data-testid="rerouted" />}
          />
        </ReactRouterDom.Routes>
      </Wrapper>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("rerouted")).toBeInTheDocument();
    });
  });

  it("handles abandoned onboarding in application started phrase step", async () => {
    const accountDataSpy = jest
      .spyOn(AccountDataHooks, "useGetAccountData")
      .mockReturnValue({
        state: {
          state: RequestState.SUCCESS,
          data: {
            type: AppDataType.REROUTE,
            shouldOpenTab: false,
            routeTarget: ROUTES.welcome,
          },
          error: null,
        },
        fetchData: jest.fn(),
        refreshAppData: jest.fn(),
        refreshBalances: jest.fn(),
        refreshPositionData: jest.fn(),
      });

    render(
      <Wrapper
        routes={[ROUTES.account]}
        state={{
          auth: {
            error: null,
            applicationState: ApplicationState.APPLICATION_STARTED,
            publicKey: "",
            allAccounts: [],
          },
          settings: {
            networkDetails: MAINNET_NETWORK_DETAILS,
            networksList: DEFAULT_NETWORKS,
          },
        }}
      >
        <ReactRouterDom.Routes>
          <ReactRouterDom.Route path={ROUTES.account} element={<Account />} />
          <ReactRouterDom.Route
            path={ROUTES.welcome}
            element={<div data-testid="rerouted" />}
          />
        </ReactRouterDom.Routes>
      </Wrapper>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("rerouted")).toBeInTheDocument();
    });
    accountDataSpy.mockRestore();
  });

  it("hands onboarding to a tab and closes the window for real when the re-route needs a tab", async () => {
    const accountDataSpy = jest
      .spyOn(AccountDataHooks, "useGetAccountData")
      .mockReturnValue({
        state: {
          state: RequestState.SUCCESS,
          data: {
            type: AppDataType.REROUTE,
            shouldOpenTab: true,
            routeTarget: ROUTES.welcome,
          },
          error: null,
        },
        fetchData: jest.fn(),
        refreshAppData: jest.fn(),
        refreshBalances: jest.fn(),
        refreshPositionData: jest.fn(),
      });
    // In the sidebar a plain window.close() navigates home, which would run
    // this hand-off again, so it must not be the call that closes the window.
    const windowCloseSpy = jest
      .spyOn(window, "close")
      .mockImplementation(() => undefined);

    render(
      <Wrapper
        routes={[ROUTES.account]}
        state={{
          auth: {
            error: null,
            applicationState: ApplicationState.APPLICATION_STARTED,
            publicKey: "",
            allAccounts: [],
          },
          settings: {
            networkDetails: MAINNET_NETWORK_DETAILS,
            networksList: DEFAULT_NETWORKS,
          },
        }}
      >
        <ReactRouterDom.Routes>
          <ReactRouterDom.Route path={ROUTES.account} element={<Account />} />
          <ReactRouterDom.Route
            path={ROUTES.welcome}
            element={<div data-testid="rerouted" />}
          />
        </ReactRouterDom.Routes>
      </Wrapper>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("rerouted")).toBeInTheDocument();
    });
    expect(openTab).toHaveBeenCalledWith(newTabHref(ROUTES.welcome));
    expect(closeWindow).toHaveBeenCalled();
    expect(windowCloseSpy).not.toHaveBeenCalled();
    windowCloseSpy.mockRestore();
    accountDataSpy.mockRestore();
  });

  describe("Firefox data consent prompt", () => {
    const renderHome = (applicationState: APPLICATION_STATE) => {
      jest.spyOn(ApiInternal, "loadAccount").mockImplementation(() =>
        Promise.resolve({
          hasPrivateKey: true,
          publicKey: TEST_PUBLIC_KEY,
          applicationState,
          allAccounts: mockAccounts,
          bipPath: "bip-path",
          tokenIdList: [],
        }),
      );
      render(
        <Wrapper
          routes={[ROUTES.account]}
          state={{
            auth: {
              error: null,
              applicationState,
              publicKey: TEST_PUBLIC_KEY,
              allAccounts: mockAccounts,
            },
            settings: {
              networkDetails: TESTNET_NETWORK_DETAILS,
              networksList: DEFAULT_NETWORKS,
              hiddenAssets: {},
              dataCollectionGrants: {
                status: "supported",
                technical: false,
                personal: false,
              },
            },
          }}
        >
          <Account />
        </Wrapper>,
      );
    };

    it("is claimed once Home has loaded a set-up wallet", async () => {
      const claim = jest
        .spyOn(ApiInternal, "claimDataConsentPrompt")
        .mockResolvedValue(false);
      renderHome(APPLICATION_STATE.MNEMONIC_PHRASE_CONFIRMED);

      await waitFor(() => expect(claim).toHaveBeenCalledTimes(1));
      claim.mockRestore();
    });

    it("isn't claimed for a wallet that is still being set up", async () => {
      const mockReRoute = jest
        .spyOn(RouteHelpers, "reRouteOnboarding")
        .mockImplementation(jest.fn());
      const claim = jest
        .spyOn(ApiInternal, "claimDataConsentPrompt")
        .mockResolvedValue(true);
      renderHome(APPLICATION_STATE.PASSWORD_CREATED);

      await waitFor(() => expect(mockReRoute).toHaveBeenCalled());
      expect(claim).not.toHaveBeenCalled();
      claim.mockRestore();
      mockReRoute.mockRestore();
    });
  });
});
