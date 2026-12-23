import type { Mock } from "vitest";
import React from "react";
import {
  render,
  screen,
  fireEvent,
  waitFor,
  within,
  act,
} from "@testing-library/react";
import BigNumber from "bignumber.js";

import { RequestState } from "constants/request";
import { AppDataType } from "helpers/hooks/useGetAppData";
import { Wrapper, getTestStore } from "popup/__testHelpers__";
import { saveIsToken } from "popup/ducks/transactionSubmission";
import { Swap } from "popup/views/Swap";
import { emitMetric } from "helpers/metrics";
import * as UseGetSwapAmountData from "popup/components/swap/SwapAmount/hooks/useGetSwapAmountData";
import * as UseSimulateSwapData from "popup/components/swap/SwapAmount/hooks/useSimulateSwapData";
import * as UseNetworkFees from "popup/helpers/useNetworkFees";
import * as XlmReserve from "popup/helpers/xlmReserve";
import * as UseSwapFromData from "popup/components/swap/SwapAsset/hooks/useSwapFromData";
import * as UseSwapTokenLookup from "popup/components/swap/SwapAsset/hooks/useSwapTokenLookup";

vi.mock("helpers/metrics", async () => ({
  ...(await vi.importActual<typeof import("helpers/metrics")>(
    "helpers/metrics",
  )),
  emitMetric: vi.fn(),
  // The Swap view emits screen.viewed on mount; the real emitScreenViewed runs
  // buildCommonContext, which reads the Redux auth slice this test's minimal
  // store doesn't provide. This test covers picker-selection wiring, not
  // screen-view analytics, so stub the emit.
  emitScreenViewed: vi.fn(),
}));

const emitMetricMock = emitMetric as Mock;

const nativeBalance = {
  token: { type: "native", code: "XLM" },
  total: new BigNumber("100"),
  available: new BigNumber("100"),
  blockaidData: {},
};

const swapData = {
  type: AppDataType.RESOLVED,
  applicationState: "MNEMONIC_PHRASE_CONFIRMED",
  networkDetails: { network: "TESTNET" },
  icons: {},
  userBalances: { balances: [nativeBalance] },
  tokenPrices: {},
};

const resolvedFromState = {
  state: RequestState.SUCCESS,
  data: {
    type: AppDataType.RESOLVED,
    publicKey: "G123",
    balances: { balances: [], icons: {} },
    filteredBalances: [],
    networkDetails: { network: "PUBLIC", networkUrl: "" },
    applicationState: "MNEMONIC_PHRASE_CONFIRMED",
    tokenPrices: {},
  },
  error: null,
};

const emptyLookupResult = {
  sections: { yourTokens: [], popular: [], verified: [], unverified: [] },
  isSearch: false,
  isFallback: false,
};

const renderSwap = (
  transactionData: Record<string, unknown> = {},
  routes: string[] = ["/swap"],
) =>
  render(
    <Wrapper
      state={
        {
          transactionSubmission: {
            transactionData: {
              asset: "native",
              amount: "5",
              amountUsd: "0.00",
              destinationAmount: "",
              allowedSlippage: "2",
              transactionFee: "",
              transactionTimeout: 180,
              memo: "",
              destination: "",
              path: [],
              destinationAsset: "",
              destinationTokenDetails: null,
              isToken: false,
              ...transactionData,
            },
          },
        } as any
      }
      routes={routes}
    >
      <Swap />
    </Wrapper>,
  );

