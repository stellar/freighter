// See types.ts for where this folder is mirrored.
import { imageUrl, list, object, oneOf, optional, text } from "../../spec";
import { button, footerLink } from "../link";
import { theme } from "../themes";

export const MAX_SHOWCASE_ITEMS = 6;
export const MAX_ITEM_BUTTONS = 3;
// How the hero arrives. `rise` is the default: the backdrop slides in from
// the side and the image rises while both fade in, then the text, then the
// scroll cue. `fade` does the same without movement, and `none` shows
// everything at once. Durations and distances belong to the wallet.
export const HERO_ENTRANCES = ["rise", "fade", "none"] as const;

export const showcaseItem = object({
  title: text(),
  subtitle: optional(text()),
  description: optional(text()),
  icon_url: optional(imageUrl()),
  buttons: list(button, { max: MAX_ITEM_BUTTONS }),
});

// A hero followed by a short list of items, each with its own buttons.
export const showcasePage = object({
  // Without one, the page uses the wallet's own background and follows the
  // user's light or dark setting.
  theme: optional(theme),
  hero: object({
    title: text(),
    subtitle: optional(text()),
    // Wide art behind the hero, which may run past the page's side edges.
    backdrop_url: optional(imageUrl()),
    // The art in front, centered above the title.
    image_url: optional(imageUrl()),
    entrance: optional(oneOf(HERO_ENTRANCES)),
    scroll_cue: optional(text()),
  }),
  items: list(showcaseItem, { max: MAX_SHOWCASE_ITEMS }),
  footer_link: optional(footerLink),
});
