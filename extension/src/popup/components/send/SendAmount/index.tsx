import React, { useState, useEffect, useRef } from "react";
import { useDispatch, useSelector } from "react-redux";
import { Navigate, useLocation } from "react-router-dom";
import BigNumber from "bignumber.js";
import { useFormik } from "formik";
import { Button, Icon, Notification } from "@stellar/design-system";
import { useTranslation } from "react-i18next";

import { View } from "popup/basics/layout/View";
import { METRIC_NAMES } from "popup/constants/metricsNames";
import { AppDispatch } from "popup/App";
import { isNativeAssetId } from "@shared/helpers/assetIdentity";
import {
  getAssetFromCanonical,
  isContractDestination,
  isMainnet,
  isMuxedAccount,
  isMuxedContract,
} from "helpers/stellar";
import { useReviewSettingsHandoff } from "popup/helpers/useReviewSettingsHandoff";
import { NetworkCongestion } from "popup/helpers/useNetworkFees";
import { emitMetric, emitScreenViewed } from "helpers/metrics";
import {
  emitSigningRejected,
  SigningKind,
  SigningSource,
} from "popup/metrics/signing";
import { trackSendFeeBreakdownOpened } from "popup/metrics/send";
import {
  getAssetDecimals,
  getAvailableBalance,
  getContractIdFromTransactionData,
} from "popup/helpers/soroban";
import { SubviewHeader } from "popup/components/SubviewHeader";
import { getAvailableBalanceFontSizePx } from "popup/components/amount/fontScale";
import {
  NO_FIAT_VALUE,
  cleanAmount,
  formatAmount,
  getValidBigNumber,
  isValidPositiveAmount,
  normalizeNumericString,
  roundUsdValue,
} from "popup/helpers/formatters";
import {
  transactionSubmissionSelector,
  saveAmount,
  saveAsset,
  saveIsToken,
  saveMemoAndType,
  saveTransactionFee,
  saveManualTransactionFee,
  saveTransactionTimeout,
  saveAmountUsd,
} from "popup/ducks/transactionSubmission";
import { Loading } from "popup/components/Loading";
import { TX_SEND_MAX } from "popup/constants/transaction";
import { getBalanceByAsset, getBalanceByKey } from "popup/helpers/balance";

import { RequestState, State } from "constants/request";
import { closeWindow, openTab } from "popup/helpers/navigate";
import { newTabHref } from "helpers/urls";
import { AMOUNT_ERROR, InputType } from "helpers/transaction";
import { reRouteOnboarding } from "popup/helpers/route";
import { EditSettings } from "popup/components/InternalTransaction/EditSettings";
import {
  FeesPane,
  buildFeesPaneTotal,
} from "popup/components/InternalTransaction/FeesPane";
import { EditMemo } from "popup/components/InternalTransaction/EditMemo";
import { ReviewTx } from "popup/components/InternalTransaction/ReviewTransaction";
import { AddressTile } from "popup/components/send/AddressTile";
import { SelectedCollectible } from "popup/components/sendCollectible/SelectedCollectible";

import { AppDataType } from "helpers/hooks/useGetAppData";
import { useGetSendAmountData } from "./hooks/useSendAmountData";
import { SimulateTxData, SimulateResult } from "./hooks/useSimulateTxData";
import { SheetLayout } from "popup/components/SheetLayout";
import { SlideupModal } from "popup/components/SlideupModal";
import { MemoEditingContext } from "popup/constants/send-payment";
import { AmountCard } from "popup/components/amount/AmountCard";
import { PercentageButtons } from "popup/components/amount/PercentageButtons";
import { getPercentageAmount } from "popup/components/amount/helpers/percentageAmount";
import {
  DEFAULT_AMOUNT,
  DEFAULT_AMOUNT_USD,
} from "popup/components/amount/constants";
import {
  checkIsMuxedSupported,
  getMemoDisabledState,
} from "helpers/muxedAddress";
import { captureException } from "@sentry/browser";
import { settingsNetworkDetailsSelector } from "popup/ducks/settings";

import "../styles.scss";

