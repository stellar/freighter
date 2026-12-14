import { rpc as SorobanRpc } from "stellar-sdk";

import { NetworkDetails } from "@shared/constants/stellar";
import {
  BlendRequestType,
  buildBlendRequestScVal,
} from "@shared/helpers/soroban/blend";
import { buildAndSimulateBlendSubmit } from "popup/helpers/blendSubmit";
import { parseTokenAmount } from "popup/helpers/soroban";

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
