import React from "react";
import { render, screen, act, fireEvent } from "@testing-library/react";
import BigNumber from "bignumber.js";

import { AssetDetail } from "popup/components/account/AssetDetail";
import { ROUTES } from "popup/constants/routes";
import {
  MAINNET_NETWORK_DETAILS,
  TESTNET_NETWORK_DETAILS,
} from "@shared/constants/stellar";
import { APPLICATION_STATE as ApplicationState } from "@shared/constants/applicationState";
import * as ApiInternal from "@shared/api/internal";
import { mockAccounts, Wrapper } from "popup/__testHelpers__";
import { PriceDirection } from "popup/components/account/TokenPriceChart/constants";
import type { RangeDeltaState } from "popup/components/account/TokenPriceChart";
import { AppDataType } from "helpers/hooks/useGetAppData";
import { SLIDEUP_MODAL_TRANSITION_MS } from "popup/components/SlideupModal";

// The real chart reports `isLoading: true` from its mount effect, which RTL
// flushes inside `act` — so the parent's stale render between a scope change
// and that report is invisible to it. A stub that never reports makes the
// header's own handling of a scope change the only thing on trial.
let reportDelta: ((delta: RangeDeltaState) => void) | null = vi.hoisted(
  () => null,
);
vi.mock("popup/components/account/TokenPriceChart", async () => ({
  ...(await vi.importActual<
    typeof import("popup/components/account/TokenPriceChart")
  >("popup/components/account/TokenPriceChart")),
  TokenPriceChart: ({
    onDeltaChange,
  }: {
    onDeltaChange: (delta: RangeDeltaState) => void;
  }) => {
    reportDelta = onDeltaChange;
    return <div data-testid="TokenPriceChart" />;
  },
}));

vi.spyOn(ApiInternal, "getTokenPrices").mockImplementation(() =>
  Promise.resolve({}),
);
vi.spyOn(ApiInternal, "getAssetDomains").mockImplementation(() =>
  Promise.resolve({} as any),
);
vi.spyOn(ApiInternal, "getTokenStats").mockImplementation(() =>
  Promise.resolve({} as any),
);

const CONTRACT_ID = "CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABSC4";
const SOROBAN_ASSET = `TKN:${CONTRACT_ID}`;

const balances = [
  {
    available: new BigNumber(10),
    token: { type: "native", code: "XLM" },
    total: new BigNumber(10),
  },
  {
    token: { code: "TKN", issuer: { key: CONTRACT_ID } },
    contractId: CONTRACT_ID,
    total: new BigNumber(100),
    decimals: 7,
    name: "Token",
    symbol: "TKN",
  },
];

const makeProps = (selectedAsset: string) =>
  ({
    handleClose: () => null,
    accountBalances: { balances },
    selectedAsset,
    historyData: { type: AppDataType.RESOLVED, operationsByAsset: {} },
  }) as any;

const makeState = (networkDetails = MAINNET_NETWORK_DETAILS) => ({
  auth: {
    error: null,
    applicationState: ApplicationState.PASSWORD_CREATED,
    publicKey: "G1",
    allAccounts: mockAccounts,
  },
  settings: { networkDetails },
  remoteConfig: { isInitialized: true, use_token_price_history: true },
  cache: {
    tokenPrices: {
      [MAINNET_NETWORK_DETAILS.networkPassphrase]: {
        G1: { native: { currentPrice: "0.27", percentagePriceChange24h: "1" } },
      },
    },
  },
});
const state = makeState();

