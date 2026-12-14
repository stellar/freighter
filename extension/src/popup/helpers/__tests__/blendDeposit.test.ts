import {
  Account,
  Asset,
  Keypair,
  Networks,
  SorobanDataBuilder,
  Transaction,
  TransactionBuilder,
  xdr,
} from "stellar-sdk";

import {
  BLEND_FIXED_POOL_IDS,
  EARN_REQUEST_TIMEOUT_MS,
} from "@shared/constants/blend";
import { MAINNET_NETWORK_DETAILS, NETWORKS } from "@shared/constants/stellar";
import { stellarSdkServer } from "@shared/api/helpers/stellarSdkServer";
import { simulateTransaction } from "@shared/api/internal";

import { buildAndSimulateBlendDeposit } from "../blendDeposit";
import { buildAndSimulateBlendSubmit } from "../blendSubmit";
import { TimeoutError } from "../withTimeout";

jest.mock("@shared/api/helpers/stellarSdkServer", () => ({
  stellarSdkServer: jest.fn(),
}));
jest.mock("@shared/api/internal", () => ({
  ...jest.requireActual("@shared/api/internal"),
  simulateTransaction: jest.fn(),
}));

const PUBLIC_KEY = Keypair.random().publicKey();
const never = () => new Promise<never>(() => undefined);

// What a simulation declared for a mainnet Blend submit that then ran out of
// instructions on-chain.
const SIMULATED_INSTRUCTIONS = 1855858;
const SIMULATED_DISK_READ_BYTES = 144;
const SIMULATED_WRITE_BYTES = 1080;
const SIMULATED_RESOURCE_FEE = "17974";

/**
 * The backend's /simulate-tx answer for the envelope it was sent: the same
 * transaction, prepared with the simulated resources and resource fee.
 */
const answerPrepared = () =>
  (simulateTransaction as jest.Mock).mockImplementation(
    async ({ xdr: sentXdr }: { xdr: string }) => ({
      ok: true,
      response: {
        preparedTransaction: TransactionBuilder.cloneFrom(
          TransactionBuilder.fromXDR(sentXdr, Networks.PUBLIC) as Transaction,
          {
            sorobanData: new SorobanDataBuilder()
              .setResources(
                SIMULATED_INSTRUCTIONS,
                SIMULATED_DISK_READ_BYTES,
                SIMULATED_WRITE_BYTES,
              )
              .setResourceFee(SIMULATED_RESOURCE_FEE)
              .build(),
          },
        )
          .build()
          .toXDR(),
        simulationResponse: { minResourceFee: SIMULATED_RESOURCE_FEE },
      },
    }),
  );

const mockHorizon = (loadAccount: () => Promise<Account>) =>
  (stellarSdkServer as jest.Mock).mockReturnValue({ loadAccount });

const build = () =>
  buildAndSimulateBlendDeposit({
    publicKey: PUBLIC_KEY,
    poolId: BLEND_FIXED_POOL_IDS[NETWORKS.PUBLIC]!,
    assetId: Asset.native().contractId(Networks.PUBLIC),
    amount: "10",
    decimals: 7,
    networkDetails: MAINNET_NETWORK_DETAILS,
    transactionFee: "0.00001",
    transactionTimeout: 180,
  });

describe("buildAndSimulateBlendDeposit", () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => {
    jest.useRealTimers();
    jest.clearAllMocks();
  });

  it("returns the prepared deposit, with the instruction margin, and its raw simulation", async () => {
    mockHorizon(() => Promise.resolve(new Account(PUBLIC_KEY, "1")));
    answerPrepared();

    const result = await build();

    const prepared = TransactionBuilder.fromXDR(
      result.preparedTransaction,
      Networks.PUBLIC,
    ) as Transaction;
    const { sorobanData } = xdr.expectUnionVariant(
      prepared.tx.ext,
      "sorobanData",
    );
    // 15% over the simulation's 1,855,858 instructions and 17,974 stroops.
    expect(sorobanData.resources.instructions).toBe(2134237);
    expect(sorobanData.resourceFee.toString()).toBe("20671");
    expect(result.resourceFee).toBe("20671");
    // The 0.00001 XLM inclusion fee, plus the resource fee as signed.
    expect(prepared.fee).toBe("20771");
    expect(result.simulationResponse).toEqual({
      minResourceFee: SIMULATED_RESOURCE_FEE,
    });
  });

  it("hands back the envelope as built, before simulation", async () => {
    mockHorizon(() => Promise.resolve(new Account(PUBLIC_KEY, "1")));
    answerPrepared();

    const { builtTransaction } = await buildAndSimulateBlendSubmit({
      publicKey: PUBLIC_KEY,
      poolId: BLEND_FIXED_POOL_IDS[NETWORKS.PUBLIC]!,
      requests: [xdr.ScVal.scvU32(1)],
      networkDetails: MAINNET_NETWORK_DETAILS,
      transactionFee: "0.00001",
      transactionTimeout: 180,
      label: "Earn withdraw",
    });

    const submitted = (simulateTransaction as jest.Mock).mock.calls[0][0].xdr;
    expect(builtTransaction).toBe(submitted);
    expect(
      TransactionBuilder.fromXDR(builtTransaction, Networks.PUBLIC),
    ).toBeInstanceOf(Transaction);
  });

  // Each read is capped, so the amount screen reports a failure instead of
  // loading forever.
  it("fails when Horizon never returns the account", async () => {
    mockHorizon(never);

    const result = build();
    const assertion = expect(result).rejects.toThrow(
      "Earn deposit account load timed out",
    );
    await jest.advanceTimersByTimeAsync(EARN_REQUEST_TIMEOUT_MS);

    await assertion;
    expect(simulateTransaction).not.toHaveBeenCalled();
  });

  it("fails when the simulation never answers", async () => {
    mockHorizon(() => Promise.resolve(new Account(PUBLIC_KEY, "1")));
    (simulateTransaction as jest.Mock).mockImplementation(never);

    const result = build();
    const assertion = expect(result).rejects.toBeInstanceOf(TimeoutError);
    await jest.advanceTimersByTimeAsync(EARN_REQUEST_TIMEOUT_MS);

    await assertion;
    await expect(result).rejects.toThrow("Earn deposit simulation timed out");
  });
});
