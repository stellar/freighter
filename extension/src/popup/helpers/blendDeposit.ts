import { rpc as SorobanRpc, xdr } from "stellar-sdk";

import { EARN_REQUEST_TIMEOUT_MS } from "@shared/constants/blend";
import { NetworkDetails } from "@shared/constants/stellar";
import { getSdk } from "@shared/helpers/stellar";
import { stellarSdkServer } from "@shared/api/helpers/stellarSdkServer";
import { simulateTransaction } from "@shared/api/internal";
import {
  BlendRequestType,
  buildBlendRequestScVal,
  buildBlendSubmitOp,
} from "@shared/helpers/soroban/blend";
import { xlmToStroop } from "helpers/stellar";
import { addInstructionMargin, parseTokenAmount } from "popup/helpers/soroban";
import i18n from "popup/helpers/localizationConfig";
import { withTimeout } from "popup/helpers/withTimeout";

/**
 * Why the v1 backend's `/simulate-tx` rejected a simulation, read from its
 * plain-text reply: `Error: <name> - <message>`, then the stack on the
 * following lines.
 *
 * When the simulation itself failed (a frozen pool, a supply cap, a stale
 * oracle, a balance too low), the message is the SDK's `simulation incorrect:
 * <simulation JSON>`, whose `error` field opens with the host error, e.g.
 * "HostError: Error(Contract, #1206)", then the event log. Only that first
 * line is kept. Anything else keeps the backend's message without its stack.
 * Mobile reads the reply the same way.
 */
export const getSimulateTxFailureReason = (reply: string): string => {
  // JSON escapes its newlines, so the first real one starts the stack.
  const [firstLine] = reply.split("\n");
  const message = firstLine.replace(/^Error: \w+ - /, "").trim();

  const SIMULATION_PREFIX = "simulation incorrect: ";
  if (message.startsWith(SIMULATION_PREFIX)) {
    try {
      const simulation: unknown = JSON.parse(
        message.slice(SIMULATION_PREFIX.length),
      );
      const simulationError =
        simulation && typeof simulation === "object" && "error" in simulation
          ? simulation.error
          : undefined;
      if (typeof simulationError === "string" && simulationError.trim()) {
        return simulationError.split("\n")[0].trim();
      }
    } catch {
      // Not JSON after all: the message itself is the reason.
    }
  }

  return message;
};

interface BuildAndSimulateBlendSubmitParams {
  publicKey: string;
  /**
   * The pool to submit to: the one the flow chose and shows on Review, never
   * re-derived here, so the transaction can't touch a pool other than the one
   * the user was shown.
   */
  poolId: string;
  requests: xdr.ScVal[];
  networkDetails: NetworkDetails;
  /** Inclusion fee in XLM; the resource fee is added by assembleTransaction. */
  transactionFee: string;
  transactionTimeout: number;
  /** "Earn deposit" | "Earn withdraw": prefixes the withTimeout labels. */
  label: string;
}

/**
 * Builds and simulates a Blend `pool.submit` with the given requests.
 *
 * Returns the prepared (assembled) XDR ready to sign, with
 * INSTRUCTION_MARGIN_PERCENT more instructions and resource fee than the
 * simulation declared; that envelope's resource fee in stroops, which the fee
 * breakdown and the XLM checks read so they match what is signed; the raw
 * simulation; and the envelope as built (before simulation), which a signing
 * guard compares against.
 *
 * The account is loaded from Horizon rather than soroban-rpc: the popup cannot
 * reach a mainnet RPC directly, which is why simulation goes through the v1
 * backend's `/simulate-tx` proxy. Same shape as `buildAndSimulateSoroswapTx`.
 */
