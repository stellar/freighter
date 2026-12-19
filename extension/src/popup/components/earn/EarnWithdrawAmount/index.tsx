import React, { useEffect, useRef, useState } from "react";
import BigNumber from "bignumber.js";
import {
  Button,
  Icon,
  Loader,
  Notification,
  Text,
} from "@stellar/design-system";
import { useTranslation } from "react-i18next";
import { useDispatch, useSelector } from "react-redux";
import { Navigate, useLocation } from "react-router-dom";

import { View } from "popup/basics/layout/View";
import { showToast } from "popup/basics/shadcn/Toast";
import { SubviewHeader } from "popup/components/SubviewHeader";
import { AmountCard } from "popup/components/amount/AmountCard";
import { PercentageButtons } from "popup/components/amount/PercentageButtons";
import {
  DEFAULT_AMOUNT,
  DEFAULT_AMOUNT_USD,
} from "popup/components/amount/constants";
import {
  buildFiatLineText,
  getAmountFontSizeClass,
} from "popup/components/amount/helpers/amountDisplay";
import { getPercentageAmount } from "popup/components/amount/helpers/percentageAmount";
import { SlideupModal } from "popup/components/SlideupModal";
import { SheetLayout } from "popup/components/SheetLayout";
import {
  EditSettings,
  EditSettingsFormValue,
} from "popup/components/InternalTransaction/EditSettings";
import {
  FeesPane,
  buildFeesPaneTotal,
} from "popup/components/InternalTransaction/FeesPane";
import { NetworkFeeSheet } from "popup/components/earn/EarnAmount/NetworkFeeSheet";
import { PoolCard } from "popup/components/earn/EarnAmount/PoolCard";
import {
  ResolvedEarnAmount,
  useGetEarnAmountData,
} from "popup/components/earn/EarnAmount/hooks/useGetEarnAmountData";
import {
  EarnReview,
  EarnReviewLiquidityAlert,
} from "popup/components/earn/EarnReview";
import { WithdrawInfoSheet } from "popup/components/earn/WithdrawLiquidity";
import { formatEarnAmount } from "popup/components/earn/helpers/formatEarnAmount";
import { useWithdrawLiquidity } from "popup/components/earn/hooks/useWithdrawLiquidity";
import { RequestState } from "constants/request";
import { AppDataType } from "helpers/hooks/useGetAppData";
import { emitScreenViewed } from "helpers/metrics";
import { getCanonicalFromAsset, isMainnet } from "helpers/stellar";
import { InputType } from "helpers/transaction";
import { newTabHref } from "helpers/urls";
import { iconsSelector } from "popup/ducks/cache";
import { EarnWithdrawSeed } from "popup/ducks/earn";
import {
  saveAmount,
  saveAmountUsd,
  saveTransactionFee,
  saveTransactionTimeout,
  transactionDataSelector,
} from "popup/ducks/transactionSubmission";
import {
  getWithdrawableTokens,
  getWithdrawLiquidityState,
} from "popup/helpers/blendLiquidity";
import {
  cleanAmount,
  formatAmount,
  roundUsdValue,
} from "popup/helpers/formatters";
import { closeWindow, openTab } from "popup/helpers/navigate";
import {
  formatTokenAmount,
  getAvailableBalance,
  parseTokenAmount,
} from "popup/helpers/soroban";
import { useNetworkFees } from "popup/helpers/useNetworkFees";
import { useReviewSettingsHandoff } from "popup/helpers/useReviewSettingsHandoff";
import {
  trackEarnWithdrawLimitedInfoOpened,
  trackEarnWithdrawLiquidityChangedShown,
  trackEarnWithdrawPercentSelected,
  trackEarnWithdrawSimulationFailed,
  trackEarnWithdrawXlmFeeInsufficientShown,
  WITHDRAW_INFO_SOURCE,
} from "popup/metrics/earn";
import {
  emitSigningRejected,
  SigningKind,
  SigningSource,
} from "popup/metrics/signing";

