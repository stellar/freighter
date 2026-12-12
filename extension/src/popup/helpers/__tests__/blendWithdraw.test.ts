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
  scValToNative,
  xdr,
} from "stellar-sdk";

import { BLEND_FIXED_POOL_IDS } from "@shared/constants/blend";
import { MAINNET_NETWORK_DETAILS, NETWORKS } from "@shared/constants/stellar";
import { stellarSdkServer } from "@shared/api/helpers/stellarSdkServer";
import { simulateTransaction } from "@shared/api/internal";
import {
  BlendRequestType,
  buildBlendRequestScVal,
  buildBlendSubmitOp,
} from "@shared/helpers/soroban/blend";

import {
  BLEND_ERROR_INVALID_UTIL_RATE,
  SAC_ERROR_TRUSTLINE_MISSING,
  UnexpectedWithdrawTransactionError,
  WithdrawBuckets,
  WithdrawRequest,
  buildAndSimulateBlendWithdraw,
  getBlendContractErrorCode,
  getWithdrawBuckets,
  getWithdrawRequests,
  isExpectedWithdrawTransaction,
} from "../blendWithdraw";

jest.mock("@shared/api/helpers/stellarSdkServer", () => ({
  stellarSdkServer: jest.fn(),
}));
jest.mock("@shared/api/internal", () => ({
  ...jest.requireActual("@shared/api/internal"),
  simulateTransaction: jest.fn(),
}));

const PASSPHRASE = Networks.PUBLIC;
const PUBLIC_KEY = Keypair.random().publicKey();
const OTHER_KEY = Keypair.random().publicKey();
const POOL_ID = BLEND_FIXED_POOL_IDS[NETWORKS.PUBLIC]!;
const OTHER_POOL_ID = Asset.native().contractId(PASSPHRASE);
const ASSET_ID = Asset.native().contractId(PASSPHRASE);
const WC = BlendRequestType.WithdrawCollateral;
const W = BlendRequestType.Withdraw;

const big = (value: number) => BigInt(value);
const buckets = (
  collateralTokens: number,
  suppliedTokens: number,
  amount: number,
  totalTokens = collateralTokens + suppliedTokens,
): WithdrawBuckets => ({
  collateralTokens: big(collateralTokens),
  suppliedTokens: big(suppliedTokens),
  totalTokens: big(totalTokens),
  amount: big(amount),
});
const req = (
  requestType: WithdrawRequest["requestType"],
  amount: number,
): WithdrawRequest => ({ requestType, amount: big(amount) });

describe("getWithdrawRequests", () => {
  it("takes a partial amount from the collateral first", () => {
    expect(getWithdrawRequests(buckets(500, 0, 100))).toEqual([req(WC, 100)]);
  });

  it("spills the remainder into the plain supply", () => {
    expect(getWithdrawRequests(buckets(300, 200, 400))).toEqual([
      req(WC, 300),
      req(W, 100),
    ]);
  });

  it("over-asks each bucket by 0.5%, rounded up, for everything", () => {
    const expected = [req(WC, 302), req(W, 201)]; // ceil(301.5), 201
    expect(getWithdrawRequests(buckets(300, 200, 500))).toEqual(expected);
    expect(getWithdrawRequests(buckets(300, 200, 600))).toEqual(expected);
  });

  it("skips an empty bucket", () => {
    expect(getWithdrawRequests(buckets(0, 200, 50))).toEqual([req(W, 50)]);
    expect(getWithdrawRequests(buckets(0, 200, 200))).toEqual([req(W, 201)]);
  });

  it("counts the bucket sum when interest accrued since the read", () => {
    // The screen shows 500, the buckets already sum to 503.
    expect(getWithdrawRequests(buckets(300, 203, 500, 500))).toEqual([
      req(WC, 302),
      req(W, 205), // ceil(203 * 1.005) = ceil(204.015)
    ]);
  });

  it("counts the bucket sum even when the shown total is higher", () => {
    // Total 400 shown, buckets sum to 300: asking 300 is everything.
    expect(getWithdrawRequests(buckets(300, 0, 300, 400))).toEqual([
      req(WC, 302),
    ]);
  });

  it("asks for nothing when the amount is 0", () => {
    expect(getWithdrawRequests(buckets(300, 200, 0))).toEqual([]);
  });

  it("never asks for more than ceil(bucket * 1.005) or for 0", () => {
    [
      [1, 0],
      [7, 3],
      [1000, 1],
      [123456789, 987654321],
    ].forEach(([collateral, supplied]) => {
      const requests = getWithdrawRequests(
        buckets(collateral, supplied, collateral + supplied),
      );
      requests.forEach(({ requestType, amount }) => {
        const bucket = requestType === WC ? collateral : supplied;
        const cap = Math.ceil((bucket * 1005) / 1000);
        expect(amount > BigInt(0)).toBe(true);
        expect(amount <= big(cap)).toBe(true);
        expect(amount >= big(bucket)).toBe(true);
      });
    });
  });
});

