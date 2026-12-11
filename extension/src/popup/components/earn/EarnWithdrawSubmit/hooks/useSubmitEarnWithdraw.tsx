import { useReducer } from "react";
import { useDispatch, useSelector } from "react-redux";
import { captureException } from "@sentry/browser";
import BigNumber from "bignumber.js";

import { ErrorMessage } from "@shared/api/types";
import { State } from "constants/request";
import { isNativeContract } from "@shared/helpers/assetIdentity";
import { initialState, reducer } from "helpers/request";
import { getCanonicalFromAsset } from "helpers/stellar";
import { scrubStrKeys } from "helpers/stellarStrKey";
import { getFailureCategory, pickReasonCode } from "helpers/usdVolume";
import { AppDispatch } from "popup/App";
import {
  AWAITED_POSITION_CHANGE_DIVISOR,
  AWAITED_POSITION_CHANGE_MS,
} from "popup/components/earn/helpers/awaitedPositionChange";
import { getFailureReasonCode } from "popup/components/earn/helpers/failureReasonCode";
import { useSignAndSubmitEarnTx } from "popup/components/earn/hooks/useSignAndSubmitEarnTx";
import {
  hardwareWalletTypeSelector,
  publicKeySelector,
} from "popup/ducks/accountServices";
import { EarnWithdrawSeed, saveAwaitedPositionChange } from "popup/ducks/earn";
import { settingsNetworkDetailsSelector } from "popup/ducks/settings";
import { transactionDataSelector } from "popup/ducks/transactionSubmission";
import { readBlendReserveLiquidity } from "popup/helpers/blendLiquidity";
import {
  BLEND_ERROR_INVALID_UTIL_RATE,
  buildAndSimulateBlendWithdraw,
  getBlendContractErrorCode,
  getWithdrawRequests,
  UnexpectedWithdrawTransactionError,
} from "popup/helpers/blendWithdraw";
import {
  applyDevLiquidity,
  DEV_REFUSED_SIMULATION_ERROR,
  isDevWithdrawSimulationRefused,
} from "popup/helpers/devLiquiditySwitch";
import { cleanAmount } from "popup/helpers/formatters";
import { getResultCodes } from "popup/helpers/parseTransaction";
import { formatTokenAmount, parseTokenAmount } from "popup/helpers/soroban";
import {
  trackEarnWithdrawCompleted,
  trackEarnWithdrawFailed,
} from "popup/metrics/earn";

export type WithdrawOutcome =
  | { status: "success"; hash: string; signedXdr: string }
  /**
   * `available`: what the fresh liquidity read that classified the failure
   * offers, raw units, when one landed and the amount screen should show
   * it. A read the amount still fits leaves it out when it offers less than
   * the amount.
   */
  | { status: "failed"; isLiquidityFailure: boolean; available?: bigint };

type WithdrawSuccess = Extract<WithdrawOutcome, { status: "success" }>;
type WithdrawFailure = Extract<WithdrawOutcome, { status: "failed" }>;

const FAILED: WithdrawFailure = { status: "failed", isLiquidityFailure: false };
/** The network's only answer for a contract call that failed: no reason. */
const FUNCTION_TRAPPED = "function_trapped";
/** The reason reported for a failure that came with no message. */
const UNKNOWN_REASON = "unknown";

const getErrorMessage = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

/** An error's message as Sentry gets it: any StrKey in it scrubbed. */
const getReportedReason = (error: unknown) =>
  scrubStrKeys(getErrorMessage(error)) || UNKNOWN_REASON;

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
 * `amount` is the amount as shown and confirmed, which the volume reports and
 * a refusal is weighed against: the position for "withdraw everything", never
 * the larger request. `fee` is the inclusion fee (XLM) the confirmed
 * withdrawal was built with, which a refusal's re-simulation repeats.
 *
 * Reports the outcome, completed or failed, once per submission, from here:
 * a closure the screen's Close doesn't end.
 */
