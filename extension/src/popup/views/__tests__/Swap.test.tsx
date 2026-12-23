import React from "react";
import {
  render,
  waitFor,
  fireEvent,
  screen,
  within,
} from "@testing-library/react";

import * as ApiInternal from "@shared/api/internal";
import * as UseNetworkFees from "popup/helpers/useNetworkFees";
import * as BlockaidHelpers from "popup/helpers/blockaid";
import { initialState as transactionSubmissionInitialState } from "popup/ducks/transactionSubmission";
import {
  TESTNET_NETWORK_DETAILS,
  DEFAULT_NETWORKS,
} from "@shared/constants/stellar";
import BigNumber from "bignumber.js";

import {
  APPLICATION_STATE,
  APPLICATION_STATE as ApplicationState,
} from "@shared/constants/applicationState";
import { ROUTES } from "popup/constants/routes";
import { Swap } from "popup/views/Swap";

import { Wrapper, mockAccounts } from "../../__testHelpers__";
import * as GetIconHelper from "@shared/api/helpers/getIconUrlFromIssuer";
import { SettingsState } from "@shared/api/types";
import { DEFAULT_ASSETS_LISTS } from "@shared/constants/soroban/asset-list";
import { DEFAULT_AUTO_LOCK_TIMEOUT_MINUTES } from "@shared/constants/autoLock";

export const swapMockBalances = {
  balances: {
    "USDC:GCK3D3V2XNLLKRFGFFFDEJXA4O2J4X36HET2FE446AV3M4U7DPHO3PEM": {
      token: {
        code: "USDC",
        issuer: {
          key: "GCK3D3V2XNLLKRFGFFFDEJXA4O2J4X36HET2FE446AV3M4U7DPHO3PEM",
        },
      },
      total: new BigNumber("111"),
      available: new BigNumber("111"),
    },
    native: {
      token: { type: "native", code: "XLM" },
      total: new BigNumber("222"),
      available: new BigNumber("222"),
    },
    "SRT:GCDNJUBQSX7AJWLJACMJ7I4BC3Z47BQUTMHEICZLE6MU4KQBRYG5JY6B": {
      token: {
        code: "SRT",
        issuer: {
          key: "GCDNJUBQSX7AJWLJACMJ7I4BC3Z47BQUTMHEICZLE6MU4KQBRYG5JY6B",
        },
      },
      total: new BigNumber("333"),
      available: new BigNumber("333"),
    },
  } as any,
  isFunded: true,
  subentryCount: 1,
};

const swapMaliciousMockBalances = {
  balances: {
    "USDC:GCK3D3V2XNLLKRFGFFFDEJXA4O2J4X36HET2FE446AV3M4U7DPHO3PEM": {
      token: {
        code: "USDC",
        issuer: {
          key: "GCK3D3V2XNLLKRFGFFFDEJXA4O2J4X36HET2FE446AV3M4U7DPHO3PEM",
        },
      },
      total: new BigNumber("111"),
      available: new BigNumber("111"),
      blockaidData: {
        result_type: "Spam",
        features: [{ description: "" }],
      },
    },
    native: {
      token: { type: "native", code: "XLM" },
      total: new BigNumber("222"),
      available: new BigNumber("222"),
    },
    "SRT:GCDNJUBQSX7AJWLJACMJ7I4BC3Z47BQUTMHEICZLE6MU4KQBRYG5JY6B": {
      token: {
        code: "SRT",
        issuer: {
          key: "GCDNJUBQSX7AJWLJACMJ7I4BC3Z47BQUTMHEICZLE6MU4KQBRYG5JY6B",
        },
      },
      total: new BigNumber("333"),
      available: new BigNumber("333"),
    },
  } as any,
  isFunded: true,
  subentryCount: 1,
};
vi.spyOn(ApiInternal, "getHiddenAssets").mockImplementation(() =>
  Promise.resolve({ hiddenAssets: {}, networkName: "", error: "" }),
);

vi.spyOn(ApiInternal, "getAccountBalances").mockImplementation(() =>
  Promise.resolve(swapMockBalances),
);

vi.spyOn(ApiInternal, "getAssetIcons").mockImplementation(() =>
  Promise.resolve({}),
);

vi.spyOn(ApiInternal, "getAccountHistory").mockImplementation(() =>
  Promise.resolve([]),
);

vi.spyOn(GetIconHelper, "getIconUrlFromIssuer").mockImplementation(() =>
  Promise.resolve("icon_url"),
);

