import {
  Account,
  Address,
  Asset,
  BASE_FEE,
  Contract,
  Keypair,
  Networks,
  TransactionBuilder,
  nativeToScVal,
  xdr,
} from "stellar-sdk";

import { HorizonOperation } from "@shared/api/types";
import { BLEND_FIXED_POOL_IDS } from "@shared/constants/blend";
import { NETWORKS, TESTNET_NETWORK_DETAILS } from "@shared/constants/stellar";
import {
  BlendRequestType,
  buildBlendRequestScVal,
  buildBlendSubmitOp,
} from "@shared/helpers/soroban/blend";
import {
  PositionActivityType,
  getBlendActivityFromHistory,
} from "popup/components/earn/helpers/positionActivity";

const POOL_ID = BLEND_FIXED_POOL_IDS[NETWORKS.TESTNET]!;
const USER = Keypair.random().publicKey();
const OTHER = Keypair.random().publicKey();
const USDC_ISSUER = Keypair.random().publicKey();
const USDC = new Asset("USDC", USDC_ISSUER);
const USDC_SAC = USDC.contractId(Networks.TESTNET);
const XLM_SAC = Asset.native().contractId(Networks.TESTNET);

const request = (assetId: string, amount: string, requestType: number) =>
  buildBlendRequestScVal({
    assetId,
    amount,
    requestType,
    networkPassphrase: Networks.TESTNET,
  });

