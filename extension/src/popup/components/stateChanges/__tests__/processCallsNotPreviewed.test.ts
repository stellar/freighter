import { TFunction } from "i18next";
import { Keypair, StrKey } from "stellar-sdk";

import {
  CallNotPreviewed,
  SimulatedToken,
} from "@shared/api/types/state-changes";
import { truncatedPublicKey } from "helpers/stellar";

import { processCallsNotPreviewed } from "../helpers/processCallsNotPreviewed";
import { StateChangeTone } from "../types";

const OWN = Keypair.random().publicKey();
const OTHER = Keypair.random().publicKey();
const SPENDER = StrKey.encodeContract(Buffer.alloc(32, 9));
const USDC = StrKey.encodeContract(Buffer.alloc(32, 1));
const UNKNOWN_TOKEN = StrKey.encodeContract(Buffer.alloc(32, 2));
const CONTRACT = StrKey.encodeContract(Buffer.alloc(32, 3));

const tokens = new Map<string, SimulatedToken>([
  [USDC, { token_id: USDC, code: "USDC", decimals: 7 }],
]);

/** The English text is the key. */
const t = ((key: string) => key) as TFunction;

const build = (calls: CallNotPreviewed[]) =>
  processCallsNotPreviewed({
    calls,
    tokens,
    ownAccounts: [{ publicKey: OWN, name: "Account 1" }],
    t,
  });

describe("processCallsNotPreviewed", () => {
  it("lists what a transfer would move", () => {
    const [call] = build([
      {
        auth_entry_index: 0,
        contract_id: USDC,
        function: "transfer",
        path: [],
        effect: {
          type: "TRANSFER",
          token_id: USDC,
          from: OWN,
          to: OTHER,
          amount: "50000000000",
        },
      },
    ]);

    expect(call.title).toBe("transfer");
    expect(call.rows).toEqual([
      { label: "Token", text: "USDC", tone: undefined },
      {
        label: "Amount",
        text: "5,000.00 USDC",
        tone: StateChangeTone.NEGATIVE,
      },
      { label: "From", text: "Account 1", tone: undefined },
      { label: "To", text: truncatedPublicKey(OTHER), tone: undefined },
    ]);
  });

  it("lists what an approve would allow", () => {
    const [call] = build([
      {
        contract_id: USDC,
        function: "approve",
        path: [0],
        effect: {
          type: "APPROVE",
          token_id: USDC,
          from: OWN,
          spender: SPENDER,
          amount: "10000000",
          expiration_ledger: 6246040,
        },
      },
    ]);

    expect(call.rows.map((row) => [row.label, row.text])).toEqual([
      ["Token", "USDC"],
      ["Amount", "1.00 USDC"],
      ["Owner", "Account 1"],
      ["Spender", truncatedPublicKey(SPENDER)],
      ["Expiry ledger", "6,246,040"],
    ]);
  });

  it("shows no amount for a token it has no decimals for", () => {
    const [call] = build([
      {
        contract_id: UNKNOWN_TOKEN,
        function: "transfer",
        path: [],
        effect: {
          type: "TRANSFER",
          token_id: UNKNOWN_TOKEN,
          from: OWN,
          to: OTHER,
          amount: "50000000000",
        },
      },
    ]);

    expect(call.rows.map((row) => [row.label, row.text])).toEqual([
      ["Token", truncatedPublicKey(UNKNOWN_TOKEN)],
      ["From", "Account 1"],
      ["To", truncatedPublicKey(OTHER)],
    ]);
  });

  it("names only the contract of any other call", () => {
    const [call] = build([
      { contract_id: CONTRACT, function: "set_admin", path: [1, 0] },
    ]);

    expect(call).toMatchObject({
      title: "set_admin",
      rows: [{ label: "Contract", text: truncatedPublicKey(CONTRACT) }],
    });
  });

  it("treats an effect it does not know as any other call", () => {
    const [call] = build([
      {
        contract_id: CONTRACT,
        function: "mint",
        path: [],
        effect: { type: "SOMETHING_NEW", token_id: CONTRACT, amount: "1" },
      },
    ]);

    expect(call.rows).toEqual([
      { label: "Contract", text: truncatedPublicKey(CONTRACT) },
    ]);
  });

  it("names a contract creation", () => {
    const [call] = build([{ path: [], effect: { type: "CREATE_CONTRACT" } }]);

    expect(call).toMatchObject({ title: "Contract creation", rows: [] });
  });

  it("gives every call its own key", () => {
    const same = { contract_id: CONTRACT, function: "set_admin", path: [] };
    const keys = build([same, same]).map((call) => call.key);

    expect(new Set(keys).size).toBe(2);
  });
});