vi.spyOn(ApiInternal, "signFreighterTransaction").mockImplementation(() =>
  Promise.resolve({
    signedTransaction:
      "AAAAAgAAAADaBSz5rQFDZHNdV8//w/Yiy11vE1ZxGJ8QD8j7HUtNEwAAAGQAAAAAAAAAAQAAAAEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAQAAAADaBSz5rQFDZHNdV8//w/Yiy11vE1ZxGJ8QD8j7HUtNEwAAAAAAAAAAAvrwgAAAAAAAAAABHUtNEwAAAEBY/jSiXJNsA2NpiXrOi6Ll6RiIY7v8QZEEZviM8HmmzeI4FBP9wGZm7YMorQue+DK9KI5BEXDt3hi0VOA9gD8A",
  }),
);

vi.spyOn(UseNetworkFees, "useNetworkFees").mockImplementation(() => ({
  recommendedFee: "0.00001",
  networkCongestion: UseNetworkFees.NetworkCongestion.MEDIUM,
  fetchData: () => Promise.resolve({ recommendedFee: "00.1" }),
  isLoading: false,
}));

vi.spyOn(BlockaidHelpers, "useScanTx").mockImplementation(() => {
  return {
    scanTx: () => Promise.resolve(null),
    isLoading: false,
    setLoading: () => {},
    data: null,
    error: null,
  };
});

vi.spyOn(ApiInternal, "loadAccount").mockImplementation(() =>
  Promise.resolve({
    hasPrivateKey: true,
    publicKey: "G1",
    applicationState: APPLICATION_STATE.MNEMONIC_PHRASE_CONFIRMED,
    allAccounts: mockAccounts,
    bipPath: "bip-path",
    tokenIdList: [],
  }),
);

