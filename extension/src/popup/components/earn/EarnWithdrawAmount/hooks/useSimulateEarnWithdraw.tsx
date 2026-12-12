import { useReducer } from "react";
import BigNumber from "bignumber.js";
import { captureException } from "@sentry/browser";
import { useTranslation } from "react-i18next";
import { useDispatch, useSelector } from "react-redux";

import { State } from "constants/request";
import { initialState, reducer } from "helpers/request";
import { scrubStrKeys } from "helpers/stellarStrKey";
import { SimulateTxData } from "types/transactions";
import {
  getXlmFeeShortfall,
  needsXlmForFee,
} from "popup/components/earn/EarnAmount/helpers/earnCtaState";
import { useScanEarnTx } from "popup/components/earn/hooks/useScanEarnTx";
import { publicKeySelector } from "popup/ducks/accountServices";
import { EarnWithdrawSeed } from "popup/ducks/earn";
import { settingsNetworkDetailsSelector } from "popup/ducks/settings";
import { saveSimulation } from "popup/ducks/transactionSubmission";
import { readBlendReserveLiquidity } from "popup/helpers/blendLiquidity";
import {
  BLEND_ERROR_INVALID_UTIL_RATE,
  buildAndSimulateBlendWithdraw,
  getBlendContractErrorCode,
  getWithdrawRequests,
  SAC_ERROR_TRUSTLINE_MISSING,
  UnexpectedWithdrawTransactionError,
} from "popup/helpers/blendWithdraw";
import {
  applyDevLiquidity,
  DEV_REFUSED_SIMULATION_ERROR,
  isDevWithdrawSimulationRefused,
} from "popup/helpers/devLiquiditySwitch";
import { cleanAmount } from "popup/helpers/formatters";
import {
  CLASSIC_ASSET_DECIMALS,
  formatTokenAmount,
  parseTokenAmount,
} from "popup/helpers/soroban";

/** The reason reported for a prepared transaction the signing guard refused. */
const UNEXPECTED_TRANSACTION_REASON = "unexpected_transaction";
/** The reason reported for a failure that came with no message. */
const UNKNOWN_REASON = "unknown";

/**
 * How a Review tap ended. `simulationFailed` is the scrubbed reason when the
 * withdrawal's simulation failed at this tap, on any kind that carries it, a
 * stale tap included, so the tap can report it once.
 */
export type ReviewTapResult =
  /**
   * Built, guarded, scanned and saved: Review can open and sign it. No figure
   * comes back: a read the amount still fits never lowers the screen's limit
   * below it, even when it offers less.
   */
  | { kind: "ready" }
  /**
   * The pool can no longer pay the amount, and the read offers `available`
   * (raw units); nothing to sign.
   */
  | { kind: "warning"; available: bigint; simulationFailed?: string }
  | { kind: "needs_xlm"; reason: "no_xlm" | "fee_not_covered" }
  | { kind: "failed"; message: string; simulationFailed?: string }
  /**
   * The amount changed, or the screen closed, while the tap ran; nothing was
   * saved.
   */
  | { kind: "stale"; simulationFailed?: string };

interface ReviewWithdrawParams {
  /** Display units, as typed (separators allowed). */
  amount: string;
  /** Inclusion fee in XLM. */
  inclusionFee: string;
  timeout: number;
  /** Spendable XLM before the fee comes out: `getAvailableBalance` at fee "0". */
  spendableXlmBeforeFee: string;
  /** Spendable XLM net of the inclusion fee. */
  spendableXlm: string;
  /**
   * False once the amount field changed after this tap began, or its screen
   * closed.
   */
  isCurrent: () => boolean;
}

/**
 * The withdrawal's Review tap: checks the XLM for the fee, reads the pool's
 * liquidity again, then builds, guards and scans the withdrawal, and saves it
 * for Confirm only when all of that passed for the amount still in the field.
 *
 * `simulationState` is the latest tap's build: LOADING from the tap's start,
 * SUCCESS only when the tap is `ready`, ERROR once its build failed while the
 * tap was current, so a #1207 tap that goes stale during its fresh read ends
 * in ERROR too. Any other end (no XLM, the first read's warning, a fee
 * shortfall, any other stale tap) leaves it LOADING with no data, so nothing
 * an earlier tap built can be shown or signed. The screen tracks a tap in
 * flight itself.
 */
