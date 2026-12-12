import {
  Account,
  Address,
  Asset,
  Keypair,
  Networks,
  Operation,
  SorobanDataBuilder,
  Transaction,
  TransactionBuilder,
  xdr,
} from "stellar-sdk";

import { NetworkDetails } from "@shared/constants/stellar";
import {
  addInstructionMargin,
  getContractFnArgNames,
  isAssetSac,
} from "popup/helpers/soroban";

const futurenetDetails = {
  network: "FUTURENET",
  networkPassphrase: Networks.FUTURENET,
} as NetworkDetails;

describe("isAssetSac", () => {
  it("recognises the native contract on FUTURENET", () => {
    expect(
      isAssetSac({
        asset: {
          code: "XLM",
          issuer: undefined,
          contract: Asset.native().contractId(Networks.FUTURENET),
        },
        networkDetails: futurenetDetails,
      }),
    ).toBe(true);
  });

  it("does not recognise an unrelated contract as the native one", () => {
    expect(
      isAssetSac({
        asset: {
          code: "XLM",
          issuer: undefined,
          contract: Asset.native().contractId(Networks.PUBLIC),
        },
        networkDetails: futurenetDetails,
      }),
    ).toBe(false);
  });
});

describe("getContractFnArgNames", () => {
  // gauge_schedule_reward(router, distributor, gauge, start_at: Option<u64>,
  // duration, tps) as `Spec.jsonSchema()` emits it: `properties` holds all six
  // parameters in declaration order, `required` omits the Option.
  const gaugeSpec = {
    definitions: {
      gauge_schedule_reward: {
        properties: {
          args: {
            type: "object",
            properties: {
              router: { $ref: "#/definitions/Address" },
              distributor: { $ref: "#/definitions/Address" },
              gauge: { $ref: "#/definitions/Address" },
              start_at: { type: "object" },
              duration: { type: "integer" },
              tps: { $ref: "#/definitions/U128" },
            },
            required: ["router", "distributor", "gauge", "duration", "tps"],
          },
        },
      },
    },
  };

  it("names every argument in declaration order, including an Option", () => {
    expect(
      getContractFnArgNames(gaugeSpec, "gauge_schedule_reward", 6),
    ).toEqual([
      "router",
      "distributor",
      "gauge",
      "start_at",
      "duration",
      "tps",
    ]);
  });

  it("names arguments when every parameter is optional and required is absent", () => {
    const spec = {
      definitions: {
        maybe: {
          properties: {
            args: {
              type: "object",
              properties: {
                first: { type: "object" },
                second: { type: "object" },
              },
            },
          },
        },
      },
    };

    expect(getContractFnArgNames(spec, "maybe", 2)).toEqual([
      "first",
      "second",
    ]);
  });

  it("returns null when the spec names fewer arguments than were passed", () => {
    expect(
      getContractFnArgNames(gaugeSpec, "gauge_schedule_reward", 5),
    ).toBeNull();
  });

  it("returns null when the spec names more arguments than were passed", () => {
    expect(
      getContractFnArgNames(gaugeSpec, "gauge_schedule_reward", 7),
    ).toBeNull();
  });

  it("keeps the key order even when required lists the names differently", () => {
    // `required` is not an order witness -- it is emitted in declaration order
    // but omits every Option, so it can never be reconciled against the keys.
    // The names come from `properties` alone.
    const spec = {
      definitions: {
        transfer: {
          properties: {
            args: {
              type: "object",
              properties: {
                from: { $ref: "#/definitions/Address" },
                to: { $ref: "#/definitions/Address" },
                amount: { $ref: "#/definitions/I128" },
              },
              required: ["amount", "from", "to"],
            },
          },
        },
      },
    };

    expect(getContractFnArgNames(spec, "transfer", 3)).toEqual([
      "from",
      "to",
      "amount",
    ]);
  });

  it("returns null for integer-like parameter names, which Object.keys reorders", () => {
    const spec = {
      definitions: {
        weird: {
          properties: {
            args: {
              type: "object",
              properties: {
                "1": { type: "integer" },
                "0": { type: "integer" },
              },
            },
          },
        },
      },
    };

    expect(getContractFnArgNames(spec, "weird", 2)).toBeNull();
  });

  it("returns null when the function is not in the spec", () => {
    expect(getContractFnArgNames(gaugeSpec, "transfer", 3)).toBeNull();
  });

  it("returns null when the definition carries no args schema", () => {
    const spec = { definitions: { noop: { properties: {} } } };
    expect(getContractFnArgNames(spec, "noop", 1)).toBeNull();
  });

  it("returns null when there is no spec at all", () => {
    expect(getContractFnArgNames(undefined, "transfer", 3)).toBeNull();
  });

  it("returns an empty list for a zero-argument function", () => {
    const spec = {
      definitions: { bump: { properties: { args: { properties: {} } } } },
    };
    expect(getContractFnArgNames(spec, "bump", 0)).toEqual([]);
  });
});

