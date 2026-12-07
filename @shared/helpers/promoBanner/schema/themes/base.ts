// See types.ts for where this folder is mirrored.
import { color, oneOf, optional } from "../../spec";

export const TEXT_TONES = ["light", "dark"] as const;

// The fields every theme has.
export const themeBase = {
  // Shown while an image loads, and behind a color theme's effects.
  background_color: color(),
  text: optional(oneOf(TEXT_TONES)),
};