describe("getWithdrawBuckets", () => {
  it("returns both buckets as given", () => {
    expect(
      getWithdrawBuckets({
        collateralTokens: "300",
        suppliedTokens: "200",
        totalTokens: "500",
      }),
    ).toEqual({
      collateralTokens: big(300),
      suppliedTokens: big(200),
      totalTokens: big(500),
    });
  });

  it("counts the whole total as collateral when neither is given", () => {
    expect(getWithdrawBuckets({ totalTokens: "500" })).toEqual({
      collateralTokens: big(500),
      suppliedTokens: big(0),
      totalTokens: big(500),
    });
  });

  it("zeroes the bucket that is absent", () => {
    expect(
      getWithdrawBuckets({ suppliedTokens: "200", totalTokens: "200" }),
    ).toEqual({
      collateralTokens: big(0),
      suppliedTokens: big(200),
      totalTokens: big(200),
    });
  });

  it("counts a malformed bucket as absent", () => {
    expect(
      getWithdrawBuckets({
        collateralTokens: "x",
        suppliedTokens: "-1",
        totalTokens: "500",
      }),
    ).toEqual({
      collateralTokens: big(500),
      suppliedTokens: big(0),
      totalTokens: big(500),
    });
  });

  it("is null when the total is not a raw integer", () => {
    expect(
      getWithdrawBuckets({ collateralTokens: "1", totalTokens: "x" }),
    ).toBeNull();
    expect(getWithdrawBuckets({ collateralTokens: "1" })).toBeNull();
  });
});

describe("getBlendContractErrorCode", () => {
  it("reads the contract error code", () => {
    expect(getBlendContractErrorCode("HostError: Error(Contract, #1207)")).toBe(
      BLEND_ERROR_INVALID_UTIL_RATE,
    );
    expect(getBlendContractErrorCode("Error(Contract, #13)")).toBe(
      SAC_ERROR_TRUSTLINE_MISSING,
    );
  });

  it("is null for anything else", () => {
    expect(
      getBlendContractErrorCode("Error(WasmVm, InvalidAction)"),
    ).toBeNull();
    expect(getBlendContractErrorCode("")).toBeNull();
  });
});

// ---- signing guard ----

const requestsFor = (...requests: WithdrawRequest[]) =>
  requests.map(({ requestType, amount }) =>
    buildBlendRequestScVal({
      assetId: ASSET_ID,
      amount: amount.toString(),
      requestType,
      networkPassphrase: PASSPHRASE,
    }),
  );

const buildTx = (
  poolId: string,
  requests: WithdrawRequest[],
  source = PUBLIC_KEY,
) =>
  new TransactionBuilder(new Account(source, "1"), {
    fee: "100",
    networkPassphrase: PASSPHRASE,
  })
    .addOperation(
      buildBlendSubmitOp({
        poolId,
        publicKey: PUBLIC_KEY,
        requests: requestsFor(...requests),
        networkPassphrase: PASSPHRASE,
      }),
    )
    .setTimeout(180)
    .build();

const REQUESTS = [req(WC, 100)];
const built = buildTx(POOL_ID, REQUESTS);
const funcOf = (tx: Transaction) =>
  (tx.operations[0] as Operation.InvokeHostFunction).func;
const callOf = (tx: Transaction) =>
  xdr.expectUnionVariant(funcOf(tx), "hostFunctionTypeInvokeContract")
    .invokeContract;

const sourceCredentials = () =>
  xdr.SorobanCredentials.sorobanCredentialsSourceAccount();
