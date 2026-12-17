import { BrowserContext, Page } from "@playwright/test";
import {
  Account,
  Address,
  Asset,
  Contract,
  Networks,
  Operation,
  SorobanDataBuilder,
  Transaction,
  TransactionBuilder,
  XdrLargeInt,
  scValToNative,
  xdr,
} from "stellar-sdk";
import { USDC_TOKEN_ADDRESS, TEST_TOKEN_ADDRESS } from "./test-token";
import { BLEND_FIXED_POOL_IDS } from "@shared/constants/blend";
import { PUBLIC_SACS } from "@shared/api/__tests__/fixtures/sac";
import { NETWORKS } from "@shared/constants/stellar";

export const createAssetObject = (assetCode: string | null, issuer: string) => {
  if (!assetCode || assetCode === "XLM") {
    return {
      asset_type: "native",
      asset_code: null,
      asset_issuer: null,
    };
  }

  return {
    asset_type: assetCode.length > 4 ? "credit_alphanum12" : "credit_alphanum4",
    asset_code: assetCode,
    asset_issuer: issuer,
  };
};

export const STELLAR_EXPERT_ASSET_LIST_JSON = {
  name: "StellarExpert Top 50",
  provider: "StellarExpert",
  description:
    "Dynamically generated list based on technical asset metrics, including payments and trading volumes, interoperability, userbase, etc. Assets included in this list were not verified by StellarExpert team. StellarExpert is not affiliated with issuers, and does not endorse or advertise assets in the list. Assets reported for fraudulent activity removed from the list automatically.",
  version: "1.0",
  network: "testnet",
  feedback: "https://stellar.expert",
  assets: [
    {
      code: "USDC",
      issuer: "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
      contract: USDC_TOKEN_ADDRESS,
      name: "USDC",
      org: "unknown",
      domain: "centre.io",
      decimals: 7,
    },
  ],
};

export const stubUserNotification = async (context: BrowserContext) => {
  await context.route("*/**/user-notification", async (route) => {
    await route.fulfill({
      json: { enabled: false, message: "" },
    });
  });
};

export const stubFeatureFlags = async (context: BrowserContext) => {
  await context.route("*/**/feature-flags", async (route) => {
    await route.fulfill({
      json: { useSorobanPublic: true },
    });
  });
};

export const stubRpcHealth = async (context: BrowserContext) => {
  // rpc-health is a freighter-backend-v2 call made from the background
  // service worker (#2879), so it must be intercepted on the BrowserContext.
  // Without this stub an unreachable backend surfaces a "Soroban is
  // temporarily experiencing issues" toast that intercepts pointer events.
  await context.route("**/rpc-health**", async (route) => {
    await route.fulfill({
      json: { status: "healthy" },
    });
  });
};

export const stubSubscriptionAccount = async (context: BrowserContext) => {
  await context.route("*/**/subscription/account", async (route) => {
    await route.fulfill({
      json: { data: {}, error: null },
    });
  });
};

export const stubStellarAssetList = async (page: Page) => {
  await page.route("*/**/testnet/asset-list/**", async (route) => {
    await route.fulfill({ json: STELLAR_EXPERT_ASSET_LIST_JSON });
  });
};

// StellarExpert's asset list (search, and the swap picker's Popular list) is
// fetched through freighter-backend-v2's /assets/search from the background
// service worker, so these routes must be stubbed on the BrowserContext;
// page.route only sees the popup.
export const ASSET_SEARCH_ROUTE = "**/assets/search?*search=*";
export const TRENDING_ASSETS_ROUTE = "**/assets/search?*sort=volume7d*";
export const TESTNET_TRENDING_ASSETS_ROUTE =
  "**/assets/search?network=TESTNET&limit=50";

/** The backend's answer: StellarExpert's body, unchanged, under `data`. */
export const assetSearchResponse = (records: object[]) => ({
  json: { data: { _embedded: { records } } },
});

export const stubAssetSearch = async (page: Page | BrowserContext) => {
  const ctx = "context" in page ? page.context() : page;
  await ctx.route(ASSET_SEARCH_ROUTE, async (route) => {
    await route.fulfill(
      assetSearchResponse([
        {
          asset:
            "USDC-GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
          num_accounts: 1000,
          num_trades: 5000,
          num_liquidity_pools: 100,
          bidding_liabilities: "1000000",
          asking_liabilities: "2000000",
        },
      ]),
    );
  });
};

export const stubAssetSearchWithContractId = async (
  page: Page | BrowserContext,
) => {
  const ctx = "context" in page ? page.context() : page;
  await ctx.route(ASSET_SEARCH_ROUTE, async (route) => {
    await route.fulfill(
      assetSearchResponse([
        {
          asset:
            "USDC-GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
        },
        {
          asset: TEST_TOKEN_ADDRESS,
          code: "E2E",
          token_name: "E2E Token",
          decimals: 3,
          domain: "example.com",
          tomlInfo: {
            code: "E2E",
            // Use a different address than the token contract to match real
            // Stellar Expert responses where tomlInfo.issuer is the token
            // issuer, not the token contract itself.
            issuer: "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
            name: "E2E Token",
            image: "",
          },
        },
      ]),
    );
  });
};

export const stubHorizonAccounts = async (page: Page) => {
  await page.route("**/accounts/**", async (route) => {
    await route.fulfill({
      json: {
        id: "GDMDFPJPFH4Z2LLUCNNQT3HVQ2XU2TMZBA6OL37C752WCKU7JZO2S52R",
        account_id: "GDMDFPJPFH4Z2LLUCNNQT3HVQ2XU2TMZBA6OL37C752WCKU7JZO2S52R",
        sequence: "1234567890",
        subentry_count: 0,
        last_modified_ledger: 12345,
        balances: [
          {
            balance: "10000.0000000",
            asset_type: "native",
          },
        ],
        signers: [
          {
            weight: 1,
            key: "GDMDFPJPFH4Z2LLUCNNQT3HVQ2XU2TMZBA6OL37C752WCKU7JZO2S52R",
            type: "ed25519_public_key",
          },
        ],
        data: {},
        thresholds: {
          low_threshold: 0,
          med_threshold: 0,
          high_threshold: 0,
        },
      },
    });
  });
};

export const stubHorizonTransactions = async (page: Page) => {
  await page.route("**/horizon/**/transactions", async (route) => {
    if (route.request().method() === "POST") {
      await route.fulfill({
        json: {
          hash: "d7fc8d3f7b9e8c7d6f5a4b3c2d1e0f9a8b7c6d5e4f3a2b1c0d9e8f7a6b5c",
          ledger: 10000,
          envelope_xdr:
            "AAAAAgAAAABNGU5jYvjfSepLUbRF52FIw18Fm1F76RViTI0pjWF7VAAAAAAAAAQoAAAAAAAAAA==",
          result_xdr: "AAAAAAAAACgAAAAAAAAAA==",
        },
      });
    } else {
      await route.fulfill({
        json: {
          _embedded: { records: [] },
        },
      });
    }
  });
};

export const stubBackendSimulateTx = async (page: Page) => {
  await page.route("**/simulate-tx**", async (route) => {
    await route.fulfill({
      json: {
        preparedTransaction:
          "AAAAAgAAAABNGU5jYvjfSepLUbRF52FIw18Fm1F76RViTI0pjWF7VAAAAZAAAAABAAAAAAAAAAEAAAAAAAAAAAAAAAEAAAAAAAAABAAAAAAAAAAAAAA=",
        simulationResponse: {
          minResourceFee: "100",
          cost: {
            cpuInsns: "1000",
            memBytes: "1000",
          },
          latestLedger: "10000",
        },
      },
    });
  });
};

export const stubBackendSubmitTx = async (page: Page) => {
  await page.route("**/submit-tx**", async (route) => {
    await route.fulfill({
      json: {
        hash: "a7f2d8c9e1b4f3a6d5c8b7e9f1a2d3c4b5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0",
        ledger: 10000,
        envelope_xdr:
          "AAAAAgAAAABNGU5jYvjfSepLUbRF52FIw18Fm1F76RViTI0pjWF7VAAAAZAAAAABAAAAAAAAAAEAAAAAAAAAAAAAAAEAAAAAAAAABAAAAAAAAAAAAAA=",
        result_xdr: "AAAAAAAAAGQAAAAAAAAAAQAAAAAAAAABAAAAAAAAAAA=",
      },
    });
  });
};

export const stubStellarToml = async (page: Page) => {
  await page.route("**/.well-known/stellar.toml", async (route) => {
    await route.fulfill({
      body: `FEDERATION_SERVER="https://federation.lobstr.co"
NETWORK_PASSPHRASE="Test SDF Network ; September 2015"`,
      contentType: "text/plain",
    });
  });
};

export const stubFederation = async (page: Page) => {
  await page.route("**/federation**", async (route) => {
    await route.fulfill({
      json: {
        stellar_address: "freighter.pb*lobstr.co",
        account_id: "GBTYAFHGNZSTE4VBWZYAGB3SRGJEPTI5I4Y22KZ4JTVAN56LESB6JZOF",
      },
    });
  });
};

/**
 * Overrides the default federation stub to return a custom response.
 * Useful for testing SEP-0002 memo fields. Must be called inside stubOverrides
 * after loginToTestAccount has already registered the default routes.
 */
export const stubFederationWithMemo = async (
  page: Page,
  response: {
    account_id: string;
    memo?: string;
    memo_type?: string;
    stellar_address?: string;
  },
) => {
  await page.unroute("**/federation**");
  await page.route("**/federation**", async (route) => {
    await route.fulfill({ json: response });
  });
};

/**
 * Builds the v1 balance entry the indexer returns for a contract ID handed to
 * it as a `contract_ids` hint, shaped the way `injectLocalTokenBalances` builds
 * the same entry on the v2 path so both endpoints render identically.
 */
const contractHintBalance = (contractId: string) => {
  const { symbol, name, decimals } =
    contractId === TEST_TOKEN_ADDRESS
      ? { symbol: "E2E", name: "E2E Token", decimals: 3 }
      : { symbol: "native", name: "native", decimals: 7 };

  return {
    key: `${symbol}:${contractId}`,
    balance: {
      token: { code: symbol, issuer: { key: contractId } },
      contractId,
      symbol,
      name,
      decimals,
      // The hint exists precisely because the account holds no balance for the
      // token; the indexer still resolves and returns it at zero.
      total: "0",
      available: "0",
      blockaidData: undefined,
    },
  };
};

/**
 * Fulfils the v1 account-balances GET, merging in a balance for every
 * `contract_ids` query param the request carries. The real v1 backend resolves
 * those hints server-side, which is the only way a locally added contract token
 * reaches the balances view on v1 — the v2 path merges them client-side in
 * `injectLocalTokenBalances` instead. A stub that ignored them would make any
 * locally added token invisible whenever `use_balances_v2` is off.
 */
const fulfillV1Balances = async (
  route: Parameters<Parameters<Page["route"]>[1]>[0],
  json: { balances: { [key: string]: unknown } },
) => {
  const contractIds = new URL(route.request().url()).searchParams.getAll(
    "contract_ids",
  );

  const balances = { ...json.balances };
  for (const contractId of contractIds) {
    const { key, balance } = contractHintBalance(contractId);
    if (!balances[key]) {
      balances[key] = balance;
    }
  }

  await route.fulfill({ json: { ...json, balances } });
};

export const stubDefaultAccountBalances = async (page: Page) => {
  const json = {
    balances: {
      native: {
        token: {
          type: "native",
          code: "XLM",
        },
        total: "10000.0000000",
        available: "10000.0000000",
        sellingLiabilities: "0",
        buyingLiabilities: "0",
        minimumBalance: "1",
        blockaidData: {
          result_type: "Benign",
          malicious_score: "0.0",
          attack_types: {},
          chain: "stellar",
          address: "",
          metadata: {
            type: "",
          },
          fees: {},
          features: [],
          trading_limits: {},
          financial_stats: {},
        },
      },
    },
    isFunded: true,
    subentryCount: 0,
    error: {
      horizon: null,
      soroban: null,
    },
  };
  await page.route("**/account-balances/**", async (route) => {
    await fulfillV1Balances(route, json);
  });
  await stubAccountBalancesV2(page, json);
};

export const stubMercuryTransactions = async (page: Page) => {
  await page.route("**/transactions**", async (route) => {
    await route.fulfill({
      json: {
        _embedded: { records: [] },
      },
    });
  });
};

export const stubSorobanRpc = async (page: Page) => {
  await page.route("**/soroban/rpc/**", async (route) => {
    await route.fulfill({
      json: { jsonrpc: "2.0", id: "1", result: null },
    });
  });
};

export const stubBackendSettingsEndpoint = async (page: Page) => {
  await page.route("**/backend-settings", async (route) => {
    await route.fulfill({
      json: {
        isSorobanPublicEnabled: true,
        isRpcHealthy: true,
        userNotification: { enabled: false, message: "" },
      },
    });
  });
};

export const stubLedgerKeysAccounts = async (page: Page) => {
  await page.route("**/ledger-keys/accounts/**", async (route) => {
    await route.fulfill({
      json: {
        data: {},
        error: null,
      },
    });
  });
};

export const stubFriendbot = async (page: Page | BrowserContext) => {
  await page.route("**/friendbot**", async (route) => {
    const json = {
      hash: "d7fc8d3f7b9e8c7d6f5a4b3c2d1e0f9a8b7c6d5e4f3a2b1c0d9e8f7a6b5c",
      ledger: 10000,
      envelope_xdr:
        "AAAAAgAAAABNGU5jYvjfSepLUbRF52FIw18Fm1F76RViTI0pjWF7VAAAAAAAAAQoAAAAAAAAAAENQJiZNGU5jYvjfSepLUbRF52FIw18Fm1F76RViTI0pjWF7VAAACgDAAAAFQAAAAEAAAA=",
      result_xdr: "AAAAAAAAACgAAAAAAAAAAQAAAAAD6QAAAAAAAAAA",
    };
    await route.fulfill({ json });
  });
};

export const stubScanDapp = async (context: BrowserContext) => {
  await context.route("**/scan-dapp**", async (route) => {
    const json = {
      data: {
        status: "hit",
        url: "https://play.varialwallet.com/#/extension/playground/setAllowed",
        scan_start_time: "2025-07-04T08:58:59.350000",
        scan_end_time: "2025-07-04T09:02:37.766000",
        malicious_score: 0,
        is_reachable: true,
        is_web3_site: false,
        is_malicious: false,
        attack_types: {},
        network_operations: [
          "framer.com",
          "framerusercontent.com",
          "freighter.app",
          "googletagmanager.com",
          "w3.org",
        ],
        json_rpc_operations: [],
        contract_write: {
          contract_addresses: [],
          functions: {},
        },
        contract_read: {
          contract_addresses: [],
          functions: {},
        },
        modals: [],
      },
      error: null,
    };
    await route.fulfill({ json });
  });
};

/**
 * Stubs scan-dapp endpoint to return a malicious site response
 * This simulates when BlockAid detects the connecting site as malicious
 */
export const stubScanDappMalicious = async (context: BrowserContext) => {
  await context.route("**/scan-dapp**", async (route) => {
    const json = {
      data: {
        status: "hit",
        url: "https://play.varialwallet.com/#/extension/playground/setAllowed",
        scan_start_time: "2025-07-04T08:58:59.350000",
        scan_end_time: "2025-07-04T09:02:37.766000",
        malicious_score: 0.95,
        is_reachable: true,
        is_web3_site: true,
        is_malicious: true,
        attack_types: {
          malicious_sdk: {
            description:
              "A known piece of malicious code is embedded within the site.",
            score: 0.95,
          },
        },
        network_operations: ["evil.com"],
        json_rpc_operations: [],
        contract_write: {
          contract_addresses: [],
          functions: {},
        },
        contract_read: {
          contract_addresses: [],
          functions: {},
        },
        modals: [],
      },
      error: null,
    };
    await route.fulfill({ json });
  });
};

/**
 * Stubs scan-dapp endpoint to return an unable-to-scan response (null data)
 * This simulates when BlockAid cannot scan the connecting site
 */
export const stubScanDappUnableToScan = async (context: BrowserContext) => {
  await context.route("**/scan-dapp**", async (route) => {
    const json = {
      data: null,
      error: null,
    };
    await route.fulfill({ json });
  });
};

/**
 * Stubs scan-asset endpoint to return "unable to scan" response (null data)
 * This simulates when BlockAid cannot scan an asset
 */
export const stubScanAssetUnableToScan = async (
  page: Page | BrowserContext,
) => {
  await page.route("**/scan-asset**", async (route) => {
    const json = {
      data: null,
      error: null,
    };
    await route.fulfill({ json });
  });
};

/**
 * Stubs scan-tx endpoint to return "unable to scan" response (null data)
 * This simulates when BlockAid cannot scan a transaction
 */
export const stubScanTxUnableToScan = async (page: Page | BrowserContext) => {
  await page.route("**/scan-tx**", async (route) => {
    const json = {
      data: null,
      error: null,
    };
    await route.fulfill({ json });
  });
};

/**
 * Stubs scan-asset endpoint to return "malicious" response
 * This simulates when BlockAid detects a malicious asset
 */
export const stubScanAssetMalicious = async (page: Page | BrowserContext) => {
  await page.route("**/scan-asset**", async (route) => {
    const json = {
      data: {
        result_type: "Malicious",
        malicious_score: "0.9",
        attack_types: {
          transfer_farming: true,
          theft: true,
        },
        chain: "stellar",
        address: "",
        metadata: {
          type: "",
        },
        fees: {},
        features: [
          {
            description:
              "A malicious transaction causes a transfer, draining the user's assets and tokens.",
          },
          {
            description:
              "This asset has been reported for fraudulent activity.",
          },
        ],
        trading_limits: {},
        financial_stats: {},
      },
      error: null,
    };
    await route.fulfill({ json });
  });
};

/**
 * Stubs scan-asset endpoint to return "suspicious" response
 * This simulates when BlockAid detects a suspicious asset
 */