/** The envelope Horizon joins onto the operation, for a given host call. */
const envelopeFor = (op: xdr.Operation, source = USER) =>
  new TransactionBuilder(new Account(source, "1"), {
    fee: BASE_FEE,
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(op)
    .setTimeout(30)
    .build()
    .toXDR();

const submitEnvelope = (requests: xdr.ScVal[], from = USER) =>
  envelopeFor(
    buildBlendSubmitOp({
      poolId: POOL_ID,
      publicKey: from,
      requests,
      networkPassphrase: Networks.TESTNET,
    }),
    from,
  );

const operation = ({
  id = "1",
  envelope,
  successful = true,
  balanceChanges = [],
  createdAt = "2026-08-28T14:33:00Z",
  feeCharged = "44663",
}: {
  id?: string;
  envelope: string;
  successful?: boolean;
  balanceChanges?: HorizonOperation["asset_balance_changes"];
  createdAt?: string;
  /** Null leaves the fee out of History's copy. */
  feeCharged?: string | number | null;
}) =>
  ({
    id,
    type: "invoke_host_function",
    transaction_successful: successful,
    created_at: createdAt,
    transaction_hash: `hash-${id}`,
    transaction_attr: {
      envelope_xdr: envelope,
      ...(feeCharged === null ? {} : { fee_charged: feeCharged }),
    },
    asset_balance_changes: balanceChanges,
  }) as unknown as HorizonOperation;

const decode = (operations: HorizonOperation[]) =>
  getBlendActivityFromHistory({
    operations,
    poolId: POOL_ID,
    publicKey: USER,
    networkDetails: TESTNET_NETWORK_DETAILS,
  });

describe("getBlendActivityFromHistory", () => {
  it("reads a deposit's token, amount, date and transaction", () => {
    const envelope = submitEnvelope([
      request(USDC_SAC, "5000000000", BlendRequestType.SupplyCollateral),
    ]);
    const items = decode([operation({ envelope })]);

    expect(items).toEqual([
      {
        id: "1:0",
        protocol: "blend",
        positionId: POOL_ID,
        assetId: USDC_SAC,
        type: PositionActivityType.DEPOSIT,
        amount: "5000000000",
        occurredAt: "2026-08-28T14:33:00Z",
        txHash: "hash-1",
        // History's copy of the transaction, so its record reads no Horizon.
        envelopeXdr: envelope,
        feeCharged: "44663",
        usdValueAtEvent: null,
      },
    ]);
  });

  // An unreadable fee leaves the record to ask Horizon, as the deposit flow's
  // does, rather than show a wrong one.
  it.each([
    ["a number", 100, "100"],
    ["missing", null, null],
    ["not a whole number of stroops", "12.5", null],
    ["not a number", "n/a", null],
  ])("reads History's fee when it is %s", (_, fee, expected) => {
    const [item] = decode([
      operation({
        envelope: submitEnvelope([
          request(USDC_SAC, "100", BlendRequestType.SupplyCollateral),
        ]),
        feeCharged: fee,
      }),
    ]);
    expect(item.feeCharged).toBe(expected);
  });

  it("counts a plain supply as a deposit, as Blend's own app can send it", () => {
    const [item] = decode([
      operation({
        envelope: submitEnvelope([
          request(USDC_SAC, "100", BlendRequestType.Supply),
        ]),
      }),
    ]);

    expect(item.type).toBe(PositionActivityType.DEPOSIT);
  });

  // A "withdraw max" asks for more than the position holds and the pool caps
  // it, so the request overstates; the pool's transfer is what was paid out.
  it("takes a withdraw's amount from what the pool actually transferred", () => {
    const [item] = decode([
      operation({
        envelope: submitEnvelope([
          request(
            USDC_SAC,
            "99999999999999",
            BlendRequestType.WithdrawCollateral,
          ),
        ]),
        balanceChanges: [
          {
            asset_type: "credit_alphanum4",
            asset_code: "USDC",
            asset_issuer: USDC_ISSUER,
            type: "transfer",
            from: POOL_ID,
            to: USER,
            amount: "50.2300000",
          },
        ],
      }),
    ]);

    expect(item.type).toBe(PositionActivityType.WITHDRAW);
    expect(item.amount).toBe("502300000");
  });

  it("leaves a withdraw's amount unknown when no transfer is reported", () => {
    // A Soroban-only token leaves no balance change, and the request can't
    // stand in: a "withdraw max" asks for more than the pool pays out.
    const [item] = decode([
      operation({
        envelope: submitEnvelope([
          request(USDC_SAC, "502300000", BlendRequestType.Withdraw),
        ]),
      }),
    ]);

    expect(item.amount).toBeNull();
  });

  it("ignores a transfer of a different token when reading a withdraw", () => {
    const [item] = decode([
      operation({
        envelope: submitEnvelope([
          request(USDC_SAC, "502300000", BlendRequestType.Withdraw),
        ]),
        balanceChanges: [
          {
            asset_type: "native",
            type: "transfer",
            from: POOL_ID,
            to: USER,
            amount: "1.0000000",
          },
        ],
      }),
    ]);

    // Not the 1 XLM the other transfer moved.
    expect(item.amount).toBeNull();
  });

  it("gives each token of one submit its own row", () => {
    const items = decode([
      operation({
        id: "7",
        envelope: submitEnvelope([
          request(USDC_SAC, "100", BlendRequestType.SupplyCollateral),
          request(XLM_SAC, "200", BlendRequestType.SupplyCollateral),
        ]),
      }),
    ]);

    expect(items.map((item) => [item.id, item.assetId, item.amount])).toEqual([
      ["7:0", USDC_SAC, "100"],
      ["7:1", XLM_SAC, "200"],
    ]);
  });

  // A token held as both collateral and plain supply is withdrawn with one
  // request per bucket, and a deposit can come split the same way. Each is
  // one event, listed once.
  describe("two requests for one token in one submit", () => {
    /** The transfer the pool made to the account: what it paid out. */
    const paidOut = (
      amount: string,
      asset: { asset_type: string; asset_code?: string; asset_issuer?: string },
    ) => ({ ...asset, type: "transfer", from: POOL_ID, to: USER, amount });
    const USDC_CHANGE = {
      asset_type: "credit_alphanum4",
      asset_code: "USDC",
      asset_issuer: USDC_ISSUER,
    };
    const XLM_CHANGE = { asset_type: "native" };

    const rows = (items: ReturnType<typeof decode>) =>
      items.map((item) => [item.id, item.assetId, item.type, item.amount]);

    // The pool sends one transfer per token, covering both requests.
    it("lists a withdrawal once, with the pool's whole payout", () => {
      const items = decode([
        operation({
          id: "9",
          envelope: submitEnvelope([
            request(
              USDC_SAC,
              "10050000000",
              BlendRequestType.WithdrawCollateral,
            ),
            request(USDC_SAC, "5026229115", BlendRequestType.Withdraw),
          ]),
          balanceChanges: [paidOut("1500.1223000", USDC_CHANGE)],
        }),
      ]);

      expect(rows(items)).toEqual([
        ["9:0", USDC_SAC, PositionActivityType.WITHDRAW, "15001223000"],
      ]);
    });

    // Each request moved exactly what it asked for.
    it("lists a deposit once, with the sum of its requests", () => {
      const items = decode([
        operation({
          id: "9",
          envelope: submitEnvelope([
            request(USDC_SAC, "1000000000", BlendRequestType.Supply),
            request(USDC_SAC, "2500000000", BlendRequestType.SupplyCollateral),
          ]),
        }),
      ]);

      expect(rows(items)).toEqual([
        ["9:0", USDC_SAC, PositionActivityType.DEPOSIT, "3500000000"],
      ]);
    });

    it("keeps two tokens' withdrawals as two rows, each with its payout", () => {
      const items = decode([
        operation({
          id: "9",
          envelope: submitEnvelope([
            request(
              USDC_SAC,
              "5000000000",
              BlendRequestType.WithdrawCollateral,
            ),
            request(XLM_SAC, "2000000000", BlendRequestType.WithdrawCollateral),
          ]),
          balanceChanges: [
            paidOut("500.0000000", USDC_CHANGE),
            paidOut("200.0000000", XLM_CHANGE),
          ],
        }),
      ]);

      expect(rows(items)).toEqual([
        ["9:0", USDC_SAC, PositionActivityType.WITHDRAW, "5000000000"],
        ["9:1", XLM_SAC, PositionActivityType.WITHDRAW, "2000000000"],
      ]);
    });

    it("keeps a deposit and a withdrawal of one token apart", () => {
      const items = decode([
        operation({
          id: "9",
          envelope: submitEnvelope([
            request(USDC_SAC, "1000000000", BlendRequestType.SupplyCollateral),
            request(USDC_SAC, "400000000", BlendRequestType.Withdraw),
          ]),
          balanceChanges: [paidOut("40.0000000", USDC_CHANGE)],
        }),
      ]);

      expect(rows(items)).toEqual([
        ["9:0", USDC_SAC, PositionActivityType.DEPOSIT, "1000000000"],
        ["9:1", USDC_SAC, PositionActivityType.WITHDRAW, "400000000"],
      ]);
    });

    // Only one submit's requests are one event: two submits are two.
    it("keeps two submits of one token apart", () => {
      const items = decode([
        operation({
          id: "10",
          envelope: submitEnvelope([
            request(USDC_SAC, "200", BlendRequestType.SupplyCollateral),
          ]),
        }),
        operation({
          id: "9",
          envelope: submitEnvelope([
            request(USDC_SAC, "100", BlendRequestType.SupplyCollateral),
          ]),
        }),
      ]);

      expect(rows(items)).toEqual([
        ["10:0", USDC_SAC, PositionActivityType.DEPOSIT, "200"],
        ["9:0", USDC_SAC, PositionActivityType.DEPOSIT, "100"],
      ]);
    });
  });

  it("leaves out borrows and repays, which are not supply activity", () => {
    const items = decode([
      operation({
        envelope: submitEnvelope([
          request(USDC_SAC, "100", BlendRequestType.SupplyCollateral),
          request(USDC_SAC, "50", 4),
          request(USDC_SAC, "50", 5),
        ]),
      }),
    ]);

    expect(items).toHaveLength(1);
  });

  it("reads submit_with_allowance like submit", () => {
    const user = xdrAddress(USER);
    const items = decode([
      operation({
        envelope: envelopeFor(
          new Contract(POOL_ID).call(
            "submit_with_allowance",
            user,
            user,
            user,
            xdr.ScVal.scvVec([
              request(USDC_SAC, "100", BlendRequestType.SupplyCollateral),
            ]),
          ),
        ),
      }),
    ]);

    expect(items).toHaveLength(1);
  });

  it("skips a failed transaction", () => {
    expect(
      decode([
        operation({
          successful: false,
          envelope: submitEnvelope([
            request(USDC_SAC, "100", BlendRequestType.SupplyCollateral),
          ]),
        }),
      ]),
    ).toEqual([]);
  });

  it("skips a submit on behalf of another account", () => {
    expect(
      decode([
        operation({
          envelope: submitEnvelope(
            [request(USDC_SAC, "100", BlendRequestType.SupplyCollateral)],
            OTHER,
          ),
        }),
      ]),
    ).toEqual([]);
  });

  it("skips calls to other contracts and other functions", () => {
    const otherPool = BLEND_FIXED_POOL_IDS[NETWORKS.PUBLIC]!;
    const user = xdrAddress(USER);
    expect(
      decode([
        operation({
          id: "a",
          envelope: envelopeFor(
            new Contract(otherPool).call(
              "submit",
              user,
              user,
              user,
              xdr.ScVal.scvVec([
                request(USDC_SAC, "100", BlendRequestType.SupplyCollateral),
              ]),
            ),
          ),
        }),
        operation({
          id: "b",
          envelope: envelopeFor(
            new Contract(USDC_SAC).call(
              "transfer",
              user,
              xdrAddress(OTHER),
              nativeToScVal(BigInt(1), { type: "i128" }),
            ),
          ),
        }),
      ]),
    ).toEqual([]);
  });

  it("skips non-Soroban operations and envelopes it cannot read", () => {
    expect(
      decode([
        { id: "p", type: "payment" } as unknown as HorizonOperation,
        operation({ envelope: "not-xdr" }),
      ]),
    ).toEqual([]);
  });

  // Any contract can be listed as a pool, and its calls can reach the
  // account's History, so a "submit" call's request list can hold anything.
  describe("a request list that isn't Blend's", () => {
    const envelopeWithRequests = (requestsArg: xdr.ScVal) => {
      const self = new Address(USER).toScVal();
      return envelopeFor(
        new Contract(POOL_ID).call("submit", self, self, self, requestsArg),
      );
    };

    it.each([
      ["nothing", xdr.ScVal.scvVoid()],
      ["a string", nativeToScVal("requests")],
      ["a map", nativeToScVal({ request_type: 0 })],
      ["an empty entry", xdr.ScVal.scvVec([xdr.ScVal.scvVoid()])],
      [
        "a request without an amount",
        xdr.ScVal.scvVec([
          nativeToScVal({ address: USDC_SAC, request_type: 0 }),
        ]),
      ],
      [
        "a request whose amount isn't an integer",
        xdr.ScVal.scvVec([
          nativeToScVal({
            address: USDC_SAC,
            amount: "1e999999999",
            request_type: BlendRequestType.SupplyCollateral,
          }),
        ]),
      ],
    ])("skips a call whose requests are %s", (_label, requestsArg) => {
      expect(
        decode([operation({ envelope: envelopeWithRequests(requestsArg) })]),
      ).toEqual([]);
    });

    it("still reads a request whose type is a 64-bit number", () => {
      const deposit = xdr.ScVal.scvMap([
        new xdr.ScMapEntry({
          key: xdr.ScVal.scvSymbol("address"),
          val: new Address(USDC_SAC).toScVal(),
        }),
        new xdr.ScMapEntry({
          key: xdr.ScVal.scvSymbol("amount"),
          val: nativeToScVal(BigInt(5000000000), { type: "i128" }),
        }),
        new xdr.ScMapEntry({
          key: xdr.ScVal.scvSymbol("request_type"),
          val: nativeToScVal(BlendRequestType.SupplyCollateral, {
            type: "u64",
          }),
        }),
      ]);

      expect(
        decode([
          operation({
            envelope: envelopeWithRequests(xdr.ScVal.scvVec([deposit])),
          }),
        ]),
      ).toMatchObject([
        { type: PositionActivityType.DEPOSIT, amount: "5000000000" },
      ]);
    });

    it("keeps the Blend requests of a list that also holds other values", () => {
      const deposit = request(
        USDC_SAC,
        "5000000000",
        BlendRequestType.SupplyCollateral,
      );

      expect(
        decode([
          operation({
            envelope: envelopeWithRequests(
              xdr.ScVal.scvVec([xdr.ScVal.scvVoid(), deposit]),
            ),
          }),
        ]),
      ).toMatchObject([
        { type: PositionActivityType.DEPOSIT, amount: "5000000000" },
      ]);
    });
  });
});

function xdrAddress(publicKey: string) {
  return new Address(publicKey).toScVal();
}