describe("Swap selectionType wiring", () => {
  beforeEach(() => {
    vi.spyOn(UseNetworkFees, "useNetworkFees").mockReturnValue({
      networkCongestion: "LOW",
      recommendedFee: "0.00001",
    } as any);
    vi.spyOn(UseSimulateSwapData, "useSimulateTxData").mockReturnValue({
      state: {
        state: RequestState.SUCCESS,
        data: { transactionXdr: "AAAA", scanResult: null },
        error: null,
      },
      isQuoteExpired: false,
      fetchData: vi.fn().mockResolvedValue(undefined),
    } as any);
    vi.spyOn(UseGetSwapAmountData, "useGetSwapAmountData").mockReturnValue({
      state: { state: RequestState.SUCCESS, data: swapData, error: null },
      fetchData: vi.fn().mockResolvedValue(undefined),
    } as any);
    vi.spyOn(XlmReserve, "shouldShowXlmReservePreflight").mockReturnValue(
      false,
    );
    vi.spyOn(UseSwapFromData, "useGetSwapFromData").mockReturnValue({
      state: resolvedFromState,
      fetchData: vi.fn().mockResolvedValue(undefined),
      filterBalances: vi.fn(),
    } as any);
    vi.spyOn(UseSwapTokenLookup, "useSwapTokenLookup").mockReturnValue({
      fetchData: vi.fn().mockResolvedValue(undefined),
      state: {
        state: RequestState.SUCCESS,
        data: emptyLookupResult,
        error: null,
      },
    } as any);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    emitMetricMock.mockClear();
  });

  it("opens the source picker (Swap from) with selectionType=source", async () => {
    renderSwap();

    // The sell card lives in the first swap card; its asset selector opens
    // the SET_FROM_ASSET step.
    const selectors = await screen.findAllByTestId(
      "send-amount-edit-dest-asset",
    );
    await act(async () => {
      fireEvent.click(selectors[0]);
    });

    await waitFor(() => {
      expect(screen.getByText("Swap from")).toBeInTheDocument();
    });
    // Both source and destination pickers render SwapPickerSections, not
    // the InternalTransaction TokenList.
    expect(screen.getByTestId("swap-picker-sections")).toBeInTheDocument();
    expect(screen.queryByTestId("token-list")).toBeNull();
  });

  it("opens the destination picker (Swap to) when the receive card's asset selector is clicked", async () => {
    renderSwap();

    // Two AmountCard selectors render: [0] sell card (source), [1] receive card (destination).
    const selectors = await screen.findAllByTestId(
      "send-amount-edit-dest-asset",
    );
    expect(selectors.length).toBeGreaterThanOrEqual(2);

    await act(async () => {
      fireEvent.click(selectors[1]);
    });

    await waitFor(() => {
      expect(screen.getByText("Swap to")).toBeInTheDocument();
    });
  });

  it("emits swapSourceSelected with the picked source on source pick", async () => {
    const usdcBalance = {
      token: {
        code: "USDC",
        issuer: {
          key: "GCK3D3V2XNLLKRFGFFFDEJXA4O2J4X36HET2FE446AV3M4U7DPHO3PEM",
        },
      },
      total: new BigNumber("100"),
      available: new BigNumber("100"),
    };
    vi.spyOn(UseSwapFromData, "useGetSwapFromData").mockReturnValue({
      state: {
        ...resolvedFromState,
        data: {
          ...resolvedFromState.data,
          balances: { balances: [usdcBalance], icons: {} },
          filteredBalances: [usdcBalance],
        },
      },
      fetchData: vi.fn().mockResolvedValue(undefined),
      filterBalances: vi.fn(),
    } as any);

    renderSwap();

    const selectors = await screen.findAllByTestId(
      "send-amount-edit-dest-asset",
    );
    await act(async () => {
      fireEvent.click(selectors[0]);
    });

    // The "Your tokens" list renders a clickable USDC row.
    const usdcRow = await screen.findByTestId("SwapTokenRow-USDC");
    await act(async () => {
      fireEvent.click(usdcRow);
    });

    const sourceCall = emitMetricMock.mock.calls.find(
      (c) => c[0] === "swap.source_selected",
    );
    expect(sourceCall).toBeDefined();
    expect(sourceCall![1]).toMatchObject({
      asset_code: "USDC",
      list: "balances",
    });
    // Opened from Home's Swap tile.
    expect(sourceCall![1]).toMatchObject({ source: "home" });
  });

  it("emits swapSourceSelected with source search for a pick made during a search", async () => {
    const usdcBalance = {
      token: {
        code: "USDC",
        issuer: {
          key: "GCK3D3V2XNLLKRFGFFFDEJXA4O2J4X36HET2FE446AV3M4U7DPHO3PEM",
        },
      },
      total: new BigNumber("100"),
      available: new BigNumber("100"),
    };
    vi.spyOn(UseSwapFromData, "useGetSwapFromData").mockReturnValue({
      state: {
        ...resolvedFromState,
        data: {
          ...resolvedFromState.data,
          balances: { balances: [usdcBalance], icons: {} },
          filteredBalances: [usdcBalance],
        },
      },
      fetchData: vi.fn().mockResolvedValue(undefined),
      filterBalances: vi.fn(),
    } as any);

    renderSwap();

    const selectors = await screen.findAllByTestId(
      "send-amount-edit-dest-asset",
    );
    await act(async () => {
      fireEvent.click(selectors[0]);
    });
    await act(async () => {
      fireEvent.change(await screen.findByTestId("swap-from-search"), {
        target: { value: "US" },
      });
    });
    const usdcRow = await screen.findByTestId("SwapTokenRow-USDC");
    await act(async () => {
      fireEvent.click(usdcRow);
    });

    const sourceCall = emitMetricMock.mock.calls.find(
      (c) => c[0] === "swap.source_selected",
    );
    expect(sourceCall![1]).toMatchObject({
      asset_code: "USDC",
      list: "search",
    });
  });

  it("resets the source to (+) Select when the destination picker picks the current source token", async () => {
    const issuer = "GCK3D3V2XNLLKRFGFFFDEJXA4O2J4X36HET2FE446AV3M4U7DPHO3PEM";
    const canonical = `USDC:${issuer}`;
    const usdcBalance = {
      token: { code: "USDC", issuer: { key: issuer } },
      total: new BigNumber("100"),
      available: new BigNumber("100"),
    };
    vi.spyOn(UseSwapFromData, "useGetSwapFromData").mockReturnValue({
      state: {
        ...resolvedFromState,
        data: {
          ...resolvedFromState.data,
          balances: { balances: [usdcBalance], icons: {} },
          filteredBalances: [usdcBalance],
        },
      },
      fetchData: vi.fn().mockResolvedValue(undefined),
      filterBalances: vi.fn(),
    } as any);
    vi.spyOn(UseSwapTokenLookup, "useSwapTokenLookup").mockReturnValue({
      fetchData: vi.fn().mockResolvedValue(undefined),
      state: {
        state: RequestState.SUCCESS,
        data: {
          sections: {
            yourTokens: [
              {
                canonical,
                code: "USDC",
                issuer,
                domain: null,
                image: "",
                isHeld: true,
                isContract: false,
                requiresTrustline: false,
                tokenAmount: "100",
                fiatValue: null,
                percentChange24h: null,
              },
            ],
            popular: [],
            verified: [],
            unverified: [],
          },
          isSearch: false,
          isFallback: false,
        },
        error: null,
      },
    } as any);

    // Source is already USDC (set via the source_asset query param, which the
    // Swap mount effect applies after resetting submission).
    renderSwap({}, [`/swap?source_asset=${canonical}`]);

    const selectors = await screen.findAllByTestId(
      "send-amount-edit-dest-asset",
    );
    // [1] opens the destination ("Swap to") picker.
    await act(async () => {
      fireEvent.click(selectors[1]);
    });

    // "Your tokens" still lists USDC even though it is the current source.
    const usdcRow = await screen.findByTestId("SwapTokenRow-USDC");
    await act(async () => {
      fireEvent.click(usdcRow);
    });

    // Back on the amount screen: destination is now USDC and the source has
    // been reset to "(+) Select" (you can't swap a token for itself).
    await waitFor(() => {
      expect(screen.getByTestId("swap-sell-card")).toBeInTheDocument();
    });
    expect(
      within(screen.getByTestId("swap-sell-card")).getByText("Select"),
    ).toBeInTheDocument();
    expect(
      within(screen.getByTestId("swap-receive-card")).getByText("USDC"),
    ).toBeInTheDocument();
  });

  it("resets the destination to (+) Select when the source picker picks the current destination token", async () => {
    const issuer = "GCK3D3V2XNLLKRFGFFFDEJXA4O2J4X36HET2FE446AV3M4U7DPHO3PEM";
    const canonical = `USDC:${issuer}`;
    const usdcBalance = {
      token: { code: "USDC", issuer: { key: issuer } },
      total: new BigNumber("100"),
      available: new BigNumber("100"),
    };
    // Held USDC drives the source picker's "Your tokens" list.
    vi.spyOn(UseSwapFromData, "useGetSwapFromData").mockReturnValue({
      state: {
        ...resolvedFromState,
        data: {
          ...resolvedFromState.data,
          balances: { balances: [usdcBalance], icons: {} },
          filteredBalances: [usdcBalance],
        },
      },
      fetchData: vi.fn().mockResolvedValue(undefined),
      filterBalances: vi.fn(),
    } as any);

    // Destination is already USDC (set via the destination_asset query param).
    renderSwap({}, [`/swap?destination_asset=${canonical}`]);

    const selectors = await screen.findAllByTestId(
      "send-amount-edit-dest-asset",
    );
    // [0] opens the source ("Swap from") picker.
    await act(async () => {
      fireEvent.click(selectors[0]);
    });

    const usdcRow = await screen.findByTestId("SwapTokenRow-USDC");
    await act(async () => {
      fireEvent.click(usdcRow);
    });

    // Source is now USDC; the destination resets to "(+) Select" (you can't
    // swap a token for itself).
    await waitFor(() => {
      expect(screen.getByTestId("swap-receive-card")).toBeInTheDocument();
    });
    expect(
      within(screen.getByTestId("swap-sell-card")).getByText("USDC"),
    ).toBeInTheDocument();
    expect(
      within(screen.getByTestId("swap-receive-card")).getByText("Select"),
    ).toBeInTheDocument();
  });

  describe("isToken follows the source, not the destination picked", () => {
    const CONTRACT = "CBI7UCH5KGSVQRO5H4SUCZUTZABCITZLRHQQZTWL2TK4RZ72TAR6IHRV";
    const TOKEN = `TKN:${CONTRACT}`;
    const issuer = "GCK3D3V2XNLLKRFGFFFDEJXA4O2J4X36HET2FE446AV3M4U7DPHO3PEM";
    const USDC = `USDC:${issuer}`;
    const tokenBalance = {
      token: { code: "TKN", issuer: { key: CONTRACT } },
      contractId: CONTRACT,
      total: new BigNumber("5000000000000000000"),
      available: new BigNumber("5000000000000000000"),
      decimals: 18,
    };
    const usdcBalance = {
      token: { code: "USDC", issuer: { key: issuer } },
      total: new BigNumber("100"),
      available: new BigNumber("100"),
    };
    const heldRow = (canonical: string, code: string, isContract: boolean) => ({
      canonical,
      code,
      issuer: canonical.split(":")[1],
      domain: null,
      image: "",
      isHeld: true,
      isContract,
      requiresTrustline: false,
      decimals: isContract ? 18 : undefined,
      tokenAmount: "1",
      fiatValue: null,
      percentChange24h: null,
    });
    const isToken = () =>
      getTestStore()!.getState().transactionSubmission.transactionData.isToken;

    const pickDestination = async (code: string) => {
      vi.spyOn(UseSwapFromData, "useGetSwapFromData").mockReturnValue({
        state: {
          ...resolvedFromState,
          data: {
            ...resolvedFromState.data,
            balances: { balances: [tokenBalance, usdcBalance], icons: {} },
            filteredBalances: [tokenBalance, usdcBalance],
          },
        },
        fetchData: vi.fn().mockResolvedValue(undefined),
        filterBalances: vi.fn(),
      } as any);
      vi.spyOn(UseSwapTokenLookup, "useSwapTokenLookup").mockReturnValue({
        fetchData: vi.fn().mockResolvedValue(undefined),
        state: {
          state: RequestState.SUCCESS,
          data: {
            ...emptyLookupResult,
            sections: {
              ...emptyLookupResult.sections,
              yourTokens: [
                heldRow(TOKEN, "TKN", true),
                heldRow(USDC, "USDC", false),
              ],
            },
          },
          error: null,
        },
      } as any);
      // A contract source, as the source picker leaves it.
      renderSwap({}, [`/swap?source_asset=${TOKEN}`]);
      const selectors = await screen.findAllByTestId(
        "send-amount-edit-dest-asset",
      );
      act(() => {
        getTestStore()!.dispatch(saveIsToken(true));
      });
      await act(async () => {
        fireEvent.click(selectors[1]);
      });
      const row = await screen.findByTestId(`SwapTokenRow-${code}`);
      await act(async () => {
        fireEvent.click(row);
      });
      await waitFor(() =>
        expect(screen.getByTestId("swap-sell-card")).toBeInTheDocument(),
      );
    };

    it("keeps isToken for a contract source when a classic destination is picked", async () => {
      await pickDestination("USDC");

      expect(isToken()).toBe(true);
    });

    it("clears isToken when picking the source's own token clears the source", async () => {
      await pickDestination("TKN");

      expect(
        within(screen.getByTestId("swap-sell-card")).getByText("Select"),
      ).toBeInTheDocument();
      expect(isToken()).toBe(false);
    });
  });
});
