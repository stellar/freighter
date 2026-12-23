/**
 * AddToken view – SAC vs SEP-41 routing test.
 *
 * Key challenge: the view's `useEffect` lists `handleTokenLookup` in its deps
 * array, so returning a fresh function each render triggers an infinite loop.
 * We solve this by returning a `useCallback`-stabilised reference from our
 * mock of `useTokenLookup`, using `vi.importActual("react")` inside the
 * factory (the only way to call hooks inside a vi.mock factory).
 *
 * The `parsedSearchParam` URL helper expects base64-encoded JSON, so we spy
 * on it and return a plain params object to avoid the atob() crash.
 */
import type { Mock } from "vitest";
import React from "react";
import {
  render,
  screen,
  fireEvent,
  waitFor,
  act,
} from "@testing-library/react";
import { AddToken } from "popup/views/AddToken";
import { Wrapper, TEST_PUBLIC_KEY } from "popup/__testHelpers__";
import { TESTNET_NETWORK_DETAILS } from "@shared/constants/stellar";
import { APPLICATION_STATE } from "@shared/constants/applicationState";
import * as UrlHelpers from "helpers/urls";
import { getAccountBalances } from "@shared/api/internal";

const SAC_ISSUER = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";
const SEP41_CONTRACT =
  "CAAV3AE3VKD2P4TY7LWTQMMJHIJ4WOCZ5ANCIJPC3NRSERKVXNHBU2W7";

// ---------------------------------------------------------------------------
// Shared mutable state for useTokenLookup mock.
// Variable MUST start with "mock" (case-insensitive) for vitest to allow it
// to be referenced inside vi.mock() factories (vitest's hoisting scope rule).
// ---------------------------------------------------------------------------
// We use an object so the mock factory closes over the reference (not the
// value), allowing per-test updates to take effect.
const mockTokenLookupConfig = {
  issuer: SAC_ISSUER,
  noResults: false,
};

const mockAppDataConfig = vi.hoisted(() => ({
  tokenIdList: [] as unknown,
}));

const mockTokenIdsConfig = vi.hoisted(() => ({
  tokenIds: [] as string[],
}));

const mockAccountBalancesConfig = vi.hoisted(() => ({
  balances: [] as Array<{
    token?: { code?: string; issuer?: { key?: string } };
  }>,
}));

// ---------------------------------------------------------------------------
// Module-level mocks
// ---------------------------------------------------------------------------

vi.mock("helpers/hooks/useGetAppData", () => ({
  AppDataType: { RESOLVED: "resolved", REROUTE: "re-route" },
  useGetAppData: () => ({
    state: {
      state: "SUCCESS",
      data: {
        type: "resolved",
        account: {
          publicKey: "GBTYAFHGNZSTE4VBWZYAGB3SRGJEPTI5I4Y22KZ4JTVAN56LESB6JZOF",
          applicationState: "MNEMONIC_PHRASE_CONFIRMED",
          hasPrivateKey: true,
          allAccounts: [
            {
              hardwareWalletType: "",
              imported: false,
              name: "Account 1",
              publicKey:
                "GBTYAFHGNZSTE4VBWZYAGB3SRGJEPTI5I4Y22KZ4JTVAN56LESB6JZOF",
            },
          ],
          bipPath: "m/44'/148'/0'",
          tokenIdList: mockAppDataConfig.tokenIdList,
        },
        settings: {
          networkDetails: {
            isTestnet: true,
            network: "TESTNET",
            networkName: "Test SDF Network",
            otherNetworkName: "Mainnet",
            networkUrl: "https://horizon-testnet.stellar.org",
            networkPassphrase: "Test SDF Network ; September 2015",
          },
          networksList: [],
          hiddenAssets: {},
          allowList: [],
          error: "",
          isDataSharingAllowed: false,
          isMemoValidationEnabled: false,
          isHideDustEnabled: false,
          isOpenSidebarByDefault: false,
          assetsLists: [],
          autoLockTimeoutMinutes: 30,
          isExperimentalModeEnabled: false,
          isHashSigningEnabled: false,
          isNonSSLEnabled: false,
        },
      },
      error: null,
    },
    fetchData: vi.fn().mockResolvedValue(undefined),
  }),
}));

// Sentinel mock — lets us assert whether the review was shown
vi.mock(
  "popup/components/manageAssets/ManageAssetRows/ChangeTrustInternal",
  () => ({
    ChangeTrustInternal: (props: any) => (
      <div data-testid="ChangeTrustInternal-mock">
        {/* Fires when the trustline tx succeeds — resolves the dApp request. */}
        <button type="button" onClick={props.onTransactionSuccess}>
          mock-transaction-success
        </button>
        {/* The Done button — only closes the popup. */}
        <button type="button" onClick={props.onSuccess}>
          mock-success
        </button>
      </div>
    ),
  }),
);