export const stubScanAssetSuspicious = async (page: Page | BrowserContext) => {
  await page.route("**/scan-asset**", async (route) => {
    const json = {
      data: {
        result_type: "Warning",
        malicious_score: "0.5",
        attack_types: {},
        chain: "stellar",
        address: "",
        metadata: {
          type: "",
        },
        fees: {},
        features: [
          {
            description:
              "This asset has unusual trading patterns that may indicate risk.",
          },
          {
            description:
              "The issuer has a low trust score based on historical data.",
          },
        ],
        trading_limits: {},
        financial_stats: {},
      },
      error: null,
    };
    await route.fulfill({ json });
  });
};

/**
 * Stubs scan-asset endpoint to return "safe" (benign) response
 * This simulates when BlockAid confirms an asset is safe
 */
export const stubScanAssetSafe = async (page: Page | BrowserContext) => {
  const benign = {
    result_type: "Benign",
    malicious_score: "0.0",
    attack_types: {},
    chain: "stellar",
    address: "",
    metadata: {
      type: "",
    },
    fees: {},
    features: [],
    trading_limits: {},
    financial_stats: {},
  };
  await page.route("**/scan-asset**", async (route) => {
    const url = new URL(route.request().url());
    // The swap flow scans via the bulk endpoint, whose response is shaped
    // { data: { results: { [assetId]: ... } } } rather than a single result.
    if (url.pathname.includes("scan-asset-bulk")) {
      const results: Record<string, typeof benign> = {};
      url.searchParams.getAll("asset_ids").forEach((id) => {
        results[id] = { ...benign, address: id };
      });
      await route.fulfill({ json: { data: { results }, error: null } });
      return;
    }
    await route.fulfill({ json: { data: benign, error: null } });
  });
};

/**
 * Stubs scan-tx endpoint to return "malicious" response
 * This simulates when BlockAid detects a malicious transaction
 */
export const stubScanTxMalicious = async (page: Page | BrowserContext) => {
  await page.route("**/scan-tx**", async (route) => {
    const json = {
      data: {
        request_id: "123e4567-e89b-12d3-a456-426614174000",
        simulation: {},
        validation: {
          result_type: "Malicious",
          malicious_score: "0.9",
          attack_types: {
            transfer_farming: true,
            theft: true,
          },
          description:
            "A malicious transaction causes a transfer, draining the user's assets and tokens.",
        },
      },
      error: null,
    };
    await route.fulfill({ json });
  });
};

/**
 * Stubs scan-tx endpoint to return "suspicious" response
 * This simulates when BlockAid detects a suspicious transaction
 */
export const stubScanTxSuspicious = async (page: Page | BrowserContext) => {
  await page.route("**/scan-tx**", async (route) => {
    const json = {
      data: {
        request_id: "123e4567-e89b-12d3-a456-426614174000",
        simulation: {},
        validation: {
          result_type: "Warning",
          malicious_score: "0.5",
          attack_types: {},
          description:
            "This transaction has unusual patterns that may indicate risk. Proceed with caution.",
        },
      },
      error: null,
    };
    await route.fulfill({ json });
  });
};

/**
 * Stubs scan-tx endpoint to return "safe" (benign) response
 * This simulates when BlockAid confirms a transaction is safe
 */
export const stubScanTxSafe = async (page: Page | BrowserContext) => {
  await page.route("**/scan-tx**", async (route) => {
    const json = {
      data: {
        simulation: {},
        validation: {
          result_type: "Benign",
          malicious_score: "0.0",
          attack_types: {},
        },
      },
      error: null,
    };
    await route.fulfill({ json });
  });
};

export const stubIsSac = async (page: Page | BrowserContext) => {
  await page.route("**/is-sac-contract**", async (route) => {
    const json = {
      isSacContract: false,
    };
    await route.fulfill({ json });
  });
};

/**
 * SAC variant of stubIsSac — returns isSacContract: true so the AddToken view
 * routes through the ChangeTrustInternal review instead of silently resolving.
 * Use together with stubSacTokenDetails so token-details returns a "CODE:G…"
 * name that satisfies StrKey.isValidEd25519PublicKey(assetIssuer).
 */
export const stubIsSacTrue = async (page: Page | BrowserContext) => {
  await page.route("**/is-sac-contract**", async (route) => {
    const json = {
      isSacContract: true,
    };
    await route.fulfill({ json });
  });
};

// The G-address used across the e2e suite as the SAC issuer.
export const SAC_ISSUER =
  "GDF32CQINROD3E2LMCGZUDVMWTXCJFR5SBYVRJ7WAAIAS3P7DCVWZEFY";

// The SAC contract id derived from Asset("E2E", SAC_ISSUER). Using this (not
// TEST_TOKEN_ADDRESS) is required so isAssetSac() in useGetChangeTrustData
// verifies correctly and builds the XDR.
export const SAC_CONTRACT_ID =
  "CAMGWOMKYNKCWGHXTU6A7OYW3O6O4UFMHSMQDSIA2WSD6M6U6GSAJASN";

/**
 * Stubs token-details so the SAC token's name is "E2E:<SAC_ISSUER>".
 * useTokenLookup splits on ":" to extract the issuer, and AddToken checks
 * StrKey.isValidEd25519PublicKey(assetIssuer) to gate the SAC review branch.
 */
export const stubSacTokenDetails = async (page: Page | BrowserContext) => {
  await page.route("**/token-details/**", async (route) => {
    await route.fulfill({
      json: {
        name: `E2E:${SAC_ISSUER}`,
        decimals: 7,
        symbol: "E2E",
      },
    });
  });
};

/**
 * Injects the SAC-classification fetch stubs (is-sac-contract + token-details,
 * and optionally the verified asset-list) via context.addInitScript so they run
 * before the popup's own page script. context.route() can't reliably intercept
 * these because the popup fetches them before CDP request routing attaches — the
 * SAC add-token e2e tests all depend on this window.fetch override running
 * first. Pass `withAssetList: true` to additionally stub the asset-list so
 * getVerifiedTokens() finds SAC_CONTRACT_ID and marks the token verified.
 */
export const stubSacViaInitScript = async (
  context: BrowserContext,
  { withAssetList = false }: { withAssetList?: boolean } = {},
) => {
  await context.addInitScript(
    ({
      sacIssuer,
      sacContractId,
      injectAssetList,
    }: {
      sacIssuer: string;
      sacContractId: string;
      injectAssetList: boolean;
    }) => {
      const origFetch = (window as Window & typeof globalThis).fetch.bind(
        window,
      );
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (window as any).fetch = function (input: any, init: any) {
        const url: string =
          typeof input === "string"
            ? input
            : input instanceof URL
              ? input.href
              : (input?.url ?? "");
        if (url.includes("/is-sac-contract/")) {
          return Promise.resolve(
            new Response(JSON.stringify({ isSacContract: true }), {
              status: 200,
              headers: { "Content-Type": "application/json" },
            }),
          );
        }
        if (url.includes("/token-details/")) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                name: `E2E:${sacIssuer}`,
                symbol: "E2E",
                decimals: 7,
              }),
              {
                status: 200,
                headers: { "Content-Type": "application/json" },
              },
            ),
          );
        }
        if (injectAssetList && url.includes("/asset-list/")) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                name: "StellarExpert Top 50",
                provider: "StellarExpert",
                description: "Verified asset list",
                version: "1.0",
                network: "testnet",
                feedback: "https://stellar.expert",
                assets: [
                  {
                    code: "E2E",
                    issuer: sacIssuer,
                    contract: sacContractId,
                    name: "E2E Token",
                    org: "unknown",
                    domain: "example.com",
                    decimals: 7,
                  },
                ],
              }),
              {
                status: 200,
                headers: { "Content-Type": "application/json" },
              },
            ),
          );
        }
        return origFetch(input, init);
      };
    },
    {
      sacIssuer: SAC_ISSUER,
      sacContractId: SAC_CONTRACT_ID,
      injectAssetList: withAssetList,
    },
  );
};

/**
 * Delays ONLY the ADD_TOKEN background round-trip (the popup→background
 * chrome.runtime.sendMessage triggered by dispatch(addToken)). This is a local
 * extension-messaging call, not a network request, so context.route() can't
 * touch it — we monkey-patch the sender side. The delay gives a same-tick
 * "click Done the moment Success renders" a real chance to race ahead of
 * response(true) if Done doesn't await it.
 */
export const delayAddTokenRoundTrip = async (
  context: BrowserContext,
  delayMs = 1000,
) => {
  await context.addInitScript((ADD_TOKEN_DELAY_MS: number) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const chromeApi = (window as any).chrome;
    if (!chromeApi?.runtime?.sendMessage) {
      return;
    }
    const nativeSendMessage = chromeApi.runtime.sendMessage.bind(
      chromeApi.runtime,
    );
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    chromeApi.runtime.sendMessage = (...args: any[]) => {
      const msg = args[0];
      if (!msg || msg.type !== "ADD_TOKEN") {
        return nativeSendMessage(...args);
      }
      const lastArg = args[args.length - 1];
      if (typeof lastArg === "function") {
        const callback = lastArg;
        const callArgs = args.slice(0, -1);
        setTimeout(
          () => nativeSendMessage(...callArgs, callback),
          ADD_TOKEN_DELAY_MS,
        );
        return undefined;
      }
      return new Promise((resolve) => {
        setTimeout(
          () => resolve(nativeSendMessage(...args)),
          ADD_TOKEN_DELAY_MS,
        );
      });
    };
  }, delayMs);
};

export const stubTokenDetails = async (page: Page | BrowserContext) => {
  await page.route("**/token-details/**", async (route) => {
    const url = route.request().url();
    const parsedUrl = new URL(url);

    const pathParts = parsedUrl.pathname.split("/");
    const tokenId = pathParts[pathParts.length - 1];

    let json = {
      name: "native",
      decimals: 7,
      symbol: "native",
    };
    if (tokenId === TEST_TOKEN_ADDRESS) {
      json = {
        name: "E2E Token",
        decimals: 3,
        symbol: "E2E",
      };
    }
    await route.fulfill({ json });
  });
};

export const stubTokenPrices = async (page: Page | BrowserContext) => {
  // token-prices is fetched from the background service worker (#2879), so it
  // must be intercepted on the BrowserContext; page.route only sees the popup.
  // Accept either a Page or a Context and normalize to the context.
  const ctx = "context" in page ? page.context() : page;
  await ctx.route("**/token-prices*", async (route) => {
    const request = route.request();

    let tokenIds = [] as string[];
    if (request.method() === "POST") {
      try {
        const body = await request.postDataJSON();
        tokenIds = body.tokens || [];
      } catch (e) {
        console.error("Failed to parse POST body for token-prices", e);
      }
    }

    let json: {
      data: {
        [key: string]: {
          currentPrice: string;
          percentagePriceChange24h: string;
        };
      };
    } = {
      data: {},
    };

    for (const id of tokenIds) {
      json.data[id] = {
        currentPrice: "0.4079853099738737",
        percentagePriceChange24h: "1.022345803068746424",
      };
    }

    await route.fulfill({ json });
  });
};

/**
 * Stubs `GET /token-price-history` (the frozen §6.1 wire contract). Like
 * token-prices, it is fetched from the background service worker, so it MUST
 * be intercepted on the BrowserContext — page.route silently misses SW
 * fetches. Pass per-range overrides to shape empty/sparse/low-volume states;
 * unlisted ranges serve a full 97-point 1D-shaped series.
 */
export const stubTokenPriceHistory = async (
  page: Page | BrowserContext,
  overridesByRange: Record<string, Record<string, unknown>> = {},
) => {
  const ctx = "context" in page ? page.context() : page;
  await ctx.route("**/token-price-history*", async (route) => {
    const url = new URL(route.request().url());
    const token = url.searchParams.get("token") || "native";
    const range = url.searchParams.get("range") || "1D";
    const base = {
      token,
      range,
      resolutionSeconds: 900,
      currency: "USD",
      lowVolume: false,
      change: { absolute: "0.001359", percent: "0.86" },
      points: Array.from({ length: 97 }, (_, i) => ({
        t: 1786636800 + i * 900,
        p: (0.1589 + i * 0.0001).toFixed(6),
      })),
    };
    await route.fulfill({
      json: { data: { ...base, ...(overridesByRange[range] || {}) } },
    });
  });
};

/**
 * Stubs `GET /token-stats` (§6.1). Background service-worker fetch — must be
 * intercepted on the BrowserContext. Absent fields stay absent per the
 * contract; pass overrides with `undefined` values to drop them.
 */
export const stubTokenStats = async (
  page: Page | BrowserContext,
  overrides: Record<string, unknown> = {},
) => {
  const ctx = "context" in page ? page.context() : page;
  await ctx.route("**/token-stats*", async (route) => {
    const url = new URL(route.request().url());
    const token = url.searchParams.get("token") || "native";
    await route.fulfill({
      json: {
        data: {
          token,
          supplyOnStellar: "105443902087.3472865",
          holders: 9926520,
          ...overrides,
        },
      },
    });
  });
};

/**
 * freighter-backend-v2 `POST /swap/quotes`. Sent from the background service
 * worker, so it must be a context route. Echoes the request's assets back as a
 * direct classic route; `toAmount: null` answers with no route.
 */
export const stubSwapQuotes = async (
  context: BrowserContext,
  { toAmount }: { toAmount: string | null } = { toAmount: null },
) => {
  await context.route("**/swap/quotes**", async (route) => {
    const { fromAsset, toAsset, amount, mode } =
      route.request().postDataJSON() ?? {};
    const routes =
      toAmount === null
        ? []
        : [
            {
              source: "classic",
              fromAmount: mode === "receive" ? toAmount : amount,
              toAmount: mode === "receive" ? amount : toAmount,
              paths: [
                {
                  share: "1",
                  hops: [
                    { venue: "stellar-dex", from: fromAsset, to: toAsset },
                  ],
                },
              ],
              fees: [],
            },
          ];
    await route.fulfill({
      json: {
        data: {
          routes,
          unavailable:
            toAmount === null
              ? [{ source: "classic", reason: "no_route" }]
              : [],
        },
      },
    });
  });
};

const backendAsset = (asset: string) => {
  if (asset === "XLM") {
    return Asset.native();
  }
  const [code, issuer] = asset.split(":");
  return new Asset(code, issuer);
};

/**
 * freighter-backend-v2 `POST /swap/tx`, sent from the service worker. Builds
 * the classic transaction the backend would: a path payment of the request,
 * after a changeTrust when `addsTrustline`. `status` other than 200 answers
 * with that error instead (409 is quote_moved).
 */
export const stubSwapTx = async (
  context: BrowserContext,
  {
    addsTrustline = false,
    status = 200,
  }: { addsTrustline?: boolean; status?: number } = {},
) => {
  await context.route("**/swap/tx**", async (route) => {
    if (status !== 200) {
      await route.fulfill({ status, json: { error: "stubbed" } });
      return;
    }
    const req = route.request().postDataJSON();
    const network = new URL(route.request().url()).searchParams.get("network");
    const builder = new TransactionBuilder(new Account(req.account, "1"), {
      fee: "100",
      networkPassphrase:
        network === "PUBLIC" ? Networks.PUBLIC : Networks.TESTNET,
    });
    if (addsTrustline) {
      builder.addOperation(
        Operation.changeTrust({ asset: backendAsset(req.toAsset) }),
      );
    }
    const xdr = builder
      .addOperation(
        Operation.pathPaymentStrictSend({
          sendAsset: backendAsset(req.fromAsset),
          sendAmount: req.amount,
          destination: req.account,
          destAsset: backendAsset(req.toAsset),
          destMin: req.minOut,
          path: [],
        }),
      )
      .setTimeout(req.timeout)
      .build()
      .toXDR();
    await route.fulfill({ json: { data: { xdr, addsTrustline } } });
  });
};

// ---------------------------------------------------------------------------
// freighter-backend-v2 `POST /accounts/balances` stub.
//
// The extension can be flipped onto the v2 balances endpoint (use_balances_v2)
// from Amplitude, so every test that stubs `**/account-balances/**` (the v1
// GET) also stubs the v2 route or the request escapes to the real beta
// backend.
// ---------------------------------------------------------------------------

interface V1BalancesFixture {
  // The v1-style mapped fixture shape every balances stub in this file
  // already declares; extra fields (blockaidData, error) are ignored.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  balances: { [key: string]: any };
  isFunded?: boolean;
  subentryCount?: number;
}

/**
 * Converts a v1-style mapped balance entry into the v2 wire balance for the
 * same asset, so each stub defines its fixture data once and serves both
 * endpoints. Classification mirrors what mapAccountBalancesV2 consumes:
 * `native` key → NATIVE, `:lp` suffix → LIQUIDITY_POOL, `contractId` without
 * a classic trustline type → SEP41, everything else → CLASSIC. The server
 * derives `key`/`token` per entry, so the stub emits them alongside `total`.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const toV2WireBalance = (key: string, entry: any) => {
  if (key === "native") {
    return {
      token_type: "NATIVE",
      token_id: "native",
      key: "native",
      token: { type: "native", code: "XLM" },
      total: entry.total,
      available: entry.available,
      minimum_balance: entry.minimumBalance || "1",
      buying_liabilities: entry.buyingLiabilities || "0",
      selling_liabilities: entry.sellingLiabilities || "0",
    };
  }
  if (key.endsWith(":lp")) {
    return {
      token_type: "LIQUIDITY_POOL",
      token_id: key,
      key,
      total: entry.total,
      available: entry.available,
      liquidity_pool_id: entry.liquidityPoolId || key.slice(0, -3),
      reserves: entry.reserves || [],
    };
  }
  const trustlineType = entry.token?.type as string | undefined;
  if (entry.contractId && !trustlineType?.startsWith("credit")) {
    const symbol = entry.symbol || entry.token?.code;
    return {
      token_type: "SEP41",
      token_id: entry.contractId,
      key,
      token: { code: symbol, issuer: { key: entry.contractId } },
      total: entry.total,
      available: entry.available,
      symbol,
      name: entry.name || entry.token?.code,
      decimals: entry.decimals ?? 7,
    };
  }
  const [keyCode, keyIssuer] = key.split(":");
  const code = entry.token?.code || keyCode;
  const issuer = entry.token?.issuer?.key || keyIssuer;
  const type = trustlineType || "credit_alphanum4";
  return {
    token_type: "CLASSIC",
    token_id: key,
    key,
    token: { type, code, issuer: { key: issuer } },
    total: entry.total,
    available: entry.available,
    code,
    issuer,
    type,
    limit: entry.limit || "922337203685.4775807",
    buying_liabilities: entry.buyingLiabilities || "0",
    selling_liabilities: entry.sellingLiabilities || "0",
    is_authorized: true,
    is_authorized_to_maintain_liabilities: true,
  };
};

/**
 * Registers the freighter-backend-v2 `POST /accounts/balances` route. Like
 * token-prices, v2 balances are fetched from the background service worker
 * (#2879), so the route must be registered on the BrowserContext; page.route
 * only sees the popup.
 *
 * Accepts either a single v1-style fixture (served for every address in the
 * POST body) or a resolver called with each requested address and the
 * `network` query param (e.g. "TESTNET"). A null fixture serves the address
 * as unfunded (`is_funded: false`, empty balances) — the backend always
 * includes every requested address in the fan-out result, and the client
 * rejects responses that omit one as malformed.
 *
 * `options.delayMs` holds the response back, as a number or per requested
 * address and network. A request that carries several addresses waits for the
 * longest delay among them.
 */
