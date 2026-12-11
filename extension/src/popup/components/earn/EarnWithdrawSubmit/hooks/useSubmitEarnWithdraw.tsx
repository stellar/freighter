import { useReducer } from "react";
import { useSelector } from "react-redux";

import { State } from "constants/request";
import { isNativeContract } from "@shared/helpers/assetIdentity";
import { initialState, reducer } from "helpers/request";
import { getCanonicalFromAsset } from "helpers/stellar";
import { useSignAndSubmitEarnTx } from "popup/components/earn/hooks/useSignAndSubmitEarnTx";
import {
  hardwareWalletTypeSelector,
  publicKeySelector,
} from "popup/ducks/accountServices";
import { EarnWithdrawSeed } from "popup/ducks/earn";
import { settingsNetworkDetailsSelector } from "popup/ducks/settings";

export type WithdrawOutcome =
  | { status: "success"; hash: string; signedXdr: string }
  | { status: "failed"; isLiquidityFailure: boolean };

type WithdrawSuccess = Extract<WithdrawOutcome, { status: "success" }>;
type WithdrawFailure = Extract<WithdrawOutcome, { status: "failed" }>;

const FAILED: WithdrawFailure = { status: "failed", isLiquidityFailure: false };

/**
 * The token's canonical id, which the shared steps classify and price. A token
 * Positions can't name carries no issuer, so its contract stands in; native
 * XLM needs none.
 */
const getSeedCanonical = (seed: EarnWithdrawSeed, networkPassphrase: string) =>
  getCanonicalFromAsset(
    seed.code,
    seed.issuer ||
      (isNativeContract(seed.assetId, networkPassphrase)
        ? undefined
        : seed.assetId),
  );

/**
 * Signs and submits the prepared withdrawal through the steps it shares with
 * a deposit (`useSignAndSubmitEarnTx`). Its outcome resolves even after the
 * screen is gone: Close leaves the screen, not the withdrawal, which was
 * already submitted.
 *
 * `amount` is the amount as shown and confirmed, which the volume reports:
 * the position for "withdraw everything", never the larger request.
 */
export const useSubmitEarnWithdraw = ({
  seed,
  amount,
}: {
  seed: EarnWithdrawSeed;
  amount: string;
}): {
  state: State<WithdrawSuccess, WithdrawFailure>;
  submitWithdraw: (xdr: string) => Promise<WithdrawOutcome>;
} => {
  const publicKey = useSelector(publicKeySelector);
  const networkDetails = useSelector(settingsNetworkDetailsSelector);
  const hardwareWalletType = useSelector(hardwareWalletTypeSelector);
  const [state, dispatch] = useReducer(
    reducer<WithdrawSuccess, WithdrawFailure>,
    initialState,
  );
  const { signAndSubmit, refetchBalances } = useSignAndSubmitEarnTx({
    isHardwareWallet: !!hardwareWalletType,
    networkDetails,
    publicKey,
  });

  const submitWithdraw = async (xdr: string): Promise<WithdrawOutcome> => {
    dispatch({ type: "FETCH_DATA_START" });
    try {
      const result = await signAndSubmit({
        xdr,
        asset: getSeedCanonical(seed, networkDetails.networkPassphrase),
        amount,
      });
      if (result.status !== "success") {
        dispatch({ type: "FETCH_DATA_ERROR", payload: FAILED });
        return FAILED;
      }

      await refetchBalances("withdraw");

      const outcome: WithdrawSuccess = {
        status: "success",
        hash: result.response.hash,
        signedXdr: result.signedXdr,
      };
      dispatch({ type: "FETCH_DATA_SUCCESS", payload: outcome });
      return outcome;
    } catch {
      dispatch({ type: "FETCH_DATA_ERROR", payload: FAILED });
      return FAILED;
    }
  };

  return { state, submitWithdraw };
};
