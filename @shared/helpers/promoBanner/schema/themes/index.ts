// See types.ts for where this folder is mirrored.
import { variant } from "../../spec";
import { colorTheme } from "./color";
import { imageTheme } from "./image";

// Every theme, by its `type`. The home card and the expanded page both take
// one. To add a theme, write its file in this folder and list it here.
export const theme = variant("type", {
  image: imageTheme,
  color: colorTheme,
});
