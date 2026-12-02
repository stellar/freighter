// See types.ts for where this folder is mirrored.
import { imageUrl, list, object, optional, text } from "../../spec";
import { button, footerLink } from "../link";
import { theme } from "../themes";

export const MAX_SHOWCASE_ITEMS = 6;
export const MAX_ITEM_BUTTONS = 3;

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
    image_url: optional(imageUrl()),
    scroll_cue: optional(text()),
  }),
  items: list(showcaseItem, { max: MAX_SHOWCASE_ITEMS }),
  footer_link: optional(footerLink),
});
