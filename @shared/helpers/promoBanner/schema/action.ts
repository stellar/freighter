// See types.ts for where this folder is mirrored.
import {
  Fields,
  httpsUrl,
  object,
  ObjectNode,
  optional,
  OptionalNode,
  since,
  SinceNode,
  variant,
} from "../spec";
import { requirement } from "./requirement";
import { SCREEN_PARAMS } from "./screens";

export { MAX_ADD_TOKEN_QUERY_LENGTH } from "./screens";

// A screen's action: the screen's name, the params it declares, and what the
// account needs first. No params means the screen opens as it would from
// the wallet's own menus.
type ScreenCases<P> = {
  [Name in keyof P]: ObjectNode<{
    params: OptionalNode<ObjectNode<P[Name]>>;
    requires: SinceNode<typeof requirement>;
  }>;
};
const screenCases = <P extends Record<string, Fields>>(
  params: P,
): ScreenCases<P> => {
  const cases: Record<string, unknown> = {};
  Object.keys(params).forEach((name) => {
    cases[name] = object({
      params: optional(object(params[name])),
      requires: since(3, requirement),
    });
  });
  return cases as ScreenCases<P>;
};
// Every screen a banner can open, by its `screen`.
export const screenAction = variant("screen", screenCases(SCREEN_PARAMS));

// What a tap does: open a web page, go to a screen in the wallet, or close
// the banner's page. `close` only means something on a page, so validate.ts
// refuses it as the card's own action.
export const action = variant(
  "type",
  {
    url: object({ url: httpsUrl() }),
    screen: screenAction,
    close: object({}),
  },
  { since: { close: 3 } },
);
