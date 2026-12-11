import React, { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useDispatch, useSelector } from "react-redux";
import { useNavigate } from "react-router-dom";

import {
  ConfirmedWithdraw,
  EarnWithdrawAmount,
  WithdrawLiquidityUpdate,
} from "popup/components/earn/EarnWithdrawAmount";
import { EarnWithdrawSubmit } from "popup/components/earn/EarnWithdrawSubmit";
import { WITHDRAW_STEPS } from "popup/constants/earn";
import { ROUTES } from "popup/constants/routes";
import {
  earnWithdrawSeedSelector,
  resetEarn,
  setEarnSubmitFailed,
} from "popup/ducks/earn";
import {
  resetSubmission,
  resetSubmitStatus,
} from "popup/ducks/transactionSubmission";
import { navigateTo } from "popup/helpers/navigate";
import {
  ScreenByStep,
  useStepScreenViews,
} from "popup/helpers/useStepScreenViews";

// The Earn flow's step transitions, which this flow shares.
import "../Earn/styles.scss";

type EnterAnim = "from-bottom" | "from-right" | "from-left";

/**
 * The screen view per step, under mobile's names. CONFIRM is absent, as the
 * deposit's is: it is two screens in the funnel, in flight and then complete,
 * and only EarnWithdrawSubmit sees that change, so it reports both. Review is
 * a sheet over the amount, which EarnWithdrawAmount reports.
 */
const WITHDRAW_SCREEN_BY_STEP: ScreenByStep<WITHDRAW_STEPS> = {
  [WITHDRAW_STEPS.AMOUNT]: {
    screen_name: "earn_withdraw_amount",
    flow: "earn",
  },
};

/**
 * Withdraws a supplied token from its pool, in two steps: the amount, with
 * Review as a sheet over it, then the terminal screen. Positions seeds it
 * (`seedEarnWithdraw`), and EarnWithdrawRoute holds it to that seed.
 *
 * A failed withdrawal comes back to the amount with a banner and the amount
 * kept, and with the pool's fresh liquidity when its classification brought
 * it back.
 * Only through the terminal's `onFailed`, and only while this visit's
 * withdrawal is in flight: one closed in flight can still settle later, and
 * by then it isn't this flow's to show.
 */
export const EarnWithdraw = () => {
  const { t } = useTranslation();
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const seed = useSelector(earnWithdrawSeedSelector);

  const [activeStep, setActiveStep] = useState(WITHDRAW_STEPS.AMOUNT);
  const [visitedSteps, setVisitedSteps] = useState<
    Partial<Record<WITHDRAW_STEPS, boolean>>
  >({ [WITHDRAW_STEPS.AMOUNT]: true });
  const [enterAnim, setEnterAnim] = useState<EnterAnim>("from-bottom");
  const [failureMessage, setFailureMessage] = useState<string | null>(null);
  // The fresh read a failed Confirm brings back, for the amount screen.
  const [liquidityUpdate, setLiquidityUpdate] =
    useState<WithdrawLiquidityUpdate | null>(null);
  const [confirmed, setConfirmed] = useState<ConfirmedWithdraw | null>(null);
  // Whether this visit's withdrawal is in flight.
  const hasSubmitted = useRef(false);

  // A withdrawal that settles after this view is gone is no longer its to
  // show, however the view was left.
  useEffect(
    () => () => {
      hasSubmitted.current = false;
    },
    [],
  );

  const goToStep = (next: WITHDRAW_STEPS, anim: EnterAnim | "dismiss") => {
    setEnterAnim(anim === "dismiss" ? "from-bottom" : anim);
    setVisitedSteps((currentSteps) => ({ ...currentSteps, [next]: true }));
    setActiveStep(next);
  };

  // The amount screen's X, and the terminal's Close and Done.
  const closeWithdrawFlow = () => {
    hasSubmitted.current = false;
    dispatch(resetEarn());
    dispatch(resetSubmission());
    navigateTo(ROUTES.account, navigate);
  };

  // Review's Confirm. A hardware wallet arrives here too, once the device has
  // signed.
  const handleConfirm = (next: ConfirmedWithdraw) => {
    hasSubmitted.current = true;
    setConfirmed(next);
    goToStep(WITHDRAW_STEPS.CONFIRM, "from-right");
  };

  // Uses only refs, setters and dispatch: the terminal calls the copy it
  // mounted with, which can outlive later renders.
  const handleFailed = (isLiquidityFailure: boolean, available?: bigint) => {
    if (!hasSubmitted.current) {
      return;
    }
    hasSubmitted.current = false;
    dispatch(setEarnSubmitFailed(true));
    dispatch(resetSubmitStatus());
    setFailureMessage(
      isLiquidityFailure
        ? t(
            "Transaction failed due to liquidity change, please try again with a smaller amount.",
          )
        : t("Transaction failed. Try again."),
    );
    // The read that classified the failure is the pool's latest figure, which
    // the amount screen shows without reading again. Each read gets a new key,
    // so it applies even when it repeats an earlier one.
    if (available !== undefined) {
      setLiquidityUpdate((current) => ({
        available,
        key: (current?.key ?? 0) + 1,
      }));
    }
    goToStep(WITHDRAW_STEPS.AMOUNT, "dismiss");
    // Unvisited rather than hidden: a remounted terminal would submit the
    // rejected envelope again. The next Confirm visits it again.
    setVisitedSteps((currentSteps) => ({
      ...currentSteps,
      [WITHDRAW_STEPS.CONFIRM]: false,
    }));
  };

  const handleClearFailure = () => {
    setFailureMessage(null);
    dispatch(setEarnSubmitFailed(false));
  };

  // A failed Confirm's return to the amount is a new view of it.
  useStepScreenViews(activeStep, WITHDRAW_SCREEN_BY_STEP);

  // The route guard keeps a seed here; closing clears it on the way out.
  if (!seed) {
    return null;
  }

  const renderStep = (step: WITHDRAW_STEPS) => {
    switch (step) {
      case WITHDRAW_STEPS.AMOUNT:
        return (
          <EarnWithdrawAmount
            seed={seed}
            failureMessage={failureMessage}
            liquidityUpdate={liquidityUpdate}
            onClearFailure={handleClearFailure}
            onClose={closeWithdrawFlow}
            onConfirm={handleConfirm}
          />
        );
      case WITHDRAW_STEPS.CONFIRM:
        return confirmed ? (
          <EarnWithdrawSubmit
            seed={seed}
            amount={confirmed.amount}
            xdr={confirmed.xdr}
            fee={confirmed.fee}
            onExit={closeWithdrawFlow}
            onFailed={handleFailed}
          />
        ) : null;
      default:
        return null;
    }
  };

  return (
    <div className="Earn" data-testid="earn-withdraw">
      {(Object.values(WITHDRAW_STEPS) as WITHDRAW_STEPS[]).map((step) => {
        if (!visitedSteps[step]) {
          return null;
        }

        const isActive = activeStep === step;

        return (
          <div
            key={step}
            className={`Earn__step ${
              isActive ? `Earn__step--${enterAnim}` : "Earn__step--hidden"
            }`}
            // Lets a step restyle the shared View it renders.
            data-step={step}
            aria-hidden={!isActive}
          >
            {renderStep(step)}
          </div>
        );
      })}
    </div>
  );
};