const addressCredentials = () =>
  xdr.SorobanCredentials.sorobanCredentialsAddress(
    new xdr.SorobanAddressCredentials({
      address: new Address(PUBLIC_KEY).toScAddress(),
      nonce: BigInt(1),
      signatureExpirationLedger: 1,
      signature: xdr.ScVal.scvVoid(),
    }),
  );
const invocation = (
  fn: xdr.SorobanAuthorizedFunction,
  subInvocations: xdr.SorobanAuthorizedInvocation[] = [],
) => new xdr.SorobanAuthorizedInvocation({ function: fn, subInvocations });
const contractFnInvocation = (
  args: xdr.InvokeContractArgs,
  subInvocations: xdr.SorobanAuthorizedInvocation[] = [],
) =>
  invocation(
    xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(args),
    subInvocations,
  );
const entry = (
  rootInvocation: xdr.SorobanAuthorizedInvocation,
  credentials: xdr.SorobanCredentials = sourceCredentials(),
) => new xdr.SorobanAuthorizationEntry({ credentials, rootInvocation });
const goodEntry = () => entry(contractFnInvocation(callOf(built)));

const withArgs = (
  args: xdr.InvokeContractArgs,
  changes: {
    contractAddress?: xdr.ScAddress;
    functionName?: string | Buffer;
  },
) =>
  new xdr.InvokeContractArgs({
    contractAddress: changes.contractAddress ?? args.contractAddress,
    functionName: changes.functionName ?? args.functionName,
    args: args.args,
  });

// The prepared envelope as the backend would return it, built from `built`
// with exactly the pieces a test chooses to change.
const prepare = ({
  func = funcOf(built),
  auth = [goodEntry()],
  source = PUBLIC_KEY,
  extraOperations = [],
}: {
  func?: xdr.HostFunction;
  auth?: xdr.SorobanAuthorizationEntry[];
  source?: string;
  extraOperations?: xdr.Operation[];
} = {}) => {
  const builder = TransactionBuilder.cloneFrom(built, { fee: "100" })
    .clearOperations()
    .addOperation(Operation.invokeHostFunction({ func, auth }));
  extraOperations.forEach((operation) => builder.addOperation(operation));
  builder.setSorobanData(new SorobanDataBuilder().build());
  const tx = builder.build();
  if (source === PUBLIC_KEY) {
    return tx;
  }
  // A different source account, same operation.
  return new TransactionBuilder(new Account(source, "1"), {
    fee: "100",
    networkPassphrase: PASSPHRASE,
  })
    .addOperation(Operation.invokeHostFunction({ func, auth }))
    .setSorobanData(new SorobanDataBuilder().build())
    .setTimeout(180)
    .build();
};

const accepts = (prepared: Transaction | { toXDR: () => string }) =>
  isExpectedWithdrawTransaction({
    preparedXdr: prepared.toXDR(),
    builtXdr: built.toXDR(),
    networkPassphrase: PASSPHRASE,
  });