// useTokenLookup mock that returns a *stable* handleTokenLookup via useCallback
// so the view's useEffect([contractId, handleTokenLookup]) doesn't loop.
vi.mock("popup/helpers/useTokenLookup", async () => {
  const { useCallback } =
    await vi.importActual<typeof import("react")>("react");
  return {
    useTokenLookup: ({
      setAssetRows,
      setIsSearching,
      setIsVerifiedToken,
      setIsVerificationInfoShowing,
    }: any) => {
      // eslint-disable-next-line react-hooks/exhaustive-deps
      const handleTokenLookup = useCallback(async (_contractId: string) => {
        if (mockTokenLookupConfig.noResults) {
          setAssetRows([]);
          setIsVerifiedToken(false);
          setIsVerificationInfoShowing(false);
          setIsSearching(false);
          return;
        }

        setAssetRows([
          {
            code: "USDC",
            // Read issuer from the shared config object (mutated per-test)
            issuer: mockTokenLookupConfig.issuer,
            contract:
              "CAAV3AE3VKD2P4TY7LWTQMMJHIJ4WOCZ5ANCIJPC3NRSERKVXNHBU2W7",
            domain: "centre.io",
          },
        ]);
        setIsVerifiedToken(true);
        setIsVerificationInfoShowing(false);
        setIsSearching(false);
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, []);
      return { handleTokenLookup };
    },
  };
});

// AddToken imports isContractId + isAssetSac from soroban. Stub both: a contract
// id is a "C..." string, and a token is a SAC when the resolved issuer is a
// classic G-address — matching the SAC vs SEP-41 setup driven by
// mockTokenLookupConfig.issuer above.
vi.mock("popup/helpers/soroban", () => ({
  isContractId: (id?: string) => typeof id === "string" && id.startsWith("C"),
  isAssetSac: ({ asset }: { asset: { issuer?: string } }) =>
    (asset?.issuer || "").startsWith("G"),
}));

vi.mock("@shared/api/helpers/getIconUrlFromIssuer", () => ({
  getIconUrlFromIssuer: vi.fn().mockResolvedValue(""),
}));

vi.mock("stellar-sdk", async () => {
  const original =
    await vi.importActual<typeof import("stellar-sdk")>("stellar-sdk");
  return {
    ...original,
    StellarToml: {
      Resolver: {
        resolve: vi.fn().mockResolvedValue({ CURRENCIES: [] }),
      },
    },
  };
});

vi.mock("popup/helpers/blockaid", () => ({
  scanAsset: vi.fn().mockResolvedValue(null),
  isAssetSuspicious: vi.fn().mockReturnValue(false),
  isAssetMalicious: vi.fn().mockReturnValue(false),
  shouldTreatAssetAsUnableToScan: vi.fn().mockReturnValue(false),
  useIsAssetSuspicious: vi.fn().mockReturnValue(() => false),
  useBlockaidOverrideState: vi.fn().mockReturnValue(null),
}));

vi.mock("@shared/api/internal", () => ({
  DEFAULT_ALLOW_LIST: {},
  getBlockaidOverrideState: vi.fn().mockResolvedValue(null),
  getTokenIds: vi
    .fn()
    .mockImplementation(() => Promise.resolve(mockTokenIdsConfig.tokenIds)),
  getAccountBalances: vi.fn().mockImplementation(() =>
    Promise.resolve({
      balances: mockAccountBalancesConfig.balances,
      isFunded: true,
      subentryCount: 0,
    }),
  ),
}));

vi.mock("popup/helpers/useIsDomainListedAllowed", () => ({
  useIsDomainListedAllowed: vi
    .fn()
    .mockReturnValue({ isDomainListedAllowed: true }),
}));

vi.mock("popup/helpers/useMarkQueueActive", () => ({
  useMarkQueueActive: vi.fn(),
}));

vi.mock("popup/helpers/useNetworkFees", () => ({
  useNetworkFees: () => ({
    recommendedFee: "0.0011234",
    networkCongestion: "Low",
    fetchData: vi.fn().mockResolvedValue({ recommendedFee: "0.0011234" }),
  }),
}));

vi.mock("popup/helpers/route", () => ({
  reRouteOnboarding: vi.fn(),
}));

vi.mock("helpers/metrics", () => ({
  emitMetric: vi.fn().mockResolvedValue(undefined),
  storeAccountMetricsData: vi.fn(),
  registerHandler: vi.fn(),
}));

vi.mock("popup/ducks/access", () => ({
  rejectToken: vi.fn(() => ({ type: "access/rejectToken" })),
  addToken: vi.fn(() => ({ type: "access/addToken" })),
}));

const mockCaptureException = vi.hoisted(() => vi.fn());

vi.mock("@sentry/browser", () => ({
  captureException: (...args: unknown[]) => mockCaptureException(...args),
}));

const mockAddTokenAndClose = vi.hoisted(() => vi.fn());

vi.mock("popup/helpers/useSetupAddTokenFlow", () => ({
  useSetupAddTokenFlow: () => ({
    isConfirming: false,
    isPasswordRequired: false,
    submitError: "",
    clearSubmitError: vi.fn(),
    setIsPasswordRequired: vi.fn(),
    verifyPasswordThenAddToken: vi.fn(),
    handleApprove: vi.fn(),
    addTokenAndClose: mockAddTokenAndClose,
    rejectAndClose: vi.fn(),
  }),
}));

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const mockState = {
  auth: {
    hasPrivateKey: true,
    publicKey: TEST_PUBLIC_KEY,
    applicationState: APPLICATION_STATE.MNEMONIC_PHRASE_CONFIRMED,
    allAccounts: [
      {
        hardwareWalletType: "",
        imported: false,
        name: "Account 1",
        publicKey: TEST_PUBLIC_KEY,
      },
    ],
  },
  settings: {
    networkDetails: TESTNET_NETWORK_DETAILS,
  },
};

const renderAt = () =>
  render(
    <Wrapper state={mockState} routes={["/add-token"]}>
      <AddToken />
    </Wrapper>,
  );

// Renders with an explicit `use_balances_v2` value so the trustline check's
// flag threading can be asserted in both directions.
const renderWithBalancesV2 = (useBalancesV2: boolean) =>
  render(
    <Wrapper
      state={{
        ...mockState,
        remoteConfig: {
          isInitialized: true,
          use_balances_v2: useBalancesV2,
          earn_deposit: false,
          positions_enabled: false,
          maintenance_banner: { enabled: false, payload: undefined },
          maintenance_screen: { enabled: false, payload: undefined },
        },
      }}
      routes={["/add-token"]}
    >
      <AddToken />
    </Wrapper>,
  );

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("AddToken SAC / SEP-41 routing", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockTokenLookupConfig.noResults = false;
    mockAppDataConfig.tokenIdList = [];
    mockTokenIdsConfig.tokenIds = [];
    mockAccountBalancesConfig.balances = [];
    // Bypass base64 URL parsing — inject params directly so atob() doesn't crash
    vi.spyOn(UrlHelpers, "parsedSearchParam").mockReturnValue({
      contractId: SEP41_CONTRACT,
      domain: "example.com",
      url: "https://example.com",
      uuid: "test-uuid",
      networkPassphrase: "",
    } as any);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("SAC: Confirm opens the Change Trust review instead of submitting", async () => {
    // G... issuer → StrKey.isValidEd25519PublicKey = true → SAC branch
    mockTokenLookupConfig.issuer = SAC_ISSUER;
    renderAt();

    const confirm = await screen.findByTestId("add-token-approve");
    await waitFor(() => expect(confirm).toBeEnabled());
    fireEvent.click(confirm);

    await waitFor(() =>
      expect(
        screen.getByTestId("ChangeTrustInternal-mock"),
      ).toBeInTheDocument(),
    );
  });

  it("SAC: Add Token screen shows Fee and Token address rows", async () => {
    mockTokenLookupConfig.issuer = SAC_ISSUER;
    renderAt();

    await screen.findByTestId("add-token-approve");

    expect(
      screen.getByTestId("AddToken__Metadata__Row__Fee"),
    ).toHaveTextContent("0.0011234 XLM");
    expect(
      screen.getByTestId("AddToken__Metadata__Row__TokenAddress"),
    ).toBeInTheDocument();
  });

  it("SEP-41: Add Token screen does not show Fee or Token address rows", async () => {
    mockTokenLookupConfig.issuer = SEP41_CONTRACT;
    renderAt();

    await screen.findByTestId("add-token-approve");

    expect(
      screen.queryByTestId("AddToken__Metadata__Row__Fee"),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByTestId("AddToken__Metadata__Row__TokenAddress"),
    ).not.toBeInTheDocument();
  });

  it("SAC: the trustline transaction (not the Done button) resolves the dApp request", async () => {
    // The dApp request resolves off the actual transaction via
    // onTransactionSuccess, not the Done button — so a successful trustline can
    // never report "user rejected". The addTokenAndClose internals (addToken
    // dispatch, metrics) are covered in useSetupAddTokenFlow.test.ts.
    mockTokenLookupConfig.issuer = SAC_ISSUER;
    renderAt();

    const confirm = await screen.findByTestId("add-token-approve");
    fireEvent.click(confirm);

    const txSuccessBtn = await screen.findByText("mock-transaction-success");
    await act(async () => {
      fireEvent.click(txSuccessBtn);
    });

    await waitFor(() => expect(mockAddTokenAndClose).toHaveBeenCalled());
  });

  it("SAC: Done waits for the in-flight resolution, then closes (no double dispatch)", async () => {
    mockTokenLookupConfig.issuer = SAC_ISSUER;
    mockAddTokenAndClose.mockResolvedValue(true);
    const closeSpy = vi
      .spyOn(window, "close")
      .mockImplementation(() => undefined);
    renderAt();

    const confirm = await screen.findByTestId("add-token-approve");
    fireEvent.click(confirm);

    // Transaction success resolves the dApp request exactly once.
    const txSuccessBtn = await screen.findByText("mock-transaction-success");
    await act(async () => {
      fireEvent.click(txSuccessBtn);
    });
    await waitFor(() => expect(mockAddTokenAndClose).toHaveBeenCalledTimes(1));

    // Done closes the popup and does NOT re-dispatch the add.
    const doneBtn = await screen.findByText("mock-success");
    await act(async () => {
      fireEvent.click(doneBtn);
    });

    expect(closeSpy).toHaveBeenCalled();
    expect(mockAddTokenAndClose).toHaveBeenCalledTimes(1);
    closeSpy.mockRestore();
  });

  it("SAC: Done does NOT close when the round-trip fails, so a live trustline is never reported rejected", async () => {
    // The trustline already succeeded on-chain, but the ADD_TOKEN round-trip
    // keeps failing (e.g. a messaging error that never reaches the background,
    // so response(true) is never delivered). Closing here would let
    // rejectOnWindowClose report the dApp a false "user rejected". So Done must
    // retry and, if it stays undeliverable, leave the popup open rather than
    // close.
    mockTokenLookupConfig.issuer = SAC_ISSUER;
    mockAddTokenAndClose.mockResolvedValue(false);
    const closeSpy = vi
      .spyOn(window, "close")
      .mockImplementation(() => undefined);
    renderAt();

    const confirm = await screen.findByTestId("add-token-approve");
    fireEvent.click(confirm);

    const txSuccessBtn = await screen.findByText("mock-transaction-success");
    await act(async () => {
      fireEvent.click(txSuccessBtn);
    });

    const doneBtn = await screen.findByText("mock-success");
    await act(async () => {
      fireEvent.click(doneBtn);
    });

    // Retried (eager attempt + retries) but never closed into a false decline.
    expect(mockAddTokenAndClose.mock.calls.length).toBeGreaterThan(1);
    expect(closeSpy).not.toHaveBeenCalled();
    expect(mockCaptureException).toHaveBeenCalled();
    closeSpy.mockRestore();
  });

  it("SAC: Done retries a transient round-trip failure, then closes on success", async () => {
    // The eager attempt fails but a retry delivers response(true); once the
    // dApp has actually been told success the popup closes normally.
    mockTokenLookupConfig.issuer = SAC_ISSUER;
    mockAddTokenAndClose.mockResolvedValueOnce(false).mockResolvedValue(true);
    const closeSpy = vi
      .spyOn(window, "close")
      .mockImplementation(() => undefined);
    renderAt();

    const confirm = await screen.findByTestId("add-token-approve");
    fireEvent.click(confirm);

    const txSuccessBtn = await screen.findByText("mock-transaction-success");
    await act(async () => {
      fireEvent.click(txSuccessBtn);
    });

    const doneBtn = await screen.findByText("mock-success");
    await act(async () => {
      fireEvent.click(doneBtn);
    });

    expect(closeSpy).toHaveBeenCalled();
    expect(mockCaptureException).not.toHaveBeenCalled();
    closeSpy.mockRestore();
  });

  it("SEP-41: Confirm does not open the Change Trust review", async () => {
    // C... issuer → StrKey.isValidEd25519PublicKey = false → SEP-41 branch
    mockTokenLookupConfig.issuer = SEP41_CONTRACT;
    renderAt();

    const confirm = await screen.findByTestId("add-token-approve");
    fireEvent.click(confirm);

    // Allow any pending state updates to settle
    await act(async () => {});

    expect(
      screen.queryByTestId("ChangeTrustInternal-mock"),
    ).not.toBeInTheDocument();
  });

  it("shows an error instead of an infinite loader when token lookup returns no results", async () => {
    mockTokenLookupConfig.noResults = true;
    renderAt();

    await waitFor(() => {
      expect(
        screen.getByText(
          "Unable to find your asset. Please try again with a different value.",
        ),
      ).toBeInTheDocument();
    });
  });

  it("keeps confirm enabled for a duplicate SEP-41 token (SEP-41 tokens can be added more than once)", async () => {
    // SEP-41 tokens are only ever recorded locally — no trustline, no fee —
    // so re-adding one, unlike a SAC/classic trustline resubmit, must stay
    // allowed. The trustline wording never applies to SEP-41 either way.
    mockTokenLookupConfig.issuer = SEP41_CONTRACT;
    mockTokenIdsConfig.tokenIds = [SEP41_CONTRACT];
    mockAppDataConfig.tokenIdList = {
      TESTNET: [SEP41_CONTRACT],
    };
    renderAt();

    const confirm = await screen.findByTestId("add-token-approve");
    await waitFor(() => expect(confirm).toBeEnabled());
    expect(
      screen.queryByText("This token already has a trustline added."),
    ).not.toBeInTheDocument();
  });

  it("shows the trustline message for a duplicate SAC token", async () => {
    mockTokenLookupConfig.issuer = SAC_ISSUER;
    mockAccountBalancesConfig.balances = [
      { token: { code: "USDC", issuer: { key: SAC_ISSUER } } },
    ];
    renderAt();

    const confirm = await screen.findByTestId("add-token-approve");
    await waitFor(() => expect(confirm).toBeDisabled());
    expect(
      screen.getByText("This token already has a trustline added."),
    ).toBeInTheDocument();
  });

  it("SAC does not block based only on tokenIdList when no classic trustline exists", async () => {
    mockTokenLookupConfig.issuer = SAC_ISSUER;
    mockTokenIdsConfig.tokenIds = [SEP41_CONTRACT];
    mockAccountBalancesConfig.balances = [];
    renderAt();

    const confirm = await screen.findByTestId("add-token-approve");
    await waitFor(() => expect(confirm).toBeEnabled());
    expect(
      screen.queryByText("This token already has a trustline added."),
    ).not.toBeInTheDocument();
  });

  it("keeps confirm disabled while SAC trustline check is loading", async () => {
    mockTokenLookupConfig.issuer = SAC_ISSUER;

    // Never-resolving balances so the SAC trustline check stays in-flight.
    // Persistent (not Once): the classic-trustline effect can run more than
    // once (dep settling), and a one-time mock would let a later call hit the
    // default resolved mock and end the loading state early. The enable-after-
    // resolve case is covered by the "does not block ... when no classic
    // trustline exists" test.
    (getAccountBalances as Mock).mockImplementation(
      () => new Promise(() => {}),
    );

    renderAt();

    await screen.findByTestId("add-token-approve");

    await waitFor(() =>
      expect(screen.getByTestId("add-token-approve")).toBeDisabled(),
    );
  });

  // The `use_balances_v2` kill switch has to reach this call too. `useV2` is
  // the 5th positional arg, directly after `shouldSkipScan` — asserting both
  // slots guards the arg order, which is how this call previously ended up
  // pinned to v2 regardless of the flag.
  it("passes useV2: true to the trustline check when the flag is on", async () => {
    mockTokenLookupConfig.issuer = SAC_ISSUER;
    renderWithBalancesV2(true);

    await waitFor(() => expect(getAccountBalances).toHaveBeenCalled());

    const [, , , shouldSkipScan, useV2] = (getAccountBalances as Mock).mock
      .calls[0];
    expect(shouldSkipScan).toBe(true);
    expect(useV2).toBe(true);
  });

  it("passes useV2: false to the trustline check when the flag is off", async () => {
    mockTokenLookupConfig.issuer = SAC_ISSUER;
    renderWithBalancesV2(false);

    await waitFor(() => expect(getAccountBalances).toHaveBeenCalled());

    const [, , , shouldSkipScan, useV2] = (getAccountBalances as Mock).mock
      .calls[0];
    expect(shouldSkipScan).toBe(true);
    expect(useV2).toBe(false);
  });
});
