import React from "react";
import { render } from "@testing-library/react";

import { NETWORKS } from "@shared/constants/stellar";
import { BLEND_FIXED_POOL_IDS } from "@shared/constants/blend";
import { RequestState } from "constants/request";
import { EarnAmount } from "popup/components/earn/EarnAmount";
import * as UseGetEarnAmountData from "popup/components/earn/EarnAmount/hooks/useGetEarnAmountData";
import * as UseNetworkFees from "popup/helpers/useNetworkFees";
import { initialState as earnInitialState } from "popup/ducks/earn";
import { initialState as transactionSubmissionInitialState } from "popup/ducks/transactionSubmission";
import { TEST_USDC_CANONICAL, Wrapper } from "popup/__testHelpers__";

vi.mock("@shared/api/helpers/blend", () => ({
  getBlendSuppliedTokens: vi.fn().mockResolvedValue("0"),
}));

vi.mock("helpers/metrics", async () => ({
  ...(await vi.importActual<typeof import("helpers/metrics")>(
    "helpers/metrics",
  )),
  emitMetric: vi.fn(),
  emitScreenViewed: vi.fn(),
}));

const POOL_ID = BLEND_FIXED_POOL_IDS[NETWORKS.PUBLIC]!;

const amountScreen = (refreshKey: number) => (
  <Wrapper
    state={
      {
        transactionSubmission: {
          ...transactionSubmissionInitialState,
          transactionData: {
            ...transactionSubmissionInitialState.transactionData,
            asset: TEST_USDC_CANONICAL,
            destination: POOL_ID,
            isToken: true,
          },
        },
        earn: { ...earnInitialState, currentPositionTokens: "0" },
      } as any
    }
    routes={["/"]}
  >
    <EarnAmount
      goBack={vi.fn()}
      onClose={vi.fn()}
      onConfirm={vi.fn()}
      refreshKey={refreshKey}
    />
  </Wrapper>
);

describe("EarnAmount balance refresh", () => {
  const fetchData = vi.fn();
  const loadCachedThenFresh = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    fetchData.mockResolvedValue(undefined);
    loadCachedThenFresh.mockResolvedValue(undefined);
    vi.spyOn(UseNetworkFees, "useNetworkFees").mockReturnValue({
      networkCongestion: "LOW",
      recommendedFee: "0.00001",
    } as any);
    vi.spyOn(UseGetEarnAmountData, "useGetEarnAmountData").mockReturnValue({
      state: { state: RequestState.LOADING, data: null, error: null },
      fetchData,
      loadCachedThenFresh,
    } as any);
  });
  afterEach(() => vi.restoreAllMocks());

  // The screen stays mounted behind the picker, so a swap made from there
  // reaches it only through the key. Without it, the token the swap bought
  // reads as 0 available.
  it("loads its balances again when the refresh key changes", () => {
    const { rerender } = render(amountScreen(0));
    rerender(amountScreen(0));
    expect(fetchData).not.toHaveBeenCalled();

    rerender(amountScreen(1));
    expect(fetchData).toHaveBeenCalledTimes(1);
    expect(fetchData).toHaveBeenCalledWith();
  });

  // Home has just loaded the balances, so the first visit opens on them
  // instead of waiting on a fresh fetch behind a spinner. A swap's refresh
  // skips the cache, which predates the swap.
  it("opens cache-first once, and refreshes fresh after a swap", () => {
    const { rerender } = render(amountScreen(0));
    expect(loadCachedThenFresh).toHaveBeenCalledTimes(1);

    rerender(amountScreen(1));
    expect(loadCachedThenFresh).toHaveBeenCalledTimes(1);
  });
});