describe("isExpectedWithdrawTransaction", () => {
  it("accepts the call it built with one source-account entry for it", () => {
    expect(accepts(prepare())).toBe(true);
  });

  it("refuses no auth entry", () => {
    expect(accepts(prepare({ auth: [] }))).toBe(false);
  });

  it("refuses two auth entries", () => {
    expect(accepts(prepare({ auth: [goodEntry(), goodEntry()] }))).toBe(false);
  });

  it("refuses address credentials", () => {
    expect(
      accepts(
        prepare({
          auth: [
            entry(contractFnInvocation(callOf(built)), addressCredentials()),
          ],
        }),
      ),
    ).toBe(false);
  });

  it("refuses a nested SAC transfer", () => {
    const transfer = contractFnInvocation(
      new xdr.InvokeContractArgs({
        contractAddress: new Address(ASSET_ID).toScAddress(),
        functionName: "transfer",
        args: [],
      }),
    );
    expect(
      accepts(
        prepare({
          auth: [entry(contractFnInvocation(callOf(built), [transfer]))],
        }),
      ),
    ).toBe(false);
  });

  it("refuses auth for another pool", () => {
    const other = withArgs(callOf(built), {
      contractAddress: new Address(OTHER_POOL_ID).toScAddress(),
    });
    expect(
      accepts(prepare({ auth: [entry(contractFnInvocation(other))] })),
    ).toBe(false);
  });

  it("refuses auth for another function", () => {
    const other = withArgs(callOf(built), { functionName: "claim" });
    expect(
      accepts(prepare({ auth: [entry(contractFnInvocation(other))] })),
    ).toBe(false);
  });

  it("refuses an auth root that is not a contract function", () => {
    const createContract = invocation(
      xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeCreateContractHostFn(
        new xdr.CreateContractArgs({
          contractIdPreimage:
            xdr.ContractIdPreimage.contractIdPreimageFromAddress(
              new xdr.ContractIdPreimageFromAddress({
                address: new Address(PUBLIC_KEY).toScAddress(),
                salt: Buffer.alloc(32),
              }),
            ),
          executable: xdr.ContractExecutable.contractExecutableStellarAsset(),
        }),
      ),
    );
    expect(accepts(prepare({ auth: [entry(createContract)] }))).toBe(false);
  });

  it("refuses requests changed in the host function", () => {
    const changed = buildTx(POOL_ID, [req(WC, 999)]);
    expect(accepts(prepare({ func: funcOf(changed) }))).toBe(false);
  });

  it("refuses requests changed only in the auth", () => {
    const changed = buildTx(POOL_ID, [req(WC, 999)]);
    expect(
      accepts(
        prepare({
          auth: [entry(contractFnInvocation(callOf(changed)))],
        }),
      ),
    ).toBe(false);
  });

  it("refuses a second operation", () => {
    expect(
      accepts(
        prepare({
          extraOperations: [
            Operation.payment({
              destination: OTHER_KEY,
              asset: Asset.native(),
              amount: "1",
            }),
          ],
        }),
      ),
    ).toBe(false);
  });

  it("refuses a single operation that is not a host function call", () => {
    const payment = TransactionBuilder.cloneFrom(built, { fee: "100" })
      .clearOperations()
      .addOperation(
        Operation.payment({
          destination: OTHER_KEY,
          asset: Asset.native(),
          amount: "1",
        }),
      )
      .build();
    expect(accepts(payment)).toBe(false);
  });

  it("refuses a different source", () => {
    expect(accepts(prepare({ source: OTHER_KEY }))).toBe(false);
  });

  it("refuses a fee bump", () => {
    const feeBump = TransactionBuilder.buildFeeBumpTransaction(
      Keypair.random(),
      "200",
      prepare(),
      PASSPHRASE,
    );
    expect(accepts(feeBump)).toBe(false);
  });

  it("refuses garbage XDR", () => {
    expect(
      isExpectedWithdrawTransaction({
        preparedXdr: "not xdr",
        builtXdr: built.toXDR(),
        networkPassphrase: PASSPHRASE,
      }),
    ).toBe(false);
  });
});

// ---- build + simulate ----

