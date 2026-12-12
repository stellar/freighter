import React, { useEffect, useRef, useState } from "react";
import { Button } from "@stellar/design-system";
import { Trans, useTranslation } from "react-i18next";
import { useSelector } from "react-redux";

import { View } from "popup/basics/layout/View";
import { AssetIcon } from "popup/components/account/AccountAssets";
import { EarnDepositDetailsSheet } from "popup/components/earn/EarnDepositDetailsSheet";
import { PoolIcon } from "popup/components/earn/PoolIcon";
import { formatEarnAmount } from "popup/components/earn/helpers/formatEarnAmount";
import { formatPoolName } from "popup/components/earn/helpers/formatPoolName";
import { SlideupModal } from "popup/components/SlideupModal";
import { TransactionStatus } from "popup/components/TransactionStatus";
import { RequestState } from "constants/request";
import { emitScreenViewed } from "helpers/metrics";
import { iconsSelector } from "popup/ducks/cache";
import { earnSelector, EarnWithdrawSeed } from "popup/ducks/earn";
import { settingsNetworkDetailsSelector } from "popup/ducks/settings";
import { trackEarnWithdrawDismissed } from "popup/metrics/earn";

import { useSubmitEarnWithdraw } from "./hooks/useSubmitEarnWithdraw";

// The deposit's terminal layout, which this screen shares.
import "../EarnSubmit/styles.scss";

interface EarnWithdrawSubmitProps {
  seed: EarnWithdrawSeed;
  /** The amount Review showed and Confirm signed, cleaned of separators. */
  amount: string;
  /** The withdrawal the Review tap built. */
  xdr: string;
  /** The inclusion fee it was built with, in XLM. */
  fee: string;
  /** Leaves the flow: Close while in flight, Done once complete. */
  onExit: () => void;
  /**
   * The withdrawal failed; the flow goes back to the amount. `available` is
   * what the pool's fresh liquidity read offers, raw units, when the
   * failure's classification brought one back (`WithdrawOutcome`).
   */
  onFailed: (isLiquidityFailure: boolean, available?: bigint) => void;
}

/**
 * The withdrawal's terminal screen: "Withdraw in progress" while in flight,
 * "Withdraw complete" once it lands, as Deposit's is. It submits once as it
 * mounts. A failure goes back to the flow through `onFailed`, even after Close
 * left this screen: the flow decides whether it still shows it.
 *
 * It reports both of its screen views, once each: only it sees the change
 * from one to the other. The outcome events are the submit hook's, which
 * outlives this screen.
 */
