import { emitMetric } from "helpers/metrics";
import {
  emitPromoBannerViewed,
  resetPromoBannerViews,
  scrollPercent,
  swapPromoBannerProps,
} from "popup/metrics/promoBanner";

jest.mock("helpers/metrics", () => ({
  ...jest.requireActual("helpers/metrics"),
  emitMetric: jest.fn(),
}));

const mockEmitMetric = emitMetric as jest.Mock;

describe("emitPromoBannerViewed", () => {
  beforeEach(() => {
    resetPromoBannerViews();
    mockEmitMetric.mockClear();
  });

  it("reports each banner once per wallet open", () => {
    emitPromoBannerViewed({ bannerId: "a", position: 0, bannerCount: 2 });
    emitPromoBannerViewed({ bannerId: "a", position: 0, bannerCount: 2 });
    emitPromoBannerViewed({ bannerId: "b", position: 1, bannerCount: 2 });

    expect(mockEmitMetric.mock.calls).toEqual([
      ["promo_banner.viewed", { banner_id: "a", position: 0, banner_count: 2 }],
      ["promo_banner.viewed", { banner_id: "b", position: 1, banner_count: 2 }],
    ]);
  });
});

describe("swapPromoBannerProps", () => {
  it("names the banner and button, or nothing", () => {
    expect(
      swapPromoBannerProps({ bannerId: "ethena", ctaId: "swap_usde" }),
    ).toEqual({ banner_id: "ethena", cta_id: "swap_usde" });
    expect(swapPromoBannerProps(null)).toEqual({});
    expect(swapPromoBannerProps(undefined)).toEqual({});
  });
});

describe("scrollPercent", () => {
  it("is the share of the content that has been on screen", () => {
    expect(
      scrollPercent({ scrollTop: 0, clientHeight: 600, scrollHeight: 2400 }),
    ).toBe(25);
    expect(
      scrollPercent({ scrollTop: 1800, clientHeight: 600, scrollHeight: 2400 }),
    ).toBe(100);
  });

  it("is 100 for a page that fits the window, and 0 before layout", () => {
    expect(
      scrollPercent({ scrollTop: 0, clientHeight: 600, scrollHeight: 600 }),
    ).toBe(100);
    expect(
      scrollPercent({ scrollTop: 0, clientHeight: 0, scrollHeight: 0 }),
    ).toBe(0);
    // An overscroll bounce never reports more than all of it.
    expect(
      scrollPercent({ scrollTop: 2000, clientHeight: 600, scrollHeight: 2400 }),
    ).toBe(100);
  });
});
