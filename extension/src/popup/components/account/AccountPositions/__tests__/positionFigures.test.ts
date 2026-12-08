import {
  formatGainBadge,
  formatPositionGain,
  getGainModifier,
} from "popup/components/account/AccountPositions/positionFigures";

describe("formatPositionGain", () => {
  it("reads dollars, then the share of principal", () => {
    expect(formatPositionGain(31.75, 0.025347)).toBe("+$31.75 (2.53%)");
  });

  it("truncates the dollars to cents, like every account figure", () => {
    expect(formatPositionGain(0.129, 0.0002)).toBe("+$0.12 (0.02%)");
  });

  it("groups thousands", () => {
    expect(formatPositionGain(1234.5, 0.1)).toBe("+$1,234.50 (10.00%)");
  });

  it("keeps the dollars when the share cannot be measured", () => {
    expect(formatPositionGain(31.75, null)).toBe("+$31.75");
  });

  it("signs a loss before the dollar sign", () => {
    expect(formatPositionGain(-1, -0.01)).toBe("-$1.00 (1.00%)");
  });

  // Blend's rounding can leave a fresh deposit a unit or two short.
  it("reads a loss too small to show as none, not -$0.00", () => {
    expect(formatPositionGain(-0.00000002, -0.00000004)).toBe("+$0.00 (0.00%)");
    expect(formatPositionGain(-0.00000002, null)).toBe("+$0.00");
  });

  it("still signs a loss whose share shows, though its dollars don't", () => {
    expect(formatPositionGain(-0.004, -0.04)).toBe("-$0.00 (4.00%)");
  });

  it("is unknown when the interest is", () => {
    expect(formatPositionGain(null, 0.02)).toBeNull();
  });
});

describe("formatGainBadge", () => {
  it("signs the share of principal", () => {
    expect(formatGainBadge(0.0254)).toBe("+2.54%");
    expect(formatGainBadge(-0.01)).toBe("-1.00%");
  });

  it("reads a loss too small to show as none, not -0.00%", () => {
    expect(formatGainBadge(-0.00000004)).toBe("+0.00%");
  });

  it("is unknown when the share is", () => {
    expect(formatGainBadge(null)).toBeNull();
  });
});

// Read off the figure as shown, so the colour always matches the sign.
describe("getGainModifier", () => {
  it("leaves a gain, or none, green", () => {
    expect(getGainModifier("X", "+$0.12 (0.02%)")).toBe("");
    expect(getGainModifier("X", "+$0.00 (0.00%)")).toBe("");
  });

  it("greys a loss", () => {
    expect(getGainModifier("X", "-$1.00 (1.00%)")).toBe(" X--loss");
    expect(getGainModifier("X", "-1.00%")).toBe(" X--loss");
  });

  it("greys an unknown figure", () => {
    expect(getGainModifier("X", null)).toBe(" X--unknown");
  });
});