describe("AssetDetail header delta scope", () => {
  afterEach(() => {
    reportDelta = null;
    vi.useRealTimers();
  });

  it("never carries one token's delta into another token's header", async () => {
    const { rerender } = render(
      <Wrapper routes={[ROUTES.account]} state={state}>
        <AssetDetail {...makeProps("native")} />
      </Wrapper>,
    );
    const delta = () => screen.getByTestId("AssetDetail__delta");

    act(() => {
      reportDelta!({
        isLoading: false,
        text: "+$0.0014 (0.86%)",
        colorClass: PriceDirection.Positive,
        inspectedPrice: null,
      });
    });
    expect(delta().textContent).toBe("+$0.0014 (0.86%)");

    // Same parent instance, new (network, token) scope. The chart remounts
    // and has reported nothing yet, so the header must show its placeholder
    // — not XLM's number under TKN's title.
    rerender(
      <Wrapper routes={[ROUTES.account]} state={state}>
        <AssetDetail {...makeProps(SOROBAN_ASSET)} />
      </Wrapper>,
    );
    expect(screen.getByTestId("TokenPriceChart")).toBeInTheDocument();
    expect(delta().textContent).toBe("");
    expect(delta().querySelector(".AssetDetail__delta-ghost")).not.toBeNull();
    expect(delta().className).not.toContain(PriceDirection.Positive);

    // Let the stats card's resolved fetch land inside act.
    await act(async () => {
      await Promise.resolve();
    });
  });

  it("drops the delta when the chart is hidden, so returning to the scope shows the placeholder", async () => {
    const renderWith = (s: ReturnType<typeof makeState>) => (
      <Wrapper routes={[ROUTES.account]} state={s}>
        <AssetDetail {...makeProps("native")} />
      </Wrapper>
    );
    const { rerender } = render(renderWith(makeState()));
    const delta = () => screen.getByTestId("AssetDetail__delta");

    act(() => {
      reportDelta!({
        isLoading: false,
        text: "+$0.0602 (32.12%)",
        colorClass: PriceDirection.Positive,
        inspectedPrice: null,
      });
    });
    expect(delta().textContent).toBe("+$0.0602 (32.12%)");

    // Off mainnet the chart unmounts; back on mainnet it remounts on its
    // default range and has reported nothing yet.
    rerender(renderWith(makeState(TESTNET_NETWORK_DETAILS)));
    expect(screen.queryByTestId("TokenPriceChart")).toBeNull();
    rerender(renderWith(makeState()));

    expect(screen.getByTestId("TokenPriceChart")).toBeInTheDocument();
    expect(delta().textContent).toBe("");
    expect(delta().querySelector(".AssetDetail__delta-ghost")).not.toBeNull();

    await act(async () => {
      await Promise.resolve();
    });
  });

  it("keeps the chart and its delta under an operation sheet", async () => {
    vi.useFakeTimers();
    const operation = {
      action: "Received",
      actionIcon: "received",
      amount: "+1 XLM",
      date: "Sep 19",
      id: "253426134438383665",
      metadata: {
        createdAt: "2025-09-19T21:15:45Z",
        feeCharged: "10000",
        type: "payment",
        isPayment: true,
        isReceiving: true,
        nonLabelAmount: "1 XLM",
        to: "G1",
      },
      rowIcon: <></>,
      rowText: "XLM",
    };
    render(
      <Wrapper routes={[ROUTES.account]} state={state}>
        <AssetDetail
          {...makeProps("native")}
          historyData={{
            type: AppDataType.RESOLVED,
            operationsByAsset: { native: [operation] },
          }}
        />
      </Wrapper>,
    );
    const delta = () => screen.getByTestId("AssetDetail__delta");
    const price = () => screen.getByTestId("AssetDetail__price");

    act(() => {
      reportDelta!({
        isLoading: false,
        text: "+$0.02 (10.00%)",
        colorClass: PriceDirection.Positive,
        inspectedPrice: "0.22",
      });
    });
    expect(price()).toHaveTextContent("$0.22");

    fireEvent.click(screen.getByTestId("history-item"));
    expect(screen.getByTestId("TokenPriceChart")).toBeInTheDocument();
    fireEvent.click(
      document.querySelector(".SlideupModal + .LoadingBackground") as Element,
    );
    act(() => {
      vi.advanceTimersByTime(SLIDEUP_MODAL_TRANSITION_MS);
    });

    // The chart stayed mounted and will not report again, so the header must
    // still hold its last report rather than the placeholder.
    expect(price()).toHaveTextContent("$0.22");
    expect(delta()).toHaveTextContent("+$0.02 (10.00%)");

    await act(async () => {
      await Promise.resolve();
    });
  });
});
