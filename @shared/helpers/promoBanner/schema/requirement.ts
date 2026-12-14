// See types.ts for where this folder is mirrored.
import { object, text, token, variant } from "../spec";

// The sheet shown before the wallet's own step. Every kind has one.
const prompt = object({
  title: text(),
  body: text(),
  button: text(),
});

// What the account needs before an action can run, by its `type`. When it
// is missing, the wallet shows the prompt, then its own step that puts it
// right, and runs the action once that step succeeds. The payload never
// carries a transaction: it names what is needed, and the wallet builds,
// shows and signs whatever that takes.
//
// To add a kind, list it here with its own fields and the prompt. Each
// wallet then needs one module that says when the kind is met and which of
// its own steps resolves it.
//
// `trustline` is the only kind so far. The wallet's Add token step creates
// it, and the user confirms it there.
export const requirement = variant("type", {
  trustline: object({
    asset: token({ classic: true }),
    prompt,
  }),
});
