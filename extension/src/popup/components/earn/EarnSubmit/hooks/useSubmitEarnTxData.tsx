import { useReducer } from "react";
import { useDispatch, useSelector } from "react-redux";
import BigNumber from "bignumber.js";

import { ErrorMessage } from "@shared/api/types";
import { NetworkDetails } from "@shared/constants/stellar";
import { AppDispatch } from "popup/App";
import { initialState, reducer } from "helpers/request";
import { getFailureCategory, pickReasonCode } from "helpers/usdVolume";
import { getResultCodes } from "popup/helpers/parseTransaction";
import {
  EarnDepositVolume,
  trackEarnDepositCompleted,
  trackEarnDepositFailed,
} from "popup/metrics/earn";
import { getFailureReasonCode } from "popup/components/earn/helpers/failureReasonCode";
import { useSignAndSubmitEarnTx } from "popup/components/earn/hooks/useSignAndSubmitEarnTx";
import { earnSelector, saveAwaitedPositionChange } from "popup/ducks/earn";
import {
  AWAITED_POSITION_CHANGE_DIVISOR,
  AWAITED_POSITION_CHANGE_MS,
} from "popup/components/earn/helpers/awaitedPositionChange";

interface SubmitEarnTxData {
  status: "success";
}

/**
 * Signs and submits the prepared Blend deposit through the steps it shares
 * with a withdrawal (`useSignAndSubmitEarnTx`), then reports the deposit's
 * outcome and tells Home which deposit to wait for.
 *
 * Emits this step's outcome — completed or failed — rather than leaving failures
 * to the Earn view's `submitStatus: ERROR` effect. Close is offered while the
 * deposit is in flight, and it navigates back to the account view rather than
 * closing the popup: the view unmounts but this continuation keeps running, so an
 * outcome emitted from the view would be reported for successes and silently lost
 * for failures. Emitted here, both survive.
 *
 * The Earn view's effect still owns failures that happen before the flow reaches
 * this screen (a device-rejected signature at review) and still owns the UI
 * response to a failure; it skips its own emit while this step is active.
 */
export function useSubmitEarnTxData({
  isHardwareWallet,
  networkDetails,
  publicKey,
  xdr,
  asset,
  amount,
  assetCode,
  poolId,
  apy,
  viaSwap,
}: {
  isHardwareWallet: boolean;
  networkDetails: NetworkDetails;
  publicKey: string;
  xdr: string;
  /** The deposited token, as a canonical id. */
  asset: string;
  /** The amount Review showed and Confirm signed. */
  amount: string;
  assetCode: string;
  poolId: string;
  apy: number | null;
  viaSwap: boolean;
}) {
  const reduxDispatch = useDispatch<AppDispatch>();
  // From the earn slice, where the flow keeps them, rather than props that
  // EarnSubmit would only pass through.
  const { source, selectedAssetId, currentPositionTokens } =
    useSelector(earnSelector);
  const [state, dispatch] = useReducer(
    reducer<SubmitEarnTxData, unknown>,
    initialState,
  );
  const { signAndSubmit, refetchBalances } = useSignAndSubmitEarnTx({
    isHardwareWallet,
    networkDetails,
    publicKey,
  });

  const trackDepositFailed = (
    error: ErrorMessage | undefined,
    volume?: EarnDepositVolume,
  ) =>
    trackEarnDepositFailed({
      assetCode,
      poolId,
      reasonCode: getFailureReasonCode(error),
      source,
      // The category reads result codes only, as payment.failed's does:
      // reason_code can fall back to the error's text.
      volume: volume && {
        ...volume,
        failureCategory: getFailureCategory(
          error,
          pickReasonCode(getResultCodes(error)),
        ),
      },
    });

  const fetchData = async () => {
    dispatch({ type: "FETCH_DATA_START" });
    try {
      const result = await signAndSubmit({ xdr, asset, amount });

      if (result.status === "signing_failed") {
        trackDepositFailed(result.error);
        dispatch({ type: "FETCH_DATA_ERROR", payload: result.error });
        return result.error;
      }

      if (result.status === "submit_failed") {
        trackDepositFailed(result.error, result.volume);
        dispatch({ type: "FETCH_DATA_ERROR", payload: result.error });
        return result.error;
      }

      trackEarnDepositCompleted({
        assetCode,
        poolId,
        apy,
        viaSwap,
        source,
        volume: result.volume,
      });

      // Positions trail the ledger (see AwaitedPositionChange), so rather
      // than read them once now, too early, tell Home what to wait for.
      reduxDispatch(
        saveAwaitedPositionChange({
          kind: "deposit",
          publicKey,
          network: networkDetails.network,
          poolId,
          assetId: selectedAssetId,
          // Unknown before-balance, unknown bar: see AwaitedPositionChange.
          minTokens:
            currentPositionTokens === null
              ? null
              : new BigNumber(currentPositionTokens)
                  .plus(
                    new BigNumber(amount).dividedBy(
                      AWAITED_POSITION_CHANGE_DIVISOR,
                    ),
                  )
                  .toString(),
          expiresAt: Date.now() + AWAITED_POSITION_CHANGE_MS,
        }),
      );

      // The deposit moved funds out of the account; a failed refresh can't
      // leave a confirmed deposit on the in-flight screen.
      await refetchBalances("deposit");

      const payload: SubmitEarnTxData = { status: "success" };
      dispatch({ type: "FETCH_DATA_SUCCESS", payload });
      return payload;
    } catch (error) {
      dispatch({ type: "FETCH_DATA_ERROR", payload: error });
      return error;
    }
  };

  return { state, fetchData };
}