export const SendAmount = ({
  goBack,
  goToNext,
  goToChooseDest,
  goToChooseAsset,
  simulationState,
  fetchSimulationData,
  networkCongestion,
  recommendedFee,
}: {
  goBack: () => void;
  goToNext: () => void;
  goToChooseDest: () => void;
  goToChooseAsset: () => void;
  simulationState: State<SimulateTxData, string>;
  fetchSimulationData: () => Promise<SimulateResult>;
  networkCongestion: NetworkCongestion;
  recommendedFee: string;
}) => {
  const { t } = useTranslation();
  const location = useLocation();
  const dispatch = useDispatch<AppDispatch>();
  const { transactionData } = useSelector(transactionSubmissionSelector);
  const networkDetails = useSelector(settingsNetworkDetailsSelector);
  const {
    amount,
    amountUsd,
    asset,
    destination,
    destinationAsset,
    federationAddress,
    recipientName,
    isToken,
    transactionFee,
    isCollectible,
    collectibleData,
    manualTransactionFee,
  } = transactionData;
  const fee = transactionFee || recommendedFee;

  // Persist the last-known inclusion fee across re-simulations so the
  // EditSettings input never jumps back to the total fee while LOADING
  // (the request reducer sets data: null on FETCH_DATA_START).
  const lastInclusionFeeRef = useRef<string | null>(null);
  useEffect(() => {
    if (
      simulationState.state === RequestState.SUCCESS &&
      simulationState.data?.inclusionFee
    ) {
      lastInclusionFeeRef.current = simulationState.data.inclusionFee;
    }
  }, [simulationState.state, simulationState.data?.inclusionFee]);

  // Tracks the fee the user explicitly saved via EditSettings this session.
  // Once set, re-simulations no longer overwrite the displayed inclusion fee,
  // mirroring the mobile hasManuallyChanged pattern.
  // Initialized from Redux so the value survives SendAmount unmount/remount
  // (e.g. when the user navigates to pick a recipient address and returns).
  const hasManuallySetFeeRef = useRef<string | null>(manualTransactionFee);

  // For Soroban: prefer the user's manually-saved fee, then the last simulated
  // inclusion fee (base fee only).  For classic: use the current total fee.
  const editSettingsFee =
    isToken || isCollectible
      ? (hasManuallySetFeeRef.current ??
        lastInclusionFeeRef.current ??
        recommendedFee)
      : fee;

  // Holds the fee the user has typed but not yet saved.  Survives the
  // EditSettings unmount that occurs when the fees pane opens so that the
  // input re-initialises to the draft value on return.
  const [draftFeeForDisplay, setDraftFeeForDisplay] = React.useState<
    string | null
  >(null);
  const feeForFeesPane =
    draftFeeForDisplay !== null && draftFeeForDisplay.trim()
      ? draftFeeForDisplay
      : editSettingsFee;

  const { state: sendAmountData, fetchData } = useGetSendAmountData(
    {
      showHidden: false,
      includeIcons: true,
    },
    destination,
  );

  // Tracks the dest+asset pair that simulation was last triggered for, so we
  // can detect changes and re-simulate without watching simulationState.data.
  const simulationDataRef = useRef({ destination: "", asset: "" });

  const [inputType, setInputType] = useState<InputType>("crypto");
  const [isEditingMemo, setIsEditingMemo] = React.useState(false);
  const [isEditingSettings, setIsEditingSettings] = React.useState(false);
  const [isShowingFeesPane, setIsShowingFeesPane] = React.useState(false);
  const [isReviewingTx, setIsReviewingTx] = React.useState(false);
  // True while the review is open, so closing it can be told apart from the
  // first render. True once the user approves, or leaves to edit the memo,
  // so neither is reported as a rejection.
  const wasReviewingRef = useRef(false);
  const skipRejectionRef = useRef(false);
  const { openSettingsFromReview, closeSettings, returnToReview } =
    useReviewSettingsHandoff({
      setIsReviewingTx,
      setIsEditingSettings,
      skipRejectionRef,
    });

  /**
   * Reports the review stages: the `confirm` stage when the review opens, and
   * a rejection when the user leaves it without approving.
   *
   * Keyed on the review's open state rather than the Cancel button, because
   * the user can also leave through the modal's backdrop, and that never
   * reaches a button handler.
   */
  useEffect(() => {
    if (isReviewingTx) {
      wasReviewingRef.current = true;
      skipRejectionRef.current = false;
      emitScreenViewed("send_payment_confirm", {
        flow: "send",
        step: "confirm",
      });
      return;
    }
    if (!wasReviewingRef.current) {
      return;
    }
    wasReviewingRef.current = false;
    if (skipRejectionRef.current) {
      return;
    }
    emitSigningRejected(SigningKind.Transaction, {
      source: SigningSource.Internal,
    });
  }, [isReviewingTx]);
  const [contractSupportsMuxed, setContractSupportsMuxed] = React.useState<
    boolean | null
  >(null);

  // Get contract ID for custom tokens - must be before conditional returns
  const contractId = React.useMemo(
    () =>
      getContractIdFromTransactionData({
        isCollectible,
        collectionAddress: collectibleData.collectionAddress,
        isToken,
        asset,
        networkDetails,
      }),
    [
      isToken,
      isCollectible,
      asset,
      collectibleData.collectionAddress,
      networkDetails,
    ],
  );

  // Check if recipient is muxed - must be before conditional returns
  const isRecipientMuxed = React.useMemo(
    () => (destination ? isMuxedAccount(destination) : false),
    [destination],
  );

  // Check if contract supports muxed addresses (Soroban mux support) for all custom tokens
  // Tokens without Soroban mux support don't support memo at all (neither G nor M addresses)
  // Tokens with Soroban mux support allow memo for G addresses, but memo is encoded in M addresses
  // Must be before conditional returns
  React.useEffect(() => {
    let isMounted = true;

    const checkContract = async () => {
      if (
        (!isToken && !isCollectible) ||
        !destination ||
        !contractId ||
        !networkDetails
      ) {
        setContractSupportsMuxed(null);
        return;
      }

      try {
        const supportsMuxed = await checkIsMuxedSupported({
          contractId,
          networkDetails,
        });
        if (isMounted) {
          setContractSupportsMuxed(supportsMuxed);
        }
      } catch (error) {
        // On error, assume no support for safety
        captureException(error, {
          extra: {
            message: "Error checking contract muxed support",
          },
        });
        if (isMounted) {
          setContractSupportsMuxed(false);
        }
      }
    };

    checkContract();

    return () => {
      isMounted = false;
    };
  }, [isToken, isCollectible, destination, contractId, networkDetails]);

  // Get memo disabled state using the helper
  const memoDisabledState = React.useMemo(() => {
    if (!destination) {
      return { isMemoDisabled: false, memoDisabledMessage: undefined };
    }
    return getMemoDisabledState({
      targetAddress: destination,
      contractId,
      contractSupportsMuxed,
      networkDetails,
      t,
    });
  }, [destination, contractId, contractSupportsMuxed, networkDetails, t]);

  const { isMemoDisabled, memoDisabledMessage } = memoDisabledState;

  // Determine if contract doesn't support muxed (without Soroban mux support) - transaction should be disabled
  const isMuxedAddressWithoutMemoSupport = React.useMemo(
    () =>
      isRecipientMuxed &&
      (isToken || isCollectible) &&
      contractSupportsMuxed === false,
    [isRecipientMuxed, isToken, isCollectible, contractSupportsMuxed],
  );

  // A W address (CAP-84) is only valid as the `to` of a Stellar Asset Contract
  // transfer. Native and classic assets are sent through their SAC; custom
  // tokens and collectibles are not SACs, so a W destination is blocked.
  const isMuxedContractWithoutSupport = React.useMemo(
    () =>
      !!destination &&
      isMuxedContract(destination) &&
      (isToken || isCollectible),
    [destination, isToken, isCollectible],
  );

  // The asset cannot be sent to this muxed recipient. The banner already says
  // so; skip the simulation, which would only fail on the backend.
  const isRecipientUnsupported =
    isMuxedAddressWithoutMemoSupport || isMuxedContractWithoutSupport;

  // Same rule as the simulation: any contract destination makes this a
  // Soroban transfer, whatever the asset, so the fee breakdown must match.
  const isSorobanSend =
    isToken || isCollectible || isContractDestination(destination);

  const [memoEditingContext, setMemoEditingContext] =
    React.useState<MemoEditingContext | null>(null);

  const handlePaymentContinue = async () => {
    // The crypto amount is the committed source of truth in both display modes
    // (the fiat input keeps it in sync).
    const nextAmount = formik.values.amount;

    if (!isValidPositiveAmount(nextAmount)) {
      return;
    }

    dispatch(saveAmount(normalizeNumericString(nextAmount)));
    await handleContinue();
  };

  const handleContinue = async () => {
    if (isRecipientUnsupported) {
      return;
    }
    if (isToken || isCollectible) {
      // Reset to the inclusion fee before re-simulating. After a prior
      // simulation, saveTransactionFee stored the TOTAL (inclusion + resource).
      // Without this reset that total would be used as baseFee on the next run,
      // inflating both inclusionFee and recommendedFee.  Prefer any fee the
      // user explicitly saved via EditSettings over the simulated base fee.
      dispatch(
        saveTransactionFee(
          hasManuallySetFeeRef.current ??
            lastInclusionFeeRef.current ??
            recommendedFee,
        ),
      );
    } else if (!transactionFee) {
      dispatch(saveTransactionFee(fee));
    }
    const simResult = await fetchSimulationData();
    // For Soroban, only open the review modal on success — on failure the fee
    // display shows the error state and the user can retry.
    // For classic sends, always proceed to review: ReviewTx already handles the
    // error UI for RequestState.ERROR, so blocking navigation would leave the
    // user with no feedback path.
    // Note: for Soroban, fetchSimulationData internally dispatches
    // saveTransactionFee again with the simulated total fee. The dispatch
    // above resets to the inclusion fee so the simulation starts from a clean
    // base; the one inside fetchSimulationData overwrites it with the result.
    if (simResult.ok || (!isToken && !isCollectible)) {
      setIsReviewingTx(true);
    }
  };

  const validate = (values: { amount: string }) => {
    const cleanedValue = normalizeNumericString(values.amount);

    if (
      cleanedValue.indexOf(".") !== -1 &&
      cleanedValue.split(".")[1].length > 7
    ) {
      return { amount: AMOUNT_ERROR.DEC_MAX };
    }
    if (
      cleanedValue &&
      cleanedValue !== "." &&
      new BigNumber(cleanedValue).gt(new BigNumber(TX_SEND_MAX))
    ) {
      return { amount: AMOUNT_ERROR.SEND_MAX };
    }
    return {};
  };

  const formik = useFormik({
    initialValues: { amount, amountUsd: amountUsd, asset, destinationAsset },
    onSubmit: handlePaymentContinue,
    validate,
    enableReinitialize: true,
    validateOnChange: true,
  });

  // Whether saving a memo or fee may rebuild the XDR now. Classic sends build
  // Operation.payment, which throws in stellar-base on an amount Continue
  // would also reject: "0" before the user types one, or above TX_SEND_MAX.
  // Soroban sends simulate with "0" by design (the fee display needs it), so
  // they always rebuild.
  const canRebuildTx =
    isSorobanSend ||
    (isValidPositiveAmount(amount) && !validate({ amount }).amount);

  const srcAsset = getAssetFromCanonical(asset);
  const parsedSourceAsset = getAssetFromCanonical(formik.values.asset);
  const isLoading =
    sendAmountData.state === RequestState.IDLE ||
    sendAmountData.state === RequestState.LOADING;

  useEffect(() => {
    const getData = async () => {
      await fetchData();
    };
    getData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    formik.setValues({
      amount,
      amountUsd,
      asset,
      destinationAsset,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asset, destinationAsset]);

  // The amount field limits decimals only while the user types, so an amount
  // prefilled from the URL can have more than the token allows. The token's
  // decimals are known once the balances load.
  const hasTooManyDecimals =
    !isCollectible &&
    sendAmountData.state === RequestState.SUCCESS &&
    sendAmountData.data?.type === AppDataType.RESOLVED &&
    (getValidBigNumber(amount)?.decimalPlaces() ?? 0) >
      getAssetDecimals(asset, sendAmountData.data.userBalances, isToken);

  useEffect(() => {
    if (hasTooManyDecimals) {
      dispatch(saveAmount(DEFAULT_AMOUNT));
    }
  }, [dispatch, hasTooManyDecimals]);

  // Soroban: re-simulate whenever destination or asset changes (and on first
  // mount if both are ready). simulationDataRef tracks what was last simulated so
  // we detect genuine changes without watching simulationState.data.
  // simulationState.state is also a dependency so that if a change arrives while
  // a simulation is already in-flight, we re-evaluate once it settles and trigger
  // a new simulation if the inputs have since diverged.
  useEffect(() => {
    if (!(isToken || isCollectible)) return;
    if (!destination) return;
    if (isRecipientUnsupported) return;
    // Wait until the amount has been checked against the token's decimals.
    // The simulation fails on one with too many, and clearing the amount
    // afterwards would not run it again.
    if (isLoading || hasTooManyDecimals) return;
    // Don't stack concurrent simulations.
    if (simulationState.state === RequestState.LOADING) return;

    const destChanged = simulationDataRef.current.destination !== destination;
    const assetChanged = simulationDataRef.current.asset !== asset;

    if (destChanged || assetChanged) {
      // Reset to inclusion fee before re-simulating so total fee from a prior
      // simulation isn't used as baseFee (which would inflate the result).
      // Prefer the user's manually-saved fee if present.
      if (isToken || isCollectible) {
        dispatch(
          saveTransactionFee(
            hasManuallySetFeeRef.current ??
              lastInclusionFeeRef.current ??
              recommendedFee,
          ),
        );
      }
      simulationDataRef.current = { destination, asset };
      fetchSimulationData();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    destination,
    asset,
    isToken,
    isCollectible,
    isRecipientUnsupported,
    isLoading,
    hasTooManyDecimals,
    simulationState.state,
  ]);

  // If the user was in fiat mode and current asset no longer has a USD price,
  // force back to crypto mode so the input is still operable.
  useEffect(() => {
    if (
      inputType === "fiat" &&
      sendAmountData.state === RequestState.SUCCESS &&
      sendAmountData.data?.type === AppDataType.RESOLVED
    ) {
      const currentAssetPrice =
        sendAmountData.data.tokenPrices?.[asset]?.currentPrice;
      if (!currentAssetPrice) {
        setInputType("crypto");
      }
    }
  }, [inputType, sendAmountData.state, sendAmountData.data, asset]);

  const getAmountFontSize = () => {
    const currentValue =
      inputType === "fiat" ? formik.values.amountUsd : formik.values.amount;
    const digitsLength = currentValue.replace(/[^0-9]/g, "").length;

    if (digitsLength <= 6) {
      return "lg";
    }
    if (digitsLength <= 10) {
      return "med";
    }
    if (digitsLength <= 13) {
      return "small";
    }
    return "xsmall";
  };

  if (isLoading) {
    return <Loading />;
  }

  if (sendAmountData.state === RequestState.ERROR) {
    return (
      <div
        className="SendAmount__fetch-fail"
        data-testid="send-amount-fetch-fail"
      >
        <Notification variant="error" title={t("Failed to load send data.")}>
          {t("Your send data could not be fetched at this time.")}
        </Notification>
      </div>
    );
  }

  if (sendAmountData.data?.type === AppDataType.REROUTE) {
    if (sendAmountData.data.shouldOpenTab) {
      openTab(newTabHref(sendAmountData.data.routeTarget));
      closeWindow();
    }
    return (
      <Navigate
        to={`${sendAmountData.data.routeTarget}${location.search}`}
        state={{ from: location }}
        replace
      />
    );
  }

  const data = sendAmountData.data;

  reRouteOnboarding({
    type: data.type,
    applicationState: data.applicationState,
    state: sendAmountData.state,
  });

  const sendData = data;
  const assetIcon = sendData.icons[asset];

  // Use getBalanceByKey for tokens (contract ID), getBalanceByAsset for classic assets
  const assetBalance =
    isToken && contractId
      ? getBalanceByKey(
          contractId,
          sendData.userBalances.balances,
          networkDetails,
        )
      : getBalanceByAsset(srcAsset, sendData.userBalances.balances);
  const prices = sendData.tokenPrices;
  const assetPrice = prices[asset] && prices[asset].currentPrice;
  const assetDecimals = getAssetDecimals(asset, sendData.userBalances, isToken);
  const amountBigNumber = getValidBigNumber(formik.values.amount);
  const priceValueUsd = assetPrice
    ? amountBigNumber
      ? `${formatAmount(
          roundUsdValue(
            new BigNumber(assetPrice).multipliedBy(amountBigNumber).toString(),
          ),
        )}`
      : null
    : null;
  const supportsUsd = isMainnet(data.networkDetails) && assetPrice;

  const availableBalance = getAvailableBalance({
    assetCanonical: asset,
    balances: sendData.userBalances.balances,
    recommendedFee: fee,
  });
  const displayTotal =
    assetBalance && "decimals" in assetBalance
      ? availableBalance
      : formatAmount(availableBalance);

  const availableBalanceText = `${displayTotal} ${parsedSourceAsset.code} ${t("available")}`;
  const availableBalanceFontSize =
    getAvailableBalanceFontSizePx(availableBalanceText);

  const goBackAction = () => {
    dispatch(saveAsset("native"));
    dispatch(saveIsToken(false));
    dispatch(saveAmount(DEFAULT_AMOUNT));
    dispatch(saveAmountUsd(DEFAULT_AMOUNT_USD));
    // Clear any manually-saved fee so the next send session always starts from
    // the simulated base fee rather than a stale override.
    dispatch(saveTransactionFee(""));
    dispatch(saveManualTransactionFee(null));
    goBack();
  };
  const goToChooseAssetAction = () => {
    // Changing the asset may switch between Soroban and classic (or a different
    // token), so any manually-saved fee from the prior asset should not carry
    // over.  Clear it here before navigating so post-remount the fee is derived
    // freshly from the new asset's simulation.
    dispatch(saveTransactionFee(""));
    dispatch(saveManualTransactionFee(null));
    hasManuallySetFeeRef.current = null;
    lastInclusionFeeRef.current = null;
    goToChooseAsset();
  };

  // The crypto amount is the source of truth in both display modes, so compare
  // it directly against the available balance.
  const isAmountTooHigh = Boolean(
    amountBigNumber?.gt(new BigNumber(availableBalance)),
  );

  const isAmountInputValid =
    inputType === "crypto"
      ? isValidPositiveAmount(formik.values.amount)
      : isValidPositiveAmount(formik.values.amountUsd) &&
        isValidPositiveAmount(formik.values.amount);

  const handlePercentage = (pct: number) => {
    if (pct === 100) {
      emitMetric(METRIC_NAMES.paymentMaxAmountSelected);
    }

    // Always a fraction of the crypto available balance, so the committed
    // amount is identical in crypto and fiat display. In fiat mode the fiat
    // field mirrors it (rounded to cents) for display only.
    const pctAmount = getPercentageAmount({
      availableBalance: cleanAmount(availableBalance),
      pct,
      decimals: assetDecimals,
    });
    formik.setFieldValue("amount", pctAmount);
    dispatch(saveAmount(pctAmount));
    if (inputType === "fiat" && assetPrice) {
      const pctUsd = formatAmount(
        roundUsdValue(
          new BigNumber(assetPrice).multipliedBy(pctAmount).toString(),
        ),
      );
      formik.setFieldValue("amountUsd", pctUsd);
      dispatch(saveAmountUsd(pctUsd));
    }
  };

  const closeSendSettings = () => {
    setDraftFeeForDisplay(null);
    closeSettings();
  };

  return (
    <React.Fragment>
      <SubviewHeader
        title={<span>{t("Send")}</span>}
        hasBackButton
        customBackAction={goBackAction}
        customBackIcon={<Icon.X />}
      />
      <View.Content
        hasNoTopPadding={isCollectible}
        contentFooter={
          <div className="SendAmount__btn-continue">
            <div className="SendAmount__settings-row">
              <div className="SendAmount__settings-fee-display">
                <span className="SendAmount__settings-fee-display__label">
                  {t("Fee")}:
                </span>
                <span data-testid="send-amount-fee-display">
                  {(isToken || isCollectible) &&
                  simulationState.state === RequestState.ERROR
                    ? t("Fee unavailable")
                    : (isToken || isCollectible) &&
                        simulationState.state === RequestState.LOADING
                      ? t("Calculating...")
                      : `${fee} ${t("XLM")}`}
                </span>
              </div>
              <div className="SendAmount__settings-row">
                <Button
                  data-testid="send-amount-btn-memo"
                  size="md"
                  isRounded
                  variant="tertiary"
                  onClick={() => {
                    setMemoEditingContext(MemoEditingContext.SendPayment);
                    setIsEditingMemo(true);
                  }}
                  icon={<Icon.File02 />}
                  iconPosition="left"
                >
                  {t("Memo")}
                </Button>
                <Button
                  data-testid="send-amount-btn-fee"
                  size="md"
                  isRounded
                  variant="tertiary"
                  aria-label={t("Send settings")}
                  onClick={() => {
                    setIsEditingSettings(true);
                    if (
                      (isToken || isCollectible) &&
                      destination &&
                      simulationState.state !== RequestState.SUCCESS &&
                      simulationState.state !== RequestState.LOADING
                    ) {
                      fetchSimulationData();
                    }
                  }}
                >
                  <Icon.Settings01 />
                </Button>
              </div>
            </div>
            {isCollectible ? (
              <>
                {(isToken || isCollectible) &&
                simulationState.state === RequestState.ERROR ? (
                  <Notification
                    variant="error"
                    icon={<Icon.AlertCircle />}
                    title={t("Failed to fetch your transaction details")}
                  >
                    {simulationState.error}
                  </Notification>
                ) : null}
                <Button
                  size="lg"
                  disabled={
                    !destination ||
                    isMuxedAddressWithoutMemoSupport ||
                    isMuxedContractWithoutSupport ||
                    simulationState.state === RequestState.ERROR
                  }
                  isLoading={simulationState.state === RequestState.LOADING}
                  data-testid="send-collectible-btn-continue"
                  isFullWidth
                  isRounded
                  variant="secondary"
                  onClick={handleContinue}
                >
                  {t("Review Send")}
                </Button>
              </>
            ) : (
              <>
                {(isToken || isCollectible) &&
                simulationState.state === RequestState.ERROR ? (
                  <Notification
                    variant="error"
                    icon={<Icon.AlertCircle />}
                    title={t("Failed to fetch your transaction details")}
                  >
                    {simulationState.error}
                  </Notification>
                ) : null}
                <Button
                  size="lg"
                  disabled={
                    !destination ||
                    !isAmountInputValid ||
                    isAmountTooHigh ||
                    isMuxedAddressWithoutMemoSupport ||
                    isMuxedContractWithoutSupport ||
                    ((isToken || isCollectible) &&
                      simulationState.state === RequestState.ERROR)
                  }
                  isLoading={simulationState.state === RequestState.LOADING}
                  data-testid="send-amount-btn-continue"
                  isFullWidth
                  isRounded
                  variant="secondary"
                  onClick={(e) => {
                    e.preventDefault();
                    formik.submitForm();
                  }}
                >
                  {!isAmountInputValid
                    ? t("Enter an amount")
                    : t("Review Send")}
                </Button>
              </>
            )}
          </div>
        }
      >
        <div className="SendAmount">
          {(isMuxedAddressWithoutMemoSupport ||
            isMuxedContractWithoutSupport) && (
            <div
              className="SendAmount__warning-banner"
              data-testid="send-amount-muxed-banner"
            >
              <Notification
                variant="error"
                icon={<Icon.AlertCircle />}
                title={t("Muxed address not supported")}
              >
                {isMuxedContractWithoutSupport
                  ? t(
                      "This token does not support muxed contract address (W-) as a target destination.",
                    )
                  : t(
                      "This token does not support muxed address (M-) as a target destination.",
                    )}
              </Notification>
            </div>
          )}
          <div className="SendAmount__content">
            {transactionData.isCollectible ? (
              <div className="SendAmount__collectible-display">
                <SelectedCollectible goToChooseDest={goToChooseDest} />
              </div>
            ) : (
              <form>
                <div className="SendAmount__simplebar__content">
                  {/* Recipient at TOP */}
                  <AddressTile
                    address={destination}
                    federationAddress={federationAddress}
                    recipientName={recipientName}
                    onClick={goToChooseDest}
                  />

                  {/* Amount card */}
                  <AmountCard
                    label={t("Sending")}
                    availableBalanceText={availableBalanceText}
                    availableBalanceFontSizePx={availableBalanceFontSize}
                    inputType={inputType}
                    amount={formik.values.amount}
                    amountUsd={formik.values.amountUsd}
                    amountFontSizeClass={getAmountFontSize()}
                    assetCode={parsedSourceAsset.code}
                    assetIcon={assetIcon}
                    assetIcons={
                      !isNativeAssetId(asset) ? { [asset]: assetIcon } : {}
                    }
                    assetIssuerKey={srcAsset.issuer}
                    supportsUsd={Boolean(supportsUsd)}
                    fiatLineText={
                      inputType === "crypto"
                        ? assetPrice
                          ? `$${priceValueUsd || "0.00"}`
                          : NO_FIAT_VALUE
                        : `${formatAmount(formik.values.amount || "0")} ${parsedSourceAsset.code}`
                    }
                    isAmountTooHigh={isAmountTooHigh}
                    maxSpendableText={displayTotal}
                    cryptoDecimals={getAssetDecimals(
                      asset,
                      sendData.userBalances,
                      isToken,
                    )}
                    onAmountChange={({ amount: newAmount }) => {
                      formik.setFieldValue("amount", newAmount);
                      dispatch(saveAmount(newAmount));
                    }}
                    onAmountUsdChange={({ amount: newAmount }) => {
                      formik.setFieldValue("amountUsd", newAmount);
                      dispatch(saveAmountUsd(newAmount));
                      // Keep the crypto amount (the committed source of truth)
                      // in sync with the fiat input.
                      const crypto = assetPrice
                        ? new BigNumber(cleanAmount(newAmount || "0"))
                            .dividedBy(assetPrice)
                            .decimalPlaces(assetDecimals)
                            .toString()
                        : "0";
                      formik.setFieldValue("amount", crypto);
                      dispatch(saveAmount(crypto));
                    }}
                    onToggleInputType={() => {
                      const newInputType =
                        inputType === "crypto" ? "fiat" : "crypto";
                      // Switching to fiat seeds the fiat field from the current
                      // crypto amount. Switching to crypto leaves the amount
                      // untouched — it's already the source of truth, so
                      // re-deriving it from the rounded fiat value would drift.
                      if (newInputType === "fiat") {
                        const raw = priceValueUsd ?? "0";
                        const converted = raw === "0.00" ? "0" : raw;
                        dispatch(saveAmountUsd(converted));
                        formik.setFieldValue("amountUsd", converted);
                      }
                      setInputType(newInputType);
                    }}
                    onSelectAsset={goToChooseAssetAction}
                  />

                  {/* Percentage buttons */}
                  <PercentageButtons onSelect={handlePercentage} />
                </div>
              </form>
            )}
          </div>
        </div>
      </View.Content>
      <SlideupModal
        isModalOpen={isEditingMemo}
        setIsModalOpen={() => {
          setIsEditingMemo(false);
          // Reopen review sheet if user came from review flow
          if (memoEditingContext === MemoEditingContext.Review) {
            setIsReviewingTx(true);
          }
          setMemoEditingContext(null);
        }}
        ariaLabel={t("Memo")}
      >
        {isEditingMemo ? (
          <EditMemo
            memo={transactionData.memo || ""}
            memoType={transactionData.memoType}
            onClose={() => {
              setIsEditingMemo(false);
              // Reopen review sheet if user came from review flow
              if (memoEditingContext === MemoEditingContext.Review) {
                setIsReviewingTx(true);
              }
              setMemoEditingContext(null);
            }}
            onSubmit={async ({ memo }: { memo: string }) => {
              dispatch(saveMemoAndType({ memo, memoType: "" }));
              setIsEditingMemo(false);
              // Regenerate the XDR with the new memo (fetchData reads the memo
              // from Redux). Skipped while the amount is one that the build would
              // reject; Continue rebuilds before review anyway.
              if (canRebuildTx) {
                await fetchSimulationData();
              }
              // Reopen review sheet after memo is saved and XDR is regenerated only if user came from review flow
              if (memoEditingContext === MemoEditingContext.Review) {
                setIsReviewingTx(true);
                setMemoEditingContext(null);
              }
            }}
            disabled={isMemoDisabled}
            disabledMessage={memoDisabledMessage}
          />
        ) : (
          <></>
        )}
      </SlideupModal>
      <SlideupModal
        isModalOpen={isEditingSettings && !isShowingFeesPane}
        setIsModalOpen={closeSendSettings}
        ariaLabel={t("Settings")}
      >
        {isEditingSettings ? (
          <EditSettings
            fee={draftFeeForDisplay ?? editSettingsFee}
            defaultFee={recommendedFee}
            timeout={transactionData.transactionTimeout}
            congestion={networkCongestion}
            isSoroban={isSorobanSend}
            onFeeChange={(v) => {
              setDraftFeeForDisplay(v);
            }}
            onClose={closeSendSettings}
            onShowFeesInfo={(currentDraftFee) => {
              trackSendFeeBreakdownOpened("settings");
              setDraftFeeForDisplay(currentDraftFee);
              setIsShowingFeesPane(true);
            }}
            onSubmit={async ({
              fee,
              timeout,
            }: {
              fee: string;
              timeout: number;
            }) => {
              const nextFee = fee.trim() || editSettingsFee;
              dispatch(saveTransactionFee(nextFee));
              dispatch(saveTransactionTimeout(timeout));
              hasManuallySetFeeRef.current = nextFee;
              dispatch(saveManualTransactionFee(nextFee));
              setIsEditingSettings(false);
              setDraftFeeForDisplay(null);
              // Rebuild the XDR with the new fee before the review comes back,
              // so Confirm never submits the old one.
              if (destination && canRebuildTx) {
                await fetchSimulationData();
              }
              returnToReview();
            }}
          />
        ) : (
          <></>
        )}
      </SlideupModal>
      {/* Mounted unconditionally, with only the contents gated -- as the review
          sheet below already is. An unmount on close would cut the slide-out
          off, since SlideupModal reports the close as it starts. */}
      <SlideupModal
        setIsModalOpen={() => {
          setIsShowingFeesPane(false);
          setIsEditingSettings(true);
        }}
        isModalOpen={isShowingFeesPane}
        ariaLabel={t("Fees")}
      >
        {isShowingFeesPane ? (
          <SheetLayout>
            <FeesPane
              fee={buildFeesPaneTotal(
                feeForFeesPane,
                simulationState.state === RequestState.ERROR
                  ? undefined
                  : simulationState.data?.resourceFee,
              )}
              simulationState={simulationState}
              isSoroban={isSorobanSend}
              onClose={() => {
                setIsShowingFeesPane(false);
                setIsEditingSettings(true);
              }}
            />
          </SheetLayout>
        ) : (
          <></>
        )}
      </SlideupModal>
      <SlideupModal
        setIsModalOpen={() => setIsReviewingTx(false)}
        isModalOpen={isReviewingTx}
        ariaLabel={t("Review send")}
      >
        {isReviewingTx ? (
          <ReviewTx
            assetIcon={assetIcon}
            fee={fee}
            networkDetails={data.networkDetails}
            onCancel={() => setIsReviewingTx(false)}
            onConfirm={() => {
              skipRejectionRef.current = true;
              goToNext();
            }}
            onEditSettings={openSettingsFromReview}
            onAddMemo={() => {
              // Leaving to edit the memo is not a decision on the transaction.
              skipRejectionRef.current = true;
              setIsReviewingTx(false);
              setMemoEditingContext(MemoEditingContext.Review);
              setIsEditingMemo(true);
            }}
            sendAmount={amount}
            // Show the same fiat figure the amount screen displayed: the
            // entered dollars in fiat mode, the computed USD of the crypto
            // amount in crypto mode.
            sendPriceUsd={
              inputType === "fiat" ? formik.values.amountUsd : priceValueUsd
            }
            simulationState={simulationState}
            srcAsset={asset}
            title={t("You are sending")}
            sheetTitle={t("Review send")}
          />
        ) : (
          <></>
        )}
      </SlideupModal>
    </React.Fragment>
  );
};