export const EarnWithdrawSubmit = ({
  seed,
  amount,
  xdr,
  fee,
  onExit,
  onFailed,
}: EarnWithdrawSubmitProps) => {
  const { t } = useTranslation();
  const networkDetails = useSelector(settingsNetworkDetailsSelector);
  const cachedIcons = useSelector(iconsSelector);
  const { lastSubmitFailed } = useSelector(earnSelector);
  const { state, submitWithdraw } = useSubmitEarnWithdraw({
    seed,
    amount,
    fee,
  });
  const hasSubmittedRef = useRef(false);
  const hasEmittedProcessingRef = useRef(false);
  const hasEmittedSuccessRef = useRef(false);
  const [isDetailsOpen, setIsDetailsOpen] = useState(false);

  useEffect(() => {
    // Once per mount, even when the effect runs twice. And not while a
    // failure still stands: that would replay the envelope the network just
    // rejected, as Deposit's terminal refuses to. A retry goes through a new
    // Review tap, which clears the flag first.
    if (hasSubmittedRef.current || lastSubmitFailed) {
      return;
    }
    hasSubmittedRef.current = true;
    submitWithdraw(xdr).then((outcome) => {
      if (outcome.status === "failed") {
        onFailed(outcome.isLiquidityFailure, outcome.available);
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- submits once, as the screen mounts
  }, []);

  const success = state.state === RequestState.SUCCESS ? state.data : null;
  const isPending = success === null;

  // Whole sentences, so each language orders them its own way: pt's success
  // puts the amount first. The values are escaped for the markup the sentence
  // is parsed from, then unescaped, so a pool named "A/B" shows as is.
  const captionValues = {
    amount: `${formatEarnAmount(amount)} ${seed.code}`,
    pool: formatPoolName(seed.poolName, t),
  };
  const captionComponents = {
    verb: <span className="TransactionStatus__caption-verb" />,
  };

  // Once per mount, which is once per Confirm, even when the effect runs
  // twice.
  useEffect(() => {
    if (hasEmittedProcessingRef.current) {
      return;
    }
    hasEmittedProcessingRef.current = true;
    emitScreenViewed("earn_withdraw_processing", {
      flow: "earn",
      step: "processing",
    });
  }, []);

  useEffect(() => {
    if (isPending || hasEmittedSuccessRef.current) {
      return;
    }
    hasEmittedSuccessRef.current = true;
    emitScreenViewed("earn_withdraw_success", {
      flow: "earn",
      step: "success",
    });
  }, [isPending]);

  return (
    <View data-testid="earn-withdraw-submit">
      <View.Content
        contentFooter={
          <div className="EarnSubmit__footer">
            {isPending && (
              <>
                <div className="EarnSubmit__footer-note">
                  {t(
                    "You can close this screen, your transaction should be complete in less than a minute.",
                  )}
                </div>
                <Button
                  size="lg"
                  isFullWidth
                  isRounded
                  variant="tertiary"
                  onClick={(event) => {
                    // The second click of a double click on Review's Confirm
                    // lands here, as this screen replaces Review under the
                    // pointer. Only a single click (detail 1) or Enter or
                    // Space (detail 0) closes.
                    if (event.detail > 1) {
                      return;
                    }
                    // The user stops watching; the withdrawal goes on, and
                    // the hook still reports how it ends.
                    trackEarnWithdrawDismissed({
                      assetCode: seed.code,
                      poolId: seed.poolId,
                    });
                    onExit();
                  }}
                  data-testid="earn-withdraw-submit-close"
                >
                  {t("Close")}
                </Button>
              </>
            )}

            {/* The withdrawal's own record, as on mobile; stellar.expert is
                one tap further, from there. */}
            {success && (
              <>
                <Button
                  size="lg"
                  isFullWidth
                  isRounded
                  variant="tertiary"
                  onClick={() => setIsDetailsOpen(true)}
                  data-testid="earn-withdraw-submit-view-tx"
                >
                  {t("View transaction")}
                </Button>
                <Button
                  size="lg"
                  isFullWidth
                  isRounded
                  variant="secondary"
                  onClick={onExit}
                  data-testid="earn-withdraw-submit-done"
                >
                  {t("Done")}
                </Button>
              </>
            )}
          </div>
        }
      >
        <div className="EarnSubmit">
          <TransactionStatus
            isPending={isPending}
            title={
              isPending ? t("Withdraw in progress") : t("Withdraw complete")
            }
            fromIcon={<PoolIcon />}
            toIcon={
              <AssetIcon
                assetIcons={cachedIcons}
                code={seed.code}
                issuerKey={seed.issuer}
              />
            }
            caption={
              isPending ? (
                <Trans
                  i18nKey="<verb>Withdrawing</verb> {{amount}} <verb>from</verb> {{pool}}"
                  values={captionValues}
                  components={captionComponents}
                  shouldUnescape
                />
              ) : (
                <Trans
                  i18nKey="<verb>Withdrew</verb> {{amount}} <verb>from</verb> {{pool}}"
                  values={captionValues}
                  components={captionComponents}
                  shouldUnescape
                />
              )
            }
            captionTestId="earn-withdraw-submit-caption"
          />
        </div>
      </View.Content>

      <SlideupModal
        isModalOpen={isDetailsOpen}
        setIsModalOpen={setIsDetailsOpen}
        ariaLabel={t("Withdrew {{code}}", { code: seed.code })}
      >
        {isDetailsOpen && success ? (
          <EarnDepositDetailsSheet
            type="withdraw"
            amount={amount}
            assetCode={seed.code}
            assetIssuer={seed.issuer}
            assetIcons={cachedIcons}
            poolName={seed.poolName}
            transactionHash={success.hash}
            xdr={success.signedXdr}
            networkDetails={networkDetails}
            onClose={() => setIsDetailsOpen(false)}
            // As on mobile, the view is the record's Transaction details,
            // each time they open; opening the record isn't one.
            onAction={(action) => {
              if (action === "transaction_details") {
                emitScreenViewed("earn_withdraw_transaction_details", {
                  flow: "earn",
                });
              }
            }}
          />
        ) : (
          <></>
        )}
      </SlideupModal>
    </View>
  );
};