export const useSubmitEarnWithdraw = ({
  seed,
  amount,
  fee,
}: {
  seed: EarnWithdrawSeed;
  amount: string;
  fee: string;
}): {
  state: State<WithdrawSuccess, WithdrawFailure>;
  submitWithdraw: (xdr: string) => Promise<WithdrawOutcome>;
} => {
  const reduxDispatch = useDispatch<AppDispatch>();
  const publicKey = useSelector(publicKeySelector);
  const networkDetails = useSelector(settingsNetworkDetailsSelector);
  const hardwareWalletType = useSelector(hardwareWalletTypeSelector);
  // The confirmed withdrawal's timeout: a settings save stores it and
  // rebuilds the withdrawal with it.
  const { transactionTimeout } = useSelector(transactionDataSelector);
  const [state, dispatch] = useReducer(
    reducer<WithdrawSuccess, WithdrawFailure>,
    initialState,
  );
  const { signAndSubmit, refetchBalances } = useSignAndSubmitEarnTx({
    isHardwareWallet: !!hardwareWalletType,
    networkDetails,
    publicKey,
  });

  /**
   * Whether a withdrawal the network refused failed on liquidity. A failed
   * contract call comes back only as `function_trapped`, with no reason, so
   * only that result reads the pool's liquidity again: an amount above what
   * the pool can pay (`payable`) is a liquidity failure, whatever the read
   * offers, and one it can still pay isn't. Only when the read is unknown is
   * the pool asked again, with the failed withdrawal's requests, fee and
   * timeout, and only its #1207 then means liquidity. Nothing it builds is
   * signed or submitted.
   */
  const classifyRefusal = async (
    error: ErrorMessage | undefined,
  ): Promise<WithdrawFailure> => {
    if (getResultCodes(error).operations?.[0] !== FUNCTION_TRAPPED) {
      return FAILED;
    }

    // Converted as the Review tap converted it to build this withdrawal.
    const amountRaw = BigInt(
      parseTokenAmount(cleanAmount(amount), seed.decimals).toFixed(0),
    );
    const read = await readBlendReserveLiquidity({
      poolId: seed.poolId,
      assetId: seed.assetId,
      publicKey,
      networkDetails,
    });
    // In dev builds, the Debug page's switch shapes it: a read that knows the
    // amount is at its submit stage.
    const liquidity = applyDevLiquidity({
      stage: "submit",
      read,
      total: BigInt(seed.totalTokens),
      amount: amountRaw,
    });
    if (liquidity !== null) {
      const isLiquidityFailure = amountRaw > liquidity.payable;
      // What the read offers goes back to the amount screen, unless it's
      // below an amount the pool can still pay: that would hold back the very
      // amount that still fits, so the screen keeps its figure.
      return isLiquidityFailure || liquidity.available >= amountRaw
        ? {
            status: "failed",
            isLiquidityFailure,
            available: liquidity.available,
          }
        : { status: "failed", isLiquidityFailure };
    }

    try {
      // Dev builds' refused_at_review: the pool's #1207, with nothing built.
      if (isDevWithdrawSimulationRefused()) {
        throw new Error(DEV_REFUSED_SIMULATION_ERROR);
      }
      await buildAndSimulateBlendWithdraw({
        publicKey,
        poolId: seed.poolId,
        assetId: seed.assetId,
        requests: getWithdrawRequests({
          collateralTokens: BigInt(seed.collateralTokens),
          suppliedTokens: BigInt(seed.suppliedTokens),
          totalTokens: BigInt(seed.totalTokens),
          amount: amountRaw,
        }),
        networkDetails,
        transactionFee: fee,
        transactionTimeout,
      });
      return FAILED;
    } catch (resimulationError) {
      // The prepared envelope isn't the call built here: a fault, reported as
      // the Review tap reports it. Any other answer only classifies.
      if (resimulationError instanceof UnexpectedWithdrawTransactionError) {
        captureException(
          `Re-simulated Earn withdrawal failed the signing guard - ${getReportedReason(
            resimulationError,
          )}`,
        );
      }
      return {
        status: "failed",
        isLiquidityFailure:
          getBlendContractErrorCode(getErrorMessage(resimulationError)) ===
          BLEND_ERROR_INVALID_UTIL_RATE,
      };
    }
  };

  const submitWithdraw = async (xdr: string): Promise<WithdrawOutcome> => {
    dispatch({ type: "FETCH_DATA_START" });
    const ids = { assetCode: seed.code, poolId: seed.poolId };
    let failure = FAILED;
    try {
      const result = await signAndSubmit({
        xdr,
        asset: getSeedCanonical(seed, networkDetails.networkPassphrase),
        amount,
      });
      if (result.status === "success") {
        // Positions trail the ledger (see AwaitedPositionChange), so tell
        // Home what to wait for, as the deposit does, before the balances.
        reduxDispatch(
          saveAwaitedPositionChange({
            kind: "withdraw",
            publicKey,
            network: networkDetails.network,
            poolId: seed.poolId,
            assetId: seed.assetId,
            maxTokens: new BigNumber(
              formatTokenAmount(new BigNumber(seed.totalTokens), seed.decimals),
            )
              .minus(new BigNumber(amount).div(AWAITED_POSITION_CHANGE_DIVISOR))
              .toFixed(),
            expiresAt: Date.now() + AWAITED_POSITION_CHANGE_MS,
          }),
        );
        // Before the refresh, which can be slow, so closing the popup meanwhile
        // can't lose it. The refresh catches its own errors: nothing after
        // this can report the withdrawal as failed too.
        trackEarnWithdrawCompleted({ ...ids, volume: result.volume });
        await refetchBalances("withdraw");

        const outcome: WithdrawSuccess = {
          status: "success",
          hash: result.response.hash,
          signedXdr: result.signedXdr,
        };
        dispatch({ type: "FETCH_DATA_SUCCESS", payload: outcome });
        return outcome;
      }
      // Only a submission the network refused has result codes to classify;
      // a failed signature never left.
      if (result.status === "submit_failed") {
        failure = await classifyRefusal(result.error);
      }
      // Reported once classified, so `liquidity_failure` is its answer.
      // Otherwise as the deposit reports a failure: only a refusal carries
      // volume, and its category reads result codes only.
      trackEarnWithdrawFailed({
        ...ids,
        reasonCode: getFailureReasonCode(result.error),
        isLiquidityFailure: failure.isLiquidityFailure,
        volume:
          result.status === "submit_failed"
            ? {
                ...result.volume,
                failureCategory: getFailureCategory(
                  result.error,
                  pickReasonCode(getResultCodes(result.error)),
                ),
              }
            : undefined,
      });
    } catch (error) {
      // Nothing above throws by design; whatever does is a fault, and the
      // withdrawal still ends, reported as failed by its scrubbed message.
      const reason = getReportedReason(error);
      captureException(`Failed to submit an Earn withdrawal - ${reason}`);
      trackEarnWithdrawFailed({
        ...ids,
        reasonCode: reason,
        isLiquidityFailure: false,
      });
    }
    dispatch({ type: "FETCH_DATA_ERROR", payload: failure });
    return failure;
  };

  return { state, submitWithdraw };
};