import {
  ReviewTapResult,
  useSimulateEarnWithdraw,
} from "./hooks/useSimulateEarnWithdraw";

import "./styles.scss";

const ZERO = BigInt(0);
/** The available line's size, as on the deposit screen. */
const AVAILABLE_BALANCE_FONT_SIZE_PX = 12;
const LOADER_SIZE = "2rem";

/** A fresh read a failed Confirm brought back, applied when `key` changes. */
export interface WithdrawLiquidityUpdate {
  /** What the read offers of the token, raw units. */
  available: bigint;
  key: number;
}

/** What Review's Confirm hands on. */
export interface ConfirmedWithdraw {
  /**
   * The withdrawal the Review tap built. A hardware wallet's signed copy of
   * it is in the store, where the submit step reads it.
   */
  xdr: string;
  /** The amount Review showed, cleaned of separators. */
  amount: string;
  /** The inclusion fee that withdrawal was built with, in XLM. */
  fee: string;
}

interface EarnWithdrawAmountProps {
  seed: EarnWithdrawSeed;
  /**
   * The red banner after a failed Confirm. While it shows, the above-limit
   * sentence waits for the first edit.
   */
  failureMessage: string | null;
  liquidityUpdate: WithdrawLiquidityUpdate | null;
  /** A Review tap, or the first amount edit after a failure, clears it. */
  onClearFailure: () => void;
  /** Leaves the flow: the header's X. */
  onClose: () => void;
  /** Review's Confirm: at once in software, once the device signed on hardware. */
  onConfirm: (confirmed: ConfirmedWithdraw) => void;
}

type ReviewedTap = Extract<ReviewTapResult, { kind: "ready" | "warning" }>;

/**
 * The withdrawal's amount screen: how much of a supplied token to take out of
 * its pool, capped by the position and by what the pool offers now, a margin
 * below what it can pay out. That liquidity is read as the screen opens and
 * again at each Review tap, whose read decides whether Review opens on a
 * transaction to sign or in its warning state, with nothing built.
 *
 * The XLM for the fee, Review's settings and Confirm work as on the deposit
 * screen.
 */
