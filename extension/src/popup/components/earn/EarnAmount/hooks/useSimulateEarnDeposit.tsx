import { useReducer } from "react";
import BigNumber from "bignumber.js";
import { useDispatch } from "react-redux";

import { NetworkDetails } from "@shared/constants/stellar";
import { initialState, reducer } from "helpers/request";
import { SimulateTxData } from "types/transactions";
import {
  CLASSIC_ASSET_DECIMALS,
  formatTokenAmount,
} from "popup/helpers/soroban";
import { buildAndSimulateBlendDeposit } from "popup/helpers/blendDeposit";
import { saveSimulation } from "popup/ducks/transactionSubmission";
import { useScanEarnTx } from "popup/components/earn/hooks/useScanEarnTx";

interface SimulateEarnDepositParams {
  publicKey: string;
  /** The pool the flow chose; the deposit is built for it. */
  poolId: string;
  /** The reserve's asset contract address. */
  assetId: string;
  amount: string;
  decimals: number;
  networkDetails: NetworkDetails;
  /** Inclusion fee in XLM. */
  transactionFee: string;
  transactionTimeout: number;
}

/**
 * Builds, simulates and scans a Blend deposit.
 *
 * Returns the same `State<SimulateTxData, string>` shape Send and Swap produce,
 * so the shared FeesPane renders the inclusion/resource breakdown unchanged.
 * The prepared XDR is also written to redux, which is where the submit step
 * reads it from.
 */
export function useSimulateEarnDeposit() {
  const [state, dispatch] = useReducer(
    reducer<SimulateTxData, string>,
    initialState,
  );
  const reduxDispatch = useDispatch();
  const { scanEarnTx } = useScanEarnTx();

  const simulate = async (params: SimulateEarnDepositParams) => {
    dispatch({ type: "FETCH_DATA_START" });
    try {
      const {
        preparedTransaction,
        resourceFee: resourceFeeStroops,
        simulationResponse,
      } = await buildAndSimulateBlendDeposit(params);

      // The fee as signed: the prepared envelope's resource fee, instruction
      // margin included. It comes back in stroops; the fee UI works in XLM.
      const resourceFee = formatTokenAmount(
        new BigNumber(resourceFeeStroops),
        CLASSIC_ASSET_DECIMALS,
      );

      const scanResult = await scanEarnTx({
        xdr: preparedTransaction,
        networkDetails: params.networkDetails,
        label: "Earn deposit scan",
      });

      reduxDispatch(
        saveSimulation({
          preparedTransaction,
          response: simulationResponse,
        }),
      );

      const payload: SimulateTxData = {
        transactionXdr: preparedTransaction,
        scanResult,
        inclusionFee: params.transactionFee,
        resourceFee,
      };

      dispatch({ type: "FETCH_DATA_SUCCESS", payload });
      return payload;
    } catch (error) {
      // Surface the pool's own rejection (supply cap, frozen pool, stale
      // oracle) — it is the only signal the user gets about why this deposit
      // will not go through.
      const message = error instanceof Error ? error.message : String(error);
      dispatch({ type: "FETCH_DATA_ERROR", payload: message });
      throw new Error(message);
    }
  };

  return { state, simulate };
}
