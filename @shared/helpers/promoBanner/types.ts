// This folder exists in both wallets: freighter at
// `@shared/helpers/promoBanner` and freighter-mobile at
// `src/helpers/promoBanner`. Keep every file identical in both.
//
// The payload types are read off the shapes in `schema/`, so they cannot
// fall out of step with what the validator accepts. Field names are exactly
// as published.
import { action, screenAction } from "./schema/action";
import { button, footerLink } from "./schema/link";
import { page } from "./schema/pages";
import { showcaseItem } from "./schema/pages/showcase";
import { card, payload } from "./schema/payload";
import { requirement } from "./schema/requirement";
import { theme } from "./schema/themes";
import { Infer } from "./spec";

// What a publisher writes. At least one of `page` and `action` is present.
export type PromoBannerPayload = Infer<typeof payload>;

export type BannerNetwork = NonNullable<PromoBannerPayload["networks"]>[number];
export type BannerTranslations = NonNullable<
  PromoBannerPayload["translations"]
>;

export type BannerCard = Infer<typeof card>;
// The home card and the expanded page take the same themes.
export type BannerTheme = Infer<typeof theme>;
export type ImageTheme = Extract<BannerTheme, { type: "image" }>;
export type ColorTheme = Extract<BannerTheme, { type: "color" }>;
export type BannerCardTheme = BannerTheme;
export type BannerPageTheme = BannerTheme;
export type ImageCardTheme = ImageTheme;
export type ColorCardTheme = ColorTheme;
export type BannerTextTone = NonNullable<BannerTheme["text"]>;
export type BannerGlowPosition = NonNullable<ColorTheme["glow"]>["position"];

export type BannerAction = Infer<typeof action>;
export type BannerScreen = Infer<typeof screenAction>["screen"];
export type BannerRequirement = Infer<typeof requirement>;

export type BannerButton = Infer<typeof button>;
export type BannerButtonStyle = BannerButton["style"];
export type BannerFooterLink = Infer<typeof footerLink>;

export type BannerPage = Infer<typeof page>;
export type ShowcasePage = Extract<BannerPage, { type: "showcase" }>;
export type ShowcaseItem = Infer<typeof showcaseItem>;
export type SpotlightPage = Extract<BannerPage, { type: "spotlight" }>;
// The part of a hero every layout has.
export type BannerHero = SpotlightPage["hero"];
export type BannerHeroEntrance = NonNullable<BannerHero["entrance"]>;

// A validated banner: the payload plus its id, with the top-level defaults
// filled in.
export type PromoBanner = PromoBannerPayload &
  Required<
    Pick<
      PromoBannerPayload,
      "priority" | "networks" | "dismissible" | "translations"
    >
  > & { id: string };

export interface BannerValidationError {
  // Where the bad value is, e.g. `page.items[1].icon_url`. Empty for the
  // payload itself, and `flag name` for the banner's id.
  path: string;
  message: string;
}

export type BannerValidationResult =
  | { status: "valid"; banner: PromoBanner }
  // A schema_version newer than this build knows. Expected on older wallets,
  // so it is not an error.
  | { status: "unsupported_version" }
  | { status: "invalid"; errors: BannerValidationError[] };

export type BannerFlagKey =
  | { kind: "not_banner" }
  | { kind: "invalid_name" }
  | { kind: "banner"; id: string };

export interface BannerValidationOptions {
  // Hosts that image_url and icon_url may point at.
  allowedImageHosts: readonly string[];
}