export const EarnWithdrawAmount = ({
  seed,
  failureMessage,
  liquidityUpdate,
  onClearFailure,
  onClose,
  onConfirm,
}: EarnWithdrawAmountProps) => {
  const { t } = useTranslation();
  const location = useLocation();
  const dispatch = useDispatch();
  const { state, loadCachedThenFresh } = useGetEarnAmountData();
  const { amount, amountUsd, transactionFee, transactionTimeout } = useSelector(
    transactionDataSelector,
  );
  const cachedIcons = useSelector(iconsSelector);
  const { recommendedFee, networkCongestion } = useNetworkFees();
  // The inclusion fee the withdrawal is built with: the one saved from
  // Review's settings, else the network's recommendation.
  const fee = transactionFee || recommendedFee;
  const { simulationState, reviewWithdraw } = useSimulateEarnWithdraw({
    seed,
  });
  const { availableByAssetId, isReading, setAvailable } = useWithdrawLiquidity({
    poolId: seed.poolId,
    tokens: [{ assetId: seed.assetId, totalTokens: seed.totalTokens }],
    isEnabled: true,
  });

  const [inputType, setInputType] = useState<InputType>("crypto");
  // A Review tap in flight: its read, build and scan.
  const [isTapping, setIsTapping] = useState(false);
  // Why the last tap left nothing to review.
  const [tapMessage, setTapMessage] = useState<string | null>(null);
  const [isReviewOpen, setIsReviewOpen] = useState(false);
  // Bumped by every tap that opens Review, so each opens on its summary
  // rather than on a pane an earlier one left open.
  const [reviewKey, setReviewKey] = useState(0);
  // The amount the last tap that reached Review reviewed, cleaned.
  const [reviewedAmount, setReviewedAmount] = useState<string | null>(null);
  // Whether the staged withdrawal is the one Review shows, built with its
  // amount and the saved settings. A settings save whose rebuild fails brings
  // Review back with Confirm off until a build succeeds.
  const [isBuildCurrent, setIsBuildCurrent] = useState(false);
  const [liquidityAlert, setLiquidityAlert] =
    useState<EarnReviewLiquidityAlert | null>(null);
  const [isInfoSheetOpen, setIsInfoSheetOpen] = useState(false);
  const [isFeeSheetOpen, setIsFeeSheetOpen] = useState(false);
  const [isEditingSettings, setIsEditingSettings] = useState(false);
  const [isShowingFeesPane, setIsShowingFeesPane] = useState(false);
  // A fee typed into settings but not saved yet, kept while the fees pane
  // covers the settings sheet so the input comes back with it.
  const [draftFee, setDraftFee] = useState<string | null>(null);
  const wasReviewOpenRef = useRef(false);
  // Whether this Review session's view was reported. A session runs from a
  // Review tap to any close but the gear's: Review comes back from its
  // settings in the same session.
  const isReviewViewReportedRef = useRef(false);
  // Set by the gear, so the close it causes keeps the session.
  const isSettingsHandoffRef = useRef(false);
  // Review in its warning state: nothing was built, so leaving it rejects
  // nothing.
  const isWarningReviewRef = useRef(false);
  // Leaving Review without approving reports a rejection, as Deposit's Review
  // does. Set when it leaves for something else: its settings sheet (the
  // handoff sets it) or Confirm.
  const skipRejectionRef = useRef(false);
  const { openSettingsFromReview, closeSettings, returnToReview } =
    useReviewSettingsHandoff({
      setIsReviewingTx: setIsReviewOpen,
      setIsEditingSettings,
      skipRejectionRef,
    });
  // Review's gear: Review closes for its settings and comes back to the same
  // session.
  const openSettingsInSession = () => {
    isSettingsHandoffRef.current = true;
    openSettingsFromReview();
  };

  // Whether the screen is still up. A tap that ends after it closed shows no
  // warning or fee sheet, so it reports neither.
  const isMountedRef = useRef(true);
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  // The field as it is now. A tap reads it once it finishes, because the
  // amount stays editable while the withdrawal is being built.
  const latestAmountRef = useRef(amount);
  useEffect(() => {
    latestAmountRef.current = amount;
  }, [amount]);

  // Home's balances draw the screen at once; fresh ones follow behind them.
  // They only feed the XLM fee check at the Review tap.
  useEffect(() => {
    loadCachedThenFresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the balances load once, as the screen opens
  }, []);

  // A fresh read a failed Confirm brought back: shown without reading again.
  useEffect(() => {
    if (liquidityUpdate) {
      setAvailable(seed.assetId, liquidityUpdate.available);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- applied once per update, which `key` names
  }, [liquidityUpdate?.key]);

  // One view of the confirm step per Review session, warning or not, as on
  // mobile, where Review stays open under its settings: neither the trip to
  // them and back nor a re-render is a new one. Closing a Review that holds a
  // transaction, without approving it, is the signing rejection Deposit's
  // Review reports.
  useEffect(() => {
    if (isReviewOpen) {
      if (!wasReviewOpenRef.current) {
        wasReviewOpenRef.current = true;
        skipRejectionRef.current = false;
        isSettingsHandoffRef.current = false;
        if (!isReviewViewReportedRef.current) {
          isReviewViewReportedRef.current = true;
          emitScreenViewed("earn_withdraw_review", {
            flow: "earn",
            step: "confirm",
          });
        }
      }
      return;
    }
    if (!wasReviewOpenRef.current) {
      return;
    }
    wasReviewOpenRef.current = false;
    // Every close but the gear's ends the session.
    if (!isSettingsHandoffRef.current) {
      isReviewViewReportedRef.current = false;
    }
    if (!skipRejectionRef.current && !isWarningReviewRef.current) {
      emitSigningRejected(SigningKind.Transaction, {
        source: SigningSource.Internal,
      });
    }
  }, [isReviewOpen]);

  const header = (
    <SubviewHeader
      title={<span className="EarnWithdrawAmount__title">{t("Withdraw")}</span>}
      customBackAction={onClose}
      customBackIcon={<Icon.X />}
    />
  );

  if (state.data?.type === AppDataType.REROUTE) {
    if (state.data.shouldOpenTab) {
      openTab(newTabHref(state.data.routeTarget));
      closeWindow();
    }
    // `from` brings the user back here after unlocking, as every other
    // reroute does.
    return (
      <Navigate
        to={state.data.routeTarget}
        state={{ from: location }}
        replace
      />
    );
  }

  const isLoadingData =
    state.state === RequestState.IDLE || state.state === RequestState.LOADING;

  if (isLoadingData || state.state === RequestState.ERROR) {
    return (
      <View data-testid="earn-withdraw-amount-loading">
        {header}
        <View.Content>
          <div className="EarnWithdrawAmount__loader">
            {isLoadingData ? (
              <Loader size={LOADER_SIZE} />
            ) : (
              <Text as="p" size="sm">
                {t("We couldn’t load your balances. Please try again.")}
              </Text>
            )}
          </div>
        </View.Content>
      </View>
    );
  }

  const data = state.data as ResolvedEarnAmount;
  // A token the account no longer holds has no icon among its balances; Home
  // may have cached one.
  const assetIcons = { ...cachedIcons, ...data.balances.icons };

  // Raw units, as bigint; display strings only through the token helpers.
  const toDisplay = (raw: bigint) =>
    formatTokenAmount(new BigNumber(raw.toString()), seed.decimals);
  const total = BigInt(seed.totalTokens);
  const hasRead = seed.assetId in availableByAssetId;
  const available = availableByAssetId[seed.assetId];
  const withdrawable = getWithdrawableTokens(total, available);
  const liquidityState = getWithdrawLiquidityState(total, available);
  const totalDisplay = toDisplay(total);
  const withdrawableDisplay = toDisplay(withdrawable);

  // The field keeps the amount as typed, separators included ("1,000"), which
  // BigNumber and parseTokenAmount read as NaN. Everything that uses it as a
  // number takes this instead.
  const withdrawAmount = cleanAmount(amount || DEFAULT_AMOUNT);
  const amountRaw = BigInt(
    parseTokenAmount(withdrawAmount, seed.decimals).toFixed(0),
  );
  const isAmountZero = amountRaw <= ZERO;
  const isAboveTotal = amountRaw > total;
  // Within the position, above what's available now: a margin below what the
  // pool can pay out.
  const isAboveAvailable = !isAboveTotal && amountRaw > withdrawable;
  const isAmountTooHigh = isAboveTotal || isAboveAvailable;
  // One message at a time: back from a failed Confirm only its banner speaks,
  // and the first edit, which clears it, lets this one show. The CTA stays
  // off either way.
  const isAboveLimitMessageShown = isAmountTooHigh && failureMessage === null;
  const isCtaLoading = isReading || isTapping;

  const getUsdValue = (tokenAmount: string) =>
    seed.priceUsd === null
      ? null
      : roundUsdValue(
          new BigNumber(seed.priceUsd)
            .multipliedBy(new BigNumber(tokenAmount))
            .toString(),
        );
  const withdrawUsd = getUsdValue(withdrawAmount);
  // What Review shows: the amount the staged withdrawal was built with, which
  // the field may no longer say.
  const amountToShow = reviewedAmount ?? withdrawAmount;

  // XLM left once the reserve and the given inclusion fee are netted out.
  // Takes the fee rather than closing over it: a settings save rebuilds with a
  // fee this render has not seen yet.
  const getSpendableXlm = (inclusionFee: string) =>
    getAvailableBalance({
      assetCanonical: "native",
      balances: data.balances.balances,
      recommendedFee: inclusionFee,
    });

  // The banner's first edit after a failed Confirm clears it.
  const clearFailureOnEdit = () => {
    if (failureMessage !== null) {
      onClearFailure();
    }
  };

  // Puts a token amount in the field. In dollar mode the dollar field mirrors
  // it for display.
  const applyAmount = (tokenAmount: string) => {
    dispatch(saveAmount(tokenAmount));
    if (inputType === "fiat") {
      dispatch(saveAmountUsd(getUsdValue(tokenAmount) ?? DEFAULT_AMOUNT_USD));
    }
  };

  /**
   * A tap's own events, once per tap: Review's tap and a settings save's
   * rebuild both run through `runTap`, which reports here. A failed
   * simulation is reported whatever the tap then showed, even once the screen
   * is gone; the warning and the fee sheet only while someone can see them.
   */
  const reportTap = (result: ReviewTapResult) => {
    const ids = { assetCode: seed.code, poolId: seed.poolId };
    if ("simulationFailed" in result && result.simulationFailed !== undefined) {
      trackEarnWithdrawSimulationFailed({
        ...ids,
        reasonCode: result.simulationFailed,
      });
    }
    if (!isMountedRef.current) {
      return;
    }
    if (result.kind === "warning") {
      trackEarnWithdrawLiquidityChangedShown(ids);
    } else if (result.kind === "needs_xlm") {
      trackEarnWithdrawXlmFeeInsufficientShown({
        ...ids,
        reason: result.reason,
      });
    }
  };

  /**
   * One Review tap for the amount the field says, with the given fee and
   * timeout. Resolves with how it ended and the amount it reviewed.
   */
  const runTap = async ({
    typedAmount,
    inclusionFee,
    timeout,
  }: {
    typedAmount: string;
    inclusionFee: string;
    timeout: number;
  }) => {
    const amountToReview = cleanAmount(typedAmount || DEFAULT_AMOUNT);
    setIsTapping(true);
    setIsBuildCurrent(false);
    try {
      const result = await reviewWithdraw({
        amount: typedAmount,
        inclusionFee,
        timeout,
        spendableXlmBeforeFee: getSpendableXlm("0"),
        spendableXlm: getSpendableXlm(inclusionFee),
        // Stale once the field changed, or once the screen is gone: X resets
        // the stores and the flow drops the screen in that same render, so
        // the screen never sees the reset amount. A tap ending after it would
        // save its withdrawal where Swap's and Deposit's Confirm sign from.
        isCurrent: () =>
          isMountedRef.current &&
          new BigNumber(
            cleanAmount(latestAmountRef.current || DEFAULT_AMOUNT),
          ).eq(amountToReview),
      });
      reportTap(result);
      return { result, amountToReview };
    } finally {
      setIsTapping(false);
    }
  };

  /** What a tap that reached Review leaves it showing. */
  const showReviewedTap = (result: ReviewedTap, amountToReview: string) => {
    if (result.kind === "ready") {
      isWarningReviewRef.current = false;
      setLiquidityAlert(null);
      setIsBuildCurrent(true);
    } else {
      // What the tap's own read offers, here too: the amount no longer fits.
      setAvailable(seed.assetId, result.available);
      isWarningReviewRef.current = true;
      const isUnavailable = result.available === ZERO;
      setLiquidityAlert({
        availableText: formatEarnAmount(toDisplay(result.available)),
        totalText: formatEarnAmount(totalDisplay),
        isUnavailable,
        onInfoOpen: () =>
          trackEarnWithdrawLimitedInfoOpened({
            assetCode: seed.code,
            poolId: seed.poolId,
            sheet: isUnavailable ? "unavailable" : "limited",
            source: WITHDRAW_INFO_SOURCE.REVIEW,
          }),
      });
    }
    setReviewedAmount(amountToReview);
  };

  const handleReview = async () => {
    onClearFailure();
    setTapMessage(null);
    const { result, amountToReview } = await runTap({
      typedAmount: amount,
      inclusionFee: fee,
      timeout: transactionTimeout,
    });
    // A stale tap says nothing: the CTA is back for the amount the field has
    // now.
    if (result.kind === "ready" || result.kind === "warning") {
      showReviewedTap(result, amountToReview);
      setReviewKey((key) => key + 1);
      setIsReviewOpen(true);
    } else if (result.kind === "needs_xlm") {
      setIsFeeSheetOpen(true);
    } else if (result.kind === "failed") {
      setTapMessage(result.message);
    }
  };

  // Review's gear: the fee and timeout sheet Deposit's Review opens. Saving
  // rebuilds the withdrawal before Review comes back, so Confirm never signs
  // one built with the old settings. A warning has no transaction to rebuild;
  // the next tap builds with the new settings.
  const handleSettingsSubmit = async ({
    fee: nextFee,
    timeout,
  }: EditSettingsFormValue) => {
    const savedFee = nextFee.trim() || fee;
    dispatch(saveTransactionFee(savedFee));
    dispatch(saveTransactionTimeout(timeout));
    setIsEditingSettings(false);
    setDraftFee(null);
    if (!liquidityAlert && reviewedAmount !== null) {
      const { result, amountToReview } = await runTap({
        typedAmount: amount,
        inclusionFee: savedFee,
        timeout,
      });
      if (result.kind === "ready" || result.kind === "warning") {
        showReviewedTap(result, amountToReview);
      } else if (result.kind === "failed" || result.kind === "needs_xlm") {
        const reason =
          result.kind === "failed"
            ? result.message
            : t("Not enough XLM for network fees");
        showToast(() => <Notification variant="error" title={reason} />);
      }
    }
    returnToReview();
  };

  const closeSettingsSheet = () => {
    setDraftFee(null);
    closeSettings();
  };

  const bannerMessage = failureMessage ?? tapMessage;
  const isLimited = liquidityState !== "normal";
  const infoSheetKind =
    liquidityState === "unavailable" ? "unavailable" : "limited";

  return (
    <View data-testid="earn-withdraw-amount">
      {header}
      <View.Content
        contentFooter={
          <Button
            size="lg"
            isFullWidth
            isRounded
            variant="secondary"
            disabled={isCtaLoading || isAmountZero || isAmountTooHigh}
            isLoading={isCtaLoading}
            onClick={handleReview}
            data-testid="earn-withdraw-amount-btn-continue"
          >
            {isAmountZero ? t("Enter an amount") : t("Review withdraw")}
          </Button>
        }
      >
        <div className="EarnWithdrawAmount">
          {bannerMessage !== null && (
            <div
              className="EarnWithdrawAmount__error"
              data-testid="earn-withdraw-amount-fail-banner"
            >
              <Notification variant="error" title={bannerMessage} />
            </div>
          )}

          <AmountCard
            label={t("You withdraw")}
            availableBalanceText={t("{{amount}} {{code}} available", {
              // The whole position until the screen's read lands, then what
              // the pool can pay out, in place. Only the chips and Review
              // wait for the read.
              amount: formatEarnAmount(withdrawableDisplay),
              code: seed.code,
            })}
            availableBalanceFontSizePx={AVAILABLE_BALANCE_FONT_SIZE_PX}
            onAvailableBalanceClick={
              isLimited
                ? () => {
                    trackEarnWithdrawLimitedInfoOpened({
                      assetCode: seed.code,
                      poolId: seed.poolId,
                      sheet: infoSheetKind,
                      source: WITHDRAW_INFO_SOURCE.AMOUNT_SCREEN,
                    });
                    setIsInfoSheetOpen(true);
                  }
                : undefined
            }
            notice={
              isLimited ? (
                <span
                  className="EarnWithdrawAmount__notice"
                  data-testid="earn-withdraw-amount-notice"
                >
                  {liquidityState === "limited"
                    ? t("Withdrawals temporarily limited")
                    : t("Withdrawals temporarily unavailable")}
                </span>
              ) : undefined
            }
            inputType={inputType}
            // Dollar entry needs a price to convert with.
            supportsUsd={seed.priceUsd !== null}
            hasUsdPrice={seed.priceUsd !== null}
            hasFiatLine={seed.priceUsd !== null}
            amount={amount === DEFAULT_AMOUNT ? "" : amount}
            amountUsd={amountUsd === DEFAULT_AMOUNT_USD ? "" : amountUsd}
            amountFontSizeClass={getAmountFontSizeClass(
              inputType === "fiat" ? amountUsd : amount,
            )}
            assetCode={seed.code}
            assetIcons={assetIcons}
            assetIssuerKey={seed.issuer}
            fiatLineText={buildFiatLineText({
              hasAsset: true,
              inputType,
              price: seed.priceUsd,
              priceUsd: withdrawUsd === null ? null : formatAmount(withdrawUsd),
              cryptoAmount: amount,
              code: seed.code,
            })}
            // Above the position, the card's own sentence names it; above
            // what's available, a margin below what the pool can pay out,
            // this one names that.
            isAmountTooHigh={isAboveLimitMessageShown}
            maxSpendableText={formatEarnAmount(totalDisplay)}
            invalidText={
              isAboveAvailable
                ? t(
                    "Only {{available}} {{code}} is available to withdraw right now. Please try a smaller amount.",
                    {
                      available: formatEarnAmount(withdrawableDisplay),
                      code: seed.code,
                    },
                  )
                : undefined
            }
            cryptoDecimals={seed.decimals}
            onAmountChange={({ amount: next }) => {
              clearFailureOnEdit();
              dispatch(saveAmount(next === "" ? DEFAULT_AMOUNT : next));
            }}
            onAmountUsdChange={({ amount: nextUsd }) => {
              clearFailureOnEdit();
              const usd = nextUsd === "" ? DEFAULT_AMOUNT_USD : nextUsd;
              dispatch(saveAmountUsd(usd));
              // Keep the token amount, which the withdrawal is built from, in
              // step with the dollars typed.
              dispatch(
                saveAmount(
                  seed.priceUsd
                    ? new BigNumber(cleanAmount(usd))
                        .dividedBy(seed.priceUsd)
                        .decimalPlaces(seed.decimals, BigNumber.ROUND_DOWN)
                        .toFixed()
                    : DEFAULT_AMOUNT,
                ),
              );
            }}
            onToggleInputType={() => {
              const next = inputType === "crypto" ? "fiat" : "crypto";
              // Switching to dollars seeds them from the token amount. Back in
              // tokens the amount is already the source of truth.
              if (next === "fiat") {
                dispatch(saveAmountUsd(withdrawUsd ?? DEFAULT_AMOUNT_USD));
              }
              setInputType(next);
            }}
            // The token is the position's; nothing else can be withdrawn here.
            isAssetLocked
            onSelectAsset={() => undefined}
          />

          <PoolCard poolName={seed.poolName} label={t("From")} />

          {/* 25%, 50%, 75% and Max. Mobile's Earn screens leave out 75%: a
              deliberate difference between the platforms, by design. */}
          <PercentageButtons
            isDisabled={!hasRead}
            onSelect={(pct) => {
              // A share of what can be withdrawn now, rounded down.
              const nextAmount = getPercentageAmount({
                availableBalance: withdrawableDisplay,
                pct,
                decimals: seed.decimals,
              });
              // Only Max reports, with whether the pool's liquidity capped
              // it, and only when the click changes the field: a double
              // click or a held Enter is one choice.
              if (
                amountRaw !==
                BigInt(parseTokenAmount(nextAmount, seed.decimals).toFixed(0))
              ) {
                trackEarnWithdrawPercentSelected({
                  assetCode: seed.code,
                  poolId: seed.poolId,
                  percent: pct,
                  isLimited,
                });
              }
              clearFailureOnEdit();
              applyAmount(nextAmount);
            }}
          />
        </div>
      </View.Content>

      <SlideupModal
        isModalOpen={isReviewOpen}
        setIsModalOpen={setIsReviewOpen}
        ariaLabel={t("Review withdraw")}
      >
        <EarnReview
          key={reviewKey}
          variant="withdraw"
          poolName={seed.poolName}
          assetCode={seed.code}
          assetIssuer={seed.issuer}
          // Without it the sheet builds an empty icon map, which AssetIcon
          // reads as a lookup in flight and answers with a spinner.
          assetIcon={assetIcons[getCanonicalFromAsset(seed.code, seed.issuer)]}
          amount={amountToShow}
          amountUsd={getUsdValue(amountToShow)}
          apy={null}
          currentPosition={totalDisplay}
          currentPositionUsd={getUsdValue(totalDisplay)}
          simulationState={simulationState}
          isBuildCurrent={isBuildCurrent}
          networkDetails={data.networkDetails}
          liquidityAlert={liquidityAlert}
          onTransactionDetailsOpen={() =>
            emitScreenViewed("earn_withdraw_transaction_details", {
              flow: "earn",
            })
          }
          onCancel={() => setIsReviewOpen(false)}
          onConfirm={() => {
            // Only the tap's own build is signed, and a failure's
            // re-simulation repeats the fee it was built with; Confirm is
            // off without one.
            const xdr = simulationState.data?.transactionXdr;
            const builtFee = simulationState.data?.inclusionFee;
            if (!xdr || !builtFee || reviewedAmount === null) {
              return;
            }
            skipRejectionRef.current = true;
            setIsReviewOpen(false);
            onConfirm({ xdr, amount: reviewedAmount, fee: builtFee });
          }}
          onEditSettings={openSettingsInSession}
        />
      </SlideupModal>

      <SlideupModal
        isModalOpen={isEditingSettings && !isShowingFeesPane}
        setIsModalOpen={closeSettingsSheet}
        ariaLabel={t("Settings")}
      >
        {isEditingSettings ? (
          <EditSettings
            fee={draftFee ?? fee}
            defaultFee={recommendedFee}
            timeout={transactionTimeout}
            congestion={networkCongestion}
            // A withdrawal is a Soroban transaction: the field is its
            // inclusion fee, and the resource fee comes from simulation.
            isSoroban
            onFeeChange={setDraftFee}
            onClose={closeSettingsSheet}
            onShowFeesInfo={(currentDraftFee) => {
              setDraftFee(currentDraftFee);
              setIsShowingFeesPane(true);
            }}
            onSubmit={handleSettingsSubmit}
          />
        ) : (
          <></>
        )}
      </SlideupModal>

      {/* Mounted unconditionally with only its contents gated, as in Send: an
          unmount on close would cut the slide-out short. */}
      <SlideupModal
        isModalOpen={isShowingFeesPane}
        setIsModalOpen={() => setIsShowingFeesPane(false)}
        ariaLabel={t("Fees")}
      >
        {isShowingFeesPane ? (
          <SheetLayout>
            <FeesPane
              fee={buildFeesPaneTotal(
                draftFee ?? fee,
                simulationState.state === RequestState.ERROR
                  ? undefined
                  : simulationState.data?.resourceFee,
              )}
              simulationState={simulationState}
              isSoroban
              onClose={() => setIsShowingFeesPane(false)}
            />
          </SheetLayout>
        ) : (
          <></>
        )}
      </SlideupModal>

      <WithdrawInfoSheet
        isOpen={isInfoSheetOpen}
        kind={infoSheetKind}
        totalText={`${formatEarnAmount(totalDisplay)} ${seed.code}`}
        availableText={`${formatEarnAmount(withdrawableDisplay)} ${seed.code}`}
        onClose={() => setIsInfoSheetOpen(false)}
      />

      <SlideupModal
        isModalOpen={isFeeSheetOpen}
        setIsModalOpen={setIsFeeSheetOpen}
        ariaLabel={t("You need XLM to pay fees")}
      >
        <NetworkFeeSheet
          canBuyXlm={isMainnet(data.networkDetails)}
          body={t(
            "You don't have enough available XLM to cover the transaction fee. Add XLM to continue with your withdrawal.",
          )}
          onClose={() => setIsFeeSheetOpen(false)}
        />
      </SlideupModal>
    </View>
  );
};