export const useSimulateEarnWithdraw = ({
  seed,
}: {
  seed: EarnWithdrawSeed;
}): {
  simulationState: State<SimulateTxData, string>;
  reviewWithdraw: (params: ReviewWithdrawParams) => Promise<ReviewTapResult>;
} => {
  const { t } = useTranslation();
  const reduxDispatch = useDispatch();
  const publicKey = useSelector(publicKeySelector);
  const networkDetails = useSelector(settingsNetworkDetailsSelector);
  const [simulationState, dispatch] = useReducer(
    reducer<SimulateTxData, string>,
    initialState,
  );
  const { scanEarnTx } = useScanEarnTx();

  // An amount fits while the pool can pay it (`payable`), even above what the
  // read offers (`available`); a warning shows what the read offers. Each
  // read knows the amount: in dev builds, the Debug page's switch shapes it
  // at its submit stage.
  const readLiquidity = async (amountRaw: bigint) => {
    const read = await readBlendReserveLiquidity({
      poolId: seed.poolId,
      assetId: seed.assetId,
      publicKey,
      networkDetails,
    });
    return applyDevLiquidity({
      stage: "submit",
      read,
      total: BigInt(seed.totalTokens),
      amount: amountRaw,
    });
  };

  /**
   * What a failed build tells the user. A contract code is the pool's own
   * answer, which the screen explains, so Sentry gets it as a warning;
   * anything without one (the guard's refusal included) is a fault, reported
   * as an error. Either is reported whether or not the tap is still current.
   */
  const describeFailure = async ({
    error,
    amountRaw,
    isCurrent,
  }: {
    error: unknown;
    amountRaw: bigint;
    isCurrent: () => boolean;
  }): Promise<ReviewTapResult> => {
    const message = error instanceof Error ? error.message : String(error);
    const scrubbed = scrubStrKeys(message) || UNKNOWN_REASON;
    const isUnexpected = error instanceof UnexpectedWithdrawTransactionError;
    const code = isUnexpected ? null : getBlendContractErrorCode(message);
    const report = `Failed to simulate an Earn withdrawal - ${scrubbed}`;
    if (code === null) {
      captureException(report);
    } else {
      captureException(report, { level: "warning" });
    }
    const simulationFailed = isUnexpected
      ? UNEXPECTED_TRANSACTION_REASON
      : scrubbed;
    if (!isCurrent()) {
      return { kind: "stale", simulationFailed };
    }
    dispatch({ type: "FETCH_DATA_ERROR", payload: message });

    if (code === BLEND_ERROR_INVALID_UTIL_RATE) {
      // Blend's utilization cap. A fresh read shows whether liquidity dropped
      // below the amount, which the warning explains; if it didn't, only a
      // smaller amount can pass the cap.
      const fresh = await readLiquidity(amountRaw);
      if (!isCurrent()) {
        return { kind: "stale", simulationFailed };
      }
      if (fresh !== null && amountRaw > fresh.payable) {
        return {
          kind: "warning",
          available: fresh.available,
          simulationFailed,
        };
      }
      return {
        kind: "failed",
        message: t(
          "The pool can't process this withdrawal right now. Please try again with a smaller amount.",
        ),
        simulationFailed,
      };
    }
    if (code === SAC_ERROR_TRUSTLINE_MISSING) {
      return {
        kind: "failed",
        message: t("Add {{code}} to your wallet to withdraw it.", {
          code: seed.code,
        }),
        simulationFailed,
      };
    }
    return {
      kind: "failed",
      message: t(
        "The pool can't process this withdrawal right now. Try again later.",
      ),
      simulationFailed,
    };
  };

  const reviewWithdraw = async ({
    amount,
    inclusionFee,
    timeout,
    spendableXlmBeforeFee,
    spendableXlm,
    isCurrent,
  }: ReviewWithdrawParams): Promise<ReviewTapResult> => {
    // A new tap supersedes whatever an earlier one built.
    dispatch({ type: "FETCH_DATA_START" });

    // Compared before the fee comes out, as the deposit's check is.
    if (
      needsXlmForFee({ spendableXlm: spendableXlmBeforeFee, fee: inclusionFee })
    ) {
      return { kind: "needs_xlm", reason: "no_xlm" };
    }

    // Digits and a point only once cleaned, so this always parses.
    const amountRaw = BigInt(
      parseTokenAmount(cleanAmount(amount), seed.decimals).toFixed(0),
    );

    try {
      const liquidity = await readLiquidity(amountRaw);
      if (!isCurrent()) {
        return { kind: "stale" };
      }
      // Unknown liquidity doesn't hold a withdrawal back: the simulation
      // answers for the pool.
      if (liquidity !== null && amountRaw > liquidity.payable) {
        return { kind: "warning", available: liquidity.available };
      }

      let built: Awaited<ReturnType<typeof buildAndSimulateBlendWithdraw>>;
      let scanResult: SimulateTxData["scanResult"];
      try {
        // Dev builds' refused_at_review: the pool's #1207, with nothing built.
        if (isDevWithdrawSimulationRefused()) {
          throw new Error(DEV_REFUSED_SIMULATION_ERROR);
        }
        built = await buildAndSimulateBlendWithdraw({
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
          transactionFee: inclusionFee,
          transactionTimeout: timeout,
        });
        if (!isCurrent()) {
          return { kind: "stale" };
        }
        scanResult = await scanEarnTx({
          xdr: built.preparedTransaction,
          networkDetails,
          label: "Earn withdraw scan",
        });
      } catch (error) {
        return await describeFailure({ error, amountRaw, isCurrent });
      }
      if (!isCurrent()) {
        return { kind: "stale" };
      }

      const {
        preparedTransaction,
        resourceFee: resourceFeeStroops,
        simulationResponse,
      } = built;
      // The fee as signed: the prepared envelope's resource fee, instruction
      // margin included. It comes back in stroops; the fee checks work in XLM.
      const resourceFee = formatTokenAmount(
        new BigNumber(resourceFeeStroops),
        CLASSIC_ASSET_DECIMALS,
      );
      // The fee is only known now, and a withdrawal spends no XLM of its own,
      // so the whole spendable balance is what it has to fit inside.
      if (
        new BigNumber(
          getXlmFeeShortfall({ spendableXlm, amount: "0", resourceFee }),
        ).gt(0)
      ) {
        return { kind: "needs_xlm", reason: "fee_not_covered" };
      }

      reduxDispatch(
        saveSimulation({ preparedTransaction, response: simulationResponse }),
      );
      dispatch({
        type: "FETCH_DATA_SUCCESS",
        payload: {
          transactionXdr: preparedTransaction,
          scanResult,
          inclusionFee,
          resourceFee,
        },
      });
      return { kind: "ready" };
    } catch (error) {
      // Nothing above throws by design; whatever does is a fault, and the tap
      // still ends.
      return describeFailure({ error, amountRaw, isCurrent });
    }
  };

  return { simulationState, reviewWithdraw };
};
