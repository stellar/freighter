import { getBannerThemeProps, withModifiers } from "../theme";

describe("getBannerThemeProps", () => {
  it("returns nothing to draw with no theme", () => {
    expect(getBannerThemeProps(undefined)).toEqual({
      modifiers: [],
      style: {},
      imageUrl: null,
      textTone: null,
      sdsThemeClass: null,
    });
  });

  it("turns a color theme into variables and modifiers", () => {
    const props = getBannerThemeProps({
      type: "color",
      background_color: "#070908",
      gradient: { to: "#1A1A40", angle: 120 },
      glow: { color: "#013CB9", opacity: 0.67, position: "top_right" },
      text: "dark",
    });
    expect(props.modifiers).toEqual([
      "themed",
      "text-dark",
      "type-color",
      "gradient",
      "glow",
      "glow-top_right",
    ]);
    expect(props.style).toEqual({
      "--promo-banner-bg": "#070908",
      "--promo-banner-gradient-to": "#1A1A40",
      "--promo-banner-gradient-angle": "120deg",
      "--promo-banner-glow-color": "#013CB9",
      "--promo-banner-glow-opacity": "0.67",
    });
    expect(props.imageUrl).toBeNull();
    expect(props.sdsThemeClass).toBe("sds-theme-light");
  });

  it("leaves out the gradient and glow a color theme does not have", () => {
    const props = getBannerThemeProps({
      type: "color",
      background_color: "#FFFFFF",
    });
    expect(props.modifiers).toEqual(["themed", "text-light", "type-color"]);
    expect(props.style).toEqual({ "--promo-banner-bg": "#FFFFFF" });
  });

  it("hands an image theme's url to an element, not to CSS", () => {
    const props = getBannerThemeProps({
      type: "image",
      image_url: "https://banners.example.org/card.png",
      background_color: "#000000",
    });
    expect(props.imageUrl).toBe("https://banners.example.org/card.png");
    expect(JSON.stringify(props.style)).not.toContain("https://");
    expect(props.modifiers).toEqual(["themed", "text-light", "type-image"]);
  });

  it("defaults text to light, which needs the dark component colors", () => {
    const props = getBannerThemeProps({
      type: "color",
      background_color: "#000000",
    });
    expect(props.textTone).toBe("light");
    expect(props.sdsThemeClass).toBe("sds-theme-dark");
  });
});

describe("withModifiers", () => {
  it("builds the block's class list", () => {
    expect(withModifiers("Card", ["themed", "glow"])).toBe(
      "Card Card--themed Card--glow",
    );
    expect(withModifiers("Card", [])).toBe("Card");
  });
});
