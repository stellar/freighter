import BigNumber from "bignumber.js";
import { TFunction } from "i18next";
import { Keypair, StrKey } from "stellar-sdk";

import {
  SimulatedStateChange,
  SimulatedToken,
} from "@shared/api/types/state-changes";
import { truncatedPublicKey } from "helpers/stellar";

import { processRawStateChanges } from "../helpers/processRawStateChanges";
import {
  StateChangeRowLayout,
  StateChangeTone,
  TokenLegitimacy,
} from "../types";

const ACCOUNT = Keypair.random().publicKey();
const OTHER = Keypair.random().publicKey();
const OWN = Keypair.random().publicKey();
const SPENDER = StrKey.encodeContract(Buffer.alloc(32, 9));
const USDC = StrKey.encodeContract(Buffer.alloc(32, 1));
const XLM = StrKey.encodeContract(Buffer.alloc(32, 2));
const EURC = StrKey.encodeContract(Buffer.alloc(32, 3));

const tokens = new Map<string, SimulatedToken>([
  [USDC, { token_id: USDC, code: "USDC", decimals: 7 }],
  [XLM, { token_id: XLM, code: "XLM", decimals: 7 }],
  [EURC, { token_id: EURC, symbol: "EURC", decimals: 6 }],
]);

/** The English text is the key, so translating only fills in the values. */
const t = ((key: string, options: Record<string, string> = {}) =>
  key.replace(
    /{{(\w+)}}/g,
    (_match, name: string) => options[name],
  )) as TFunction;

const row = (fields: Record<string, unknown>): SimulatedStateChange =>
  ({
    type: "",
    reason: "",
    account_address: ACCOUNT,
    operation_index: 0,
    ...fields,
  }) as unknown as SimulatedStateChange;

const balance = (reason: string, tokenId: string, amount: string) =>
  row({ variant: "BalanceChange", reason, token_id: tokenId, amount });

const build = (
  changes: SimulatedStateChange[],
  extra: Partial<Parameters<typeof processRawStateChanges>[0]> = {},
) =>
  processRawStateChanges({
    changes,
    tokens,
    ownAccounts: [{ publicKey: OWN, name: "Account 3" }],
    t,
    ...extra,
  });

const values = (label: string, ...items: Record<string, unknown>[]) => ({
  layout: StateChangeRowLayout.VALUES,
  label,
  values: items.map((item) => ({
    tone: StateChangeTone.DEFAULT,
    secondary: undefined,
    ...item,
  })),
});