export const stubAccountBalancesV2 = async (
  page: Page | BrowserContext,
  fixture:
    | V1BalancesFixture
    | ((address: string, network: string) => V1BalancesFixture | null),
  options: {
    delayMs?: number | ((address: string, network: string) => number);
  } = {},
) => {
  const ctx = "context" in page ? page.context() : page;
  const resolveAccount =
    typeof fixture === "function" ? fixture : () => fixture;

  await ctx.route("**/accounts/balances*", async (route) => {
    const network =
      new URL(route.request().url()).searchParams.get("network") || "";
    let addresses: string[] = [];
    try {
      const body = route.request().postDataJSON();
      addresses = body?.addresses || [];
    } catch (e) {
      console.error("Failed to parse POST body for accounts/balances", e);
    }

    const data = addresses.map((address) => {
      const account = resolveAccount(address, network);
      if (!account) {
        return {
          address,
          is_funded: false,
          subentry_count: 0,
          balances: [],
        };
      }
      return {
        address,
        is_funded: account.isFunded ?? true,
        subentry_count: account.subentryCount ?? 0,
        balances: Object.entries(account.balances).map(([key, entry]) =>
          toV2WireBalance(key, entry),
        ),
      };
    });

    const { delayMs = 0 } = options;
    const wait = Math.max(
      0,
      ...addresses.map((address) =>
        typeof delayMs === "function" ? delayMs(address, network) : delayMs,
      ),
    );
    if (wait > 0) {
      await new Promise((resolve) => setTimeout(resolve, wait));
    }

    await route.fulfill({ json: { data } });
  });
};

export const stubAccountBalances = async (page: Page, xlmBalance?: string) => {
  const json = {
    balances: {
      native: {
        token: {
          type: "native",
          code: "XLM",
        },
        total: xlmBalance || "9697.8556678",
        available: xlmBalance || "9697.8556678",
        sellingLiabilities: "0",
        buyingLiabilities: "0",
        minimumBalance: "1",
        blockaidData: {
          result_type: "Benign",
          malicious_score: "0.0",
          attack_types: {},
          chain: "stellar",
          address: "",
          metadata: {
            type: "",
          },
          fees: {},
          features: [],
          trading_limits: {},
          financial_stats: {},
        },
      },
    },
    isFunded: true,
    subentryCount: 0,
    error: {
      horizon: null,
      soroban: null,
    },
  };
  await page.route("**/account-balances/**", async (route) => {
    await route.fulfill({ json });
  });
  await stubAccountBalancesV2(page, json);
};

export const stubAccountBalancesE2e = async (page: Page) => {
  const e2eAssetCode = `E2E:${TEST_TOKEN_ADDRESS}`;
  const json = {
    balances: {
      native: {
        token: {
          type: "native",
          code: "XLM",
        },
        total: "9697.8556678",
        available: "9697.8556678",
        sellingLiabilities: "0",
        buyingLiabilities: "0",
        minimumBalance: "1",
        blockaidData: {
          result_type: "Benign",
          malicious_score: "0.0",
          attack_types: {},
          chain: "stellar",
          address: "",
          metadata: {
            type: "",
          },
          fees: {},
          features: [],
          trading_limits: {},
          financial_stats: {},
        },
      },
      [e2eAssetCode]: {
        token: {
          code: "E2E",
          issuer: {
            key: TEST_TOKEN_ADDRESS,
          },
        },
        contractId: TEST_TOKEN_ADDRESS,
        symbol: "E2E",
        decimals: 3,
        total: "100000099976",
        available: "100000099976",
        blockaidData: {
          result_type: "Benign",
          malicious_score: "0.0",
          attack_types: {},
          chain: "stellar",
          address: "",
          metadata: {
            type: "",
          },
          fees: {},
          features: [],
          trading_limits: {},
          financial_stats: {},
        },
      },
    },
    isFunded: true,
    subentryCount: 0,
    error: {
      horizon: null,
      soroban: null,
    },
  };
  await page.route("**/account-balances/**", async (route) => {
    await route.fulfill({ json });
  });
  await stubAccountBalancesV2(page, json);
};

export const stubAccountBalancesWithUSDC = async (page: Page) => {
  const json = {
    balances: {
      native: {
        token: {
          type: "native",
          code: "XLM",
        },
        total: "9697.8556678",
        available: "9697.8556678",
        sellingLiabilities: "0",
        buyingLiabilities: "0",
        minimumBalance: "1",
        blockaidData: {
          result_type: "Benign",
          malicious_score: "0.0",
          attack_types: {},
          chain: "stellar",
          address: "",
          metadata: {
            type: "",
          },
          fees: {},
          features: [],
          trading_limits: {},
          financial_stats: {},
        },
      },
      "USDC:GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5": {
        token: {
          type: "credit_alphanum4",
          code: "USDC",
          issuer: {
            key: "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
          },
        },
        contractId: USDC_TOKEN_ADDRESS,
        total: "1000.0000000",
        available: "1000.0000000",
        sellingLiabilities: "0",
        buyingLiabilities: "0",
        limit: "922337203685.4775807",
        blockaidData: {
          result_type: "Benign",
          malicious_score: "0.0",
          attack_types: {},
          chain: "stellar",
          address:
            "USDC-GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
          metadata: {
            type: "",
          },
          fees: {},
          features: [],
          trading_limits: {},
          financial_stats: {},
        },
      },
    },
    isFunded: true,
    subentryCount: 1,
    error: {
      horizon: null,
      soroban: null,
    },
  };
  await page.route("**/account-balances/**", async (route) => {
    await route.fulfill({ json });
  });
  await stubAccountBalancesV2(page, json);
};

/**
 * Stubs the `/account-history/` endpoint with the provided records using both
 * an in-page `window.fetch` override (via `addInitScript`) and a
 * `context.route` network fallback. Playwright's route interception alone does
 * not reliably catch fetch requests made from Chrome extension popup pages in
 * CI headless mode; the init script guarantees the response.
 */
export const stubAccountHistoryWith = async (
  page: Page,
  context: BrowserContext,
  records: object[],
) => {
  await page.addInitScript((data: object[]) => {
    const origFetch = window.fetch.bind(window);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (window as any).fetch = function (input: any, init: any) {
      const urlStr: string =
        typeof input === "string"
          ? input
          : input instanceof URL
            ? input.href
            : (input.url ?? "");
      if (urlStr.includes("/account-history/")) {
        return Promise.resolve(
          new Response(JSON.stringify(data), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          }),
        );
      }
      return origFetch(input, init);
    };
  }, records);

  await context.route("*/**/account-history/*", async (route) => {
    await route.fulfill({ json: records });
  });
};

export const stubAccountHistory = async (context: BrowserContext) => {
  await context.route("**/account-history/**", async (route) => {
    const json = [
      {
        _links: {
          self: {
            href: "https://horizon-testnet.stellar.org/operations/3197787835473921",
          },
          transaction: {
            href: "https://horizon-testnet.stellar.org/transactions/10ef4cbaa88904b8a119dc818b315e1c1bee26797c5816b2773944bd201f0b3b",
          },
          effects: {
            href: "https://horizon-testnet.stellar.org/operations/3197787835473921/effects",
          },
          succeeds: {
            href: "https://horizon-testnet.stellar.org/effects?order=desc&cursor=3197787835473921",
          },
          precedes: {
            href: "https://horizon-testnet.stellar.org/effects?order=asc&cursor=3197787835473921",
          },
        },
        id: "3197787835473921",
        paging_token: "3197787835473921",
        transaction_successful: true,
        source_account:
          "GDF32CQINROD3E2LMCGZUDVMWTXCJFR5SBYVRJ7WAAIAS3P7DCVWZEFY",
        type: "invoke_host_function",
        type_i: 24,
        created_at: "2025-07-31T20:46:09Z",
        transaction_hash:
          "10ef4cbaa88904b8a119dc818b315e1c1bee26797c5816b2773944bd201f0b3b",
        function: "HostFunctionTypeHostFunctionTypeInvokeContract",
        parameters: [
          {
            value: "AAAAEgAAAAFvBADT+9vp6KPYVlhNu16wTjvsa/YS71l4R7rwMivdTQ==",
            type: "Address",
          },
          {
            value: "AAAADwAAAAh0cmFuc2Zlcg==",
            type: "Sym",
          },
          {
            value:
              "AAAAEgAAAAAAAAAAy70KCGxcPZNLYI2aDqy07iSWPZBxWKf2ABAJbf8Yq2w=",
            type: "Address",
          },
          {
            value: "AAAAEgAAAAFvBADT+9vp6KPYVlhNu16wTjvsa/YS71l4R7rwMivdTQ==",
            type: "Address",
          },
          {
            value: "AAAACgAAAAAAAAAAAAAAAAAAAAE=",
            type: "I128",
          },
        ],
        address: "",
        salt: "",
        asset_balance_changes: null,
        transaction_attr: {
          _links: {
            self: {
              href: "https://horizon-testnet.stellar.org/transactions/10ef4cbaa88904b8a119dc818b315e1c1bee26797c5816b2773944bd201f0b3b",
            },
            account: {
              href: "https://horizon-testnet.stellar.org/accounts/GDF32CQINROD3E2LMCGZUDVMWTXCJFR5SBYVRJ7WAAIAS3P7DCVWZEFY",
            },
            ledger: {
              href: "https://horizon-testnet.stellar.org/ledgers/744543",
            },
            operations: {
              href: "https://horizon-testnet.stellar.org/transactions/10ef4cbaa88904b8a119dc818b315e1c1bee26797c5816b2773944bd201f0b3b/operations{?cursor,limit,order}",
              templated: true,
            },
            effects: {
              href: "https://horizon-testnet.stellar.org/transactions/10ef4cbaa88904b8a119dc818b315e1c1bee26797c5816b2773944bd201f0b3b/effects{?cursor,limit,order}",
              templated: true,
            },
            precedes: {
              href: "https://horizon-testnet.stellar.org/transactions?order=asc&cursor=3197787835473920",
            },
            succeeds: {
              href: "https://horizon-testnet.stellar.org/transactions?order=desc&cursor=3197787835473920",
            },
            transaction: {
              href: "https://horizon-testnet.stellar.org/transactions/10ef4cbaa88904b8a119dc818b315e1c1bee26797c5816b2773944bd201f0b3b",
            },
          },
          id: "10ef4cbaa88904b8a119dc818b315e1c1bee26797c5816b2773944bd201f0b3b",
          paging_token: "3197787835473920",
          successful: true,
          hash: "10ef4cbaa88904b8a119dc818b315e1c1bee26797c5816b2773944bd201f0b3b",
          created_at: "2025-07-31T20:46:09Z",
          source_account:
            "GDF32CQINROD3E2LMCGZUDVMWTXCJFR5SBYVRJ7WAAIAS3P7DCVWZEFY",
          source_account_sequence: "376114581078717",
          fee_account:
            "GDF32CQINROD3E2LMCGZUDVMWTXCJFR5SBYVRJ7WAAIAS3P7DCVWZEFY",
          fee_charged: "44663",
          max_fee: "83358",
          operation_count: 1,
          envelope_xdr:
            "AAAAAgAAAADLvQoIbFw9k0tgjZoOrLTuJJY9kHFYp/YAEAlt/xirbAABRZ4AAVYTAAACvQAAAAEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAGAAAAAAAAAABbwQA0/vb6eij2FZYTbtesE477Gv2Eu9ZeEe68DIr3U0AAAAIdHJhbnNmZXIAAAADAAAAEgAAAAAAAAAAy70KCGxcPZNLYI2aDqy07iSWPZBxWKf2ABAJbf8Yq2wAAAASAAAAAW8EANP72+noo9hWWE27XrBOO+xr9hLvWXhHuvAyK91NAAAACgAAAAAAAAAAAAAAAAAAAAEAAAABAAAAAAAAAAAAAAABbwQA0/vb6eij2FZYTbtesE477Gv2Eu9ZeEe68DIr3U0AAAAIdHJhbnNmZXIAAAADAAAAEgAAAAAAAAAAy70KCGxcPZNLYI2aDqy07iSWPZBxWKf2ABAJbf8Yq2wAAAASAAAAAW8EANP72+noo9hWWE27XrBOO+xr9hLvWXhHuvAyK91NAAAACgAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAQAAAAAAAAACAAAABgAAAAFvBADT+9vp6KPYVlhNu16wTjvsa/YS71l4R7rwMivdTQAAABQAAAABAAAAByd3mtgVMtxJCm5+ZO+tENZxZh40hVjo3PBIBod5xiB0AAAAAgAAAAYAAAABbwQA0/vb6eij2FZYTbtesE477Gv2Eu9ZeEe68DIr3U0AAAAQAAAAAQAAAAIAAAAPAAAAB0JhbGFuY2UAAAAAEgAAAAAAAAAAy70KCGxcPZNLYI2aDqy07iSWPZBxWKf2ABAJbf8Yq2wAAAABAAAABgAAAAFvBADT+9vp6KPYVlhNu16wTjvsa/YS71l4R7rwMivdTQAAABAAAAABAAAAAgAAAA8AAAAHQmFsYW5jZQAAAAASAAAAAW8EANP72+noo9hWWE27XrBOO+xr9hLvWXhHuvAyK91NAAAAAQAOc7MAAAAAAAABJAAAAAAAAUU6AAAAAf8Yq2wAAABAAWJe8aWWdLtVBTB13RDwRYMAs4M6iuh+AzT6YWTV2v/Q6DXuFV7Vf709HuLM4qJ5kOhve9XiTQ+KuKh1hI7CDA==",
          result_xdr:
            "AAAAAAAArncAAAAAAAAAAQAAAAAAAAAYAAAAABVZ7UBBr+Xq1ZETmfxh8M8lL7AW3xk/RoTeMgmsmzAmAAAAAA==",
          fee_meta_xdr:
            "AAAAAgAAAAMAC1xcAAAAAAAAAADLvQoIbFw9k0tgjZoOrLTuJJY9kHFYp/YAEAlt/xirbAAAABaUYAV9AAFWEwAAArwAAAAAAAAAAAAAAAAAAAAAAQAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAAAAAAIAAAAAAAAAAAAAAAAAAAADAAAAAAALXFwAAAAAaIvWAgAAAAAAAAABAAtcXwAAAAAAAAAAy70KCGxcPZNLYI2aDqy07iSWPZBxWKf2ABAJbf8Yq2wAAAAWlF6/3wABVhMAAAK8AAAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAQAAAAAAAAAAAAAAAAAAAAAAAAACAAAAAAAAAAAAAAAAAAAAAwAAAAAAC1xcAAAAAGiL1gIAAAAA",
          memo_type: "none",
          signatures: [
            "AWJe8aWWdLtVBTB13RDwRYMAs4M6iuh+AzT6YWTV2v/Q6DXuFV7Vf709HuLM4qJ5kOhve9XiTQ+KuKh1hI7CDA==",
          ],
          preconditions: {
            timebounds: {
              min_time: "0",
            },
          },
          ledger_attr: 744543,
        },
      },
    ];
    await route.fulfill({ json });
  });
};

