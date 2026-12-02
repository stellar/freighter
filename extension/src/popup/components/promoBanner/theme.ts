import type { CSSProperties } from "react";

import { BannerTextTone, BannerTheme } from "@shared/helpers/promoBanner/types";

// What a stylesheet may read from a banner theme. The payload never reaches
// CSS as a string: every value here is a validated color or number, set on
// a fixed list of variables, and everything else is a modifier class.
export interface BannerThemeProps {
  // Modifier names, added to the block as `Block--name`.
  modifiers: string[];
  // CSS variables only.
  style: CSSProperties;
  // Loaded by an <img>, never through CSS.
  imageUrl: string | null;
  // Null with no theme.
  textTone: BannerTextTone | null;
  // The SDS theme class that gives the subtree its component colors. Light
  // text needs the dark set, and dark text the light set.
  sdsThemeClass: "sds-theme-dark" | "sds-theme-light" | null;
}

export const DEFAULT_BANNER_TEXT_TONE: BannerTextTone = "light";

const SDS_THEME_CLASS = {
  light: "sds-theme-dark",
  dark: "sds-theme-light",
} as const;

// The one place a validated theme becomes something a component can draw.
// The card and the expanded page both use it.
export const getBannerThemeProps = (
  theme: BannerTheme | undefined,
): BannerThemeProps => {
  if (!theme) {
    return {
      modifiers: [],
      style: {},
      imageUrl: null,
      textTone: null,
      sdsThemeClass: null,
    };
  }

  const textTone = theme.text ?? DEFAULT_BANNER_TEXT_TONE;
  const modifiers = ["themed", `text-${textTone}`, `type-${theme.type}`];
  const variables: Record<string, string> = {
    "--promo-banner-bg": theme.background_color,
  };

  if (theme.type === "color") {
    if (theme.gradient) {
      modifiers.push("gradient");
      variables["--promo-banner-gradient-to"] = theme.gradient.to;
      variables["--promo-banner-gradient-angle"] = `${theme.gradient.angle}deg`;
    }
    if (theme.glow) {
      modifiers.push("glow", `glow-${theme.glow.position}`);
      variables["--promo-banner-glow-color"] = theme.glow.color;
      variables["--promo-banner-glow-opacity"] = String(theme.glow.opacity);
    }
  }

  return {
    modifiers,
    style: variables as CSSProperties,
    imageUrl: theme.type === "image" ? theme.image_url : null,
    textTone,
    sdsThemeClass: SDS_THEME_CLASS[textTone],
  };
};

export const withModifiers = (block: string, modifiers: string[]) =>
  [block, ...modifiers.map((modifier) => `${block}--${modifier}`)].join(" ");
