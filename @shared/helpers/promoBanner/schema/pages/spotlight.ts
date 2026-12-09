// See types.ts for where this folder is mirrored.
import { list, object, optional } from "../../spec";
import { button } from "../link";
import { theme } from "../themes";
import { heroFields } from "./hero";

export const MAX_SPOTLIGHT_BUTTONS = 2;

// One screen that does not scroll: a hero, with its buttons pinned to the
// bottom of the page.
export const spotlightPage = object({
  // Without one, the page uses the wallet's own background and follows the
  // user's light or dark setting.
  theme: optional(theme),
  hero: object(heroFields),
  buttons: list(button, { max: MAX_SPOTLIGHT_BUTTONS }),
});