vi.spyOn(ApiInternal, "loadSettings").mockImplementation(() =>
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

vi.mock("popup/helpers/horizonGetBestPath", () => ({
  get horizonGetBestPath() {
    return vi.fn(() => ({
      path: [
        {
          asset_code: "TEST",
          asset_issuer:
            "GCQQKT67XY6N2GTAH3D2Q3AGKYYC6TD33AL2Y36HYT6PKI2SLWDHAYYM",
          asset_type: "credit_alphanum4",
        },
      ],
      source_amount: "20",
      source_asset_type: "credit_alphanum4",
      source_asset_code: "XLM",
      source_asset_issuer: "native",
      destination_amount: "10",
      destination_asset_type: "credit_alphanum4",
      destination_asset_code: "USDC",
      destination_asset_issuer:
        "GCK3D3V2XNLLKRFGFFFDEJXA4O2J4X36HET2FE446AV3M4U7DPHO3PEM",
    }));
  },
}));

vi.mock("lodash/debounce", () => ({ default: vi.fn((fn) => fn) }));

vi.mock("stellar-sdk", async () => {
  const original =
    await vi.importActual<typeof import("stellar-sdk")>("stellar-sdk");
  return {
    Asset: original.Asset,
    BASE_FEE: original.BASE_FEE,
    Operation: original.Operation,
    TransactionBuilder: original.TransactionBuilder,
    Networks: original.Networks,
    Horizon: {
      Server: class {
        loadAccount() {
          return {
            sequenceNumber: () => 1,
            accountId: () => publicKey,
            incrementSequenceNumber: () => {},
          };
        }
      },
    },
    rpc: original.rpc,
  };
});

const publicKey = vi.hoisted(
  () => "GCXRLIZUQNZ3YYJDGX6Z445P7FG5WXT7UILBO5CFIYYM7Z7YTIOELC6O",
);

describe.skip("Swap", () => {
  beforeEach(() => {
    vi.spyOn(global, "fetch").mockImplementation(() =>
      Promise.resolve({
        ok: true,
        json: async () => ({}),
      } as any),
    );
  });

  afterEach(() => {});

  afterAll(() => {
    vi.clearAllMocks();
  });

  it("renders swap view initial state", async () => {
    render(
      <Wrapper
        routes={["/amount"]}
        state={{
          auth: {
            error: null,
            applicationState: ApplicationState.PASSWORD_CREATED,
            publicKey,
            allAccounts: mockAccounts,
            hasPrivateKey: true,
          },
          settings: {
            networkDetails: TESTNET_NETWORK_DETAILS,
            networksList: DEFAULT_NETWORKS,
            hiddenAssets: {},
          },
        }}
      >
        <Swap />
      </Wrapper>,
    );

    await waitFor(() => screen.getByTestId("AppHeaderPageTitle"));
    expect(screen.getByTestId("AppHeaderPageTitle")).toBeDefined();

    await waitFor(() => {
      expect(screen.getByTestId("AppHeaderPageSubtitle")).not.toHaveTextContent(
        "0 XLM available",
      );
    });

    expect(screen.getByTestId("AppHeaderPageSubtitle")).toHaveTextContent(
      "220.49999 XLM available",
    );
    expect(screen.getByTestId("send-amount-amount-input")).toHaveValue("0");

    const assetSelects = screen.getAllByTestId("AssetSelect");
    const sourceAsset = assetSelects[0];
    const destinationAsset = assetSelects[1];

    expect(
      within(sourceAsset).getByTestId("AssetSelectSourceLabel"),
    ).toHaveTextContent("From");
    expect(
      within(sourceAsset).getByTestId("AssetSelectSourceCode"),
    ).toHaveTextContent("XLM");

    expect(
      within(destinationAsset).getByTestId("AssetSelectSourceLabel"),
    ).toHaveTextContent("To");
    expect(
      within(destinationAsset).getByTestId("AssetSelectSourceCode"),
    ).toHaveTextContent("USDC");
    expect(screen.getByTestId("send-amount-btn-continue")).toBeDisabled();
  });

  it("renders swap view with malicious asset", async () => {
    vi.spyOn(ApiInternal, "getAccountBalances").mockImplementation(() =>
      Promise.resolve(swapMaliciousMockBalances),
    );

    vi.spyOn(ApiInternal, "getAssetIcons").mockImplementation(() =>
      Promise.resolve({}),
    );

    render(
      <Wrapper
        routes={[ROUTES.swap]}
        state={{
          auth: {
            error: null,
            applicationState: ApplicationState.PASSWORD_CREATED,
            publicKey,
            allAccounts: mockAccounts,
            hasPrivateKey: true,
          },
          settings: {
            networkDetails: TESTNET_NETWORK_DETAILS,
            networksList: DEFAULT_NETWORKS,
          },
        }}
      >
        <Swap />
      </Wrapper>,
    );

    await waitFor(() => screen.getByTestId("AppHeaderPageTitle"));
    expect(screen.getByTestId("AppHeaderPageTitle")).toBeDefined();

    expect(screen.getByTestId("AppHeaderPageTitle")).toHaveTextContent(
      "Swap XLM",
    );

    await waitFor(() => {
      expect(screen.getByTestId("AppHeaderPageSubtitle")).not.toHaveTextContent(
        "0 XLM available",
      );
    });

    expect(screen.getByTestId("AppHeaderPageSubtitle")).toHaveTextContent(
      "220.49999 XLM available",
    );
    expect(screen.getByTestId("send-amount-amount-input")).toHaveValue("0");

    const assetSelects = screen.getAllByTestId("AssetSelect");
    const sourceAsset = assetSelects[0];
    const destinationAsset = assetSelects[1];

    expect(
      within(sourceAsset).getByTestId("AssetSelectSourceLabel"),
    ).toHaveTextContent("From");
    expect(
      within(sourceAsset).getByTestId("AssetSelectSourceCode"),
    ).toHaveTextContent("XLM");

    expect(
      within(destinationAsset).getByTestId("AssetSelectSourceLabel"),
    ).toHaveTextContent("To");
    expect(
      within(destinationAsset).getByTestId("AssetSelectSourceCode"),
    ).toHaveTextContent("USDC");
    expect(destinationAsset).toContainElement(
      screen.getByTestId("ScamAssetIcon"),
    );
    expect(screen.getByTestId("send-amount-btn-continue")).toBeDisabled();
  });

  it("set max amount", async () => {
    render(
      <Wrapper
        routes={[ROUTES.swap]}
        state={{
          auth: {
            error: null,
            applicationState: ApplicationState.PASSWORD_CREATED,
            publicKey,
            allAccounts: mockAccounts,
            hasPrivateKey: true,
          },
          settings: {
            networkDetails: TESTNET_NETWORK_DETAILS,
            networksList: DEFAULT_NETWORKS,
          },
        }}
      >
        <Swap />
      </Wrapper>,
    );

    await waitFor(() => screen.getByTestId("AppHeaderPageTitle"));
    expect(screen.getByTestId("AppHeaderPageTitle")).toBeDefined();

    const setMaxButton = screen.getByTestId("SendAmountSetMax");

    await waitFor(async () => {
      expect(setMaxButton).toBeInTheDocument();
      fireEvent.click(setMaxButton);

      await waitFor(() => {
        expect(
          screen.getByTestId("send-amount-amount-input"),
        ).not.toHaveTextContent("0");
      });

      expect(screen.getByTestId("send-amount-amount-input")).toHaveValue(
        "220.49999",
      );
    });

    expect(await screen.findByTestId("SendAmountRate")).toHaveTextContent(
      "1 XLM ≈ 0.0453515 USDC",
    );
  });

  it("swap custom amount", async () => {
    vi.spyOn(ApiInternal, "getAccountBalances").mockImplementation(() =>
      Promise.resolve(swapMockBalances),
    );

    render(
      <Wrapper
        routes={[ROUTES.swap]}
        state={{
          auth: {
            error: null,
            applicationState: ApplicationState.PASSWORD_CREATED,
            publicKey,
            allAccounts: mockAccounts,
            hasPrivateKey: true,
          },
          settings: {
            networkDetails: TESTNET_NETWORK_DETAILS,
            networksList: DEFAULT_NETWORKS,
          },
          transactionSubmission: {
            ...transactionSubmissionInitialState,
            transactionData: {
              ...transactionSubmissionInitialState.transactionData,
            },
            accountBalances: swapMockBalances,
          },
        }}
      >
        <Swap />
      </Wrapper>,
    );

    await waitFor(() => screen.getByTestId("AppHeaderPageTitle"));
    expect(screen.getByTestId("AppHeaderPageTitle")).toBeDefined();

    const amountInput = screen.getByTestId("send-amount-amount-input");

    await waitFor(() => {
      expect(screen.getByTestId("AppHeaderPageTitle")).toBeDefined();
    });

    await waitFor(async () => {
      fireEvent.change(amountInput, { target: { value: "20" } });
      expect(screen.getByTestId("send-amount-amount-input")).not.toHaveValue(
        "0",
      );
    });
    expect(screen.getByTestId("send-amount-amount-input")).toHaveValue("20");

    // Loader is flakey in CI
    // expect(await screen.findByTestId("SendAmountRateLoader")).toBeVisible();
    expect(await screen.findByTestId("SendAmountRate")).toHaveTextContent(
      "1 XLM ≈ 0.5000000 USDC",
    );

    const assetSelects = screen.getAllByTestId("AssetSelect");
    const sourceAsset = assetSelects[0];
    const destinationAsset = assetSelects[1];

    expect(
      within(sourceAsset).getByTestId("AssetSelectSourceAmount"),
    ).toHaveTextContent("20 XLM");
    expect(
      within(destinationAsset).getByTestId("AssetSelectSourceAmount"),
    ).toHaveTextContent("10 USDC");

    await waitFor(async () => {
      const continueButton = screen.getByTestId("send-amount-btn-continue");
      expect(continueButton).toBeEnabled();
      expect(continueButton).toBeInTheDocument();
      fireEvent.click(continueButton);
    });

    // Swap Settings view
    await waitFor(() => {
      expect(screen.getByTestId("AppHeaderPageTitle")).toHaveTextContent(
        "Swap Settings",
      );
      expect(
        screen.getByTestId("SendSettingsTransactionFee"),
      ).toHaveTextContent("0.00001 XLM");
      expect(
        screen.getByTestId("SendSettingsAllowedSlippage"),
      ).toHaveTextContent("1%");
    });

    await waitFor(async () => {
      const reviewSwapButton = screen.getByTestId("send-settings-btn-continue");
      expect(reviewSwapButton).toBeEnabled();
      expect(reviewSwapButton).toBeInTheDocument();
      fireEvent.click(reviewSwapButton);
    });

    // Confirm Swap view
    await waitFor(() => screen.getByTestId("AppHeaderPageTitle"));
    expect(screen.getByTestId("AppHeaderPageTitle")).toBeDefined();
    await waitFor(() => {
      expect(screen.getByTestId("AppHeaderPageTitle")).toHaveTextContent(
        "Confirm Swap",
      );
      expect(
        screen.getByTestId("TransactionDetailsAssetSource"),
      ).toHaveTextContent("20 XLM");
      expect(
        screen.getByTestId("TransactionDetailsAssetDestination"),
      ).toHaveTextContent("10 USDC");
      expect(
        screen.getByTestId("TransactionDetailsConversionRate"),
      ).toHaveTextContent("1 XLM / 0.50 USDC");
      expect(
        screen.getByTestId("TransactionDetailsTransactionFee"),
      ).toHaveTextContent("0.00001 XLM");
      expect(
        screen.getByTestId("TransactionDetailsMinimumReceived"),
      ).toHaveTextContent("9.9 USDC");
    });

    await waitFor(async () => {
      const swapButton = screen.getByTestId("transaction-details-btn-send");
      expect(swapButton).toBeEnabled();
      await waitFor(() => {
        expect(swapButton).toBeInTheDocument();
        fireEvent.click(swapButton);
      });
    });

    // Swap success view
    await waitFor(() => {
      screen.getByTestId("AppHeaderPageTitle");
      expect(screen.getByTestId("AppHeaderPageTitle")).toHaveTextContent(
        "Successfully swapped",
      );
      expect(screen.getByTestId("SubmitResultAmount")).toHaveTextContent(
        "20 XLM",
      );
      expect(screen.getByTestId("SubmitResultSource")).toHaveTextContent("XLM");
      expect(screen.getByTestId("SubmitResultDestination")).toHaveTextContent(
        "USDC",
      );
    });

    await waitFor(async () => {
      const viewDetailsButton = screen.getByTestId("SubmitResultDetailsButton");
      expect(viewDetailsButton).toBeEnabled();
      expect(viewDetailsButton).toBeInTheDocument();
      fireEvent.click(viewDetailsButton);
    });

    // Swap details view
    await waitFor(() => {
      screen.getByTestId("AppHeaderPageTitle");
      expect(screen.getByTestId("AppHeaderPageTitle")).toHaveTextContent(
        "Swapped",
      );
      expect(
        screen.getByTestId("TransactionDetailsAssetSource"),
      ).toHaveTextContent("20 XLM");
      expect(
        screen.getByTestId("TransactionDetailsAssetDestination"),
      ).toHaveTextContent("10 USDC");
      expect(
        screen.getByTestId("TransactionDetailsConversionRate"),
      ).toHaveTextContent("1 XLM / 0.50 USDC");
      expect(
        screen.getByTestId("TransactionDetailsTransactionFee"),
      ).toHaveTextContent("0.00001 XLM");
      expect(
        screen.getByTestId("TransactionDetailsMinimumReceived"),
      ).toHaveTextContent("9.9 USDC");
    });
  });

  describe("Query parameters", () => {
    it("pre-populates source asset from query params", async () => {
      const testAsset =
        "USDC:GCK3D3V2XNLLKRFGFFFDEJXA4O2J4X36HET2FE446AV3M4U7DPHO3PEM";
      render(
        <Wrapper
          routes={[`${ROUTES.swap}?source_asset=${testAsset}`]}
          state={{
            auth: {
              error: null,
              applicationState: ApplicationState.PASSWORD_CREATED,
              publicKey,
              allAccounts: mockAccounts,
              hasPrivateKey: true,
            },
            settings: {
              networkDetails: TESTNET_NETWORK_DETAILS,
              networksList: DEFAULT_NETWORKS,
            },
            transactionSubmission: {
              ...transactionSubmissionInitialState,
              accountBalances: swapMockBalances,
            },
          }}
        >
          <Swap />
        </Wrapper>,
      );

      await waitFor(() => {
        expect(screen.getByTestId("send-amount-amount-input")).toBeDefined();
      });

      // Should show USDC in source asset tile
      const srcTile = screen.getByTestId("swap-src-asset-tile");
      expect(within(srcTile).getByText("USDC")).toBeDefined();
    });

    it("pre-populates destination asset from query params", async () => {
      const testAsset =
        "SRT:GCDNJUBQSX7AJWLJACMJ7I4BC3Z47BQUTMHEICZLE6MU4KQBRYG5JY6B";
      render(
        <Wrapper
          routes={[`${ROUTES.swap}?destination_asset=${testAsset}`]}
          state={{
            auth: {
              error: null,
              applicationState: ApplicationState.PASSWORD_CREATED,
              publicKey,
              allAccounts: mockAccounts,
              hasPrivateKey: true,
            },
            settings: {
              networkDetails: TESTNET_NETWORK_DETAILS,
              networksList: DEFAULT_NETWORKS,
            },
            transactionSubmission: {
              ...transactionSubmissionInitialState,
              accountBalances: swapMockBalances,
            },
          }}
        >
          <Swap />
        </Wrapper>,
      );

      await waitFor(() => {
        expect(screen.getByTestId("send-amount-amount-input")).toBeDefined();
      });

      // Should show SRT in destination asset tile
      const dstTile = screen.getByTestId("swap-dst-asset-tile");
      expect(within(dstTile).getByText("SRT")).toBeDefined();
    });

    it("pre-populates both assets from query params", async () => {
      const sourceAsset =
        "USDC:GCK3D3V2XNLLKRFGFFFDEJXA4O2J4X36HET2FE446AV3M4U7DPHO3PEM";
      const destAsset =
        "SRT:GCDNJUBQSX7AJWLJACMJ7I4BC3Z47BQUTMHEICZLE6MU4KQBRYG5JY6B";
      render(
        <Wrapper
          routes={[
            `${ROUTES.swap}?source_asset=${sourceAsset}&destination_asset=${destAsset}`,
          ]}
          state={{
            auth: {
              error: null,
              applicationState: ApplicationState.PASSWORD_CREATED,
              publicKey,
              allAccounts: mockAccounts,
              hasPrivateKey: true,
            },
            settings: {
              networkDetails: TESTNET_NETWORK_DETAILS,
              networksList: DEFAULT_NETWORKS,
            },
            transactionSubmission: {
              ...transactionSubmissionInitialState,
              accountBalances: swapMockBalances,
            },
          }}
        >
          <Swap />
        </Wrapper>,
      );

      await waitFor(() => {
        expect(screen.getByTestId("send-amount-amount-input")).toBeDefined();
      });

      // Should show both assets in their respective tiles
      const srcTile = screen.getByTestId("swap-src-asset-tile");
      expect(within(srcTile).getByText("USDC")).toBeDefined();

      const dstTile = screen.getByTestId("swap-dst-asset-tile");
      expect(within(dstTile).getByText("SRT")).toBeDefined();
    });

    it("defaults to native (XLM) when no source_asset param", async () => {
      render(
        <Wrapper
          routes={[ROUTES.swap]}
          state={{
            auth: {
              error: null,
              applicationState: ApplicationState.PASSWORD_CREATED,
              publicKey,
              allAccounts: mockAccounts,
              hasPrivateKey: true,
            },
            settings: {
              networkDetails: TESTNET_NETWORK_DETAILS,
              networksList: DEFAULT_NETWORKS,
            },
            transactionSubmission: {
              ...transactionSubmissionInitialState,
              accountBalances: swapMockBalances,
            },
          }}
        >
          <Swap />
        </Wrapper>,
      );

      await waitFor(() => {
        expect(screen.getByTestId("send-amount-amount-input")).toBeDefined();
      });

      // Should show XLM as default source asset
      const srcTile = screen.getByTestId("swap-src-asset-tile");
      expect(within(srcTile).getByText("XLM")).toBeDefined();
    });

    it("shows empty state when no destination_asset param", async () => {
      render(
        <Wrapper
          routes={[ROUTES.swap]}
          state={{
            auth: {
              error: null,
              applicationState: ApplicationState.PASSWORD_CREATED,
              publicKey,
              allAccounts: mockAccounts,
              hasPrivateKey: true,
            },
            settings: {
              networkDetails: TESTNET_NETWORK_DETAILS,
              networksList: DEFAULT_NETWORKS,
            },
            transactionSubmission: {
              ...transactionSubmissionInitialState,
              accountBalances: swapMockBalances,
            },
          }}
        >
          <Swap />
        </Wrapper>,
      );

      await waitFor(() => {
        expect(screen.getByTestId("send-amount-amount-input")).toBeDefined();
      });

      // Should show empty state text in destination tile
      const dstTile = screen.getByTestId("swap-dst-asset-tile");
      expect(within(dstTile).getByText("Choose asset")).toBeDefined();
    });

    it("falls back to native when source_asset is invalid", async () => {
      const invalidAsset = "INVALID_FORMAT";
      render(
        <Wrapper
          routes={[`${ROUTES.swap}?source_asset=${invalidAsset}`]}
          state={{
            auth: {
              error: null,
              applicationState: ApplicationState.PASSWORD_CREATED,
              publicKey,
              allAccounts: mockAccounts,
              hasPrivateKey: true,
            },
            settings: {
              networkDetails: TESTNET_NETWORK_DETAILS,
              networksList: DEFAULT_NETWORKS,
            },
            transactionSubmission: {
              ...transactionSubmissionInitialState,
              accountBalances: swapMockBalances,
            },
          }}
        >
          <Swap />
        </Wrapper>,
      );

      await waitFor(() => {
        expect(screen.getByTestId("send-amount-amount-input")).toBeDefined();
      });

      // Should default to XLM since source asset is invalid
      const srcTile = screen.getByTestId("swap-src-asset-tile");
      expect(within(srcTile).getByText("XLM")).toBeDefined();
    });

    it("falls back to native when source_asset is empty", async () => {
      render(
        <Wrapper
          routes={[`${ROUTES.swap}?source_asset=`]}
          state={{
            auth: {
              error: null,
              applicationState: ApplicationState.PASSWORD_CREATED,
              publicKey,
              allAccounts: mockAccounts,
              hasPrivateKey: true,
            },
            settings: {
              networkDetails: TESTNET_NETWORK_DETAILS,
              networksList: DEFAULT_NETWORKS,
            },
            transactionSubmission: {
              ...transactionSubmissionInitialState,
              accountBalances: swapMockBalances,
            },
          }}
        >
          <Swap />
        </Wrapper>,
      );

      await waitFor(() => {
        expect(screen.getByTestId("send-amount-amount-input")).toBeDefined();
      });

      // Should default to XLM since source asset is empty
      const srcTile = screen.getByTestId("swap-src-asset-tile");
      expect(within(srcTile).getByText("XLM")).toBeDefined();
    });

    it("ignores invalid destination_asset query param", async () => {
      const invalidAsset = "MALFORMED:";
      render(
        <Wrapper
          routes={[`${ROUTES.swap}?destination_asset=${invalidAsset}`]}
          state={{
            auth: {
              error: null,
              applicationState: ApplicationState.PASSWORD_CREATED,
              publicKey,
              allAccounts: mockAccounts,
              hasPrivateKey: true,
            },
            settings: {
              networkDetails: TESTNET_NETWORK_DETAILS,
              networksList: DEFAULT_NETWORKS,
            },
            transactionSubmission: {
              ...transactionSubmissionInitialState,
              accountBalances: swapMockBalances,
            },
          }}
        >
          <Swap />
        </Wrapper>,
      );

      await waitFor(() => {
        expect(screen.getByTestId("send-amount-amount-input")).toBeDefined();
      });

      // Should show empty destination asset state since param is invalid
      const dstTile = screen.getByTestId("swap-dst-asset-tile");
      expect(within(dstTile).getByText("Choose asset")).toBeDefined();
    });

    it("handles valid source_asset but invalid destination_asset", async () => {
      const validSource =
        "USDC:GCK3D3V2XNLLKRFGFFFDEJXA4O2J4X36HET2FE446AV3M4U7DPHO3PEM";
      const invalidDest = "BAD_FORMAT";
      render(
        <Wrapper
          routes={[
            `${ROUTES.swap}?source_asset=${validSource}&destination_asset=${invalidDest}`,
          ]}
          state={{
            auth: {
              error: null,
              applicationState: ApplicationState.PASSWORD_CREATED,
              publicKey,
              allAccounts: mockAccounts,
              hasPrivateKey: true,
            },
            settings: {
              networkDetails: TESTNET_NETWORK_DETAILS,
              networksList: DEFAULT_NETWORKS,
            },
            transactionSubmission: {
              ...transactionSubmissionInitialState,
              accountBalances: swapMockBalances,
            },
          }}
        >
          <Swap />
        </Wrapper>,
      );

      await waitFor(() => {
        expect(screen.getByTestId("send-amount-amount-input")).toBeDefined();
      });

      // Should use valid source asset
      const srcTile = screen.getByTestId("swap-src-asset-tile");
      expect(within(srcTile).getByText("USDC")).toBeDefined();

      // Should ignore invalid destination and show empty state
      const dstTile = screen.getByTestId("swap-dst-asset-tile");
      expect(within(dstTile).getByText("Choose asset")).toBeDefined();
    });

    it("handles both invalid source and destination assets", async () => {
      const invalidSource = "INVALID_SRC";
      const invalidDest = "INVALID_DST";
      render(
        <Wrapper
          routes={[
            `${ROUTES.swap}?source_asset=${invalidSource}&destination_asset=${invalidDest}`,
          ]}
          state={{
            auth: {
              error: null,
              applicationState: ApplicationState.PASSWORD_CREATED,
              publicKey,
              allAccounts: mockAccounts,
              hasPrivateKey: true,
            },
            settings: {
              networkDetails: TESTNET_NETWORK_DETAILS,
              networksList: DEFAULT_NETWORKS,
            },
            transactionSubmission: {
              ...transactionSubmissionInitialState,
              accountBalances: swapMockBalances,
            },
          }}
        >
          <Swap />
        </Wrapper>,
      );

      await waitFor(() => {
        expect(screen.getByTestId("send-amount-amount-input")).toBeDefined();
      });

      // Should default source to XLM
      const srcTile = screen.getByTestId("swap-src-asset-tile");
      expect(within(srcTile).getByText("XLM")).toBeDefined();

      // Should show empty destination state
      const dstTile = screen.getByTestId("swap-dst-asset-tile");
      expect(within(dstTile).getByText("Choose asset")).toBeDefined();
    });
  });

  describe("Select a token button state", () => {
    it("Select a token button is enabled (opens the picker) when no destination token is selected", async () => {
      render(
        <Wrapper
          routes={[ROUTES.swap]}
          state={{
            auth: {
              error: null,
              applicationState: ApplicationState.PASSWORD_CREATED,
              publicKey,
              allAccounts: mockAccounts,
              hasPrivateKey: true,
            },
            settings: {
              networkDetails: TESTNET_NETWORK_DETAILS,
              networksList: DEFAULT_NETWORKS,
            },
            transactionSubmission: {
              ...transactionSubmissionInitialState,
              accountBalances: swapMockBalances,
            },
          }}
        >
          <Swap />
        </Wrapper>,
      );

      await waitFor(() => {
        expect(screen.getByTestId("send-amount-amount-input")).toBeDefined();
      });

      const continueButton = screen.getByTestId("swap-amount-btn-continue");
      expect(continueButton).toBeEnabled();
      expect(continueButton).toHaveTextContent("Select a token");
    });

    it("Button shows Review swap and is enabled when destination asset is selected and amount > 0", async () => {
      const testAsset =
        "SRT:GCDNJUBQSX7AJWLJACMJ7I4BC3Z47BQUTMHEICZLE6MU4KQBRYG5JY6B";
      render(
        <Wrapper
          routes={[`${ROUTES.swap}?destination_asset=${testAsset}`]}
          state={{
            auth: {
              error: null,
              applicationState: ApplicationState.PASSWORD_CREATED,
              publicKey,
              allAccounts: mockAccounts,
              hasPrivateKey: true,
            },
            settings: {
              networkDetails: TESTNET_NETWORK_DETAILS,
              networksList: DEFAULT_NETWORKS,
            },
            transactionSubmission: {
              ...transactionSubmissionInitialState,
              transactionData: {
                ...transactionSubmissionInitialState.transactionData,
                destinationAsset: testAsset,
              },
              accountBalances: swapMockBalances,
            },
          }}
        >
          <Swap />
        </Wrapper>,
      );

      await waitFor(() => {
        expect(screen.getByTestId("send-amount-amount-input")).toBeDefined();
      });

      const amountInput = screen.getByTestId("send-amount-amount-input");
      fireEvent.change(amountInput, { target: { value: "10" } });

      await waitFor(() => {
        const continueButton = screen.getByTestId("swap-amount-btn-continue");
        expect(continueButton).toBeEnabled();
        expect(continueButton).toHaveTextContent("Review swap");
      });
    });

    it("Button remains disabled with destination asset but zero amount", async () => {
      const testAsset =
        "SRT:GCDNJUBQSX7AJWLJACMJ7I4BC3Z47BQUTMHEICZLE6MU4KQBRYG5JY6B";
      render(
        <Wrapper
          routes={[`${ROUTES.swap}?destination_asset=${testAsset}`]}
          state={{
            auth: {
              error: null,
              applicationState: ApplicationState.PASSWORD_CREATED,
              publicKey,
              allAccounts: mockAccounts,
              hasPrivateKey: true,
            },
            settings: {
              networkDetails: TESTNET_NETWORK_DETAILS,
              networksList: DEFAULT_NETWORKS,
            },
            transactionSubmission: {
              ...transactionSubmissionInitialState,
              transactionData: {
                ...transactionSubmissionInitialState.transactionData,
                destinationAsset: testAsset,
              },
              accountBalances: swapMockBalances,
            },
          }}
        >
          <Swap />
        </Wrapper>,
      );

      await waitFor(() => {
        expect(screen.getByTestId("send-amount-amount-input")).toBeDefined();
      });

      const continueButton = screen.getByTestId("swap-amount-btn-continue");
      expect(continueButton).toBeDisabled();
    });
  });
});