export const buildAndSimulateBlendSubmit = async ({
  publicKey,
  poolId,
  requests,
  networkDetails,
  transactionFee,
  transactionTimeout,
  label,
}: BuildAndSimulateBlendSubmitParams): Promise<{
  preparedTransaction: string;
  /** The prepared envelope's resource fee, in stroops. */
  resourceFee: string;
  simulationResponse: SorobanRpc.Api.SimulateTransactionSuccessResponse;
  builtTransaction: string;
}> => {
  if (!poolId) {
    throw new Error(i18n.t("Earn is not supported on this network"));
  }

  const Sdk = getSdk(networkDetails.networkPassphrase);
  const server = stellarSdkServer(
    networkDetails.networkUrl,
    networkDetails.networkPassphrase,
  );
  // Each read is capped, so a Horizon or backend that never answers fails the
  // build, which the amount screen reports, rather than leaving it loading.
  const account = await withTimeout(
    server.loadAccount(publicKey),
    EARN_REQUEST_TIMEOUT_MS,
    `${label} account load`,
  );

  const builtTx = new Sdk.TransactionBuilder(account, {
    // Inclusion fee only — assembleTransaction adds the resource fee on top
    // once simulation reports it.
    fee: xlmToStroop(transactionFee).toFixed(),
    networkPassphrase: networkDetails.networkPassphrase,
  })
    .addOperation(
      buildBlendSubmitOp({
        poolId,
        publicKey,
        requests,
        networkPassphrase: networkDetails.networkPassphrase,
      }),
    )
    // A finite timeout, unlike the token-transfer helpers' TimeoutInfinite: a
    // transaction priced against live data should expire rather than sit signable.
    .setTimeout(transactionTimeout)
    .build();
  const builtTransaction = builtTx.toXDR();

  const { ok, response } = await withTimeout(
    simulateTransaction({
      xdr: builtTransaction,
      networkDetails,
    }),
    EARN_REQUEST_TIMEOUT_MS,
    `${label} simulation`,
  );

  if (!ok) {
    throw new Error(
      typeof response === "string"
        ? getSimulateTxFailureReason(response) || response
        : JSON.stringify(response),
    );
  }

  const { preparedTransaction, resourceFee } = addInstructionMargin({
    preparedXdr: response.preparedTransaction,
    networkPassphrase: networkDetails.networkPassphrase,
  });

  return {
    preparedTransaction,
    resourceFee,
    simulationResponse: response.simulationResponse,
    builtTransaction,
  };
};

interface BuildAndSimulateBlendDepositParams {
  publicKey: string;
  /**
   * The pool to deposit into: the one the flow chose and shows on Review,
   * never re-derived here, so the transaction can't fund a pool other than
   * the one the user was shown.
   */
  poolId: string;
  /** The reserve's asset contract address (a SAC for every current reserve). */
  assetId: string;
  /** Human-readable amount, e.g. "500.00". */
  amount: string;
  decimals: number;
  networkDetails: NetworkDetails;
  /** Inclusion fee in XLM; the resource fee is added by assembleTransaction. */
  transactionFee: string;
  transactionTimeout: number;
}

/**
 * Builds and simulates a Blend deposit: `pool.submit` with one
 * SupplyCollateral request.
 *
 * Returns the prepared XDR ready to sign, its resource fee in stroops for the
 * fee breakdown, and the raw simulation.
 */
export const buildAndSimulateBlendDeposit = async ({
  publicKey,
  poolId,
  assetId,
  amount,
  decimals,
  networkDetails,
  transactionFee,
  transactionTimeout,
}: BuildAndSimulateBlendDepositParams): Promise<{
  preparedTransaction: string;
  /** The prepared envelope's resource fee, in stroops. */
  resourceFee: string;
  simulationResponse: SorobanRpc.Api.SimulateTransactionSuccessResponse;
}> => {
  const request = buildBlendRequestScVal({
    assetId,
    // Blend takes the amount in the asset's smallest unit. toFixed(0) because
    // an i128 cannot carry a fraction, and exponential notation would not parse.
    amount: parseTokenAmount(amount, decimals).toFixed(0),
    // request_type 2 (SupplyCollateral), not 0 (Supply): the position lands in
    // the pool's `collateral_tokens` rather than `supply_tokens`, so it counts
    // as collateral and the user's borrowing power stays open.
    requestType: BlendRequestType.SupplyCollateral,
    networkPassphrase: networkDetails.networkPassphrase,
  });

  const { preparedTransaction, resourceFee, simulationResponse } =
    await buildAndSimulateBlendSubmit({
      publicKey,
      poolId,
      requests: [request],
      networkDetails,
      transactionFee,
      transactionTimeout,
      label: "Earn deposit",
    });
  return { preparedTransaction, resourceFee, simulationResponse };
};
