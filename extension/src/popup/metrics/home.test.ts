import { emitMetric } from "helpers/metrics";
import { METRIC_NAMES } from "popup/constants/metricsNames";
import {
  trackHomeTabErrorShown,
  trackHomeTotalInfoOpened,
} from "popup/metrics/home";
import { TabsList } from "popup/views/Account/contexts/activeTabContext";
import { HomeTotalLook, HomeTotalReason } from "popup/helpers/homeTotal";

jest.mock("helpers/metrics", () => ({ emitMetric: jest.fn() }));
const mocked = emitMetric as jest.Mock;
beforeEach(() => mocked.mockReset());

describe("home metrics", () => {
  it("maps partialLoading to partial_loading and keeps the reasons' order", () => {
    trackHomeTotalInfoOpened({
      look: HomeTotalLook.PARTIAL_LOADING,
      totalUsd: null,
      reasons: [
        HomeTotalReason.POSITIONS_LOADING,
        HomeTotalReason.PRICES_FAILED,
      ],
    });

    expect(mocked).toHaveBeenCalledWith(METRIC_NAMES.homeTotalInfoOpened, {
      look: "partial_loading",
      reasons: ["positions_loading", "prices_failed"],
    });
  });

  it("sends the other looks as they are", () => {
    trackHomeTotalInfoOpened({
      look: HomeTotalLook.UNKNOWN,
      totalUsd: null,
      reasons: [HomeTotalReason.TOKENS_FAILED],
    });

    expect(mocked).toHaveBeenCalledWith(METRIC_NAMES.homeTotalInfoOpened, {
      look: "unknown",
      reasons: ["tokens_failed"],
    });
  });

  it("sends the tab", () => {
    trackHomeTabErrorShown(TabsList.POSITIONS);

    expect(mocked).toHaveBeenCalledWith(METRIC_NAMES.homeTabErrorShown, {
      tab: "positions",
    });
  });
});
