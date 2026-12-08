// See types.ts for where this folder is mirrored.
import {
  Fields,
  httpsUrl,
  object,
  ObjectNode,
  optional,
  OptionalNode,
  variant,
} from "../spec";
import { SCREEN_PARAMS } from "./screens";

export { MAX_ADD_TOKEN_QUERY_LENGTH } from "./screens";

// A screen's action: the screen's name and the params it declares. No params
// means the screen opens as it would from the wallet's own menus.
type ScreenCases<P> = {
  [Name in keyof P]: ObjectNode<{
    params: OptionalNode<ObjectNode<P[Name]>>;
  }>;
};

const screenCases = <P extends Record<string, Fields>>(
  params: P,
): ScreenCases<P> => {
  const cases: Record<string, unknown> = {};
  Object.keys(params).forEach((name) => {
    cases[name] = object({ params: optional(object(params[name])) });
  });
  return cases as ScreenCases<P>;
};

// Every screen a banner can open, by its `screen`.
export const screenAction = variant("screen", screenCases(SCREEN_PARAMS));

// What a tap does: open a web page, or go to a screen in the wallet.
export const action = variant("type", {
  url: object({ url: httpsUrl() }),
  screen: screenAction,
});
