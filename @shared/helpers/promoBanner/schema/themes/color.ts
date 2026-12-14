// See types.ts for where this folder is mirrored.
import { color, number, object, oneOf, optional } from "../../spec";
import { themeBase } from "./base";

export const GLOW_POSITIONS = [
  "top_left",
  "top_right",
  "bottom_left",
  "bottom_right",
] as const;

// A background drawn from colors alone: a fill, an optional gradient over
// it and an optional glow in one corner.
export const colorTheme = object({
  ...themeBase,
  gradient: optional(
    object({ to: color(), angle: number({ min: 0, max: 360 }) }),
  ),
  glow: optional(
    object({
      color: color(),
      opacity: number({ min: 0, max: 1 }),
      position: oneOf(GLOW_POSITIONS),
    }),
  ),
});
