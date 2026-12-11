import { useDispatch, useSelector } from "react-redux";
import { captureException } from "@sentry/browser";
import BigNumber from "bignumber.js";
import { rpc as SorobanRpc } from "stellar-sdk";

import { ErrorMessage } from "@shared/api/types";
import { NetworkDetails } from "@shared/constants/stellar";
import { AppDispatch } from "popup/App";
import {
  getAssetFromCanonical,
  getCanonicalFromAsset,
  isMainnet,
} from "helpers/stellar";
import {
  buildSourceLegUsdProps,
  classifyAssetIdentity,
} from "helpers/usdVolume";
import {
  ConfirmationSnapshotHandle,
  startConfirmationPriceSnapshot,
} from "helpers/confirmationPriceSnapshot";
import { useGetBalances } from "helpers/hooks/useGetBalances";
import { balancesSelector, tokenPricesSelector } from "popup/ducks/cache";
import {
  signFreighterSorobanTransaction,
  submitFreighterSorobanTransaction,
  transactionSubmissionSelector,
} from "popup/ducks/transactionSubmission";
import { EarnDepositVolume } from "popup/metrics/earn";
import {
  emitSigningApproved,
  emitSigningFailed,
  SigningKind,
  SigningSource,
} from "popup/metrics/signing";

export type SignAndSubmitEarnTxResult =
  | {
      status: "success";
      signedXdr: string;
      response: SorobanRpc.Api.SendTransactionResponse;
      volume: EarnDepositVolume;
    }
  /** The signature failed; `emitSigningFailed` has already reported it. */
  | { status: "signing_failed"; error: ErrorMessage | undefined }
  | {
      status: "submit_failed";
      error: ErrorMessage | undefined;
      volume: EarnDepositVolume;
    };

/**
 * Signs and submits a prepared Blend transaction: the steps a deposit and a
 * withdrawal share. Each flow keeps its own request state, events and awaited
 * change around it.
 *
 * Deliberately not the shared `useSubmitTxData`: that one signs and submits via
 * the *classic* thunks, and it registers the destination as a recent address —
 * which for an Earn transaction is the pool contract, not somewhere anyone
 * sends funds.
 *
 * Hardware wallets skip the in-page signing step because they have already
 * signed: EarnReview's Confirm dispatches `startHwSign`, and HardwareSign writes
 * the signed envelope back over `transactionSimulation.preparedTransaction`
 * before the flow steps here. Only the envelope needs signing — the pool call's
 * auth carries source-account credentials, so there is no auth-entry round
 * trip.
 *
 * That signed envelope is read from redux rather than from the `xdr` param, the
 * same way the shared `useSubmitTxData` does it: it is the value the hardware
 * overlay actually wrote, and reading it here cannot go stale.
 *
 * An outcome the network returned carries the transaction's USD volume,
 * measured as Send measures a payment's: one price fetch, started once signing
 * has succeeded and right before the submit, falling back to the display cache.
 */