describe("addInstructionMargin", () => {
  const PASSPHRASE = Networks.PUBLIC;
  const SOURCE = Keypair.random();
  const POOL = Asset.native().contractId(PASSPHRASE);
  // What the simulation declared for a mainnet Blend withdrawal that then
  // failed on-chain: the network used 1,855,972 instructions against these
  // 1,855,858. The fee is 93,469: 75,495 inclusion + 17,974 resource fee.
  const INSTRUCTIONS = 1855858;
  const DISK_READ_BYTES = 144;
  const WRITE_BYTES = 1080;
  const RESOURCE_FEE = "17974";
  const INCLUSION_FEE = "75495";
  const MIN_TIME = 1765400000;
  const MAX_TIME = 1765400180;

  const call = new xdr.InvokeContractArgs({
    contractAddress: new Address(POOL).toScAddress(),
    functionName: "submit",
    args: [],
  });
  const authEntry = new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsSourceAccount(),
    rootInvocation: new xdr.SorobanAuthorizedInvocation({
      function:
        xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
          call,
        ),
      subInvocations: [],
    }),
  });
  const contractDataKey = (key: xdr.ScVal) =>
    xdr.LedgerKey.contractData(
      new xdr.LedgerKeyContractData({
        contract: new Address(POOL).toScAddress(),
        key,
        durability: xdr.ContractDataDurability.persistent,
      }),
    );

  // A prepared transaction as the backend's /simulate-tx returns it.
  const prepare = (inclusionFee = INCLUSION_FEE) =>
    new TransactionBuilder(new Account(SOURCE.publicKey(), "41"), {
      fee: inclusionFee,
      networkPassphrase: PASSPHRASE,
    })
      .addOperation(
        Operation.invokeHostFunction({
          func: xdr.HostFunction.hostFunctionTypeInvokeContract(call),
          auth: [authEntry],
        }),
      )
      .setSorobanData(
        new SorobanDataBuilder()
          .setResources(INSTRUCTIONS, DISK_READ_BYTES, WRITE_BYTES)
          .setResourceFee(RESOURCE_FEE)
          .setFootprint(
            [contractDataKey(xdr.ScVal.scvLedgerKeyContractInstance())],
            [contractDataKey(xdr.ScVal.scvSymbol("Positions"))],
          )
          .build(),
      )
      .setTimebounds(MIN_TIME, MAX_TIME)
      .build();

  const margined = (prepared: Transaction) => {
    const result = addInstructionMargin({
      preparedXdr: prepared.toXDR(),
      networkPassphrase: PASSPHRASE,
    });
    return {
      ...result,
      tx: TransactionBuilder.fromXDR(
        result.preparedTransaction,
        PASSPHRASE,
      ) as Transaction,
    };
  };
  const sorobanDataOf = (tx: Transaction) =>
    xdr.expectUnionVariant(tx.tx.ext, "sorobanData").sorobanData;

  it("declares 15% more instructions and resource fee, rounded up", () => {
    const prepared = prepare();
    expect(prepared.fee).toBe("93469");

    const { tx, resourceFee } = margined(prepared);

    const data = sorobanDataOf(tx);
    expect(data.resources.instructions).toBe(2134237);
    expect(data.resourceFee.toString()).toBe("20671");
    expect(resourceFee).toBe("20671");
    // The inclusion fee stays 75,495: only the resource fee grew.
    expect(tx.fee).toBe("96166");
  });

  it("keeps everything else the simulation prepared", () => {
    const prepared = prepare();

    const { tx } = margined(prepared);

    const before = sorobanDataOf(prepared);
    const after = sorobanDataOf(tx);
    expect(after.resources.diskReadBytes).toBe(DISK_READ_BYTES);
    expect(after.resources.writeBytes).toBe(WRITE_BYTES);
    expect(after.resources.footprint.readOnly).toHaveLength(1);
    expect(after.resources.footprint.readWrite).toHaveLength(1);
    expect(after.resources.footprint.toXDR("base64")).toBe(
      before.resources.footprint.toXDR("base64"),
    );
    // The operation, its auth entry included, byte for byte.
    expect(tx.tx.operations.map((op) => op.toXDR("base64"))).toEqual(
      prepared.tx.operations.map((op) => op.toXDR("base64")),
    );
    expect(tx.source).toBe(prepared.source);
    expect(tx.sequence).toBe(prepared.sequence);
    expect(tx.timeBounds).toEqual({
      minTime: String(MIN_TIME),
      maxTime: String(MAX_TIME),
    });
  });

  it("comes back unsigned, since the envelope's hash changed", () => {
    const prepared = prepare();
    prepared.sign(SOURCE);
    expect(prepared.signatures).toHaveLength(1);

    const { tx } = margined(prepared);

    expect(tx.signatures).toHaveLength(0);
  });

  it("keeps a zero inclusion fee at zero", () => {
    const prepared = prepare("0");
    expect(prepared.fee).toBe(RESOURCE_FEE);

    const { tx, resourceFee } = margined(prepared);

    expect(resourceFee).toBe("20671");
    expect(tx.fee).toBe("20671");
  });

  it("throws for a transaction without Soroban data", () => {
    const payment = new TransactionBuilder(
      new Account(SOURCE.publicKey(), "41"),
      { fee: "100", networkPassphrase: PASSPHRASE },
    )
      .addOperation(
        Operation.payment({
          destination: Keypair.random().publicKey(),
          asset: Asset.native(),
          amount: "1",
        }),
      )
      .setTimeout(180)
      .build();

    expect(() => margined(payment)).toThrow(/no Soroban data/);
  });

  it("throws for a fee bump", () => {
    const feeBump = TransactionBuilder.buildFeeBumpTransaction(
      Keypair.random(),
      "100000",
      prepare(),
      PASSPHRASE,
    );

    expect(() =>
      addInstructionMargin({
        preparedXdr: feeBump.toXDR(),
        networkPassphrase: PASSPHRASE,
      }),
    ).toThrow(/fee bump/);
  });
});