export const stubCollectibles = async (
  page: Page,
  // The /collectibles list is fetched from the background service worker
  // (#2879), so it must be intercepted with context.route; page.route only
  // sees the popup. tokenMetadata below is fetched by the popup, so it stays
  // on page.route.
  context: BrowserContext,
  shouldFailRefreshMetadata?: boolean,
) => {
  let tokenMetadataCount = 0;

  await page.route("**/tokenMetadata/1", async (route) => {
    const json = {
      name: "Stellar Frog 1",
      description: "This is a test frog",
      image:
        "https://nftcalendar.io/storage/uploads/events/2023/5/NeToOQbYtaJILHMnkigEAsA6ckKYe2GAA4ppAOSp.jpg",
      attributes: [
        {
          trait_type: "Background",
          value: "Green",
        },
      ],
      external_url: "https://nftcalendar.io/token/1",
    };
    if (tokenMetadataCount > 1 && shouldFailRefreshMetadata) {
      json.name = "Stellar Frog 1 (updated)";
      json.description = "This is a test frog (updated)";
      json.image =
        "https://nftcalendar.io/storage/uploads/2024/06/02/pepe-the-bot_ml4cWknXFrF3K3U1.jpeg";
      json.attributes = [
        {
          trait_type: "Background",
          value: "Green (updated)",
        },
      ];
    }
    tokenMetadataCount++;
    await route.fulfill({ json });
  });
  await page.route("**/tokenMetadata/2", async (route) => {
    const json = {
      name: "Stellar Frog 2",
      description: "This is a test frog 2",
      image:
        "https://nftcalendar.io/storage/uploads/2024/06/02/pepe-the-bot_ml4cWknXFrF3K3U1.jpeg",
      attributes: [
        {
          trait_type: "Background",
          value: "Green",
        },
      ],
      external_url: "https://nftcalendar.io/token/1",
    };
    await route.fulfill({ json });
  });
  await page.route("**/tokenMetadata/3", async (route) => {
    const json = {
      name: "Stellar Frog 3",
      description: "This is a test frog 3",
      image:
        "https://nftcalendar.io/storage/uploads/events/2023/8/5kFeYwNfhpUST3TsSoLxm7FaGY1ljwLRgfZ5gQnV.jpg",
      attributes: [
        {
          trait_type: "Background",
          value: "Blue",
        },
      ],
      external_url: "https://nftcalendar.io/token/3",
    };
    await route.fulfill({ json });
  });
  await page.route("**/tokenMetadata/102510", async (route) => {
    const json = {
      name: "Soroban Domain 1",
      description: "This is a test domain 1",
      image:
        "https://nftcalendar.io/storage/uploads/events/2025/7/Hdqv6YNVErVCmYlwobFVYfS5BiH19ferUgQova7Z.webp",
      attributes: [
        {
          trait_type: "Background",
          value: "Green",
        },
      ],
      external_url: "https://nftcalendar.io/token/102510",
    };
    await route.fulfill({ json });
  });
  await page.route("**/tokenMetadata/102589", async (route) => {
    const json = {
      name: "Soroban Domain 2",
      description: "This is a test domain 2",
      image:
        "https://nftcalendar.io/storage/uploads/events/2025/7/MkaASwOL8VA3I5B2iIfCcNGT29vGBp4YZIJgmjzq.jpg",
      attributes: [
        {
          trait_type: "Background",
          value: "Red",
        },
      ],
      external_url: "https://nftcalendar.io/token/102589",
    };
    await route.fulfill({ json });
  });
  await page.route("**/tokenMetadata/111", async (route) => {
    const json = {
      name: "Future Monkey 1",
      description: "This is a test monkey 1",
      image:
        "https://nftcalendar.io/storage/uploads/events/2025/3/oUfeUrSj3KcVnjColyfnS5ICYuqzDbiuqQP4qLIz.png",
      attributes: [
        {
          trait_type: "Background",
          value: "Blue",
        },
      ],
      external_url: "https://nftcalendar.io/token/111",
    };
    await route.fulfill({ json });
  });
  await context.route("**/collectibles**", async (route) => {
    const json = {
      data: {
        collections: [
          // Stellar Frogs Collection
          {
            collection: {
              address:
                "CCTYMI5ME6NFJC675P2CHNVG467YQJQ5E4TWP5RAPYYNKWK7DIUUDENN", // Using XLM contract address for testing
              name: "Stellar Frogs",
              symbol: "SFROG",
              collectibles: [
                {
                  owner:
                    "GDF32CQINROD3E2LMCGZUDVMWTXCJFR5SBYVRJ7WAAIAS3P7DCVWZEFY",
                  token_id: "1",
                  token_uri: "https://nftcalendar.io/tokenMetadata/1",
                },
                {
                  owner:
                    "GDF32CQINROD3E2LMCGZUDVMWTXCJFR5SBYVRJ7WAAIAS3P7DCVWZEFY",
                  token_id: "2",
                  token_uri: "https://nftcalendar.io/tokenMetadata/2",
                },
                {
                  owner:
                    "GDF32CQINROD3E2LMCGZUDVMWTXCJFR5SBYVRJ7WAAIAS3P7DCVWZEFY",
                  token_id: "3",
                  token_uri: "https://nftcalendar.io/tokenMetadata/3",
                },
              ],
            },
          },
          // Soroban Domains Collection
          {
            collection: {
              address: "CCCSorobanDomainsCollection",
              name: "Soroban Domains",
              symbol: "SDOM",
              collectibles: [
                {
                  owner:
                    "GDF32CQINROD3E2LMCGZUDVMWTXCJFR5SBYVRJ7WAAIAS3P7DCVWZEFY",
                  token_id: "102510",
                  token_uri: "https://nftcalendar.io/tokenMetadata/102510",
                },
                {
                  owner:
                    "GDF32CQINROD3E2LMCGZUDVMWTXCJFR5SBYVRJ7WAAIAS3P7DCVWZEFY",
                  token_id: "102589",
                  token_uri: "https://nftcalendar.io/tokenMetadata/102589",
                },
              ],
            },
          },
          // Future Monkeys Collection
          {
            collection: {
              address: "CCCFutureMonkeysCollection",
              name: "Future Monkeys",
              symbol: "FMONK",
              collectibles: [
                {
                  owner:
                    "GDF32CQINROD3E2LMCGZUDVMWTXCJFR5SBYVRJ7WAAIAS3P7DCVWZEFY",
                  token_id: "111",
                  token_uri: "https://nftcalendar.io/tokenMetadata/111",
                },
              ],
            },
          },
        ],
      },
    };
    await route.fulfill({ json });
  });
};

export const stubCollectiblesUnsuccessfulMetadata = async (
  page: Page,
  // See stubCollectibles: /collectibles is a background fetch (context.route).
  context: BrowserContext,
) => {
  await page.route("**/tokenMetadata/1", async (route) => {
    const json = {
      name: "Stellar Frog 1",
      description: "This is a test frog",
      image:
        "https://nftcalendar.io/storage/uploads/events/2023/5/NeToOQbYtaJILHMnkigEAsA6ckKYe2GAA4ppAOSp.jpg",
      attributes: [
        {
          traitType: "Background",
          value: "Green",
        },
      ],
      external_url: "https://nftcalendar.io/token/1",
    };
    await route.fulfill({ json });
  });
  await page.route("**/tokenMetadata/2", async (route) => {
    const json = {
      name: "Stellar Frog 2",
      description: "This is a test frog 2",
      image:
        "https://nftcalendar.io/storage/uploads/2024/06/02/pepe-the-bot_ml4cWknXFrF3K3U1.jpeg",
      attributes: [
        {
          traitType: "Background",
          value: "Green",
        },
      ],
      external_url: "https://nftcalendar.io/token/1",
    };
    await route.fulfill({ json });
  });
  await page.route("**/tokenMetadata/3", async (route) => {
    const json = {};
    await route.fulfill({ json, status: 404 });
  });

  await context.route("**/collectibles**", async (route) => {
    const json = {
      data: {
        collections: [
          // Stellar Frogs Collection
          {
            collection: {
              address:
                "CCTYMI5ME6NFJC675P2CHNVG467YQJQ5E4TWP5RAPYYNKWK7DIUUDENN", // Using XLM contract address for testing
              name: "Stellar Frogs",
              symbol: "SFROG",
              collectibles: [
                {
                  owner:
                    "GDF32CQINROD3E2LMCGZUDVMWTXCJFR5SBYVRJ7WAAIAS3P7DCVWZEFY",
                  token_id: "1",
                  token_uri: "https://nftcalendar.io/tokenMetadata/1",
                },
                {
                  owner:
                    "GDF32CQINROD3E2LMCGZUDVMWTXCJFR5SBYVRJ7WAAIAS3P7DCVWZEFY",
                  token_id: "2",
                  token_uri: "https://nftcalendar.io/tokenMetadata/2",
                },
                {
                  owner:
                    "GDF32CQINROD3E2LMCGZUDVMWTXCJFR5SBYVRJ7WAAIAS3P7DCVWZEFY",
                  token_id: "3",
                  token_uri: "https://nftcalendar.io/tokenMetadata/3",
                },
              ],
            },
          },
        ],
      },
    };
    await route.fulfill({ json });
  });
};

export const DISCOVER_PROTOCOLS_STUB = {
  data: {
    protocols: [
      // 3 trending, not blacklisted
      {
        name: "Aquarius",
        description: "Trade assets on the Stellar network",
        icon_url: "https://example.test/aqua-icon.png",
        website_url: "https://aqua.example.test",
        background_url: "https://example.test/aqua-bg.png",
        tags: ["dex"],
        is_blacklisted: false,
        is_trending: true,
      },
      {
        name: "StellarTerm",
        description: "Intuitive trading client for Stellar",
        icon_url: "https://example.test/stellarterm-icon.png",
        website_url: "https://stellarterm.example.test",
        background_url: "https://example.test/stellarterm-bg.png",
        tags: ["dex", "wallet"],
        is_blacklisted: false,
        is_trending: true,
      },
      {
        name: "Lumenswap",
        description: "Swap assets on Stellar",
        icon_url: "https://example.test/lumenswap-icon.png",
        website_url: "https://lumenswap.example.test",
        background_url: "https://example.test/lumenswap-bg.png",
        tags: ["dex"],
        is_blacklisted: false,
        is_trending: true,
      },
      // 4 non-trending, not blacklisted
      {
        name: "SorobanDomains",
        description: "Decentralized name service on Soroban",
        icon_url: "https://example.test/domains-icon.png",
        website_url: "https://domains.example.test",
        tags: ["tools"],
        is_blacklisted: false,
        is_trending: false,
      },
      {
        name: "Blend",
        description: "Lending protocol on Stellar",
        icon_url: "https://example.test/blend-icon.png",
        website_url: "https://blend.example.test",
        tags: ["defi", "lending"],
        is_blacklisted: false,
        is_trending: false,
      },
      {
        name: "Phoenix",
        description: "Phoenix DEX on Soroban",
        icon_url: "https://example.test/phoenix-icon.png",
        website_url: "https://phoenix.example.test",
        tags: ["dex"],
        is_blacklisted: false,
        is_trending: false,
      },
      {
        name: "Soroswap",
        description: "Automated market maker on Soroban",
        icon_url: "https://example.test/soroswap-icon.png",
        website_url: "https://soroswap.example.test",
        tags: ["dex", "defi"],
        is_blacklisted: false,
        is_trending: false,
      },
      // 2 blacklisted — must never appear in the UI
      {
        name: "BlacklistedTrending",
        description: "Should not appear even though trending flag is true",
        icon_url: "https://example.test/bad1-icon.png",
        website_url: "https://bad-trending.example.test",
        tags: [],
        is_blacklisted: true,
        is_trending: true,
      },
      {
        name: "BlacklistedDapp",
        description: "Should not appear in the dapps list",
        icon_url: "https://example.test/bad2-icon.png",
        website_url: "https://bad-dapp.example.test",
        tags: [],
        is_blacklisted: true,
        is_trending: false,
      },
    ],
  },
};

export const stubDiscoverProtocols = async (
  page: Page,
  payload: typeof DISCOVER_PROTOCOLS_STUB = DISCOVER_PROTOCOLS_STUB,
) => {
  await page.context().route("**/protocols", async (route) => {
    await route.fulfill({ json: payload });
  });
};

/**
 * Overrides the Discover protocols stub to return an error status.
 * Call this AFTER loginToTestAccount (which runs stubAllExternalApis and
 * registers the default 200 stub) so this route handler takes precedence.
 */
export const stubDiscoverProtocolsError = async (
  page: Page,
  status: number = 500,
) => {
  await page.context().route("**/protocols", async (route) => {
    await route.fulfill({
      status,
      json: { error: "Simulated protocols fetch error" },
    });
  });
};

/**
 * Stubs contract spec API to simulate Soroban mux support (SEP-23) or lack thereof
 * @param page - Playwright page or browser context
 * @param contractId - Contract ID to stub
 * @param supportsMuxed - Whether the contract supports muxed addresses (Soroban mux support)
 *   - true: Contract has to_muxed parameter -> memo IS supported
 *   - false: Contract only has 'to' parameter (no to_muxed) -> memo is NOT supported
 */
export const stubContractSpec = async (
  page: Page | BrowserContext,
  contractId: string,
  supportsMuxed: boolean = false,
) => {
  // Route pattern should match: {INDEXER_URL}/contract-spec/{contractId}?network={network}
  await page.route("**/contract-spec/**", async (route) => {
    const url = route.request().url();
    try {
      const urlObj = new URL(url);
      const urlPath = urlObj.pathname;
      // Match /contract-spec/{contractId} pattern (with optional query params)
      // The URL format is: {INDEXER_URL}/contract-spec/{contractId}?network={network}
      const contractSpecMatch = urlPath.match(/\/contract-spec\/([^/?]+)/);
      if (!contractSpecMatch || contractSpecMatch[1] !== contractId) {
        await route.continue();
        return;
      }

      // Ensure we're handling GET requests (contract-spec is a GET endpoint)
      if (route.request().method() !== "GET") {
        await route.continue();
        return;
      }
    } catch (e) {
      // If URL parsing fails, continue
      await route.continue();
      return;
    }

    const spec = supportsMuxed
      ? {
          definitions: {
            transfer: {
              properties: {
                args: {
                  properties: {
                    to_muxed: {
                      type: "object",
                    },
                  },
                  required: ["to_muxed"],
                },
              },
            },
          },
        }
      : {
          definitions: {
            transfer: {
              properties: {
                args: {
                  properties: {
                    to: {
                      type: "object",
                    },
                  },
                  required: ["to"],
                },
              },
            },
          },
        };

    // Return wrapped in data property to match backend response format
    // Extension expects { data, error } format from INDEXER_URL/contract-spec endpoint
    await route.fulfill({ json: { data: spec, error: null } });
  });
};

/**
 * Stubs the simulate-token-transfer endpoint for Soroban token transfers
 * @param page - Playwright page or browser context
 */
