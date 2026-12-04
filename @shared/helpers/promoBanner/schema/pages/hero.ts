// See types.ts for where this folder is mirrored.
import { imageUrl, oneOf, optional, text } from "../../spec";

// How the hero arrives. `rise` is the default: the backdrop slides in from
// the side and the image rises while both fade in, then the text, then
// whatever the layout puts under it. `fade` does the same without movement,
// and `none` shows everything at once. Durations and distances belong to
// the wallet.
export const HERO_ENTRANCES = ["rise", "fade", "none"] as const;

// The hero every page layout opens with.
export const heroFields = {
  title: text(),
  subtitle: optional(text()),
  // Wide art behind the hero, which may run past the page's side edges.
  backdrop_url: optional(imageUrl()),
  // The art in front, centered above the title.
  image_url: optional(imageUrl()),
  entrance: optional(oneOf(HERO_ENTRANCES)),
};
