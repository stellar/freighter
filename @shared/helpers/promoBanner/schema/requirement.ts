// See types.ts for where this folder is mirrored.
import { object, text, token } from "../spec";

// What the account needs before an action can run. When it is missing, the
// wallet shows the prompt, then its own step that puts it right, and runs
// the action once that step succeeds. The payload never carries a
// transaction: it names what is needed, and the wallet builds, shows and
// signs whatever that takes.
//
// `trustline` is the only requirement so far. The wallet's Add token step
// creates it, and the user confirms it there.
export const requirement = object({
  trustline: token({ classic: true }),
  // The sheet shown before the wallet's own step.
  prompt: object({
    title: text(),
    body: text(),
    button: text(),
  }),
});