export const stubSimulateTokenTransfer = async (
  page: Page | BrowserContext,
) => {
  await page.route("**/simulate-token-transfer", async (route) => {
    if (route.request().method() !== "POST") {
      await route.continue();
      return;
    }

    // Return a successful simulation response matching backend format
    // Backend returns: { simulationResponse: {...}, preparedTransaction: "..." }
    const json = {
      simulationResponse: {
        _parsed: true,
        latestLedger: 60969445,
        events: [
          {
            _attributes: {
              inSuccessfulContractCall: true,
              event: {
                _attributes: {
                  ext: {
                    _switch: 0,
                  },
                  type: {
                    name: "diagnostic",
                    value: 2,
                  },
                  body: {
                    _switch: 0,
                    _arm: "v0",
                    _value: {
                      _attributes: {
                        topics: [
                          {
                            _switch: {
                              name: "scvSymbol",
                              value: 15,
                            },
                            _arm: "sym",
                            _armType: {
                              _maxLength: 32,
                            },
                            _value: {
                              type: "Buffer",
                              data: [102, 110, 95, 99, 97, 108, 108],
                            },
                          },
                          {
                            _switch: {
                              name: "scvBytes",
                              value: 13,
                            },
                            _arm: "bytes",
                            _armType: {
                              _maxLength: 4294967295,
                            },
                            _value: {
                              type: "Buffer",
                              data: [
                                51, 120, 205, 202, 109, 33, 164, 194, 5, 219,
                                69, 26, 124, 216, 96, 210, 220, 233, 172, 131,
                                124, 131, 55, 133, 20, 250, 59, 61, 195, 99,
                                234, 75,
                              ],
                            },
                          },
                          {
                            _switch: {
                              name: "scvSymbol",
                              value: 15,
                            },
                            _arm: "sym",
                            _armType: {
                              _maxLength: 32,
                            },
                            _value: {
                              type: "Buffer",
                              data: [116, 114, 97, 110, 115, 102, 101, 114],
                            },
                          },
                        ],
                        data: {
                          _switch: {
                            name: "scvVec",
                            value: 16,
                          },
                          _arm: "vec",
                          _armType: {
                            _childType: {
                              _maxLength: 2147483647,
                            },
                          },
                          _value: [
                            {
                              _switch: {
                                name: "scvAddress",
                                value: 18,
                              },
                              _arm: "address",
                              _value: {
                                _switch: {
                                  name: "scAddressTypeAccount",
                                  value: 0,
                                },
                                _arm: "accountId",
                                _value: {
                                  _switch: {
                                    name: "publicKeyTypeEd25519",
                                    value: 0,
                                  },
                                  _arm: "ed25519",
                                  _armType: {
                                    _length: 32,
                                  },
                                  _value: {
                                    type: "Buffer",
                                    data: [
                                      103, 128, 20, 230, 110, 101, 50, 114, 161,
                                      182, 112, 3, 7, 114, 137, 146, 71, 205,
                                      29, 71, 49, 173, 43, 60, 76, 234, 6, 247,
                                      203, 36, 131, 228,
                                    ],
                                  },
                                },
                              },
                            },
                            {
                              _switch: {
                                name: "scvAddress",
                                value: 18,
                              },
                              _arm: "address",
                              _value: {
                                _switch: {
                                  name: "scAddressTypeAccount",
                                  value: 0,
                                },
                                _arm: "accountId",
                                _value: {
                                  _switch: {
                                    name: "publicKeyTypeEd25519",
                                    value: 0,
                                  },
                                  _arm: "ed25519",
                                  _armType: {
                                    _length: 32,
                                  },
                                  _value: {
                                    type: "Buffer",
                                    data: [
                                      103, 128, 20, 230, 110, 101, 50, 114, 161,
                                      182, 112, 3, 7, 114, 137, 146, 71, 205,
                                      29, 71, 49, 173, 43, 60, 76, 234, 6, 247,
                                      203, 36, 131, 228,
                                    ],
                                  },
                                },
                              },
                            },
                            {
                              _switch: {
                                name: "scvI128",
                                value: 10,
                              },
                              _arm: "i128",
                              _value: {
                                _attributes: {
                                  hi: {
                                    _value: "0",
                                  },
                                  lo: {
                                    _value: "100000",
                                  },
                                },
                              },
                            },
                          ],
                        },
                      },
                    },
                  },
                },
              },
            },
          },
          {
            _attributes: {
              inSuccessfulContractCall: true,
              event: {
                _attributes: {
                  ext: {
                    _switch: 0,
                  },
                  contractId: {
                    type: "Buffer",
                    data: [
                      51, 120, 205, 202, 109, 33, 164, 194, 5, 219, 69, 26, 124,
                      216, 96, 210, 220, 233, 172, 131, 124, 131, 55, 133, 20,
                      250, 59, 61, 195, 99, 234, 75,
                    ],
                  },
                  type: {
                    name: "contract",
                    value: 1,
                  },
                  body: {
                    _switch: 0,
                    _arm: "v0",
                    _value: {
                      _attributes: {
                        topics: [
                          {
                            _switch: {
                              name: "scvSymbol",
                              value: 15,
                            },
                            _arm: "sym",
                            _armType: {
                              _maxLength: 32,
                            },
                            _value: {
                              type: "Buffer",
                              data: [116, 114, 97, 110, 115, 102, 101, 114],
                            },
                          },
                          {
                            _switch: {
                              name: "scvAddress",
                              value: 18,
                            },
                            _arm: "address",
                            _value: {
                              _switch: {
                                name: "scAddressTypeAccount",
                                value: 0,
                              },
                              _arm: "accountId",
                              _value: {
                                _switch: {
                                  name: "publicKeyTypeEd25519",
                                  value: 0,
                                },
                                _arm: "ed25519",
                                _armType: {
                                  _length: 32,
                                },
                                _value: {
                                  type: "Buffer",
                                  data: [
                                    103, 128, 20, 230, 110, 101, 50, 114, 161,
                                    182, 112, 3, 7, 114, 137, 146, 71, 205, 29,
                                    71, 49, 173, 43, 60, 76, 234, 6, 247, 203,
                                    36, 131, 228,
                                  ],
                                },
                              },
                            },
                          },
                          {
                            _switch: {
                              name: "scvAddress",
                              value: 18,
                            },
                            _arm: "address",
                            _value: {
                              _switch: {
                                name: "scAddressTypeAccount",
                                value: 0,
                              },
                              _arm: "accountId",
                              _value: {
                                _switch: {
                                  name: "publicKeyTypeEd25519",
                                  value: 0,
                                },
                                _arm: "ed25519",
                                _armType: {
                                  _length: 32,
                                },
                                _value: {
                                  type: "Buffer",
                                  data: [
                                    103, 128, 20, 230, 110, 101, 50, 114, 161,
                                    182, 112, 3, 7, 114, 137, 146, 71, 205, 29,
                                    71, 49, 173, 43, 60, 76, 234, 6, 247, 203,
                                    36, 131, 228,
                                  ],
                                },
                              },
                            },
                          },
                        ],
                        data: {
                          _switch: {
                            name: "scvI128",
                            value: 10,
                          },
                          _arm: "i128",
                          _value: {
                            _attributes: {
                              hi: {
                                _value: "0",
                              },
                              lo: {
                                _value: "100000",
                              },
                            },
                          },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
          {
            _attributes: {
              inSuccessfulContractCall: true,
              event: {
                _attributes: {
                  ext: {
                    _switch: 0,
                  },
                  contractId: {
                    type: "Buffer",
                    data: [
                      51, 120, 205, 202, 109, 33, 164, 194, 5, 219, 69, 26, 124,
                      216, 96, 210, 220, 233, 172, 131, 124, 131, 55, 133, 20,
                      250, 59, 61, 195, 99, 234, 75,
                    ],
                  },
                  type: {
                    name: "diagnostic",
                    value: 2,
                  },
                  body: {
                    _switch: 0,
                    _arm: "v0",
                    _value: {
                      _attributes: {
                        topics: [
                          {
                            _switch: {
                              name: "scvSymbol",
                              value: 15,
                            },
                            _arm: "sym",
                            _armType: {
                              _maxLength: 32,
                            },
                            _value: {
                              type: "Buffer",
                              data: [
                                102, 110, 95, 114, 101, 116, 117, 114, 110,
                              ],
                            },
                          },
                          {
                            _switch: {
                              name: "scvSymbol",
                              value: 15,
                            },
                            _arm: "sym",
                            _armType: {
                              _maxLength: 32,
                            },
                            _value: {
                              type: "Buffer",
                              data: [116, 114, 97, 110, 115, 102, 101, 114],
                            },
                          },
                        ],
                        data: {
                          _switch: {
                            name: "scvVoid",
                            value: 1,
                          },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
        ],
        transactionData: {
          _data: {
            _attributes: {
              ext: {
                _switch: 0,
              },
              resources: {
                _attributes: {
                  footprint: {
                    _attributes: {
                      readOnly: [
                        {
                          _switch: {
                            name: "contractData",
                            value: 6,
                          },
                          _arm: "contractData",
                          _value: {
                            _attributes: {
                              contract: {
                                _switch: {
                                  name: "scAddressTypeContract",
                                  value: 1,
                                },
                                _arm: "contractId",
                                _armType: {
                                  _length: 32,
                                },
                                _value: {
                                  type: "Buffer",
                                  data: [
                                    51, 120, 205, 202, 109, 33, 164, 194, 5,
                                    219, 69, 26, 124, 216, 96, 210, 220, 233,
                                    172, 131, 124, 131, 55, 133, 20, 250, 59,
                                    61, 195, 99, 234, 75,
                                  ],
                                },
                              },
                              key: {
                                _switch: {
                                  name: "scvLedgerKeyContractInstance",
                                  value: 20,
                                },
                              },
                              durability: {
                                name: "persistent",
                                value: 1,
                              },
                            },
                          },
                        },
                        {
                          _switch: {
                            name: "contractCode",
                            value: 7,
                          },
                          _arm: "contractCode",
                          _value: {
                            _attributes: {
                              hash: {
                                type: "Buffer",
                                data: [
                                  144, 12, 51, 182, 156, 190, 52, 116, 141, 244,
                                  68, 63, 118, 129, 119, 90, 2, 179, 5, 153,
                                  227, 186, 185, 199, 201, 248, 179, 34, 90, 59,
                                  31, 27,
                                ],
                              },
                            },
                          },
                        },
                      ],
                      readWrite: [
                        {
                          _switch: {
                            name: "contractData",
                            value: 6,
                          },
                          _arm: "contractData",
                          _value: {
                            _attributes: {
                              contract: {
                                _switch: {
                                  name: "scAddressTypeContract",
                                  value: 1,
                                },
                                _arm: "contractId",
                                _armType: {
                                  _length: 32,
                                },
                                _value: {
                                  type: "Buffer",
                                  data: [
                                    51, 120, 205, 202, 109, 33, 164, 194, 5,
                                    219, 69, 26, 124, 216, 96, 210, 220, 233,
                                    172, 131, 124, 131, 55, 133, 20, 250, 59,
                                    61, 195, 99, 234, 75,
                                  ],
                                },
                              },
                              key: {
                                _switch: {
                                  name: "scvVec",
                                  value: 16,
                                },
                                _arm: "vec",
                                _armType: {
                                  _childType: {
                                    _maxLength: 2147483647,
                                  },
                                },
                                _value: [
                                  {
                                    _switch: {
                                      name: "scvSymbol",
                                      value: 15,
                                    },
                                    _arm: "sym",
                                    _armType: {
                                      _maxLength: 32,
                                    },
                                    _value: {
                                      type: "Buffer",
                                      data: [66, 97, 108, 97, 110, 99, 101],
                                    },
                                  },
                                  {
                                    _switch: {
                                      name: "scvAddress",
                                      value: 18,
                                    },
                                    _arm: "address",
                                    _value: {
                                      _switch: {
                                        name: "scAddressTypeAccount",
                                        value: 0,
                                      },
                                      _arm: "accountId",
                                      _value: {
                                        _switch: {
                                          name: "publicKeyTypeEd25519",
                                          value: 0,
                                        },
                                        _arm: "ed25519",
                                        _armType: {
                                          _length: 32,
                                        },
                                        _value: {
                                          type: "Buffer",
                                          data: [
                                            103, 128, 20, 230, 110, 101, 50,
                                            114, 161, 182, 112, 3, 7, 114, 137,
                                            146, 71, 205, 29, 71, 49, 173, 43,
                                            60, 76, 234, 6, 247, 203, 36, 131,
                                            228,
                                          ],
                                        },
                                      },
                                    },
                                  },
                                ],
                              },
                              durability: {
                                name: "persistent",
                                value: 1,
                              },
                            },
                          },
                        },
                      ],
                    },
                  },
                  instructions: 817757,
                  diskReadBytes: 0,
                  writeBytes: 148,
                },
              },
              resourceFee: {
                _value: "93238",
              },
            },
          },
        },
        minResourceFee: "93238",
        result: {
          auth: [
            {
              _attributes: {
                credentials: {
                  _switch: {
                    name: "sorobanCredentialsSourceAccount",
                    value: 0,
                  },
                },
                rootInvocation: {
                  _attributes: {
                    function: {
                      _switch: {
                        name: "sorobanAuthorizedFunctionTypeContractFn",
                        value: 0,
                      },
                      _arm: "contractFn",
                      _value: {
                        _attributes: {
                          contractAddress: {
                            _switch: {
                              name: "scAddressTypeContract",
                              value: 1,
                            },
                            _arm: "contractId",
                            _armType: {
                              _length: 32,
                            },
                            _value: {
                              type: "Buffer",
                              data: [
                                51, 120, 205, 202, 109, 33, 164, 194, 5, 219,
                                69, 26, 124, 216, 96, 210, 220, 233, 172, 131,
                                124, 131, 55, 133, 20, 250, 59, 61, 195, 99,
                                234, 75,
                              ],
                            },
                          },
                          functionName: {
                            type: "Buffer",
                            data: [116, 114, 97, 110, 115, 102, 101, 114],
                          },
                          args: [
                            {
                              _switch: {
                                name: "scvAddress",
                                value: 18,
                              },
                              _arm: "address",
                              _value: {
                                _switch: {
                                  name: "scAddressTypeAccount",
                                  value: 0,
                                },
                                _arm: "accountId",
                                _value: {
                                  _switch: {
                                    name: "publicKeyTypeEd25519",
                                    value: 0,
                                  },
                                  _arm: "ed25519",
                                  _armType: {
                                    _length: 32,
                                  },
                                  _value: {
                                    type: "Buffer",
                                    data: [
                                      103, 128, 20, 230, 110, 101, 50, 114, 161,
                                      182, 112, 3, 7, 114, 137, 146, 71, 205,
                                      29, 71, 49, 173, 43, 60, 76, 234, 6, 247,
                                      203, 36, 131, 228,
                                    ],
                                  },
                                },
                              },
                            },
                            {
                              _switch: {
                                name: "scvAddress",
                                value: 18,
                              },
                              _arm: "address",
                              _value: {
                                _switch: {
                                  name: "scAddressTypeAccount",
                                  value: 0,
                                },
                                _arm: "accountId",
                                _value: {
                                  _switch: {
                                    name: "publicKeyTypeEd25519",
                                    value: 0,
                                  },
                                  _arm: "ed25519",
                                  _armType: {
                                    _length: 32,
                                  },
                                  _value: {
                                    type: "Buffer",
                                    data: [
                                      103, 128, 20, 230, 110, 101, 50, 114, 161,
                                      182, 112, 3, 7, 114, 137, 146, 71, 205,
                                      29, 71, 49, 173, 43, 60, 76, 234, 6, 247,
                                      203, 36, 131, 228,
                                    ],
                                  },
                                },
                              },
                            },
                            {
                              _switch: {
                                name: "scvI128",
                                value: 10,
                              },
                              _arm: "i128",
                              _value: {
                                _attributes: {
                                  hi: {
                                    _value: "0",
                                  },
                                  lo: {
                                    _value: "100000",
                                  },
                                },
                              },
                            },
                          ],
                        },
                      },
                    },
                    subInvocations: [],
                  },
                },
              },
            },
          ],
          retval: {
            _switch: {
              name: "scvVoid",
              value: 1,
            },
          },
        },
        stateChanges: [
          {
            type: "updated",
            key: {
              _switch: {
                name: "contractData",
                value: 6,
              },
              _arm: "contractData",
              _value: {
                _attributes: {
                  contract: {
                    _switch: {
                      name: "scAddressTypeContract",
                      value: 1,
                    },
                    _arm: "contractId",
                    _armType: {
                      _length: 32,
                    },
                    _value: {
                      type: "Buffer",
                      data: [
                        51, 120, 205, 202, 109, 33, 164, 194, 5, 219, 69, 26,
                        124, 216, 96, 210, 220, 233, 172, 131, 124, 131, 55,
                        133, 20, 250, 59, 61, 195, 99, 234, 75,
                      ],
                    },
                  },
                  key: {
                    _switch: {
                      name: "scvVec",
                      value: 16,
                    },
                    _arm: "vec",
                    _armType: {
                      _childType: {
                        _maxLength: 2147483647,
                      },
                    },
                    _value: [
                      {
                        _switch: {
                          name: "scvSymbol",
                          value: 15,
                        },
                        _arm: "sym",
                        _armType: {
                          _maxLength: 32,
                        },
                        _value: {
                          type: "Buffer",
                          data: [66, 97, 108, 97, 110, 99, 101],
                        },
                      },
                      {
                        _switch: {
                          name: "scvAddress",
                          value: 18,
                        },
                        _arm: "address",
                        _value: {
                          _switch: {
                            name: "scAddressTypeAccount",
                            value: 0,
                          },
                          _arm: "accountId",
                          _value: {
                            _switch: {
                              name: "publicKeyTypeEd25519",
                              value: 0,
                            },
                            _arm: "ed25519",
                            _armType: {
                              _length: 32,
                            },
                            _value: {
                              type: "Buffer",
                              data: [
                                103, 128, 20, 230, 110, 101, 50, 114, 161, 182,
                                112, 3, 7, 114, 137, 146, 71, 205, 29, 71, 49,
                                173, 43, 60, 76, 234, 6, 247, 203, 36, 131, 228,
                              ],
                            },
                          },
                        },
                      },
                    ],
                  },
                  durability: {
                    name: "persistent",
                    value: 1,
                  },
                },
              },
            },
            before: {
              _attributes: {
                lastModifiedLedgerSeq: 60906681,
                data: {
                  _switch: {
                    name: "contractData",
                    value: 6,
                  },
                  _arm: "contractData",
                  _value: {
                    _attributes: {
                      ext: {
                        _switch: 0,
                      },
                      contract: {
                        _switch: {
                          name: "scAddressTypeContract",
                          value: 1,
                        },
                        _arm: "contractId",
                        _armType: {
                          _length: 32,
                        },
                        _value: {
                          type: "Buffer",
                          data: [
                            51, 120, 205, 202, 109, 33, 164, 194, 5, 219, 69,
                            26, 124, 216, 96, 210, 220, 233, 172, 131, 124, 131,
                            55, 133, 20, 250, 59, 61, 195, 99, 234, 75,
                          ],
                        },
                      },
                      key: {
                        _switch: {
                          name: "scvVec",
                          value: 16,
                        },
                        _arm: "vec",
                        _armType: {
                          _childType: {
                            _maxLength: 2147483647,
                          },
                        },
                        _value: [
                          {
                            _switch: {
                              name: "scvSymbol",
                              value: 15,
                            },
                            _arm: "sym",
                            _armType: {
                              _maxLength: 32,
                            },
                            _value: {
                              type: "Buffer",
                              data: [66, 97, 108, 97, 110, 99, 101],
                            },
                          },
                          {
                            _switch: {
                              name: "scvAddress",
                              value: 18,
                            },
                            _arm: "address",
                            _value: {
                              _switch: {
                                name: "scAddressTypeAccount",
                                value: 0,
                              },
                              _arm: "accountId",
                              _value: {
                                _switch: {
                                  name: "publicKeyTypeEd25519",
                                  value: 0,
                                },
                                _arm: "ed25519",
                                _armType: {
                                  _length: 32,
                                },
                                _value: {
                                  type: "Buffer",
                                  data: [
                                    103, 128, 20, 230, 110, 101, 50, 114, 161,
                                    182, 112, 3, 7, 114, 137, 146, 71, 205, 29,
                                    71, 49, 173, 43, 60, 76, 234, 6, 247, 203,
                                    36, 131, 228,
                                  ],
                                },
                              },
                            },
                          },
                        ],
                      },
                      durability: {
                        name: "persistent",
                        value: 1,
                      },
                      val: {
                        _switch: {
                          name: "scvI128",
                          value: 10,
                        },
                        _arm: "i128",
                        _value: {
                          _attributes: {
                            hi: {
                              _value: "0",
                            },
                            lo: {
                              _value: "109268289",
                            },
                          },
                        },
                      },
                    },
                  },
                },
                ext: {
                  _switch: 0,
                },
              },
            },
            after: {
              _attributes: {
                lastModifiedLedgerSeq: 60906681,
                data: {
                  _switch: {
                    name: "contractData",
                    value: 6,
                  },
                  _arm: "contractData",
                  _value: {
                    _attributes: {
                      ext: {
                        _switch: 0,
                      },
                      contract: {
                        _switch: {
                          name: "scAddressTypeContract",
                          value: 1,
                        },
                        _arm: "contractId",
                        _armType: {
                          _length: 32,
                        },
                        _value: {
                          type: "Buffer",
                          data: [
                            51, 120, 205, 202, 109, 33, 164, 194, 5, 219, 69,
                            26, 124, 216, 96, 210, 220, 233, 172, 131, 124, 131,
                            55, 133, 20, 250, 59, 61, 195, 99, 234, 75,
                          ],
                        },
                      },
                      key: {
                        _switch: {
                          name: "scvVec",
                          value: 16,
                        },
                        _arm: "vec",
                        _armType: {
                          _childType: {
                            _maxLength: 2147483647,
                          },
                        },
                        _value: [
                          {
                            _switch: {
                              name: "scvSymbol",
                              value: 15,
                            },
                            _arm: "sym",
                            _armType: {
                              _maxLength: 32,
                            },
                            _value: {
                              type: "Buffer",
                              data: [66, 97, 108, 97, 110, 99, 101],
                            },
                          },
                          {
                            _switch: {
                              name: "scvAddress",
                              value: 18,
                            },
                            _arm: "address",
                            _value: {
                              _switch: {
                                name: "scAddressTypeAccount",
                                value: 0,
                              },
                              _arm: "accountId",
                              _value: {
                                _switch: {
                                  name: "publicKeyTypeEd25519",
                                  value: 0,
                                },
                                _arm: "ed25519",
                                _armType: {
                                  _length: 32,
                                },
                                _value: {
                                  type: "Buffer",
                                  data: [
                                    103, 128, 20, 230, 110, 101, 50, 114, 161,
                                    182, 112, 3, 7, 114, 137, 146, 71, 205, 29,
                                    71, 49, 173, 43, 60, 76, 234, 6, 247, 203,
                                    36, 131, 228,
                                  ],
                                },
                              },
                            },
                          },
                        ],
                      },
                      durability: {
                        name: "persistent",
                        value: 1,
                      },
                      val: {
                        _switch: {
                          name: "scvI128",
                          value: 10,
                        },
                        _arm: "i128",
                        _value: {
                          _attributes: {
                            hi: {
                              _value: "0",
                            },
                            lo: {
                              _value: "109268289",
                            },
                          },
                        },
                      },
                    },
                  },
                },
                ext: {
                  _switch: 0,
                },
              },
            },
          },
        ],
      },
      preparedTransaction:
        "AAAAAgAAAABngBTmbmUycqG2cAMHcomSR80dRzGtKzxM6gb3yySD5AABbJoCjnUGAAABwgAAAAEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAGAAAAAAAAAABM3jNym0hpMIF20UafNhg0tzprIN8gzeFFPo7PcNj6ksAAAAIdHJhbnNmZXIAAAADAAAAEgAAAAAAAAAAZ4AU5m5lMnKhtnADB3KJkkfNHUcxrSs8TOoG98skg+QAAAASAAAAAAAAAABngBTmbmUycqG2cAMHcomSR80dRzGtKzxM6gb3yySD5AAAAAoAAAAAAAAAAAAAAAAAAYagAAAAAQAAAAAAAAAAAAAAATN4zcptIaTCBdtFGnzYYNLc6ayDfIM3hRT6Oz3DY+pLAAAACHRyYW5zZmVyAAAAAwAAABIAAAAAAAAAAGeAFOZuZTJyobZwAwdyiZJHzR1HMa0rPEzqBvfLJIPkAAAAEgAAAAAAAAAAZ4AU5m5lMnKhtnADB3KJkkfNHUcxrSs8TOoG98skg+QAAAAKAAAAAAAAAAAAAAAAAAGGoAAAAAAAAAABAAAAAAAAAAIAAAAGAAAAATN4zcptIaTCBdtFGnzYYNLc6ayDfIM3hRT6Oz3DY+pLAAAAFAAAAAEAAAAHkAwztpy+NHSN9EQ/doF3WgKzBZnjurnHyfizIlo7HxsAAAABAAAABgAAAAEzeM3KbSGkwgXbRRp82GDS3Omsg3yDN4UU+js9w2PqSwAAABAAAAABAAAAAgAAAA8AAAAHQmFsYW5jZQAAAAASAAAAAAAAAABngBTmbmUycqG2cAMHcomSR80dRzGtKzxM6gb3yySD5AAAAAEADHpdAAAAAAAAAJQAAAAAAAFsNgAAAAA=",
    };

    await route.fulfill({ json, status: 200 });
  });
};

/**
 * Stubs the memo-required accounts API endpoint
 * @param page - Playwright page
 * @param memoRequiredAddress - Address that requires a memo
 */
export const stubMemoRequiredAccounts = async (
  page: Page,
  memoRequiredAddress: string,
) => {
  await page.route(
    "**/api.stellar.expert/explorer/directory**",
    async (route) => {
      const json = {
        _embedded: {
          records: [
            {
              address: memoRequiredAddress,
              tags: ["memo-required"],
            },
          ],
        },
      };
      await route.fulfill({ json });
    },
  );
};

export const stubSimulateSendCollectible = async (page: Page) => {
  await page.route("**/simulate-tx", async (route) => {
    const json = {
      preparedTransaction:
        "AAAAAgAAAABngBTmbmUycqG2cAMHcomSR80dRzGtKzxM6gb3yySD5AACQ3sCjnUGAAABkQAAAAEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAGAAAAAAAAAABp4YjrCeaVIvf6/Qjtqbnv4gmHScnZ/YgfjDVWV8aKUEAAAAIdHJhbnNmZXIAAAADAAAAEgAAAAAAAAAAZ4AU5m5lMnKhtnADB3KJkkfNHUcxrSs8TOoG98skg+QAAAASAAAAAAAAAABVZkfzT8IUCc68cala6hWfNx8vR5j+La0nQf3V+7AGYwAAAAMAAAACAAAAAQAAAAAAAAAAAAAAAaeGI6wnmlSL3+v0I7am57+IJh0nJ2f2IH4w1VlfGilBAAAACHRyYW5zZmVyAAAAAwAAABIAAAAAAAAAAGeAFOZuZTJyobZwAwdyiZJHzR1HMa0rPEzqBvfLJIPkAAAAEgAAAAAAAAAAVWZH80/CFAnOvHGpWuoVnzcfL0eY/i2tJ0H91fuwBmMAAAADAAAAAgAAAAAAAAABAAAAAAAAAAIAAAAGAAAAAaeGI6wnmlSL3+v0I7am57+IJh0nJ2f2IH4w1VlfGilBAAAAFAAAAAEAAAAHP3eS4onfldMZntnbNaDPKlFUqmTNcpioxEG3FwIwY1sAAAAGAAAABgAAAAGnhiOsJ5pUi9/r9CO2pue/iCYdJydn9iB+MNVZXxopQQAAABAAAAABAAAAAgAAAA8AAAAIQXBwcm92YWwAAAADAAAAAgAAAAAAAAAGAAAAAaeGI6wnmlSL3+v0I7am57+IJh0nJ2f2IH4w1VlfGilBAAAAEAAAAAEAAAACAAAADwAAAAdCYWxhbmNlAAAAABIAAAAAAAAAAFVmR/NPwhQJzrxxqVrqFZ83Hy9HmP4trSdB/dX7sAZjAAAAAQAAAAYAAAABp4YjrCeaVIvf6/Qjtqbnv4gmHScnZ/YgfjDVWV8aKUEAAAAQAAAAAQAAAAIAAAAPAAAAB0JhbGFuY2UAAAAAEgAAAAAAAAAAZ4AU5m5lMnKhtnADB3KJkkfNHUcxrSs8TOoG98skg+QAAAABAAAABgAAAAGnhiOsJ5pUi9/r9CO2pue/iCYdJydn9iB+MNVZXxopQQAAABAAAAABAAAAAgAAAA8AAAAFT3duZXIAAAAAAAADAAAAAgAAAAEAAAAGAAAAAaeGI6wnmlSL3+v0I7am57+IJh0nJ2f2IH4w1VlfGilBAAAAEAAAAAEAAAACAAAADwAAAAtPd25lclRva2VucwAAAAASAAAAAAAAAABVZkfzT8IUCc68cala6hWfNx8vR5j+La0nQf3V+7AGYwAAAAEAAAAGAAAAAaeGI6wnmlSL3+v0I7am57+IJh0nJ2f2IH4w1VlfGilBAAAAEAAAAAEAAAACAAAADwAAAAtPd25lclRva2VucwAAAAASAAAAAAAAAABngBTmbmUycqG2cAMHcomSR80dRzGtKzxM6gb3yySD5AAAAAEAGSIiAAAAAAAAAsgAAAAAAAJDewAAAAA=",
      simulationResponse: {
        minResourceFee: "100",
      },
    };
    await route.fulfill({ json });
  });
};

export const stubScanTx = async (page: Page) => {
  await page.route("**/scan-tx", async (route) => {
    const json = {
      data: {
        simulation: {
          status: "Success",
        },
        validation: {
          status: "Success",
        },
      },
    };
    await route.fulfill({ json });
  });
};

export const stubScanTxWithUnfundedWarning = async (page: Page) => {
  await page.route("**/scan-tx", async (route) => {
    const json = {
      data: {
        simulation: {
          status: "Success",
        },
        validation: {
          status: "Success",
          result_type: "Warning",
          description:
            "This is a new account and needs at least 1 XLM to be created. It looks like you may not be sending enough XLM to create this account.",
          features: [
            {
              type: "UNFUNDED_ACCOUNT",
              description:
                "This is a new account and needs at least 1 XLM to be created",
            },
          ],
        },
      },
    };
    await route.fulfill({ json });
  });
};

export const stubScanTxWithUnfundedNonNativeWarning = async (page: Page) => {
  await page.route("**/scan-tx", async (route) => {
    const json = {
      data: {
        simulation: {
          status: "Success",
        },
        validation: {
          status: "Success",
          result_type: "Warning",
          description:
            "This is a new account and needs 1 XLM in order to get started. You are attempting to send a non-native asset to an unfunded account.",
          features: [
            {
              type: "UNFUNDED_ACCOUNT",
              description:
                "This is a new account and needs 1 XLM in order to get started",
            },
          ],
        },
      },
    };
    await route.fulfill({ json });
  });
};

export const stubSubmitTx = async (page: Page) => {
  await page.route("**/submit-tx", async (route) => {
    const json = {
      successful: true,
    };
    await route.fulfill({ json });
  });
};

export const stubFeeStats = async (page: Page) => {
  await page.route("**/fee_stats", async (route) => {
    const json = {
      last_ledger: "60377558",
      last_ledger_base_fee: "100",
      ledger_capacity_usage: "1.06",
      fee_charged: {
        max: "179360",
        min: "100",
        mode: "100",
        p10: "100",
        p20: "100",
        p30: "100",
        p40: "100",
        p50: "100",
        p60: "27565",
        p70: "27644",
        p80: "27644",
        p90: "27644",
        p95: "27644",
        p99: "62292",
      },
      max_fee: {
        max: "121200000",
        min: "100",
        mode: "100",
        p10: "101",
        p20: "2823",
        p30: "21009",
        p40: "46875",
        p50: "46875",
        p60: "46875",
        p70: "46875",
        p80: "100000",
        p90: "1000000",
        p95: "2000001",
        p99: "10000000",
      },
    };
    await route.fulfill({ json });
  });
};

/**
 * Stub helper for conditional account balances routing
 * Returns unfunded response for specified destination, funded response for sender
 * Useful for tests that need to differentiate between sender and recipient balances
 * @param page - The Playwright page object
 * @param unfundedDestination - The address of the unfunded destination
 * @param senderAssets - Optional object defining sender's asset balances
 */
export const stubAccountBalancesWithUnfundedDestination = async (
  page: Page,
  unfundedDestination: string,
  senderAssets?: {
    [key: string]: {
      code: string;
      issuer?: string;
      total: string;
      available: string;
      limit?: string;
      type?: string;
    };
  },
) => {
  // Default sender balances
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const balances: { [key: string]: any } = {
    native: {
      token: {
        type: "native",
        code: "XLM",
      },
      total: "9697.8556678",
      available: "9697.8556678",
      sellingLiabilities: "0",
      buyingLiabilities: "0",
      minimumBalance: "1",
      blockaidData: {
        result_type: "Benign",
        malicious_score: "0.0",
        attack_types: {},
        chain: "stellar",
        address: "",
        metadata: {
          type: "",
        },
        fees: {},
        features: [],
        trading_limits: {},
        financial_stats: {},
      },
    },
  };

  // Add custom sender assets if provided
  if (senderAssets) {
    Object.entries(senderAssets).forEach(([key, asset]) => {
      balances[key] = {
        token: {
          type: asset.type || "credit_alphanum4",
          code: asset.code,
          ...(asset.issuer && { issuer: { key: asset.issuer } }),
        },
        total: asset.total,
        available: asset.available,
        sellingLiabilities: "0",
        buyingLiabilities: "0",
        ...(asset.limit && { limit: asset.limit }),
        blockaidData: {
          result_type: "Benign",
          malicious_score: "0.0",
          attack_types: {},
          chain: "stellar",
          address: `${asset.code}${asset.issuer ? "-" + asset.issuer : ""}`,
          metadata: {
            type: "",
          },
          fees: {},
          features: [],
          trading_limits: {},
          financial_stats: {},
        },
      };
    });
  }

  const senderFixture = {
    balances,
    isFunded: true,
    subentryCount: Object.keys(balances).length - 1,
  };

  await page.route("**/account-balances/**", async (route) => {
    const url = new URL(route.request().url());
    const address = url.pathname.split("/").pop();

    if (address === unfundedDestination) {
      // Unfunded destination response
      const json = {
        balances: {},
        isFunded: false,
        subentryCount: 0,
        error: {
          horizon: null,
          soroban: null,
        },
      };
      return route.fulfill({ json });
    }

    const json = {
      ...senderFixture,
      error: {
        horizon: null,
        soroban: null,
      },
    };
    await route.fulfill({ json });
  });

  // v2 fan-out: the unfunded destination is served with is_funded=false and
  // empty balances, matching the real backend's account-not-found shape.
  await stubAccountBalancesV2(page, (address) =>
    address === unfundedDestination ? null : senderFixture,
  );
};

/**
 * Comprehensive stub setup for all external API calls
 * Call this early in tests to ensure all external APIs are stubbed
 */
export const stubAllExternalApis = async (
  page: Page,
  context: BrowserContext,
) => {
  // User notification
  await stubUserNotification(context);

  // Feature flags
  await stubFeatureFlags(context);
  await stubExperimentDefaults(context);

  // RPC health is fetched by the background service worker
  await stubRpcHealth(context);

  // Subscription account
  await stubSubscriptionAccount(context);

  // Stellar Asset List
  await stubStellarAssetList(page);
  // Asset search is fetched by the background service worker
  await stubAssetSearch(context);

  // Token metadata
  await stubTokenDetails(page);
  await stubTokenPrices(page);
  await stubIsSac(page);
  // AssetDetail mounts these on mainnet (the flag defaults on); background
  // service-worker fetches, so they go on the context.
  await stubTokenPriceHistory(context);
  await stubTokenStats(context);

  // Horizon endpoints
  await stubFeeStats(page);
  await stubHorizonAccounts(page);
  await stubHorizonTransactions(page);

  // Backend transaction endpoints
  await stubBackendSimulateTx(page);
  await stubBackendSubmitTx(page);
  await stubSimulateTokenTransfer(page);

  // Federated address resolution
  await stubStellarToml(page);
  await stubFederation(page);

  // Friendbot (testnet funding)
  await stubFriendbot(page);

  // Account balances
  await stubDefaultAccountBalances(page);

  // Collectibles
  await stubCollectibles(page, context);

  // Blend positions, which Home requests while `positions_enabled` is on
  await stubAccountPositions(context);

  // Discover protocols
  await stubDiscoverProtocols(page);

  // Mercury/History endpoints
  // Note: Tests that need account history should call stubAccountHistory() instead
  // to provide their own test data
  await stubAccountHistory(context);
  await stubMercuryTransactions(page);

  // RPC and Soroban
  await stubSorobanRpc(page);

  // Backend settings and health checks
  await stubBackendSettingsEndpoint(page);
  await stubRpcHealth(context);

  // Ledger keys accounts
  await stubLedgerKeysAccounts(page);

  // Blockaid scan
  await stubScanTx(page);
  await stubScanDapp(context);

  await stubSwapQuotes(context);
  await stubSwapTx(context);
};

export const stubBackendSettings = async (page: Page) => {
  await page.route("**/feature-flags", async (route) => {
    await route.fulfill({
      json: {
        useSorobanPublic: true,
      },
    });
  });

  await page.route("**/user-notification", async (route) => {
    await route.fulfill({
      json: {
        enabled: false,
        message: "",
      },
    });
  });
};

/**
 * Stub a specific API endpoint with custom response
 * Useful for test-specific overrides
 */
export const stubApiEndpoint = async (
  page: Page,
  pattern: string,
  response: any,
) => {
  await page.route(pattern, async (route) => {
    await route.fulfill({ json: response });
  });
};

/**
 * Abort a specific API endpoint
 * Useful for testing error handling
 */
export const abortApiEndpoint = async (page: Page, pattern: string) => {
  await page.route(pattern, async (route) => {
    await route.abort("failed");
  });
};

/**
 * Stubs scan-asset endpoint to return an HTTP 500 error
 * Simulates a backend failure during asset scanning
 */
export const stubScanAssetServerError = async (page: Page | BrowserContext) => {
  await page.route("**/scan-asset**", async (route) => {
    await route.fulfill({
      status: 500,
      json: { data: null, error: "Internal Server Error" },
    });
  });
};

/**
 * Stubs scan-tx endpoint to return an HTTP 500 error
 * Simulates a backend failure during transaction scanning
 */
export const stubScanTxServerError = async (page: Page | BrowserContext) => {
  await page.route("**/scan-tx**", async (route) => {
    await route.fulfill({
      status: 500,
      json: { data: null, error: "Internal Server Error" },
    });
  });
};

/**
 * Stubs scan-asset endpoint with a delayed response
 * Simulates a slow API response for testing race conditions
 */
export const stubScanAssetDelayed = async (
  page: Page | BrowserContext,
  delayMs: number,
) => {
  await page.route("**/scan-asset**", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, delayMs));
    const json = {
      data: {
        result_type: "Benign",
        malicious_score: "0.0",
        attack_types: {},
        chain: "stellar",
        address: "",
        metadata: { type: "" },
        fees: {},
        features: [],
        trading_limits: {},
        financial_stats: {},
      },
      error: null,
    };
    await route.fulfill({ json });
  });
};

/**
 * Stubs report-transaction-warning endpoint
 * Returns a successful response for reporting transaction warnings
 */
export const stubReportTransactionWarning = async (
  page: Page | BrowserContext,
) => {
  await page.route("**/report-transaction-warning**", async (route) => {
    const json = {
      data: 123,
      error: null,
    };
    await route.fulfill({ json });
  });
};

// ---------------------------------------------------------------------------
// Maintenance mode Experiment API stubs
// ---------------------------------------------------------------------------

const AMPLITUDE_EXPERIMENT_VARDATA_ROUTE = "**/sdk/v2/vardata**";
const MAINTENANCE_VARIANT_VALUE = "on";

/**
 * Answers the Experiment flag request with no variants, so every flag keeps
 * its default and balances don't wait on a real Amplitude request. Specs that
 * need a variant register a page route, which takes precedence over this one.
 */
export const stubExperimentDefaults = async (context: BrowserContext) => {
  await context.route(AMPLITUDE_EXPERIMENT_VARDATA_ROUTE, async (route) => {
    await route.fulfill({ json: {} });
  });
};

const stubExperimentVariants = async (
  page: Page,
  variants: Record<string, { payload?: unknown }>,
) => {
  await page.route(AMPLITUDE_EXPERIMENT_VARDATA_ROUTE, async (route) => {
    const response = Object.fromEntries(
      Object.entries(variants).map(([flagKey, variant]) => [
        flagKey,
        {
          key: MAINTENANCE_VARIANT_VALUE,
          value: MAINTENANCE_VARIANT_VALUE,
          ...(variant.payload !== undefined
            ? { payload: variant.payload }
            : {}),
        },
      ]),
    );

    await route.fulfill({ json: response });
  });

  await page.reload({ waitUntil: "domcontentloaded" });
};

/**
 * Stubs Amplitude Experiment to return a `maintenance_screen` variant, then
 * reloads the popup so `useRemoteConfig` fetches and applies the response.
 *
 * @param page - The extension popup page
 * @param content - Title and body paragraphs to display on the overlay
 */
export const stubMaintenanceScreenVariant = async (
  page: Page,
  content: { title: string; body: string[] },
) => {
  await stubExperimentVariants(page, {
    maintenance_screen: {
      payload: {
        content: {
          title: { en: content.title },
          body: { en: content.body },
        },
      },
    },
  });
};

/**
 * Stubs Amplitude Experiment to return a `maintenance_banner` variant, then
 * reloads the popup so `useRemoteConfig` fetches and applies the response.
 *
 * @param page - The extension popup page
 * @param content - Banner title, theme, and optional url/modal payload
 */
export const stubMaintenanceBannerVariant = async (
  page: Page,
  content: {
    theme: string;
    bannerTitle: string;
    url?: string;
    modal?: { title: string; body: string[] };
  },
) => {
  const rawPayload: Record<string, unknown> = {
    theme: content.theme,
    banner: { title: { en: content.bannerTitle } },
  };

  if (content.url) {
    rawPayload.url = content.url;
  }

  if (content.modal) {
    rawPayload.modal = {
      title: { en: content.modal.title },
      body: { en: content.modal.body },
    };
  }

  await stubExperimentVariants(page, {
    maintenance_banner: {
      payload: rawPayload,
    },
  });
};

/**
 * Stubs the asset-list endpoint so that the given contractId appears as a
 * verified token. This causes getVerifiedTokens() to return a non-empty array,
 * which sets isVerifiedToken=true in AddToken so the verification chip shows
 * "Verified" instead of "Unverified".
 *
 * Use page.route() (popup-level) for SEP-41 tokens and context.addInitScript()
 * for the SAC flow (where the popup is created before page.route() can fire).
 *
 * @param page - Playwright Page or BrowserContext to attach the route to
 * @param contractId - The contract address that should appear as verified
 */
export const stubVerifiedToken = async (
  page: Page | BrowserContext,
  contractId: string,
) => {
  const verifiedAssetList = {
    ...STELLAR_EXPERT_ASSET_LIST_JSON,
    assets: [
      ...STELLAR_EXPERT_ASSET_LIST_JSON.assets,
      {
        code: "E2E",
        issuer: "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
        contract: contractId,
        name: "E2E Token",
        org: "unknown",
        domain: "example.com",
        decimals: 7,
      },
    ],
  };

  await page.route("*/**/testnet/asset-list/**", async (route) => {
    await route.fulfill({ json: verifiedAssetList });
  });
};

/**
 * The deterministic test account's public key — derived from the mnemonic
 * `loginToTestAccount` imports (login.ts's `TEST_ACCOUNT_WORDS`). Coincidentally
 * the same string as `SAC_ISSUER` above; that constant exists for an unrelated
 * reason (a stand-in SAC issuer for the AddToken tests), not because it names
 * this account, so it is kept as its own symbol here rather than reused.
 */
export const TEST_ACCOUNT_PUBLIC_KEY =
  "GDF32CQINROD3E2LMCGZUDVMWTXCJFR5SBYVRJ7WAAIAS3P7DCVWZEFY";

/**
 * Baseline positions response: a known account holding nothing.
 *
 * Home requests positions on every load while `positions_enabled` is on
 * (`getBlendPositions`, through `useHomePositions`), so every suite that
 * reaches Home needs this route stubbed or the request falls through to a real
 * call against INDEXER_V2_URL.
 * Registered from `stubAllExternalApis` for exactly that reason.
 *
 * Suites that need real positions call `stubBlendEarn` below, which registers
 * this same `**\/accounts/positions**` pattern again, later — in Playwright a
 * later-registered route wins the match, the same layering `stubEarnSimulateTx`
 * relies on just below to override `stubBackendSimulateTx`'s `**\/simulate-tx**`
 * route. `loginToTestAccount` runs `stubOverrides` after `stubAllExternalApis`,
 * so `stubBlendEarn`'s positions always take over wherever a test opts in.
 *
 * `/accounts/positions` is a freighter-backend-v2 endpoint the background
 * service worker fetches (see `stubBlendEarn`'s own comment below), so this
 * must be registered on the BrowserContext — `page.route` would never see it.
 */
export const stubAccountPositions = async (context: BrowserContext) => {
  await context.route("**/accounts/positions**", async (route) => {
    await route.fulfill({
      json: {
        data: [
          {
            address: TEST_ACCOUNT_PUBLIC_KEY,
            total_value_usd: null,
            net_apy: null,
            positions: [],
            backstop: [],
          },
        ],
      },
    });
  });
};

/**
 * A prepared Soroban envelope for `submit` on the mainnet Fixed v2.1 pool,
 * sourced by the e2e test account. Generated with the SDK rather than
 * hand-trimmed, so it round-trips through `TransactionBuilder.fromXDR` under
 * both network passphrases.
 */
const EARN_PREPARED_TX_XDR =
  "AAAAAgAAAADLvQoIbFw9k0tgjZoOrLTuJJY9kHFYp/YAEAlt/xirbAASM1YAAAAASZYC0wAAAAEAAAAAAAAAAAAAAABqh3mXAAAAAAAAAAEAAAAAAAAAGAAAAAAAAAABQKBmhEhAUGhiMGMtWUmeytQxITzKv/gY/dgKkQ2DWogAAAAGc3VibWl0AAAAAAAEAAAAEgAAAAAAAAAAy70KCGxcPZNLYI2aDqy07iSWPZBxWKf2ABAJbf8Yq2wAAAASAAAAAAAAAADLvQoIbFw9k0tgjZoOrLTuJJY9kHFYp/YAEAlt/xirbAAAABIAAAAAAAAAAMu9CghsXD2TS2CNmg6stO4klj2QcVin9gAQCW3/GKtsAAAAEAAAAAEAAAABAAAAEQAAAAEAAAADAAAADwAAAAdhZGRyZXNzAAAAABIAAAABJbT82FmuwvpjSEOMSJs8PBDJi20hvk/TyzDLaJU++XcAAAAPAAAABmFtb3VudAAAAAAACgAAAAAAAAAAAAAAADuaygAAAAAPAAAADHJlcXVlc3RfdHlwZQAAAAMAAAACAAAAAAAAAAEAAAAAAAAAAAAAAAAAHoSAAAATiAAAC7gAAAAAAAhWWwAAAAA=";

/**
 * Earn-scoped override for the deposit's simulation.
 *
 * The shared `stubBackendSimulateTx` returns a placeholder `preparedTransaction`
 * that is not a decodable envelope. Specs that never sign it are unaffected, but
 * the Earn deposit hands that XDR to `signFreighterSorobanTransaction`, whose
 * background handler does `TransactionBuilder.fromXDR(...).sign(...)` — so the
 * placeholder throws and the flow lands on "Transaction failed. Try again."
 * instead of the submit screen.
 *
 * This returns a real prepared Soroban envelope: `submit` on the mainnet Fixed
 * v2.1 pool, sourced by the test account, carrying sorobanData. Registered on
 * the PAGE, because /simulate-tx is a backend-v1 endpoint the popup fetches
 * directly — and registered after `stubAllExternalApis` so it wins the route
 * match.
 *
 * `minResourceFee` is a deposit's measured resource fee (~0.0546 XLM when this
 * fixture was made) rather than the shared stub's token 100 stroops, so the
 * post-simulation fee guard is exercised at a realistic magnitude.
 */
export const EARN_SIMULATED_RESOURCE_FEE_STROOPS = "546395";

/**
 * The resource fee the app signs for that simulation: the prepared envelope
 * declares 15% more instructions and resource fee before it's signed,
 * ceil(546,395 × 1.15).
 */
export const EARN_MARGINED_RESOURCE_FEE_STROOPS = "628355";

export const stubEarnSimulateTx = async (page: Page) => {
  await page.route("**/simulate-tx**", async (route) => {
    await route.fulfill({
      json: {
        preparedTransaction: EARN_PREPARED_TX_XDR,
        simulationResponse: {
          minResourceFee: EARN_SIMULATED_RESOURCE_FEE_STROOPS,
          cost: {
            cpuInsns: "2000000",
            memBytes: "5000",
          },
          latestLedger: "10000",
        },
      },
    });
  });
};

/**
 * A Blend reserve's accounting, as a `get_reserve` simulation returns it: raw
 * units, with the rates carrying 12 decimals. What a token's position can
 * withdraw follows from it (`getReserveLiquidity`, popup/helpers/blendLiquidity).
 */
export interface ReserveFixture {
  bRate: string;
  bSupply: string;
  dRate: string;
  dSupply: string;
}

/** A posted simulation whose one operation is a contract call. */
interface PostedContractCall {
  envelope: string;
  tx: Transaction;
  func: xdr.HostFunction;
  call: xdr.InvokeContractArgs;
}

/**
 * The contract call a posted simulation makes, when that call is its one
 * operation; else null.
 */
const decodeContractCall = (body: unknown): PostedContractCall | null => {
  try {
    const { xdr: envelope, network_passphrase: passphrase } = body as {
      xdr: string;
      network_passphrase: string;
    };
    const tx = TransactionBuilder.fromXDR(envelope, passphrase);
    if (!(tx instanceof Transaction) || tx.operations.length !== 1) {
      return null;
    }
    const [op] = tx.operations;
    if (
      op.type !== "invokeHostFunction" ||
      op.func.type !== "hostFunctionTypeInvokeContract"
    ) {
      return null;
    }
    const call = xdr.expectUnionVariant(
      op.func,
      "hostFunctionTypeInvokeContract",
    ).invokeContract;
    return { envelope, tx, func: op.func, call };
  } catch {
    return null;
  }
};

/**
 * The token a pool's `get_reserve` reads (Positions' liquidity read), when
 * that's the call; else null.
 */
const getReserveAssetId = ({ call }: PostedContractCall): string | null => {
  if (call.functionName.toString() !== "get_reserve") {
    return null;
  }
  try {
    return Address.fromScVal(call.args[0]).toString();
  } catch {
    return null;
  }
};

/** One of the requests a pool `submit` carries, decoded. */
export interface BlendSubmitRequest {
  /** The token's contract. */
  address: string;
  /** Raw units. */
  amount: string;
  /** Blend's request type: 3 is WithdrawCollateral, 1 Withdraw. */
  requestType: number;
}

/**
 * The requests a pool `submit` (a withdrawal's build) carries, its fourth
 * argument after from, spender and to, when that's the call; else null.
 */
const getSubmitRequests = ({
  call,
}: PostedContractCall): BlendSubmitRequest[] | null => {
  if (call.functionName.toString() !== "submit") {
    return null;
  }
  try {
    const requests = scValToNative(call.args[3]) as {
      address: string;
      amount: bigint;
      request_type: number;
    }[];
    return requests.map(({ address, amount, request_type: requestType }) => ({
      address,
      amount: amount.toString(),
      requestType,
    }));
  } catch {
    return null;
  }
};

/**
 * One auth entry for `call` itself, with the source account's credentials
 * and nothing nested: what simulation returns when from and spender are the
 * transaction's source.
 */
const sourceAccountEntry = (call: xdr.InvokeContractArgs) =>
  new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsSourceAccount(),
    rootInvocation: new xdr.SorobanAuthorizedInvocation({
      function:
        xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
          call,
        ),
      subInvocations: [],
    }),
  });

/**
 * The prepared envelope the backend returns for a posted `submit`: the same
 * transaction and call, with the call's auth entry and Soroban data declaring
 * a deposit's measured resource fee, which is what the withdrawal's signing
 * guard accepts.
 */
const prepareSubmit = ({ tx, func, call }: PostedContractCall) =>
  TransactionBuilder.cloneFrom(tx, {
    fee: tx.fee,
    sorobanData: new SorobanDataBuilder()
      .setResourceFee(EARN_SIMULATED_RESOURCE_FEE_STROOPS)
      .build(),
  })
    .clearOperations()
    .addOperation(
      Operation.invokeHostFunction({ func, auth: [sourceAccountEntry(call)] }),
    )
    .build()
    .toXDR();

const i128Entry = (symbol: string, value: string) => ({
  key: { symbol },
  val: { i128: value },
});

/**
 * Answers the Blend simulations Positions and Withdraw make.
 *
 * Each `get_reserve` on a pool (a liquidity read) gets the reserve
 * `reserves` gives for its token. `readIndex` counts that token's reads from
 * 0, so a spec can change the answer between reads; "fail" answers as the
 * backend does a rejected simulation (a 400 with text).
 *
 * With `submit`, each pool `submit` (a withdrawal's build) is recorded in the
 * returned `submits`, its requests decoded, and answered: "ok" with a
 * prepared envelope made from the posted transaction, which the withdrawal's
 * signing guard accepts, and a deposit's measured resource fee; an `error`
 * as the backend answers a rejected simulation, with that host error first.
 *
 * Every other simulation goes on to the routes registered before this one.
 *
 * /simulate-tx is a backend-v1 endpoint the popup fetches itself, so this is
 * a PAGE route, registered after `stubAllExternalApis` (in
 * `loginToTestAccount`'s `stubOverrides`) so it wins the match.
 */
export const stubBlendSimulateTx = async (
  page: Page,
  {
    reserves,
    submit,
  }: {
    reserves: (assetId: string, readIndex: number) => ReserveFixture | "fail";
    submit?: "ok" | { error: string };
  },
): Promise<{ submits: BlendSubmitRequest[][] }> => {
  const readCounts = new Map<string, number>();
  const submits: BlendSubmitRequest[][] = [];
  await page.route("**/simulate-tx**", async (route) => {
    const posted = decodeContractCall(route.request().postDataJSON());
    const requests = posted && submit ? getSubmitRequests(posted) : null;
    if (posted && submit && requests) {
      submits.push(requests);
      if (submit === "ok") {
        await route.fulfill({
          json: {
            preparedTransaction: prepareSubmit(posted),
            simulationResponse: {
              minResourceFee: EARN_SIMULATED_RESOURCE_FEE_STROOPS,
              cost: {
                cpuInsns: "2000000",
                memBytes: "5000",
              },
              latestLedger: "10000",
            },
          },
        });
        return;
      }
      await route.fulfill({
        status: 400,
        contentType: "text/plain",
        body: `Error: BadRequest - simulation incorrect: ${JSON.stringify({
          error: `${submit.error}\nEvent log (newest first):`,
        })}\n    at simulateTx`,
      });
      return;
    }
    const assetId = posted && getReserveAssetId(posted);
    if (!posted || !assetId) {
      await route.fallback();
      return;
    }
    const readIndex = readCounts.get(assetId) ?? 0;
    readCounts.set(assetId, readIndex + 1);
    const reserve = reserves(assetId, readIndex);
    if (reserve === "fail") {
      await route.fulfill({
        status: 400,
        contentType: "text/plain",
        body: "Error: simulation failed",
      });
      return;
    }
    await route.fulfill({
      json: {
        preparedTransaction: posted.envelope,
        simulationResponse: {
          result: {
            retval: {
              map: [
                {
                  key: { symbol: "data" },
                  val: {
                    map: [
                      i128Entry("b_rate", reserve.bRate),
                      i128Entry("b_supply", reserve.bSupply),
                      i128Entry("d_rate", reserve.dRate),
                      i128Entry("d_supply", reserve.dSupply),
                    ],
                  },
                },
              ],
            },
          },
          minResourceFee: "0",
          latestLedger: 10000,
        },
      },
    });
  });
  return { submits };
};

/**
 * Pins the given Amplitude boolean flags on or off, so the specs don't depend
 * on a flag's default or on the real Experiment endpoint. Call it once, BEFORE
 * `loginToTestAccount`, with every flag the spec cares about: each call
 * answers the whole flags request, so a second call would shadow the first.
 * Flags left out keep their build defaults.
 *
 * A route cannot do this: neither `page.route` nor `context.route` sees the
 * test page's own flags request, the same blind spot `stubSacViaInitScript`
 * documents for the popup's early fetches. The request reaches the real
 * Experiment endpoint, which rejects the test deployment key. An init script
 * runs before the bundle, so the SDK, which binds `fetch` when its module
 * loads, picks up this wrapper. It answers only the flags request.
 */
export const stubAmplitudeFlags = async (
  context: BrowserContext,
  flags: Record<string, boolean>,
) => {
  await context.addInitScript((flagValues: Record<string, boolean>) => {
    const origFetch = window.fetch.bind(window);
    const variants = Object.fromEntries(
      Object.entries(flagValues).map(([name, isOn]) => {
        const value = isOn ? "on" : "off";
        return [name, { key: value, value }];
      }),
    );
    window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
      const url =
        typeof input === "string"
          ? input
          : input instanceof URL
            ? input.href
            : input.url;
      if (url.includes("/sdk/v2/vardata")) {
        return Promise.resolve(
          new Response(JSON.stringify(variants), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          }),
        );
      }
      return origFetch(input, init);
    };
  }, flags);
};

/** Pins the `earn_deposit` flag on; see `stubAmplitudeFlags`. */
export const stubEarnDepositFlag = (context: BrowserContext) =>
  stubAmplitudeFlags(context, { earn_deposit: true });

/**
 * Stubs the three Blend endpoints the Earn flow reads.
 *
 * Asset ids are the real mainnet SACs so `getBalanceByKey` resolves them the
 * way it does in production — XLM via its native-SAC special case, the rest via
 * classic-SAC derivation. Using placeholder contract ids would make every token
 * look unheld and silently collapse the "In your wallet" section.
 *
 * All three are backend-v2 endpoints, so the popup only sends a message and the
 * actual fetch happens in the background service worker (#2879): `blend.ts` ->
 * `fetchBackendV2` -> `callBackendV2`. They must therefore be intercepted with
 * `context.route`; `page.route` only sees the popup and would let every request
 * through to the real INDEXER_V2_URL, leaving the picker on its error state.
 *
 * `**\/accounts/positions**` does not collide with the page-level
 * `**\/accounts/**` in `stubHorizonAccounts`: that one only ever sees Horizon's
 * `loadAccount` from the popup, and this one only ever sees the service worker's
 * positions POST.
 *
 * Callers reach this through `loginToTestAccount`'s `stubOverrides`, which runs
 * after `page.goto` has opened the popup: `useRemoteConfig`'s one flags request
 * (`fetchFeatureFlags`, on mount) has already gone to the real endpoint and
 * failed, leaving the flags at their defaults, and a route registered later
 * never sees it. So, as the maintenance-flag stubs above do, this reloads once
 * every route is in place, and the popup fetches again through them. The popup
 * is still on its welcome screen, before "Import wallet", so the reload loses
 * no wallet state.
 */
export const stubBlendEarn = async (
  page: Page,
  context: BrowserContext,
  {
    positions = [],
    isPoolFrozen = false,
  }: {
    positions?: unknown[];
    /**
     * Answers as the backend does for a frozen pool: the pool with its status
     * and every reserve, and no earn options, which leave out a pool that
     * takes no deposits.
     */
    isPoolFrozen?: boolean;
  } = {},
) => {
  // `earn_deposit` defaults off in every build, so turn it on for Earn specs.
  // Registered after `stubExperimentDefaults`, so this context route wins.
  await context.route(AMPLITUDE_EXPERIMENT_VARDATA_ROUTE, async (route) => {
    await route.fulfill({
      json: { earn_deposit: { key: "on", value: "on" } },
    });
  });

  const { XLM: XLM_SAC, USDC: USDC_SAC, EURC: EURC_SAC } = PUBLIC_SACS;
  // A reserve the pool carries but earn-options never offers, so it exists only
  // to exercise the disabled-reserve path. Its real mainnet SAC, derived the
  // same way as PUBLIC_SACS.
  const AQUA_SAC = "CAUIKL3IYGMERDRUN6YSCLWVAKIFG5Q4YJHUKM4S4NJZQIA3BAS6OJPK";
  // The same constant the flow filters on, so a pool-id change cannot leave the
  // stub serving an offer the picker silently discards.
  const POOL_ID = BLEND_FIXED_POOL_IDS[NETWORKS.PUBLIC]!;

  const offer = (supplyApy: number) => ({
    id: POOL_ID,
    // The live pool's own name.
    name: "Fixed v2.1",
    supply_apy: supplyApy,
    // Null rather than 0 for USDC/EURC: on the live pool only XLM has a
    // supply-side BLND stream, so this mirrors what the backend returns.
    emissions_supply_apr: null,
    supplied_usd: 50050000,
  });

  await context.route("**/protocols/blend/earn-options**", async (route) => {
    if (isPoolFrozen) {
      await route.fulfill({ json: { data: { options: [] } } });
      return;
    }
    await route.fulfill({
      json: {
        data: {
          options: [
            {
              asset_id: USDC_SAC,
              symbol: "USDC",
              // The backend passes the contract's own name() through, and a
              // SAC's is its classic canonical. The client reads the issuer
              // from it; a friendly name here would make USDC look like a
              // contract token, which the live catalog never does.
              name: "USDC:GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN",
              decimals: 7,
              pools: [offer(0.1694)],
            },
            {
              // Native XLM really does come back with a null symbol and name
              // from the live catalog — verified against dev. Hardcoding "XLM"
              // here hid a bug where the row rendered with no token code.
              asset_id: XLM_SAC,
              symbol: null,
              name: null,
              decimals: 7,
              pools: [offer(0.0002)],
            },
            {
              asset_id: EURC_SAC,
              symbol: "EURC",
              name: "EURC:GDHU6WRG4IEQXM5NZ4BMPKOXHW76MZM4Y2IEMFDVXBSDP6SJY4ITNPP2",
              decimals: 7,
              pools: [offer(0.1059)],
            },
          ],
        },
      },
    });
  });

  await context.route("**/protocols/blend/pools**", async (route) => {
    await route.fulfill({
      json: {
        data: {
          pools: [
            {
              id: POOL_ID,
              name: "Fixed v2.1",
              status: isPoolFrozen ? "FROZEN" : "ACTIVE",
              supplied_usd: 50050000,
              borrowed_usd: 16150000,
              interest_apy: 0.0424,
              net_apy: 0.1694,
              backstop_usd: 1530000,
              // The pools catalog reports every reserve with its own `enabled`
              // flag, disabled ones included — unlike earn-options above, which
              // the backend derives with the disabled reserves already dropped.
              // AQUA is here as the disabled case: the sheet's accepted-token
              // cluster must leave it out, since Blend rejects a deposit into a
              // disabled reserve.
              reserves: [
                {
                  asset_id: XLM_SAC,
                  symbol: null,
                  name: null,
                  decimals: 7,
                  enabled: true,
                  utilization: 0.32,
                  supply_apy: 0.0002,
                  borrow_apy: 0.09,
                  emissions_supply_apr: 0.0001,
                  supplied_usd: 50050000,
                  borrowed_usd: 16150000,
                  price_usd: 0.15,
                },
                {
                  asset_id: USDC_SAC,
                  symbol: "USDC",
                  name: "USDC:GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN",
                  decimals: 7,
                  enabled: true,
                  utilization: 0.71,
                  supply_apy: 0.1694,
                  borrow_apy: 0.22,
                  emissions_supply_apr: null,
                  supplied_usd: 12000000,
                  borrowed_usd: 8500000,
                  price_usd: 1,
                },
                {
                  asset_id: AQUA_SAC,
                  symbol: "AQUA",
                  name: "AQUA:GBNZILSTVQZ4R7IKQDGHYGY2QXL5QOFJYQMXPKWRRM5PAV7Y4M67AQUA",
                  decimals: 7,
                  enabled: false,
                  utilization: 0,
                  supply_apy: 0,
                  borrow_apy: 0,
                  emissions_supply_apr: null,
                  supplied_usd: 0,
                  borrowed_usd: 0,
                  price_usd: null,
                },
              ],
            },
          ],
        },
      },
    });
  });

  await context.route("**/accounts/positions**", async (route) => {
    await route.fulfill({ json: { data: positions } });
  });

  // The Blend build reads the account's sequence from backend-v2's
  // `/ledger-key/accounts`, from the service worker. Only that read is
  // answered; other ledger-key reads (issuer home domains) fall through.
  await context.route("**/ledger-key/accounts**", async (route) => {
    const keys = (route.request().postDataJSON() as { public_keys?: string[] })
      ?.public_keys;
    if (keys?.length !== 1 || keys[0] !== TEST_ACCOUNT_PUBLIC_KEY) {
      await route.fallback();
      return;
    }
    await route.fulfill({
      json: {
        data: {
          ledger_key_accounts: {
            [TEST_ACCOUNT_PUBLIC_KEY]: {
              account_id: TEST_ACCOUNT_PUBLIC_KEY,
              seq_num: "1234567890",
              sequence_number: 0,
            },
          },
        },
        error: {},
      },
    });
  });

  // Every route above is context-scoped and therefore survives the reload.
  await page.reload({ waitUntil: "domcontentloaded" });
};

/**
 * A real mainnet Blend pool Freighter doesn't support (YieldBlox v2), for
 * `positionsFixture`'s `withOtherPool`: Positions lists it, but Earn doesn't
 * deposit into it.
 */
export const OTHER_BLEND_POOL_ID =
  "CCCCIQSDILITHMM7PBSLVDT5MISSY7R26MNZXCX4H7J5JQ5FPIYOGYFS";

/**
 * Wire-shaped `ApiAccountPositions[]`, for `stubBlendEarn`'s `positions`
 * argument — one account entry holding a supplied position in the mainnet
 * Fixed pool.
 *
 * Defaults to a single USDC row; pass `assets: ["USDC", "XLM"]` to add a
 * second. Both assets share the same figures — nothing today's suite checks
 * needs them to differ, and the specific numbers (`total_tokens: "5001223000"`,
 * `usd_value: 500.12`, `apy: 0.1694`, `interest_earned: "1234000"`,
 * `interest_earned_usd: 0.12`) are what let `pool-position-total` assert a
 * real "$500.12" instead of "--".
 *
 * Asset ids are the real mainnet SACs, the same discipline `stubBlendEarn`
 * itself documents above: `getCatalogAssetIdentity` recognises native XLM only
 * by its SAC, and Activity matches a withdrawal's transfer to its token by the
 * SAC it derives. USDC's `name` matches `stubBlendEarn`'s own pools-catalog
 * reserve so both endpoints agree on the same issuer; native XLM carries a null
 * symbol AND a null name, again matching the live catalog and `stubBlendEarn`'s
 * earn-options entry for it.
 *
 * `collateral_tokens` (not `supplied_tokens`) carries the balance: deposits use
 * SupplyCollateral, per the comment on `getBlendSuppliedTokens`
 * (`@shared/api/helpers/blend`).
 *
 * `withOtherPool` adds a second position after it, in a pool Freighter doesn't
 * support (`OTHER_BLEND_POOL_ID`), holding the same USDC row. That pool is
 * named as on chain ("YieldBlox") unless `otherPoolName` says otherwise.
 */
export const positionsFixture = ({
  address = TEST_ACCOUNT_PUBLIC_KEY,
  assets = ["USDC"],
  withOtherPool = false,
  otherPoolName = "YieldBlox",
}: {
  address?: string;
  assets?: ("USDC" | "XLM")[];
  withOtherPool?: boolean;
  otherPoolName?: string;
} = {}): unknown[] => {
  const { XLM: XLM_SAC, USDC: USDC_SAC } = PUBLIC_SACS;
  const POOL_ID = BLEND_FIXED_POOL_IDS[NETWORKS.PUBLIC]!;

  const supplyRow = (assetCode: "USDC" | "XLM") => ({
    asset_id: assetCode === "USDC" ? USDC_SAC : XLM_SAC,
    symbol: assetCode === "USDC" ? "USDC" : null,
    name:
      assetCode === "USDC"
        ? "USDC:GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN"
        : null,
    decimals: 7,
    supplied_tokens: "0",
    collateral_tokens: "5001223000",
    total_tokens: "5001223000",
    usd_value: 500.12,
    apy: 0.1694,
    emissions_apr: null,
    interest_earned: "1234000",
    interest_earned_usd: 0.12,
    claimable_blnd: "0",
    claimable_usd: 0,
    price_usd: assetCode === "USDC" ? 1 : 0.15,
  });

  const supply = assets.map(supplyRow);
  const totalUsd = supply.reduce((sum, row) => sum + row.usd_value, 0);
  const otherPoolRow = supplyRow("USDC");
  const otherPools = withOtherPool
    ? [
        {
          protocol: "blend",
          id: OTHER_BLEND_POOL_ID,
          name: otherPoolName,
          net_usd: otherPoolRow.usd_value,
          supplied_usd: otherPoolRow.usd_value,
          borrowed_usd: 0,
          net_apy: 0.1694,
          blend: {
            supply: [otherPoolRow],
            borrow: [],
          },
        },
      ]
    : [];

  return [
    {
      address,
      total_value_usd:
        totalUsd + otherPools.reduce((sum, pool) => sum + pool.net_usd, 0),
      net_apy: 0.1694,
      positions: [
        {
          protocol: "blend",
          id: POOL_ID,
          name: "Fixed",
          net_usd: totalUsd,
          supplied_usd: totalUsd,
          borrowed_usd: 0,
          net_apy: 0.1694,
          blend: {
            supply,
            borrow: [],
          },
        },
        ...otherPools,
      ],
      backstop: [],
    },
  ];
};

/** One Blend deposit or withdraw, for `blendActivityHistory`. */
export interface BlendActivityEvent {
  id: string;
  type: "deposit" | "withdraw";
  assetCode: "USDC" | "XLM";
  /** Whole tokens, as Horizon prints a balance change ("500.0000000"). */
  amount: string;
  createdAt: string;
}

/**
 * `/account-history/` records for Blend `submit` calls on the mainnet Fixed
 * pool, for `stubAccountHistoryWith`. Each carries a real transaction envelope,
 * which is what a position's Activity list decodes (the request type picks
 * deposit or withdraw), and the token transfer Horizon reports beside it.
 *
 * Deposits are SupplyCollateral and withdrawals WithdrawCollateral, as Freighter
 * makes them. The pool and the token SACs match `positionsFixture`, so the rows
 * land under that fixture's position.
 */
export const blendActivityHistory = ({
  address = TEST_ACCOUNT_PUBLIC_KEY,
  networkPassphrase = Networks.TESTNET,
  events,
}: {
  address?: string;
  networkPassphrase?: string;
  events: BlendActivityEvent[];
}): object[] => {
  const POOL_ID = BLEND_FIXED_POOL_IDS[NETWORKS.PUBLIC]!;
  const user = new Address(address).toScVal();

  return events.map((event) => {
    const assetId = PUBLIC_SACS[event.assetCode];
    const request = xdr.ScVal.scvMap([
      new xdr.ScMapEntry({
        key: xdr.ScVal.scvSymbol("address"),
        val: new Address(assetId).toScVal(),
      }),
      new xdr.ScMapEntry({
        key: xdr.ScVal.scvSymbol("amount"),
        val: new XdrLargeInt(
          "i128",
          Math.round(Number(event.amount) * 1e7).toString(),
        ).toI128(),
      }),
      new xdr.ScMapEntry({
        key: xdr.ScVal.scvSymbol("request_type"),
        // Blend's SupplyCollateral and WithdrawCollateral.
        val: xdr.ScVal.scvU32(event.type === "deposit" ? 2 : 3),
      }),
    ]);
    const transaction = new TransactionBuilder(new Account(address, "1"), {
      fee: "100",
      networkPassphrase,
    })
      .addOperation(
        new Contract(POOL_ID).call(
          "submit",
          user,
          user,
          user,
          xdr.ScVal.scvVec([request]),
        ),
      )
      .setTimeout(0)
      .build();
    const isDeposit = event.type === "deposit";

    return {
      id: event.id,
      paging_token: event.id,
      source_account: address,
      type: "invoke_host_function",
      type_i: 24,
      created_at: event.createdAt,
      // Through Buffer: hash() can be a plain Uint8Array here, whose
      // toString ignores "hex" and joins the bytes with commas.
      transaction_hash: Buffer.from(transaction.hash()).toString("hex"),
      transaction_successful: true,
      function: "HostFunctionTypeHostFunctionTypeInvokeContract",
      asset_balance_changes: [
        {
          ...createAssetObject(
            event.assetCode,
            "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN",
          ),
          type: "transfer",
          from: isDeposit ? address : POOL_ID,
          to: isDeposit ? POOL_ID : address,
          amount: Number(event.amount).toFixed(7),
        },
      ],
      transaction_attr: {
        envelope_xdr: transaction.toEnvelope().toXDR("base64"),
        memo: null,
        fee_charged: "100",
        operation_count: 1,
      },
    };
  });
};

/**
 * Answers Horizon's by-hash transaction reads for the given History records
 * (as `blendActivityHistory` builds them). An Activity row's details sheet
 * takes its date, fee and envelope from History's copy, and asks Horizon only
 * when that copy has no readable fee; this answers with the very transaction
 * the row lists. The sheet reads from the popup page, so a page route sees it.
 * Other hashes fall through.
 */
export const stubHorizonTransactionsFor = async (
  page: Page,
  records: ReturnType<typeof blendActivityHistory>,
) => {
  const byHash = new Map(
    records.map((record) => [record.transaction_hash, record]),
  );
  await page.route("**/transactions/*", async (route) => {
    const hash = new URL(route.request().url()).pathname.split("/").pop();
    const record = hash ? byHash.get(hash) : undefined;
    if (!record) {
      await route.fallback();
      return;
    }
    await route.fulfill({
      json: {
        id: hash,
        hash,
        successful: true,
        created_at: record.created_at,
        fee_charged: record.transaction_attr.fee_charged,
        envelope_xdr: record.transaction_attr.envelope_xdr,
        operation_count: 1,
      },
    });
  });
};

/**
 * Stubs the contract-spec endpoint with caller-supplied `definitions`.
 *
 * `stubContractSpec` above hard-codes a single-arg `transfer`, which is all the
 * muxed-support checks need. This one takes the whole `definitions` map, so a
 * test can model any function and arity -- including a non-trailing `Option<T>`,
 * where `required` legitimately omits a parameter that `properties` still
 * carries.
 */
export const stubContractSpecDefinitions = async (
  page: Page | BrowserContext,
  contractId: string,
  definitions: Record<string, unknown>,
) => {
  await page.route("**/contract-spec/**", async (route) => {
    const request = route.request();
    if (request.method() !== "GET") {
      await route.continue();
      return;
    }

    let match: RegExpMatchArray | null = null;
    try {
      match = new URL(request.url()).pathname.match(
        /\/contract-spec\/([^/?]+)/,
      );
    } catch (e) {
      await route.continue();
      return;
    }

    if (!match || match[1] !== contractId) {
      await route.continue();
      return;
    }

    await route.fulfill({ json: { data: { definitions }, error: null } });
  });
};