export const useSignAndSubmitEarnTx = ({
  isHardwareWallet,
  networkDetails,
  publicKey,
}: {
  isHardwareWallet: boolean;
  networkDetails: NetworkDetails;
  publicKey: string;
}) => {
  const reduxDispatch = useDispatch<AppDispatch>();
  const { transactionSimulation } = useSelector(transactionSubmissionSelector);
  const allBalancesCache = useSelector(balancesSelector);
  const allTokenPricesCache = useSelector(tokenPricesSelector);
  const { fetchData: fetchBalances } = useGetBalances({
    showHidden: false,
    includeIcons: false,
  });

  /**
   * `asset`: the token's canonical id. `amount`: as shown and confirmed, which
   * the volume reports.
   */
  const signAndSubmit = async ({
    xdr,
    asset,
    amount,
  }: {
    xdr: string;
    asset: string;
    amount: string;
  }): Promise<SignAndSubmitEarnTxResult> => {
    // Declared outside the try so the catch can drop the price fetch.
    let snapshotHandle: ConfirmationSnapshotHandle | null = null;
    try {
      // The token, classified as a payment's source is.
      const sourceAsset = getAssetFromCanonical(asset);
      const identity = classifyAssetIdentity(
        sourceAsset.code,
        sourceAsset.issuer,
        networkDetails.networkPassphrase,
        allBalancesCache[networkDetails.network]?.[publicKey]?.balances ?? null,
      );
      const canonicalId = getCanonicalFromAsset(identity.code, identity.issuer);

      let signedXDR = transactionSimulation.preparedTransaction || xdr;

      if (!isHardwareWallet) {
        const res = await reduxDispatch(
          signFreighterSorobanTransaction({
            transactionXDR: xdr,
            network: networkDetails.networkPassphrase,
          }),
        );

        if (
          !signFreighterSorobanTransaction.fulfilled.match(res) ||
          !res.payload.signedTransaction
        ) {
          // Submitting `xdr` unsigned would fail on the network anyway, but as a
          // *second* failure: the rejected sign thunk has already set
          // submitStatus to ERROR and the flow has already stepped back to the
          // amount screen, so the late submit rejection would report a second
          // failure for one attempt.
          const signingError = signFreighterSorobanTransaction.rejected.match(
            res,
          )
            ? res.payload
            : undefined;
          // The signature failing is always a fault: the user already
          // approved on the review, as on Send and Swap.
          emitSigningFailed(
            SigningKind.Transaction,
            signingError?.errorMessage,
            {
              source: SigningSource.Internal,
            },
          );
          return { status: "signing_failed", error: signingError };
        }

        signedXDR = res.payload.signedTransaction;
        // The same event a dApp request and Send and Swap report; `source`
        // separates them. Software keys only: the HardwareSign overlay reports
        // a device's signature itself.
        emitSigningApproved(SigningKind.Transaction, {
          source: SigningSource.Internal,
        });
      }

      snapshotHandle = startConfirmationPriceSnapshot({
        canonicalIds: [canonicalId],
        networkDetails,
        cachedDisplayPrices:
          allTokenPricesCache[networkDetails.networkPassphrase]?.[publicKey] ??
          null,
      });

      const submitResp = await reduxDispatch(
        submitFreighterSorobanTransaction({
          publicKey,
          signedXDR,
          networkDetails,
        }),
      );

      // Frozen for whichever outcome event fires.
      const snapshot = snapshotHandle.resolve();
      const volume: EarnDepositVolume = {
        identity,
        amount: new BigNumber(amount || 0).toNumber(),
        usdProps: buildSourceLegUsdProps(
          amount,
          snapshot.pricesById?.[canonicalId]?.currentPrice,
          snapshot,
        ).usdProps,
      };

      if (!submitFreighterSorobanTransaction.fulfilled.match(submitResp)) {
        return {
          status: "submit_failed",
          error: submitFreighterSorobanTransaction.rejected.match(submitResp)
            ? submitResp.payload
            : undefined,
          volume,
        };
      }

      return {
        status: "success",
        signedXdr: signedXDR,
        response: submitResp.payload,
        volume,
      };
    } catch (error) {
      // Idempotent and safe after resolve().
      snapshotHandle?.cancel();
      throw error;
    }
  };

  /**
   * After a success: the transaction moved funds, so refresh the balances. A
   * failure here does not affect the transaction itself, so it is caught and
   * logged: the fetch throws, and a throw would fail a confirmed transaction.
   */
  const refetchBalances = async (flow: "deposit" | "withdraw") => {
    try {
      await fetchBalances(
        publicKey,
        isMainnet(networkDetails),
        networkDetails,
        false,
      );
    } catch (error) {
      captureException(
        `Failed to fetch balances after earn ${flow} - ${error} ${networkDetails.network}`,
      );
    }
  };

  return { signAndSubmit, refetchBalances };
};
