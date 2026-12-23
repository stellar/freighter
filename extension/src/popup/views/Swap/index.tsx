import React, { useEffect, useMemo, useRef, useState } from "react";
import { useDispatch, useSelector, useStore } from "react-redux";
import { useNavigate, useLocation } from "react-router-dom";
import {
  STEPS,
  SWAP_BANNER_ID_PARAM,
  SWAP_CTA_ID_PARAM,
  SwapSource,
  isSwapSource,
} from "popup/constants/swap";
import { ID_PATTERN } from "@shared/helpers/promoBanner/spec";
import { emitMetric, emitScreenViewed } from "helpers/metrics";
import { InputType } from "helpers/transaction";
import { TransactionConfirm } from "popup/components/InternalTransaction/SubmitTransaction";
import { METRIC_NAMES } from "popup/constants/metricsNames";
import { SwapAsset } from "popup/components/swap/SwapAsset";
import { hiddenAssetSwapActions } from "popup/views/Swap/hiddenAsset";
import { SwapAmount } from "popup/components/swap/SwapAmount";
import { useSwapSubmitScreenViews } from "popup/components/swap/hooks/useSwapSubmitScreenViews";
import { SWAP_SCREEN_BY_STEP, swapSourceProps } from "popup/metrics/swap";
import { useSwapSubmitQuoteExpiry } from "popup/components/swap/hooks/useSwapSubmitQuoteExpiry";
import { AppDispatch, AppState } from "popup/App";
import {
  DestinationTokenDetails,
  resetSubmission,
  saveAmount,
  saveAmountUsd,
  saveAsset,
  saveDestinationAsset,
  saveDestinationTokenDetails,
  saveIsToken,
  saveSwapSource,
  saveSwapPromoBanner,
  transactionSubmissionSelector,
} from "popup/ducks/transactionSubmission";
import { navigateTo } from "popup/helpers/navigate";
import { isContractId } from "popup/helpers/soroban";
import { ROUTES } from "popup/constants/routes";
import { resetSimulation } from "popup/ducks/token-payment";
import { settingsNetworkDetailsSelector } from "popup/ducks/settings";
import { publicKeySelector } from "popup/ducks/accountServices";
import { isAssetVisible } from "popup/helpers/settings";
import { swapIdentityKey } from "popup/helpers/swapQuote";
import { readHiddenAssets } from "popup/helpers/useHiddenAssets";
import { getAssetFromCanonical } from "helpers/stellar";
import {
  DEFAULT_SWAP_DEST_CANONICAL,
  NETWORKS,
} from "@shared/constants/stellar";
import {
  metricAssetCode,
  metricAssetCodeFromCanonical,
} from "popup/helpers/token";

