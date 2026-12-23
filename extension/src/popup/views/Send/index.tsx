import React, { useState, useRef, useEffect } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import { useDispatch, useSelector } from "react-redux";
import { Notification } from "@stellar/design-system";
import { useTranslation } from "react-i18next";
import { ActionStatus } from "@shared/api/types";

import { ROUTES } from "popup/constants/routes";
import { STEPS } from "popup/constants/send-payment";
import { emitScreenViewed, ScreenViewedProps } from "helpers/metrics";
import { SendTo } from "popup/components/send/SendTo";
import { SendAmount } from "popup/components/send/SendAmount";
import { SendDestinationAsset } from "popup/components/send/SendDestinationAsset";
import { TransactionConfirm } from "popup/components/InternalTransaction/SubmitTransaction";
import {
  isPathPaymentSelector,
  resetSubmission,
  transactionSubmissionSelector,
} from "popup/ducks/transactionSubmission";
import {
  getAssetFromCanonical,
  isContractDestination,
  isMainnet,
} from "helpers/stellar";
import { useSimulateTxData } from "popup/components/send/SendAmount/hooks/useSimulateTxData";
import { useSimulateTxData as useSimulateCollectibleTxData } from "popup/components/sendCollectible/SelectedCollectible/hooks/useSimulateTxData";
import { settingsNetworkDetailsSelector } from "popup/ducks/settings";
import { publicKeySelector } from "popup/ducks/accountServices";
import { useNetworkFees } from "popup/helpers/useNetworkFees";
import { TabsList } from "../Account/contexts/activeTabContext";
import { navigateTo } from "popup/helpers/navigate";
import { RequestState } from "constants/request";
import { View } from "popup/basics/layout/View";

import { useSendQueryParams } from "./hooks/useSendQueryParams";

import "./styles.scss";

// Each send sub-step emits the consolidated `screen.viewed` event; the step's
// identity lives in `screen_name`, declared as a literal below.
const SEND_SCREEN_BY_STEP: Partial<
  Record<STEPS, { screen_name: string } & ScreenViewedProps>
> = {
  [STEPS.SET_SOURCE_ASSET]: {
    screen_name: "send_payment_select_asset",
    flow: "send",
  },
  [STEPS.AMOUNT]: { screen_name: "send_payment_amount", flow: "send" },
  // STEPS.PAYMENT_CONFIRM is deliberately absent. It renders the submitting
  // screen, which the user only reaches after approving, so it is not the
  // `confirm` stage — SendAmount's review modal is, and it emits
  // `send_payment_confirm` itself. This screen's own stages are already
  // covered by the submitStatus effect below (processing, then success).
  [STEPS.DESTINATION]: { screen_name: "send_payment_to", flow: "send" },
};