describe("buildAndSimulateBlendWithdraw", () => {
  const params = {
    publicKey: PUBLIC_KEY,
    poolId: POOL_ID,
    assetId: ASSET_ID,
    requests: [req(WC, 300), req(W, 100)],
    networkDetails: MAINNET_NETWORK_DETAILS,
    transactionFee: "0.00001",
    transactionTimeout: 180,
  };

  beforeEach(() => {
    (stellarSdkServer as jest.Mock).mockReturnValue({
      loadAccount: () => Promise.resolve(new Account(PUBLIC_KEY, "1")),
    });
  });
  afterEach(() => jest.clearAllMocks());

  // What a simulation declared for a mainnet Blend withdrawal that then ran
  // out of instructions on-chain.
  const SIMULATED_INSTRUCTIONS = 1855858;
  const SIMULATED_DISK_READ_BYTES = 144;
  const SIMULATED_WRITE_BYTES = 1080;
  const SIMULATED_RESOURCE_FEE = "17974";

  // What the backend returns for the envelope it was sent.
  const answerWith =
    (auth: (sent: Transaction) => xdr.SorobanAuthorizationEntry[]) =>
    ({ xdr: sentXdr }: { xdr: string }) => {
      const sent = TransactionBuilder.fromXDR(
        sentXdr,
        PASSPHRASE,
      ) as Transaction;
      const prepared = TransactionBuilder.cloneFrom(sent, { fee: "100" })
        .clearOperations()
        .addOperation(
          Operation.invokeHostFunction({
            func: funcOf(sent),
            auth: auth(sent),
          }),
        )
        .setSorobanData(
          new SorobanDataBuilder()
            .setResources(
              SIMULATED_INSTRUCTIONS,
              SIMULATED_DISK_READ_BYTES,
              SIMULATED_WRITE_BYTES,
            )
            .setResourceFee(SIMULATED_RESOURCE_FEE)
            .build(),
        )
        .build();
      return Promise.resolve({
        ok: true,
        response: {
          preparedTransaction: prepared.toXDR(),
          simulationResponse: { minResourceFee: SIMULATED_RESOURCE_FEE },
        },
      });
    };
  const oneEntry = (sent: Transaction) => [
    entry(contractFnInvocation(callOf(sent))),
  ];

  it("simulates submit(user, user, user, requests) on the picked pool", async () => {
    (simulateTransaction as jest.Mock).mockImplementation(answerWith(oneEntry));

    await buildAndSimulateBlendWithdraw(params);

    const sent = TransactionBuilder.fromXDR(
      (simulateTransaction as jest.Mock).mock.calls[0][0].xdr,
      PASSPHRASE,
    ) as Transaction;
    const call = callOf(sent);
    expect(Address.fromScAddress(call.contractAddress).toString()).toBe(
      POOL_ID,
    );
    expect(call.functionName.toString()).toBe("submit");
    const [from, spender, to, requests] = call.args;
    [from, spender, to].forEach((arg) =>
      expect(scValToNative(arg)).toBe(PUBLIC_KEY),
    );
    const decoded = scValToNative(requests) as {
      address: string;
      request_type: number;
      amount: bigint;
    }[];
    expect(decoded.map((r) => [r.address, r.request_type, r.amount])).toEqual([
      [ASSET_ID, 3, big(300)],
      [ASSET_ID, 1, big(100)],
    ]);
  });

  it("returns the prepared envelope, with the instruction margin, once the guard passes", async () => {
    (simulateTransaction as jest.Mock).mockImplementation(answerWith(oneEntry));

    const result = await buildAndSimulateBlendWithdraw(params);

    expect(result.simulationResponse).toEqual({
      minResourceFee: SIMULATED_RESOURCE_FEE,
    });
    const prepared = TransactionBuilder.fromXDR(
      result.preparedTransaction,
      PASSPHRASE,
    ) as Transaction;
    const { sorobanData } = xdr.expectUnionVariant(
      prepared.tx.ext,
      "sorobanData",
    );
    // 15% over the simulation's 1,855,858 instructions and 17,974 stroops.
    expect(sorobanData.resources.instructions).toBe(2134237);
    expect(sorobanData.resourceFee.toString()).toBe("20671");
    expect(result.resourceFee).toBe("20671");
    // The backend's 100 stroops of inclusion fee, plus the resource fee.
    expect(prepared.fee).toBe("20771");
    // The guard holds for the envelope that is signed, margin and all.
    const sentXdr = (simulateTransaction as jest.Mock).mock.calls[0][0].xdr;
    expect(
      isExpectedWithdrawTransaction({
        preparedXdr: result.preparedTransaction,
        builtXdr: sentXdr,
        networkPassphrase: PASSPHRASE,
      }),
    ).toBe(true);
  });

  it("throws the first host-error line of a failed simulation", async () => {
    const reply = `Error: BadRequest - simulation incorrect: ${JSON.stringify({
      error: "HostError: Error(Contract, #1207)\nEvent log (newest first):",
    })}\n    at stack`;
    (simulateTransaction as jest.Mock).mockResolvedValue({
      ok: false,
      response: reply,
    });

    await expect(buildAndSimulateBlendWithdraw(params)).rejects.toThrow(
      /^HostError: Error\(Contract, #1207\)$/,
    );
  });

  it("refuses an envelope with two auth entries", async () => {
    (simulateTransaction as jest.Mock).mockImplementation(
      answerWith((sent) => [
        entry(contractFnInvocation(callOf(sent))),
        entry(contractFnInvocation(callOf(sent))),
      ]),
    );

    await expect(buildAndSimulateBlendWithdraw(params)).rejects.toBeInstanceOf(
      UnexpectedWithdrawTransactionError,
    );
  });

  it("throws on an empty request list without building anything", async () => {
    await expect(
      buildAndSimulateBlendWithdraw({ ...params, requests: [] }),
    ).rejects.toThrow();
    expect(simulateTransaction).not.toHaveBeenCalled();
  });
});
