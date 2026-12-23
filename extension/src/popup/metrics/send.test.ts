import type { MockedFunction } from "vitest";
import { emitMetric } from "helpers/metrics";
import { METRIC_NAMES } from "popup/constants/metricsNames";

import { trackSendFeeBreakdownOpened } from "./send";

vi.mock("helpers/metrics", () => ({
  emitMetric: vi.fn(),
}));

const mockEmitMetric = emitMetric as MockedFunction<typeof emitMetric>;

describe("trackSendFeeBreakdownOpened", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("emits the settings entry-point metric", () => {
    trackSendFeeBreakdownOpened("settings");

    expect(mockEmitMetric).toHaveBeenCalledWith(
      METRIC_NAMES.paymentFeeBreakdownOpened,
      { entry_point: "settings" },
    );
  });

  it("emits the review entry-point metric", () => {
    trackSendFeeBreakdownOpened("review");

    expect(mockEmitMetric).toHaveBeenCalledWith(
      METRIC_NAMES.paymentFeeBreakdownOpened,
      { entry_point: "review" },
    );
  });
});