export const Swap = () => {
  const dispatch = useDispatch<AppDispatch>();
  const navigate = useNavigate();
  const location = useLocation();
  const [activeStep, setActiveStep] = useState(STEPS.AMOUNT);
  const lastEmittedStep = useRef<STEPS | null>(null);
  // Where the swap was opened from, read off the URL rather than the store:
  // the first screen view fires before the mount effect saves it there.
  // Whitelisted so arbitrary query values never reach analytics; anything
  // else, or no param at all, is Home's Swap tile.
  const swapSource = useMemo(() => {
    const sourceParam = new URLSearchParams(location.search).get("source");
    return isSwapSource(sourceParam) ? sourceParam : SwapSource.Home;
  }, [location.search]);

  // Emit a screen-view metric only once per step transition.
  useEffect(() => {
    if (activeStep === lastEmittedStep.current) return;
    lastEmittedStep.current = activeStep;

    const screen = SWAP_SCREEN_BY_STEP[activeStep];
    if (screen) {
      const { screen_name, ...props } = screen;
      emitScreenViewed(screen_name, {
        ...props,
        ...swapSourceProps(swapSource),
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeStep]);

  const submission = useSelector(transactionSubmissionSelector);

  const { transactionSimulation, transactionData } = submission;
  const networkDetails = useSelector(settingsNetworkDetailsSelector);
  const store = useStore<AppState>();

  const { isQuoteExpiredAtSubmit } = useSwapSubmitQuoteExpiry({
    onRecover: () => setActiveStep(STEPS.AMOUNT),
  });

  const [inputType, setInputType] = useState<InputType>("crypto");
  // Children fetch in their own mount effects, and React runs child effects
  // before this parent effect — so hold rendering until the reset + defaults
  // below have landed in Redux, or the first fetch reads the pre-reset state
  // (e.g. no destination default → no destination price/icon on first load).
  const [areDefaultsApplied, setAreDefaultsApplied] = useState(false);

  useEffect(() => {
    dispatch(resetSimulation());
    dispatch(resetSubmission());

    // Handle query params and set defaults on mount
    const params = new URLSearchParams(location.search);
    const sourceAssetParam = params.get("source_asset");
    const destinationAssetParam = params.get("destination_asset");

    // Pre-populate source asset if provided and valid, otherwise default to native
    let sourceAsset = "native";
    let sourceIssuer = "";
    if (sourceAssetParam) {
      try {
        sourceIssuer = getAssetFromCanonical(sourceAssetParam).issuer ?? "";
        sourceAsset = sourceAssetParam;
      } catch {
        // Invalid source asset param, use default
      }
    }
    dispatch(saveAsset(sourceAsset));
    // isToken is the sell side's contract-ness. The review reads it to find
    // the contract of a Soroban token.
    dispatch(saveIsToken(isContractId(sourceIssuer)));

    dispatch(saveSwapSource(swapSource));
    // A swap opened by a banner button says which banner and button. Both
    // are ids of a fixed shape, so no free text reaches analytics.
    const bannerId = params.get(SWAP_BANNER_ID_PARAM);
    const ctaId = params.get(SWAP_CTA_ID_PARAM);
    dispatch(
      saveSwapPromoBanner(
        swapSource === SwapSource.PromoBanner &&
          bannerId &&
          ctaId &&
          ID_PATTERN.test(bannerId) &&
          ID_PATTERN.test(ctaId)
          ? { bannerId, ctaId }
          : null,
      ),
    );

    // Pre-populate destination asset if provided and valid; otherwise default
    // to the network's USDC — or to native when the flow starts from USDC
    // itself (e.g. the USDC asset-details screen), so the sides never collide.
    let destinationAsset = "";
    // A destination from the URL never went through the picker, so it has no
    // Blockaid verdict. Saving its code and issuer as details lets the amount
    // screen scan it, and the review then warns on a flagged token.
    let paramDestinationDetails: DestinationTokenDetails | null = null;
    // A destination equal to the source is ignored and the default applies,
    // since a token cannot be swapped for itself.
    if (destinationAssetParam && destinationAssetParam !== sourceAsset) {
      try {
        const { code, issuer } = getAssetFromCanonical(destinationAssetParam);
        destinationAsset = destinationAssetParam;
        if (issuer) {
          paramDestinationDetails = {
            tokenCode: code,
            issuer,
            // The amount screen works this out from the balances.
            requiresTrustline: false,
          };
        }
      } catch {
        // Invalid destination asset param, ignore
      }
    }
    let isCancelled = false;

    const applyDestination = async () => {
      if (!destinationAsset) {
        const defaultDest =
          DEFAULT_SWAP_DEST_CANONICAL[networkDetails.network as NETWORKS];
        if (defaultDest === sourceAsset) {
          destinationAsset = "native";
        } else if (defaultDest) {
          // A hidden default stays unselected: the pickers leave hidden
          // tokens out, so preselecting one would be the only place it
          // still shows up. The account is read from the store at call
          // time so this mount-only effect never re-runs (and resets) for it.
          const hiddenAssets = await readHiddenAssets(
            publicKeySelector(store.getState()),
            networkDetails.network,
          );
          if (isAssetVisible(hiddenAssets, defaultDest)) {
            destinationAsset = defaultDest;
          }
        }
      }
      if (isCancelled) {
        return;
      }
      if (destinationAsset) {
        dispatch(saveDestinationAsset(destinationAsset));
      }
      if (paramDestinationDetails) {
        dispatch(saveDestinationTokenDetails(paramDestinationDetails));
      }
      setAreDefaultsApplied(true);
    };

    applyDestination();

    return () => {
      isCancelled = true;
    };
  }, [dispatch, location.search, networkDetails.network, store, swapSource]);

  // The submission's processing and success screen views.
  useSwapSubmitScreenViews(swapSource);

  const renderStep = (step: STEPS) => {
    switch (step) {
      case STEPS.SWAP_CONFIRM: {
        // The recovery effect transitions back to review on a quote-expiry
        // submit failure; render nothing this frame so SubmitFail never flashes.
        if (isQuoteExpiredAtSubmit) {
          return null;
        }
        return (
          <TransactionConfirm
            xdr={transactionSimulation.preparedTransaction!}
            goBack={() => setActiveStep(STEPS.SWAP_SETTINGS)}
          />
        );
      }
      case STEPS.SET_DST_ASSET: {
        return (
          <SwapAsset
            selectionType="destination"
            hiddenAssets={[transactionData.asset]}
            goBack={() => setActiveStep(STEPS.AMOUNT)}
            onAssetHiddenOrRemoved={clearHiddenSelection}
            onClickAsset={(canonical, _isContract, details) => {
              dispatch(saveDestinationAsset(canonical));
              // isToken describes the source (the review reads it against
              // srcAsset), so a destination pick leaves it alone.
              dispatch(saveDestinationTokenDetails(details ?? null));
              // Can't swap a token for itself: if it matches the current
              // source, reset the source to "(+) Select".
              if (
                swapIdentityKey(canonical) ===
                swapIdentityKey(transactionData.asset)
              ) {
                dispatch(saveAsset(""));
                dispatch(saveIsToken(false));
                dispatch(saveAmount("0"));
                dispatch(saveAmountUsd("0.00"));
              }
              emitMetric(METRIC_NAMES.swapDestinationSelected, {
                asset_code: metricAssetCode(
                  details?.tokenCode,
                  details?.issuer,
                ),
                asset_issuer: details?.issuer,
                requires_trustline: details?.requiresTrustline,
                list: details?.source,
                ...swapSourceProps(swapSource),
              });
              setActiveStep(STEPS.AMOUNT);
            }}
          />
        );
      }
      case STEPS.AMOUNT: {
        return (
          <SwapAmount
            inputType={inputType}
            setInputType={setInputType}
            goBack={() => {
              dispatch(resetSubmission());
              dispatch(resetSimulation());
              navigateTo(ROUTES.account, navigate);
            }}
            goToEditSrc={() => setActiveStep(STEPS.SET_FROM_ASSET)}
            goToEditDst={() => setActiveStep(STEPS.SET_DST_ASSET)}
            goToNext={() => setActiveStep(STEPS.SWAP_CONFIRM)}
          />
        );
      }
      case STEPS.CONFIRM_AMOUNT: {
        return (
          <SwapAmount
            inputType={inputType}
            setInputType={setInputType}
            goBack={() => setActiveStep(STEPS.SET_DST_ASSET)}
            goToEditSrc={() => setActiveStep(STEPS.SET_FROM_ASSET)}
            goToEditDst={() => setActiveStep(STEPS.SET_DST_ASSET)}
            goToNext={() => setActiveStep(STEPS.SWAP_CONFIRM)}
          />
        );
      }
      case STEPS.SET_FROM_ASSET:
      default: {
        return (
          <SwapAsset
            selectionType="source"
            hiddenAssets={[transactionData.destinationAsset]}
            goBack={() => setActiveStep(STEPS.AMOUNT)}
            onAssetHiddenOrRemoved={clearHiddenSelection}
            onClickAsset={(canonical: string, isContract: boolean, details) => {
              dispatch(saveAsset(canonical));
              dispatch(saveIsToken(isContract));
              dispatch(saveAmount("0"));
              dispatch(saveAmountUsd("0.00"));
              // Can't swap a token for itself: if it matches the current
              // destination, reset the destination to "(+) Select".
              if (
                swapIdentityKey(canonical) ===
                swapIdentityKey(transactionData.destinationAsset)
              ) {
                dispatch(saveDestinationAsset(""));
                dispatch(saveDestinationTokenDetails(null));
              }
              emitMetric(METRIC_NAMES.swapSourceSelected, {
                asset_code: metricAssetCodeFromCanonical(canonical),
                asset_issuer: getAssetFromCanonical(canonical).issuer,
                list: details?.source ?? "balances",
                ...swapSourceProps(swapSource),
              });
              setActiveStep(STEPS.AMOUNT);
            }}
          />
        );
      }
    }
  };

  // A token hidden or removed from a picker's details sheet can no longer be
  // swapped; drop it from whichever side holds it.
  const clearHiddenSelection = (canonical: string) => {
    hiddenAssetSwapActions(canonical, transactionData).forEach(dispatch);
  };

  if (!areDefaultsApplied) {
    return null;
  }

  return renderStep(activeStep);
};