/*
  Send handles sending both tokens (classic and Soroban) and collectibles to an external destination (G, M, or C account).
  This flow entails selecting an item, selecting a destination, adjusting fees and memos, reviewing the transaction, and submitting the transaction.
*/
export const Send = () => {
  const navigate = useNavigate();
  const dispatch = useDispatch();
  const submission = useSelector(transactionSubmissionSelector);
  const isPathPayment = useSelector(isPathPaymentSelector);
  const networkDetails = useSelector(settingsNetworkDetailsSelector);
  const publicKey = useSelector(publicKeySelector);
  const { recommendedFee, networkCongestion } = useNetworkFees();
  const { t } = useTranslation();

  const {
    transactionData: {
      destination,
      amount,
      asset: srcAsset,
      memo,
      transactionFee,
      transactionTimeout,
      allowedSlippage,
      destinationAsset,
      destinationAmount,
      path,
      isToken,
      isSoroswap,
      isCollectible,
    },
    transactionSimulation,
  } = submission;

  /* Construct simulation parameters for an asset payment */
  const asset = getAssetFromCanonical(srcAsset);
  const simParams =
    isToken || isSoroswap || isContractDestination(destination)
      ? {
          type: "soroban" as const,
          xdr: transactionSimulation.preparedTransaction ?? "",
        }
      : {
          type: "classic" as const,
          sourceAsset: asset,
          destAsset: getAssetFromCanonical(destinationAsset || "native"),
          amount,
          destinationAmount,
          allowedSlippage,
          path,
          isPathPayment,
          isSwap: false,
          memo,
          transactionFee: transactionFee || recommendedFee,
          transactionTimeout,
        };

  /* Hook used to simulate a possible token transaction */
  const { state: paymentSimulationState, fetchData: fetchPaymentData } =
    useSimulateTxData({
      publicKey,
      destination,
      networkDetails,
      simParams,
      isMainnet: isMainnet(networkDetails),
    });

  /* Hook used to simulate a possible collectible transaction */
  const { state: collectibleSimulationState, fetchData: fetchCollectibleData } =
    useSimulateCollectibleTxData({
      publicKey,
      destination,
      networkDetails,
    });

  const location = useLocation();
  const sendParams = new URLSearchParams(location.search);
  const returnTo = sendParams.get("return_to");
  const returnAsset = sendParams.get("return_asset");
  const returnCollectionAddress = sendParams.get("return_collection_address");
  const returnCollectibleTokenId = sendParams.get(
    "return_collectible_token_id",
  );

  const RETURN_TO = {
    ASSET_DETAIL: "asset_detail",
    COLLECTIBLE_DETAIL: "collectible_detail",
  } as const;

  const closeSendFlow = () => {
    dispatch(resetSubmission());

    if (returnTo === RETURN_TO.ASSET_DETAIL && returnAsset) {
      navigateTo(
        ROUTES.account,
        navigate,
        `?tab=${TabsList.TOKENS}&asset_detail=${encodeURIComponent(returnAsset)}`,
      );
      return;
    }

    if (
      returnTo === RETURN_TO.COLLECTIBLE_DETAIL &&
      returnCollectionAddress &&
      returnCollectibleTokenId
    ) {
      navigateTo(
        ROUTES.account,
        navigate,
        `?tab=${TabsList.COLLECTIBLES}&collection_detail=${encodeURIComponent(
          returnCollectionAddress,
        )}&collectible_token_id=${encodeURIComponent(returnCollectibleTokenId)}`,
      );
      return;
    }

    navigateTo(ROUTES.account, navigate);
  };

  // Lazy initializer: only parses the search string once on mount.
  const [activeStep, setActiveStep] = useState<STEPS>(() => {
    return sendParams.has("asset") || sendParams.has("collection_address")
      ? STEPS.DESTINATION
      : STEPS.SET_SOURCE_ASSET;
  });
  const [prevStep, setPrevStep] = useState<STEPS>(activeStep);
  const [visitedSteps, setVisitedSteps] = useState<Record<STEPS, boolean>>(
    () => ({ [activeStep]: true }) as Record<STEPS, boolean>,
  );

  const initialAnim: "from-bottom" | "from-right" =
    activeStep === STEPS.SET_SOURCE_ASSET ? "from-bottom" : "from-right";
  const [enterAnim, setEnterAnim] = useState<
    "from-bottom" | "from-right" | "from-left"
  >(initialAnim);

  const lastEmittedStep = useRef<STEPS | null>(null);
  const hasEmittedProcessing = useRef(false);
  const hasEmittedSuccess = useRef(false);
  // The submission status lives in the store, so it outlives this component.
  // A mount that finds a stale terminal status would report a stage the user
  // never reached, so wait until the status has been seen idle. The reset
  // this component dispatches on mount guarantees that happens.
  const hasSeenIdle = useRef(false);

  const goToStep = (
    next: STEPS,
    anim: "from-bottom" | "from-right" | "from-left" | "dismiss",
  ) => {
    setPrevStep(activeStep);
    setEnterAnim(anim === "dismiss" ? "from-bottom" : anim);
    setVisitedSteps((currentSteps) => ({
      ...currentSteps,
      [next]: true,
    }));
    setActiveStep(next);
  };

  useEffect(() => {
    dispatch(resetSubmission());
  }, [dispatch]);

  // Emit a screen-view metric only once per step transition.
  useEffect(() => {
    if (activeStep === lastEmittedStep.current) return;
    lastEmittedStep.current = activeStep;

    const screen = SEND_SCREEN_BY_STEP[activeStep];
    if (screen) {
      const { screen_name, ...props } = screen;
      emitScreenViewed(screen_name, props);
    }
  }, [activeStep]);

  // The in-flight submission and its terminal success are internal states of
  // the confirm screen rather than distinct steps/routes, so emit their
  // `screen.viewed` here as the submission status advances. Matches mobile's
  // `send_payment_processing` (step:"processing") and `send_payment_success`
  // (step:"success") so the send funnel stages stay joined cross-platform. Each
  // emits once per submission; reset when the status clears so a subsequent
  // send re-emits.
  useEffect(() => {
    if (!hasSeenIdle.current && submission.submitStatus !== ActionStatus.IDLE) {
      return;
    }
    if (submission.submitStatus === ActionStatus.PENDING) {
      if (!hasEmittedProcessing.current) {
        hasEmittedProcessing.current = true;
        emitScreenViewed("send_payment_processing", {
          flow: "send",
          step: "processing",
        });
      }
    } else if (submission.submitStatus === ActionStatus.SUCCESS) {
      if (!hasEmittedSuccess.current) {
        hasEmittedSuccess.current = true;
        emitScreenViewed("send_payment_success", {
          flow: "send",
          step: "success",
        });
      }
    } else if (
      submission.submitStatus === ActionStatus.IDLE ||
      submission.submitStatus === ActionStatus.ERROR
    ) {
      // Reset on ERROR as well as IDLE. A retry goes ERROR -> PENDING without
      // passing through IDLE (the user returns via goBack, which does not
      // reset the submission), so guarding on IDLE alone silently dropped
      // every retried attempt's `processing` stage.
      hasSeenIdle.current = true;
      hasEmittedProcessing.current = false;
      hasEmittedSuccess.current = false;
    }
  }, [submission.submitStatus]);

  // Handle query params and set defaults on mount
  // This is used to pre-populate the destination, asset and/or collectible data if they are provided in the query params.
  useSendQueryParams();

  // The steps copy store values into their forms when they mount, so they
  // render only after the effects above have reset the store and applied the
  // query params. Keep this effect below them.
  const [isReady, setIsReady] = useState(false);
  useEffect(() => {
    setIsReady(true);
  }, []);

  const renderStep = (step: STEPS) => {
    switch (step) {
      case STEPS.PAYMENT_CONFIRM: {
        let xdr = "";

        // based on the type of Send, we need to get the XDR from the appropriate simulation state
        if (isCollectible) {
          if (collectibleSimulationState.state === RequestState.SUCCESS) {
            xdr = collectibleSimulationState.data.transactionXdr;
          }
        } else {
          if (paymentSimulationState.state === RequestState.SUCCESS) {
            xdr = paymentSimulationState.data.transactionXdr;
          }
        }

        if (!xdr) {
          return (
            <View.Content hasNoTopPadding>
              <Notification
                variant="error"
                title={t("Failed to simulate transaction")}
              >
                {t(
                  "An unknown error has occurred while simulating this transaction.",
                )}
              </Notification>
            </View.Content>
          );
        }

        return (
          <TransactionConfirm
            xdr={xdr}
            goBack={() => goToStep(STEPS.AMOUNT, "dismiss")}
          />
        );
      }
      case STEPS.AMOUNT: {
        return (
          <SendAmount
            goBack={() => {
              closeSendFlow();
            }}
            goToNext={() => goToStep(STEPS.PAYMENT_CONFIRM, "from-bottom")}
            goToChooseDest={() => goToStep(STEPS.DESTINATION, "from-left")}
            goToChooseAsset={() =>
              goToStep(STEPS.SET_DESTINATION_ASSET, "from-bottom")
            }
            fetchSimulationData={
              isCollectible ? fetchCollectibleData : fetchPaymentData
            }
            simulationState={
              isCollectible
                ? collectibleSimulationState
                : paymentSimulationState
            }
            recommendedFee={recommendedFee}
            networkCongestion={networkCongestion}
          />
        );
      }
      case STEPS.SET_SOURCE_ASSET: {
        return (
          <SendDestinationAsset
            goBack={() => closeSendFlow()}
            goToNext={() => goToStep(STEPS.DESTINATION, "from-right")}
          />
        );
      }
      case STEPS.SET_DESTINATION_ASSET: {
        return (
          <SendDestinationAsset
            goBack={() => goToStep(STEPS.AMOUNT, "dismiss")}
            goToNext={() => goToStep(STEPS.AMOUNT, "dismiss")}
          />
        );
      }
      default:
      case STEPS.DESTINATION: {
        const fromAmount = prevStep === STEPS.AMOUNT;
        return (
          <SendTo
            goBack={() => {
              if (fromAmount) {
                goToStep(STEPS.AMOUNT, "dismiss");
              } else if (prevStep === STEPS.SET_SOURCE_ASSET) {
                goToStep(STEPS.SET_SOURCE_ASSET, "from-left");
              } else {
                closeSendFlow();
              }
            }}
            goToNext={() =>
              goToStep(STEPS.AMOUNT, fromAmount ? "dismiss" : "from-right")
            }
          />
        );
      }
    }
  };

  return (
    <div className="Send">
      {(Object.values(STEPS) as STEPS[]).map((step) => {
        if (!isReady || !visitedSteps[step]) {
          return null;
        }

        const isActive = activeStep === step;

        return (
          <div
            key={step}
            className={`Send__step ${
              isActive ? `Send__step--${enterAnim}` : "Send__step--hidden"
            }`}
            aria-hidden={!isActive}
          >
            {renderStep(step)}
          </div>
        );
      })}
    </div>
  );
};
