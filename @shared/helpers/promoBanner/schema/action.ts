// See types.ts for where this folder is mirrored.
import {
  Fields,
  httpsUrl,
  object,
  optional,
  string,
  token,
  variant,
} from "../spec";

export const MAX_ADD_TOKEN_QUERY_LENGTH = 64;

// An in-app screen and the params it accepts. No params means the screen
// opens as it would from the wallet's own menus.
const screen = <F extends Fields>(params: F) =>
  object({ params: optional(object(params)) });

// Every screen a banner can open, by its `screen`. To add one, list it here.
export const screenAction = variant("screen", {
  receive: screen({}),
  swap: screen({ from: optional(token()), to: optional(token()) }),
  send: screen({ asset: optional(token()) }),
  add_token: screen({
    query: optional(string({ max: MAX_ADD_TOKEN_QUERY_LENGTH })),
  }),
  discover: screen({}),
});

// What a tap does: open a web page, or go to a screen in the wallet.
export const action = variant("type", {
  url: object({ url: httpsUrl() }),
  screen: screenAction,
});
