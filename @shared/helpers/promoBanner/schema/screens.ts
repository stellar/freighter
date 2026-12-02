// See types.ts for where this folder is mirrored.
import { amount, optional, recipient, since, string, token } from "../spec";

export const MAX_ADD_TOKEN_QUERY_LENGTH = 64;

// Every screen a banner can open, with the fields an action may prefill on
// it and how each value is checked. The action shape takes its allowed
// params from here, so a param that is not listed for a screen fails
// validation. A prefilled value only fills the form: the user still reviews
// and confirms on the screen's own steps.
//
// To add a screen, list it here. To add a field to a screen, list it with
// `since(<next version>, ...)` and add that version to SCHEMA_VERSIONS, so
// wallets from before the field skip the payload.
export const SCREEN_PARAMS = {
  receive: {},
  swap: { from: optional(token()), to: optional(token()) },
  send: {
    asset: optional(token()),
    amount: since(2, amount()),
    recipient: since(2, recipient()),
  },
  add_token: {
    query: optional(string({ max: MAX_ADD_TOKEN_QUERY_LENGTH })),
  },
  discover: {},
};