describe("processRawStateChanges", () => {
  it("returns no groups for no rows", () => {
    expect(build([])).toEqual([]);
  });

  it.each([
    ["DEBIT", "You send", "-100.00 XLM", StateChangeTone.NEGATIVE],
    ["BURN", "You send", "-100.00 XLM", StateChangeTone.NEGATIVE],
    ["CREDIT", "You receive", "+100.00 XLM", StateChangeTone.POSITIVE],
    ["MINT", "You receive", "+100.00 XLM", StateChangeTone.POSITIVE],
  ])("shows a %s balance row as %s", (reason, label, text, tone) => {
    expect(build([balance(reason, XLM, "1000000000")])).toEqual([
      {
        key: "group-0",
        rows: [values(label, { text, tone, token: tokens.get(XLM) })],
      },
    ]);
  });

  it("uses the token's decimals and its symbol when it has no code", () => {
    const [group] = build([balance("CREDIT", EURC, "40400000")]);

    expect(group.rows[0]).toMatchObject({
      values: [{ text: "+40.40 EURC" }],
    });
  });

  it("shows the exact amount, however many digits it has", () => {
    const WIDE = StrKey.encodeContract(Buffer.alloc(32, 4));
    const wideTokens = new Map(tokens).set(WIDE, {
      token_id: WIDE,
      symbol: "WIDE",
      decimals: 18,
    });

    const [group] = build(
      [
        balance("DEBIT", WIDE, "1999999990000000000"),
        balance("DEBIT", WIDE, "170141183460469231731687303715884105727"),
      ],
      { tokens: wideTokens },
    );

    expect(group.rows[0]).toMatchObject({
      values: [
        { text: "-1.99999999 WIDE" },
        { text: "-170,141,183,460,469,231,731.687303715884105727 WIDE" },
      ],
    });
  });

  it("shows a fiat value only when one is known", () => {
    const getFiatValue = jest.fn((token: SimulatedToken, amount: BigNumber) =>
      token.token_id === XLM ? `$${amount.times(2).toFixed(2)}` : null,
    );

    const [group] = build(
      [balance("DEBIT", XLM, "1000000000"), balance("DEBIT", USDC, "10000000")],
      { getFiatValue },
    );

    expect(group.rows[0]).toMatchObject({
      values: [
        { text: "-100.00 XLM", secondary: "$200.00" },
        { text: "-1.00 USDC", secondary: undefined },
      ],
    });
  });

  it("puts a token's mark on its values", () => {
    const getLegitimacy = (token: SimulatedToken) =>
      token.token_id === USDC ? TokenLegitimacy.MALICIOUS : undefined;

    const [group] = build(
      [balance("DEBIT", XLM, "1000000000"), balance("DEBIT", USDC, "10000000")],
      { getLegitimacy },
    );

    expect(group.rows[0]).toMatchObject({
      values: [
        { text: "-100.00 XLM", legitimacy: undefined },
        { text: "-1.00 USDC", legitimacy: TokenLegitimacy.MALICIOUS },
      ],
    });
  });

  it("lists changes of one kind under one label, sends before receives", () => {
    const [group, ...rest] = build([
      balance("CREDIT", USDC, "404000000"),
      balance("DEBIT", XLM, "1000000000"),
      balance("DEBIT", EURC, "50000000"),
    ]);

    expect(rest).toEqual([]);
    expect(group.rows).toMatchObject([
      {
        label: "You send",
        values: [{ text: "-100.00 XLM" }, { text: "-50.00 EURC" }],
      },
      { label: "You receive", values: [{ text: "+40.40 USDC" }] },
    ]);
  });

  it("skips a balance row with a reason it does not know", () => {
    expect(build([balance("FLASH_LOAN", XLM, "1")])).toEqual([]);
  });

  it("shows an account merge with its destination", () => {
    const [group] = build([
      row({ variant: "AccountMergedChange", destination_address: OTHER }),
    ]);

    expect(group.rows).toEqual([
      values("Account merged", {
        text: truncatedPublicKey(OTHER),
        secondary: "Destination",
        ownAccountAddress: undefined,
      }),
    ]);
  });

  it("shows signers, by name when the wallet holds the account", () => {
    const [group] = build([
      row({ variant: "SignerAddedChange", signer_address: OWN, new_weight: 5 }),
      row({
        variant: "SignerUpdatedChange",
        signer_address: OTHER,
        old_weight: 1,
        new_weight: 5,
      }),
      row({
        variant: "SignerRemovedChange",
        signer_address: OTHER,
        old_weight: 5,
      }),
    ]);

    expect(group.rows).toEqual([
      values("Signer added", {
        text: "Account 3",
        secondary: "Weight: 5",
        ownAccountAddress: OWN,
      }),
      values("Signer updated", {
        text: truncatedPublicKey(OTHER),
        secondary: "Weight: 1 → 5",
        ownAccountAddress: undefined,
      }),
      values("Signer removed", {
        text: truncatedPublicKey(OTHER),
        secondary: "Previous weight: 5",
        ownAccountAddress: undefined,
      }),
    ]);
  });

  it("lists the thresholds under one label", () => {
    const threshold = (level: string, from: number, to: number) =>
      row({
        variant: "ThresholdChange",
        threshold: level,
        old_threshold: from,
        new_threshold: to,
      });

    const [group] = build([
      threshold("LOW", 1, 2),
      threshold("MEDIUM", 2, 3),
      threshold("HIGH", 3, 4),
      threshold("OTHER", 0, 1),
    ]);

    expect(group.rows).toEqual([
      values(
        "Threshold updated",
        { text: "1 → 2", secondary: "Low" },
        { text: "2 → 3", secondary: "Medium" },
        { text: "3 → 4", secondary: "High" },
        { text: "0 → 1" },
      ),
    ]);
  });

  it("shows the flags it knows and skips the rest", () => {
    const flags = (reason: string, names: string[]) =>
      row({ variant: "AccountFlagsChange", reason, flags: names });

    const [group] = build([
      flags("SET", ["AUTH_REVOCABLE", "AUTH_CLAWBACK_ENABLED", "NEW_FLAG"]),
      flags("CLEAR", ["AUTH_REQUIRED"]),
      flags("SET", ["NEW_FLAG"]),
      flags("OTHER", ["AUTH_REQUIRED"]),
    ]);

    expect(group.rows).toEqual([
      {
        layout: StateChangeRowLayout.VALUES,
        label: "Flags set",
        values: [
          { text: "Auth revocable", tone: StateChangeTone.DEFAULT },
          { text: "Clawback enabled", tone: StateChangeTone.DEFAULT },
        ],
      },
      {
        layout: StateChangeRowLayout.VALUES,
        label: "Flags cleared",
        values: [{ text: "Auth required", tone: StateChangeTone.DEFAULT }],
      },
    ]);
  });

  it("shows an approval with its spender in a group of its own", () => {
    const groups = build([
      balance("DEBIT", XLM, "10000000"),
      row({
        variant: "AllowanceChange",
        token_id: USDC,
        spender: SPENDER,
        amount: "404000000",
        expiration_ledger: 100,
      }),
    ]);

    expect(groups).toHaveLength(2);
    expect(groups[1].rows).toEqual([
      values("You approve", {
        text: "40.40 USDC",
        token: tokens.get(USDC),
      }),
      values("Spender", {
        text: truncatedPublicKey(SPENDER),
        ownAccountAddress: undefined,
      }),
    ]);
  });

  it("shows an allowance of zero as revoked, without an amount", () => {
    const [group] = build([
      row({
        variant: "AllowanceChange",
        token_id: USDC,
        spender: SPENDER,
        amount: "0",
        expiration_ledger: 0,
      }),
    ]);

    expect(group.rows[0]).toEqual({
      layout: StateChangeRowLayout.VALUES,
      label: "Allowance revoked",
      values: [
        {
          text: "USDC",
          tone: StateChangeTone.DEFAULT,
          token: tokens.get(USDC),
        },
      ],
    });
  });

  it("shows trustline limits in whole units", () => {
    const groups = build([
      row({
        variant: "TrustlineAddedChange",
        token_id: USDC,
        limit: "9223372036854775807",
      }),
      row({
        variant: "TrustlineUpdatedChange",
        token_id: USDC,
        old_limit: "10000000000",
        new_limit: "50000000000",
      }),
      row({ variant: "TrustlineRemovedChange", token_id: USDC }),
      row({
        variant: "TrustlineAddedChange",
        liquidity_pool_id: "abc",
        limit: "10000000",
      }),
    ]);

    expect(groups.map((group) => group.rows)).toMatchObject([
      [
        {
          label: "Trustline added",
          values: [{ text: "USDC", secondary: "Limit: Unlimited" }],
        },
      ],
      [
        {
          label: "Trustline updated",
          values: [{ text: "USDC", secondary: "Limit: 1,000.00 → 5,000.00" }],
        },
      ],
      [{ label: "Trustline removed", values: [{ text: "USDC" }] }],
      [
        {
          label: "Trustline added",
          values: [{ text: "Liquidity pool", secondary: "Limit: 1.00" }],
        },
      ],
    ]);
    expect(groups[3].rows[0]).not.toHaveProperty("values.0.token");
  });

  it("shows a balance authorization by its reason", () => {
    const authorization = (reason: string, flags?: string[]) =>
      row({
        variant: "BalanceAuthorizationChange",
        reason,
        token_id: USDC,
        flags,
      });

    const groups = build([
      authorization("SET", ["AUTHORIZED"]),
      authorization("CLEAR"),
      authorization("SET", ["CLAWBACK_ENABLED"]),
      authorization("OTHER", ["AUTHORIZED"]),
    ]);

    expect(groups.map((group) => group.rows[0])).toMatchObject([
      { label: "Balance authorized", values: [{ text: "USDC" }] },
      { label: "Balance unauthorized", values: [{ text: "USDC" }] },
    ]);
  });

  it("leaves out the authorization a new trustline starts with", () => {
    const authorization = (reason: string, token_id: string) =>
      row({
        variant: "BalanceAuthorizationChange",
        reason,
        token_id,
        flags: ["AUTHORIZED"],
      });

    const groups = build([
      row({ variant: "TrustlineAddedChange", token_id: USDC, limit: "1" }),
      authorization("SET", USDC),
      authorization("CLEAR", USDC),
      authorization("SET", XLM),
    ]);

    expect(groups.flatMap((group) => group.rows)).toMatchObject([
      { label: "Trustline added", values: [{ text: "USDC" }] },
      { label: "Balance unauthorized", values: [{ text: "USDC" }] },
      { label: "Balance authorized", values: [{ text: "XLM" }] },
    ]);
  });

  it("shows a home domain below its label", () => {
    const groups = build([
      row({ variant: "HomeDomainSetChange", home_domain: "example.com" }),
      row({
        variant: "HomeDomainUpdatedChange",
        old_home_domain: "old.com",
        new_home_domain: "assets.verylongnamefinance.com",
      }),
      row({ variant: "HomeDomainClearedChange", old_home_domain: "old.com" }),
    ]);

    expect(groups.map((group) => group.rows[0])).toEqual([
      {
        layout: StateChangeRowLayout.STACKED,
        label: "Home domain set",
        text: "example.com",
      },
      {
        layout: StateChangeRowLayout.STACKED,
        label: "Home domain updated",
        text: "assets.verylongnamefinance.com",
      },
      {
        layout: StateChangeRowLayout.STACKED,
        label: "Home domain removed",
        text: "old.com",
      },
    ]);
  });

  it("shows a data entry's key and its value as text", () => {
    const b64 = (text: string) => Buffer.from(text).toString("base64");
    const bytes = Buffer.from([0, 1, 2, 255]).toString("base64");

    const groups = build([
      row({
        variant: "DataEntryAddedChange",
        name: "Config",
        value: b64("v1"),
      }),
      row({
        variant: "DataEntryUpdatedChange",
        name: "Config",
        old_value: b64("v1"),
        new_value: b64("v2"),
      }),
      row({
        variant: "DataEntryRemovedChange",
        name: "Config",
        old_value: bytes,
      }),
    ]);

    expect(groups.map((group) => group.rows[0])).toEqual([
      {
        layout: StateChangeRowLayout.DETAILS,
        label: "Data entry added",
        pairs: [
          { label: "Key", text: "Config" },
          { label: "Value", text: "v1" },
        ],
      },
      {
        layout: StateChangeRowLayout.DETAILS,
        label: "Data entry updated",
        pairs: [
          { label: "Key", text: "Config" },
          { label: "Value", text: "v1 → v2" },
        ],
      },
      {
        layout: StateChangeRowLayout.DETAILS,
        label: "Data entry removed",
        pairs: [
          { label: "Key", text: "Config" },
          { label: "Value", text: bytes },
        ],
      },
    ]);
  });

  it("orders the sections, whatever order the rows arrive in", () => {
    const groups = build([
      row({ variant: "DataEntryRemovedChange", name: "k", old_value: "" }),
      row({ variant: "HomeDomainSetChange", home_domain: "example.com" }),
      row({
        variant: "BalanceAuthorizationChange",
        reason: "SET",
        token_id: USDC,
      }),
      row({ variant: "TrustlineRemovedChange", token_id: USDC }),
      row({
        variant: "AllowanceChange",
        token_id: USDC,
        spender: SPENDER,
        amount: "1",
        expiration_ledger: 1,
      }),
      balance("CREDIT", USDC, "1"),
      balance("DEBIT", XLM, "1"),
      row({
        variant: "AccountFlagsChange",
        reason: "SET",
        flags: ["AUTH_REQUIRED"],
      }),
      row({
        variant: "ThresholdChange",
        threshold: "LOW",
        old_threshold: 0,
        new_threshold: 1,
      }),
      row({
        variant: "SignerRemovedChange",
        signer_address: OTHER,
        old_weight: 1,
      }),
      row({ variant: "AccountMergedChange", destination_address: OTHER }),
    ]);

    expect(groups.map((group) => group.rows.map((r) => r.label))).toEqual([
      [
        "Account merged",
        "Signer removed",
        "Threshold updated",
        "Flags set",
        "You send",
        "You receive",
      ],
      ["You approve", "Spender"],
      ["Trustline removed"],
      ["Balance authorized"],
      ["Home domain set"],
      ["Data entry removed"],
    ]);
    expect(new Set(groups.map((group) => group.key)).size).toBe(groups.length);
  });

  it("skips rows that have no design", () => {
    expect(
      build([
        row({ variant: "Unknown" }),
        row({ variant: "AccountCreatedChange", creator_address: OTHER }),
      ]),
    ).toEqual([]);
  });
});
