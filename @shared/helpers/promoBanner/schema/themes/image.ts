// See types.ts for where this folder is mirrored.
import { imageUrl, object } from "../../spec";
import { themeBase } from "./base";

// A background image over a fill color.
export const imageTheme = object({
  ...themeBase,
  image_url: imageUrl(),
});
