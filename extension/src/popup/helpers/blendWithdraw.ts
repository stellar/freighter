import { rpc as SorobanRpc, xdr } from "stellar-sdk";

import { NetworkDetails } from "@shared/constants/stellar";
import { getSdk } from "@shared/helpers/stellar";
import {
  BlendRequestType,
  buildBlendRequestScVal,
} from "@shared/helpers/soroban/blend";
import { buildAndSimulateBlendSubmit } from "popup/helpers/blendDeposit";
import { ceilDiv, parseRawTokens } from "popup/helpers/blendLiquidity";

/** Blend's InvalidUtilRate: the withdrawal would push utilization past the cap. */
export const BLEND_ERROR_INVALID_UTIL_RATE = 1207;
/** The SAC's "trustline entry is missing for account". */
export const SAC_ERROR_TRUSTLINE_MISSING = 13;

const OVER_ASK_NUMERATOR = BigInt(1005);
const OVER_ASK_DENOMINATOR = BigInt(1000);
const ZERO = BigInt(0);
const CONTRACT_ERROR_PATTERN = /Error\(Contract, #(\d+)\)/;

export interface WithdrawRequest {
  requestType: BlendRequestType.WithdrawCollateral | BlendRequestType.Withdraw;
  /** Raw units. */
  amount: bigint;
}

export interface WithdrawBuckets {
  collateralTokens: bigint;
  suppliedTokens: bigint;
  totalTokens: bigint;
  /** What the user asked to withdraw, raw units. */
  amount: bigint;
}

/**
 * A row's buckets, raw. Neither bucket given: the whole total counts as
 * collateral; only one: the other is 0; a malformed bucket counts as absent.
 * Null only when the total isn't a raw integer.
 */
export const getWithdrawBuckets = (row: {
  collateralTokens?: unknown;
  suppliedTokens?: unknown;
  totalTokens?: unknown;
}): Omit<WithdrawBuckets, "amount"> | null => {
  const totalTokens = parseRawTokens(row.totalTokens);
  if (totalTokens === null) {
    return null;
  }
  const collateral = parseRawTokens(row.collateralTokens);
  const supplied = parseRawTokens(row.suppliedTokens);
  if (collateral === null && supplied === null) {
    return {
      collateralTokens: totalTokens,
      suppliedTokens: ZERO,
      totalTokens,
    };
  }
  return {
    collateralTokens: collateral ?? ZERO,
    suppliedTokens: supplied ?? ZERO,
    totalTokens,
  };
};

export const isWithdrawEverything = ({
  collateralTokens,
  suppliedTokens,
  totalTokens,
  amount,
}: WithdrawBuckets) =>
  amount >= totalTokens || amount >= collateralTokens + suppliedTokens;

export const getWithdrawRequests = (
  buckets: WithdrawBuckets,
): WithdrawRequest[] => {
  const { collateralTokens, suppliedTokens, amount } = buckets;
  if (amount <= ZERO) {
    return [];
  }
  // Collateral first (our deposits are collateral; Blend's guide and app start there).
  const ordered = [
    {
      requestType: BlendRequestType.WithdrawCollateral,
      tokens: collateralTokens,
    },
    { requestType: BlendRequestType.Withdraw, tokens: suppliedTokens },
  ] as const;
  if (isWithdrawEverything(buckets)) {
    // The pool caps an over-ask at the balance, so 0.5% more also takes the
    // interest accrued since the read and closes the position. Never i128::MAX:
    // it overflows when the b-rate is below 1.
    return ordered
      .filter(({ tokens }) => tokens > ZERO)
      .map(({ requestType, tokens }) => ({
        requestType,
        amount: ceilDiv(tokens * OVER_ASK_NUMERATOR, OVER_ASK_DENOMINATOR),
      }));
  }
  const fromCollateral = amount < collateralTokens ? amount : collateralTokens;
  const split: WithdrawRequest[] = [
    {
      requestType: BlendRequestType.WithdrawCollateral,
      amount: fromCollateral,
    },
    { requestType: BlendRequestType.Withdraw, amount: amount - fromCollateral },
  ];
  return split.filter((request) => request.amount > ZERO); // never a request for 0
};

/** The contract error code in a simulation error's text, else null. */
export const getBlendContractErrorCode = (message: string): number | null => {
  const match = CONTRACT_ERROR_PATTERN.exec(message);
  return match ? Number(match[1]) : null;
};

/** The prepared envelope isn't the call the app built: nothing was signed. */
export class UnexpectedWithdrawTransactionError extends Error {
  constructor() {
    super("The prepared withdrawal is not the transaction that was built");
    this.name = "UnexpectedWithdrawTransactionError";
  }
}

/**
 * The backend simulates and assembles the envelope, and pool ids come from the
 * backend too, so before anything is signed the prepared envelope must hold
 * exactly the call the app built (same pool, function, from/spender/to and
 * requests), with one source-account auth entry for that very call and nothing
 * nested. Anything else is refused.
 */
export const isExpectedWithdrawTransaction = ({
  preparedXdr,
  builtXdr,
  networkPassphrase,
}: {
  preparedXdr: string;
  builtXdr: string;
  networkPassphrase: string;
}): boolean => {
  try {
    const Sdk = getSdk(networkPassphrase);
    const prepared = Sdk.TransactionBuilder.fromXDR(
      preparedXdr,
      networkPassphrase,
    );
    const built = Sdk.TransactionBuilder.fromXDR(builtXdr, networkPassphrase);
    if (
      prepared instanceof Sdk.FeeBumpTransaction ||
      built instanceof Sdk.FeeBumpTransaction
    ) {
      return false;
    }
    const [op, ...otherOps] = prepared.operations;
    const [builtOp] = built.operations;
    if (
      otherOps.length > 0 ||
      prepared.source !== built.source ||
      op?.type !== "invokeHostFunction" ||
      builtOp?.type !== "invokeHostFunction" ||
      op.func.toXDR("base64") !== builtOp.func.toXDR("base64")
    ) {
      return false;
    }
    const auth = op.auth ?? [];
    if (auth.length !== 1) {
      return false;
    }
    const [entry] = auth;
    const root = entry.rootInvocation;
    return (
      entry.credentials.type === "sorobanCredentialsSourceAccount" &&
      root.subInvocations.length === 0 &&
      root.function.type === "sorobanAuthorizedFunctionTypeContractFn" &&
      root.function.contractFn.toXDR("base64") ===
        xdr
          .expectUnionVariant(builtOp.func, "hostFunctionTypeInvokeContract")
          .invokeContract.toXDR("base64")
    );
  } catch {
    return false;
  }
};

/**
 * Builds and simulates a Blend withdrawal: `pool.submit` with the given
 * requests. The prepared XDR (with its instruction margin) and its resource
 * fee in stroops are returned only after the signing guard passes.
 */
export const buildAndSimulateBlendWithdraw = async ({
  publicKey,
  poolId,
  assetId,
  requests,
  networkDetails,
  transactionFee,
  transactionTimeout,
}: {
  publicKey: string;
  poolId: string;
  assetId: string;
  requests: WithdrawRequest[];
  networkDetails: NetworkDetails;
  transactionFee: string;
  transactionTimeout: number;
}): Promise<{
  preparedTransaction: string;
  /** The prepared envelope's resource fee, in stroops. */
  resourceFee: string;
  simulationResponse: SorobanRpc.Api.SimulateTransactionSuccessResponse;
}> => {
  if (requests.length === 0) {
    throw new Error("A withdrawal needs at least one request");
  }
  const {
    preparedTransaction,
    resourceFee,
    simulationResponse,
    builtTransaction,
  } = await buildAndSimulateBlendSubmit({
    publicKey,
    poolId,
    requests: requests.map(({ requestType, amount }) =>
      buildBlendRequestScVal({
        assetId,
        amount: amount.toString(),
        requestType,
        networkPassphrase: networkDetails.networkPassphrase,
      }),
    ),
    networkDetails,
    transactionFee,
    transactionTimeout,
    label: "Earn withdraw",
  });
  if (
    !isExpectedWithdrawTransaction({
      preparedXdr: preparedTransaction,
      builtXdr: builtTransaction,
      networkPassphrase: networkDetails.networkPassphrase,
    })
  ) {
    throw new UnexpectedWithdrawTransactionError();
  }
  return { preparedTransaction, resourceFee, simulationResponse };
};
