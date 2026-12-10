import {
  Account,
  Asset,
  Keypair,
  Networks,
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

import {
  buildAndSimulateBlendDeposit,
  buildAndSimulateBlendSubmit,
} from "../blendDeposit";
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

  it("returns the prepared deposit and its simulation", async () => {
    mockHorizon(() => Promise.resolve(new Account(PUBLIC_KEY, "1")));
    (simulateTransaction as jest.Mock).mockResolvedValue({
      ok: true,
      response: {
        preparedTransaction: "PREPARED",
        simulationResponse: { minResourceFee: "100" },
      },
    });

    await expect(build()).resolves.toEqual({
      preparedTransaction: "PREPARED",
      simulationResponse: { minResourceFee: "100" },
    });
  });

  it("hands back the envelope as built, before simulation", async () => {
    mockHorizon(() => Promise.resolve(new Account(PUBLIC_KEY, "1")));
    (simulateTransaction as jest.Mock).mockResolvedValue({
      ok: true,
      response: { preparedTransaction: "PREPARED", simulationResponse: {} },
    });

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
