import React, { useCallback, useEffect, useState } from "react";
import { PASSPHRASE_TO_NETWORK_NAME } from "@shared/constants/stellar";
import { Navigate, useLocation } from "react-router-dom";
import { useSelector } from "react-redux";
import { useTranslation, Trans } from "react-i18next";
import { Button, Icon } from "@stellar/design-system";
import BigNumber from "bignumber.js";
import {
  MuxedAccount,
  Transaction,
  TransactionBuilder,
  Federation,
  Operation,
  Asset,
  LiquidityPoolAsset,
  getLiquidityPoolId,
  xdr,
} from "stellar-sdk";

import { isNonSSLEnabledSelector } from "popup/ducks/settings";

import { ShowOverlayStatus } from "popup/ducks/transactionSubmission";

import { OPERATION_TYPES, TRANSACTION_WARNING } from "constants/transaction";

import {
  getPunycodedDomain,
  newTabHref,
  parsedSearchParam,
} from "helpers/urls";
import { emitMetric } from "helpers/metrics";
import {
  getFeeSourceAccount,
  getTransactionInfo,
  getTrustlineChangesForAccount,
  isFederationAddress,
  isMuxedAccount,
  isSameAccount,
  stroopToXlm,
} from "helpers/stellar";
import { isNativeAssetPair } from "@shared/helpers/assetIdentity";
import { decodeMemo } from "popup/helpers/parseTransaction";
import { useIsDomainListedAllowed } from "popup/helpers/useIsDomainListedAllowed";
import { closeWindow, openTab } from "popup/helpers/navigate";
import { METRIC_NAMES } from "popup/constants/metricsNames";
import { useMarkQueueActive } from "popup/helpers/useMarkQueueActive";

import {
  WarningMessageVariant,
  WarningMessage,
  SSLWarningMessage,
  BlockAidScanExpanded,
  DomainNotAllowedWarningMessage,
  MemoRequiredLabel,
} from "popup/components/WarningMessages";
import { BlockaidBanner } from "popup/components/BlockaidBanner";
import {
  BlockaidWarning,
  SecurityLevel,
  mergeSecurityLevels,
} from "popup/constants/blockaid";
import {
  useShouldTreatTxAsUnableToScan,
  useIsTxSuspicious,
  getSiteSecurityStates,
  getTransactionSecurityLevel,
} from "popup/helpers/blockaid";
import { HardwareSign } from "popup/components/hardwareConnect/HardwareSign";
import { Loading } from "popup/components/Loading";
import { VerifyAccount } from "popup/views/VerifyAccount";
import { hasEnoughXlmForFee } from "popup/helpers/balance";

import { RequestState } from "constants/request";
import { useGetSignTxData } from "./hooks/useGetSignTxData";
import {
  StateChangesRequestType,
  StateChangesSection,
} from "popup/components/stateChanges/StateChangesSection";
import { SignTitleRow } from "popup/components/stateChanges/SignTitleRow";
import { TrustNotice } from "popup/components/stateChanges/TrustNotice";
import { useStateChangeGroups } from "popup/helpers/hooks/useStateChangeGroups";
import {
  CallsNotPreviewedBanner,
  CallsNotPreviewedList,
} from "popup/components/stateChanges/CallsNotPreviewed";
import { AppDataType } from "helpers/hooks/useGetAppData";
import { useSetupSigningFlow } from "popup/helpers/useSetupSigningFlow";
import { rejectTransaction, signTransaction } from "popup/ducks/access";
import { reRouteOnboarding } from "popup/helpers/route";
import { getSiteFavicon } from "popup/helpers/getSiteFavicon";
import { AssetIcons, BlockaidAssetDiff } from "@shared/api/types";
import { AssetIcon } from "popup/components/account/AccountAssets";
import {
  CLASSIC_ASSET_DECIMALS,
  formatTokenAmount,
  getAuthEntryBoundAddress,
} from "popup/helpers/soroban";
import { KeyIdenticon } from "popup/components/identicons/KeyIdenticon";
import { MultiPaneSlider } from "popup/components/SlidingPaneSwitcher";

import { AuthEntries } from "popup/components/AuthEntry";
import { TruncatedMemo } from "popup/components/TruncatedMemo";
import { SheetHeader, SheetHeaderLayout } from "popup/components/SheetHeader";
import { SheetLayout } from "popup/components/SheetLayout";
import { SlideupModal } from "popup/components/SlideupModal";
import { TransactionDetailsButton } from "popup/components/TransactionDetailsButton";
import { Summary } from "./Preview/Summary";
import { Details } from "./Preview/Details";

import "./styles.scss";

export const SignTransaction = () => {
  const location = useLocation();
  const { t } = useTranslation();
  const tx = getTransactionInfo(location.search);
  const { url } = parsedSearchParam(location.search);

  const {
    accountToSign: _accountToSign,
    transaction: { _fee, _networkPassphrase },
    transactionXdr,
    domain,
    isHttpsDomain,
    flaggedKeys,
    uuid,
  } = tx;

  // Mark this queue item as active to prevent TTL cleanup while popup is open
  useMarkQueueActive(uuid);

  const [hasAcceptedInsufficientFee, setHasAcceptedInsufficientFee] =
    useState(false);
  const [activePaneIndex, setActivePaneIndex] = useState(0);
  // The expanded Blockaid "Do not proceed" sheet renders IN-FLOW (replacing the
  // body in place) rather than as a horizontal slider pane, consistent with
  // ReviewTransaction.
  const [isOnBlockaidSheet, setIsOnBlockaidSheet] = useState(false);
  // Pane order in the slider below: 0 review, 1 transaction details, 2 memo.
  const DETAILS_PANE_INDEX = 1;
  const isNonSSLEnabled = useSelector(isNonSSLEnabledSelector);
  const { isDomainListedAllowed } = useIsDomainListedAllowed({
    domain,
  });
  const isTxSuspicious = useIsTxSuspicious();
  const shouldTreatAsUnableToScan = useShouldTreatTxAsUnableToScan();

  let accountToSign = _accountToSign;

  const { state: signTxState, fetchData } = useGetSignTxData(
    {
      xdr: transactionXdr,
      url,
    },
    {
      showHidden: false,
      includeIcons: false,
    },
    accountToSign,
    domain,
  );

  const {
    isConfirming,
    isPasswordRequired,
    handleApprove,
    hwStatus,
    rejectAndClose,
    setIsPasswordRequired,
    verifyPasswordThenSign,
    hardwareWalletType,
  } = useSetupSigningFlow(
    rejectTransaction,
    signTransaction,
    transactionXdr,
    uuid,
    undefined,
    url,
  );

  const resolvedSignTxData =
    signTxState.data?.type === AppDataType.RESOLVED ? signTxState.data : null;
  const stateChanges = useStateChangeGroups({
    transactionXdr,
    accountAddress: resolvedSignTxData?.publicKey,
    networkDetails: resolvedSignTxData?.networkDetails,
  });
  const hasStateChanges = stateChanges.isEnabled;
  const { hasCallsNotPreviewed, hasWarningsInSection } = stateChanges;
  const [isOnNotPreviewed, setIsOnNotPreviewed] = useState(false);

  const siteScanData =
    signTxState.data?.type === AppDataType.RESOLVED
      ? signTxState.data.siteScanData
      : null;
  const blockaidOverrideState =
    signTxState.data?.type === AppDataType.RESOLVED
      ? signTxState.data.blockaidOverrideState
      : null;
  const signTxNetworkDetails =
    signTxState.data?.type === AppDataType.RESOLVED
      ? signTxState.data.networkDetails
      : null;

  // Determine site security states with override support
  const {
    isMalicious: isSiteMalicious,
    isSuspicious: isSiteSuspicious,
    isUnableToScan: isSiteUnableToScan,
  } = getSiteSecurityStates(
    siteScanData,
    blockaidOverrideState,
    signTxNetworkDetails,
  );

  const shouldShowSiteWarning =
    isSiteMalicious || isSiteSuspicious || isSiteUnableToScan;

  // rebuild transaction to get Transaction prototypes
  const transaction = TransactionBuilder.fromXdr(
    transactionXdr,
    _networkPassphrase as string,
  );

  let _sequence = "";

  if (!("innerTransaction" in transaction)) {
    _sequence = transaction.sequence;
  }

  // A fee bump has no memo of its own. The memo is in the inner transaction,
  // so read it from there. Otherwise, the memo-required check blocks a fee
  // bump even when the inner transaction has a memo.
  const _memo =
    "innerTransaction" in transaction
      ? transaction.innerTransaction.memo
      : transaction.memo;

  const decodedMemo = decodeMemo(_memo);

  const memo = decodedMemo?.value;

  // Check if memo is required based on flaggedKeys (populated by background script)
  // flaggedKeys is already validated when the transaction is received, so no need to re-validate
  const isMemoRequired = Object.values(flaggedKeys).some(
    ({ tags }) => tags.includes(TRANSACTION_WARNING.memoRequired) && !memo,
  );

  const resolveFederatedAddress = useCallback(async (inputDest: string) => {
    let resolvedPublicKey;
    try {
      const fedResp = await Federation.Server.resolve(inputDest);
      resolvedPublicKey = fedResp.account_id;
    } catch (e) {
      console.error(e);
    }

    return resolvedPublicKey;
  }, []);

  const decodeAccountToSign = async () => {
    if (_accountToSign) {
      if (isMuxedAccount(_accountToSign)) {
        const mAccount = MuxedAccount.fromAddress(_accountToSign, "0");
        accountToSign = mAccount.baseAccount().accountId();
      }
      if (isFederationAddress(_accountToSign)) {
        accountToSign = (await resolveFederatedAddress(
          accountToSign!,
        )) as string;
      }
    }
  };
  decodeAccountToSign();

  useEffect(() => {
    const getData = async () => {
      await fetchData();
    };
    getData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (isMemoRequired) {
      emitMetric(METRIC_NAMES.signingTransactionBlocked, {
        reason_code: "memo_required",
      });
    }
  }, [isMemoRequired]);

  // Disable submit when memo is missing or domain not allowed
  const isSubmitDisabled =
    isMemoRequired || !isDomainListedAllowed || stateChanges.isConfirmBlocked;

  if (
    signTxState.state === RequestState.IDLE ||
    signTxState.state === RequestState.LOADING
  ) {
    return <Loading />;
  }

  const hasError = signTxState.state === RequestState.ERROR;
  if (signTxState.data?.type === AppDataType.REROUTE) {
    if (signTxState.data.shouldOpenTab) {
      openTab(newTabHref(signTxState.data.routeTarget));
      closeWindow();
    }
    return (
      <Navigate
        to={`${signTxState.data.routeTarget}${location.search}`}
        state={{ from: location }}
        replace
      />
    );
  }

  if (!hasError) {
    reRouteOnboarding({
      type: signTxState.data.type,
      applicationState: signTxState.data.applicationState,
      state: signTxState.state,
    });
  }

  // Handle potential missing networkDetails
  if (!signTxState.data?.networkDetails) {
    return (
      <WarningMessage
        variant={WarningMessageVariant.warning}
        handleCloseClick={() => window.close()}
        isActive
        header={t("Unable to load network details")}
      >
        <p>{t("Please try again.")}</p>
      </WarningMessage>
    );
  }

  const { networkName, networkPassphrase } = signTxState.data.networkDetails;

  const scanResult = signTxState.data?.scanResult;
  const isUnableToScan = shouldTreatAsUnableToScan(scanResult);
  const isSuspiciousCheck = isTxSuspicious(scanResult);

  const hasNonBenignValidation =
    isSuspiciousCheck ||
    !!(
      scanResult?.validation &&
      "result_type" in scanResult.validation &&
      (scanResult.validation.result_type === "Malicious" ||
        scanResult.validation.result_type === "Warning")
    );
  const hasSimulationError = !!(
    scanResult?.simulation && "error" in scanResult.simulation
  );
  const showBlockAidDetails =
    isUnableToScan ||
    hasSimulationError ||
    hasNonBenignValidation ||
    shouldShowSiteWarning;
  const btnIsDestructive =
    (scanResult?.validation &&
      "result_type" in scanResult.validation &&
      scanResult.validation.result_type === "Malicious") ||
    isSiteMalicious;

  // Single Blockaid verdict for the banner: the worst of the transaction scan
  // and the requesting site's scan. Entity is "transaction" when the tx itself
  // is flagged, otherwise "site" (so the copy matches what was actually flagged).
  const txSecurityLevel = getTransactionSecurityLevel(
    scanResult,
    isUnableToScan,
    blockaidOverrideState,
  );
  const siteSecurityLevel = isSiteMalicious
    ? SecurityLevel.MALICIOUS
    : isSiteSuspicious
      ? SecurityLevel.SUSPICIOUS
      : isSiteUnableToScan
        ? SecurityLevel.UNABLE_TO_SCAN
        : null;
  const blockaidSecurityLevel = mergeSecurityLevels([
    txSecurityLevel,
    siteSecurityLevel,
  ]);
  const blockaidBannerEntity = txSecurityLevel ? "transaction" : "site";

  // The details sheet only receives the transaction scan, so carry the site
  // verdict into it. Otherwise a reverting tx from a malicious site would open
  // a "Likely to fail" sheet that never mentions the site risk the banner
  // reported.
  const isSiteFlagged = isSiteMalicious || isSiteSuspicious;
  const blockaidSheetSiteWarnings: BlockaidWarning[] = isSiteFlagged
    ? [
        {
          description: isSiteMalicious
            ? t("This site was flagged as malicious")
            : t("This site was flagged as suspicious"),
          isError: isSiteMalicious,
        },
      ]
    : [];

  if (_networkPassphrase !== networkPassphrase) {
    return (
      <WarningMessage
        variant={WarningMessageVariant.warning}
        handleCloseClick={() => window.close()}
        isActive
        header={`${t("Varial is set to")} ${networkName}`}
      >
        <p>
          {`${t("The transaction you’re trying to sign is on")} `}
          {PASSPHRASE_TO_NETWORK_NAME[_networkPassphrase] ?? _networkPassphrase}
          .
        </p>
        <p>{t("Signing this transaction is not possible at the moment.")}</p>
      </WarningMessage>
    );
  }

  if (!isHttpsDomain && !isNonSSLEnabled) {
    return <SSLWarningMessage url={domain} />;
  }

  const { currentAccount } = signTxState.data?.signFlowState!;
  // The account that signs. The data hook resolves it from `accountToSign`
  // and uses it for balances and icons, so use the same account here.
  const { publicKey } = signTxState.data;

  // Check if user has enough XLM for the fee - skip warning if balances unavailable.
  // Only the fee source pays the fee, so skip the check when the selected
  // account is not the fee source.
  const balances = signTxState.data?.balances;
  const isFeeSource = isSameAccount(
    getFeeSourceAccount(transaction),
    publicKey,
  );
  const hasEnoughXlm =
    balances && isFeeSource
      ? hasEnoughXlmForFee(balances.balances, stroopToXlm(_fee as string))
      : true; // If balances unavailable, assume user can proceed

  if (
    currentAccount.publicKey &&
    !hasEnoughXlm &&
    !hasAcceptedInsufficientFee
  ) {
    return (
      <WarningMessage
        handleCloseClick={() => setHasAcceptedInsufficientFee(true)}
        isActive
        variant={WarningMessageVariant.warning}
        header={t("INSUFFICIENT FUNDS FOR FEE")}
      >
        <p data-testid="InsufficientBalanceWarning">
          <Trans domain={domain}>
            Your available XLM balance is not enough to pay for the transaction
            fee.
          </Trans>
        </p>
      </WarningMessage>
    );
  }

  const punycodedDomain = getPunycodedDomain(domain);
  const isDomainValid = punycodedDomain === domain;

  const favicon = getSiteFavicon(domain);
  const validDomain = isDomainValid ? punycodedDomain : `xn-${punycodedDomain}`;
  const _tx = transaction as Transaction;
  const hasAuthEntries = _tx.operations.some(
    (op) => op.type === "invokeHostFunction" && op.auth && op.auth.length,
  );
  const trustlineChanges = getTrustlineChangesForAccount(_tx, publicKey);

  const assetDiffs =
    scanResult?.simulation?.status === "Success"
      ? scanResult.simulation.assets_diffs?.[publicKey]
      : undefined;

  /**
   * Renders at most one warning banner based on priority:
   * 1. Domain  – destination domain not in allowlist
   * 2. Blockaid – malicious / suspicious / unable-to-scan result
   * 3. Memo    – required but missing
   */
  const title = hasCallsNotPreviewed
    ? t("Unexpected authorization")
    : t("Confirm Transaction");

  const renderBanner = () => {
    // 1. Domain: site not in allowlist
    if (!isDomainListedAllowed) {
      return <DomainNotAllowedWarningMessage domain={domain} />;
    }

    // 2. Blockaid: malicious / suspicious / unable-to-scan
    if (showBlockAidDetails && blockaidSecurityLevel) {
      return (
        <div className="SignTransaction__BlockaidDetails">
          <BlockaidBanner
            securityLevel={blockaidSecurityLevel}
            entity={blockaidBannerEntity}
            onClick={() => setIsOnBlockaidSheet(true)}
            dataTestId="sign-tx-blockaid-banner"
          />
        </div>
      );
    }

    // 3. Memo required
    if (isMemoRequired) {
      return <MemoRequiredLabel onClick={() => setActivePaneIndex(2)} />;
    }

    return null;
  };

  return isPasswordRequired ? (
    <VerifyAccount
      isApproval
      customBackAction={() => setIsPasswordRequired(false)}
      customSubmit={verifyPasswordThenSign}
    />
  ) : (
    <>
      {hwStatus === ShowOverlayStatus.IN_PROGRESS && hardwareWalletType && (
        <HardwareSign walletType={hardwareWalletType} uuid={uuid} url={url} />
      )}
      {/* The request floats as a card over the dimmed window, like every other
          sheet and like mobile's dApp sheets. Dismissing it (backdrop, Escape)
          rejects the request, the same as Cancel. */}
      <SlideupModal
        isModalOpen
        setIsModalOpen={() => rejectAndClose()}
        ariaLabel={t("Confirm Transaction")}
      >
        <SheetLayout
          header={
            isOnNotPreviewed ? (
              <SheetHeader
                layout={SheetHeaderLayout.Centered}
                title={t("Not previewed")}
                onClose={() => setIsOnNotPreviewed(false)}
              />
            ) : !isOnBlockaidSheet && activePaneIndex === DETAILS_PANE_INDEX ? (
              <SheetHeader
                layout={SheetHeaderLayout.Centered}
                title={t("Transaction Details")}
                onClose={() => setActivePaneIndex(0)}
              />
            ) : hasStateChanges &&
              !isOnBlockaidSheet &&
              activePaneIndex === 0 ? (
              <SignTitleRow
                favicon={favicon}
                title={title}
                domain={validDomain}
              />
            ) : undefined
          }
          footer={
            <div className="SignTransaction__Actions">
              {hasStateChanges && !showBlockAidDetails && <TrustNotice />}
              <div className="SignTransaction__Actions__BtnRow">
                {showBlockAidDetails ? (
                  <div className="SignTransaction__Actions__BtnRowReject">
                    <Button
                      isFullWidth
                      isRounded
                      size="lg"
                      variant={btnIsDestructive ? "destructive" : "secondary"}
                      onClick={() => rejectAndClose()}
                    >
                      <span className="SignTransaction__CancelBtn">
                        {t("Cancel")}
                      </span>
                    </Button>
                    <Button
                      disabled={isSubmitDisabled}
                      variant={btnIsDestructive ? "error" : "tertiary"}
                      isFullWidth
                      isRounded
                      size="lg"
                      isLoading={isConfirming}
                      onClick={() => handleApprove()}
                      className={`SignTransaction__Action__ConfirmAnyway ${btnIsDestructive ? "" : "Warning"}`}
                    >
                      {t("Confirm anyway")}
                    </Button>
                  </div>
                ) : (
                  <>
                    <Button
                      isFullWidth
                      isRounded
                      size="lg"
                      variant="tertiary"
                      onClick={() => rejectAndClose()}
                    >
                      <span className="SignTransaction__CancelBtn">
                        {t("Cancel")}
                      </span>
                    </Button>
                    <Button
                      data-testid="sign-transaction-sign"
                      disabled={isSubmitDisabled}
                      // Calls the preview does not cover need a closer look.
                      variant={
                        hasCallsNotPreviewed ? "destructive" : "secondary"
                      }
                      isFullWidth
                      isRounded
                      size="lg"
                      isLoading={isConfirming}
                      onClick={() => handleApprove()}
                    >
                      {t("Confirm")}
                    </Button>
                  </>
                )}
              </div>
            </div>
          }
        >
          <div data-testid="SignTransaction" className="SignTransaction">
            {isOnNotPreviewed ? (
              <CallsNotPreviewedList calls={stateChanges.callsNotPreviewed} />
            ) : isOnBlockaidSheet ? (
              <BlockAidScanExpanded
                scanResult={scanResult}
                extraWarnings={blockaidSheetSiteWarnings}
                extraSeverityLevel={isSiteFlagged ? siteSecurityLevel : null}
                onClose={() => setIsOnBlockaidSheet(false)}
              />
            ) : (
              <MultiPaneSlider
                activeIndex={activePaneIndex}
                panes={[
                  <div className="SignTransaction__Body">
                    <div className="SignTransaction__Body__Wrapper">
                      {!hasStateChanges && (
                        <div className="SignTransaction__TitleRow">
                          <img
                            className="PunycodedDomain__favicon"
                            src={favicon}
                            alt={t("Site favicon")}
                          />
                          <div className="SignTransaction__TitleRow__Detail">
                            <span className="SignTransaction__TitleRow__Title">
                              {title}
                            </span>
                            <span className="SignTransaction__TitleRow__Domain">
                              {validDomain}
                            </span>
                          </div>
                        </div>
                      )}
                      {!hasWarningsInSection && renderBanner()}
                      {hasCallsNotPreviewed && (
                        <CallsNotPreviewedBanner
                          count={stateChanges.callsNotPreviewed.length}
                          onClick={() => setIsOnNotPreviewed(true)}
                        />
                      )}
                      {hasStateChanges ? (
                        <StateChangesSection
                          state={stateChanges.state}
                          groups={stateChanges.groups}
                          requestType={StateChangesRequestType.TRANSACTION}
                          networkPassphrase={stateChanges.networkPassphrase}
                          icons={stateChanges.icons}
                          banners={
                            hasWarningsInSection ? renderBanner() : undefined
                          }
                        />
                      ) : (
                        <>
                          {assetDiffs && (
                            <AssetDiffs
                              icons={signTxState.data?.icons || {}}
                              assetDiffs={assetDiffs}
                            />
                          )}
                          {trustlineChanges.length > 0 && (
                            <Trustline
                              operations={trustlineChanges}
                              icons={signTxState.data?.icons || {}}
                            />
                          )}
                        </>
                      )}
                      <div className="SignTransaction__Metadata">
                        <div className="SignTransaction__Metadata__Row">
                          <div className="SignTransaction__Metadata__Label">
                            {!hasStateChanges && <Icon.Wallet01 />}
                            <span>
                              {hasStateChanges ? t("Account") : t("Wallet")}
                            </span>
                          </div>
                          <div className="SignTransaction__Metadata__Value">
                            <KeyIdenticon publicKey={publicKey} />
                          </div>
                        </div>
                        <div className="SignTransaction__Metadata__Row">
                          <div className="SignTransaction__Metadata__Label">
                            {!hasStateChanges && <Icon.Globe02 />}
                            <span>{t("Network")}</span>
                          </div>
                          <div className="SignTransaction__Metadata__Value">
                            <span>{networkName}</span>
                          </div>
                        </div>
                        <div className="SignTransaction__Metadata__Row">
                          <div className="SignTransaction__Metadata__Label">
                            {!hasStateChanges && <Icon.Route />}
                            <span>{t("Fee")}</span>
                          </div>
                          <div className="SignTransaction__Metadata__Value">
                            <span>
                              {`${formatTokenAmount(new BigNumber(_fee), CLASSIC_ASSET_DECIMALS)} XLM `}
                            </span>
                          </div>
                        </div>
                        <div className="SignTransaction__Metadata__Row SignTransaction__Metadata__Row--memo">
                          <div className="SignTransaction__Metadata__Label">
                            {!hasStateChanges && <Icon.File02 />}
                            <span>{t("Memo")}</span>
                          </div>
                          <div className="SignTransaction__Metadata__Value SignTransaction__Metadata__Value--memo">
                            <TruncatedMemo
                              memo={decodedMemo && decodedMemo.value}
                              className="SignTransaction__Metadata__Memo"
                            />
                          </div>
                        </div>
                      </div>
                      <TransactionDetailsButton
                        className="SignTransaction__TransactionDetailsBtn"
                        testId="sign-transaction-details-btn"
                        onClick={() => setActivePaneIndex(1)}
                      />
                    </div>
                  </div>,
                  <div className="SignTransaction__Body">
                    <div className="SignTransaction__Body__Wrapper">
                      <div className="SignTransaction__TransactionDetails">
                        <div className="SignTransaction__TransactionDetails__Summary">
                          <Summary
                            sequenceNumber={_sequence}
                            fee={_fee}
                            memo={decodedMemo}
                            xdr={transactionXdr}
                            operationNames={_tx.operations.map(
                              (op) =>
                                OPERATION_TYPES[
                                  op.type as keyof typeof OPERATION_TYPES
                                ] || op.type,
                            )}
                          />
                        </div>
                        {hasAuthEntries && (
                          <AuthEntries
                            entries={
                              (
                                _tx
                                  .operations[0] as Operation.InvokeHostFunction
                              ).auth?.map((authEntry) => ({
                                invocation: authEntry.rootInvocation,
                                boundAddress:
                                  getAuthEntryBoundAddress(authEntry),
                              })) || []
                            }
                          />
                        )}
                        <Details
                          operations={_tx.operations}
                          flaggedKeys={flaggedKeys}
                          isMemoRequired={isMemoRequired}
                        />
                      </div>
                    </div>
                  </div>,
                  <div className="SignTransaction__Body">
                    <div className="SignTransaction__Body__Wrapper">
                      <div className="SignTransaction__TransactionDetails">
                        <SheetHeader
                          title={t("Memo is required")}
                          onClose={() => setActivePaneIndex(0)}
                        />
                        <div className="SignTransaction__TransactionDetails__Summary">
                          <div className="WarningMessage__infoBlock WarningMessage__infoBlock--warning">
                            <div className="WarningMessage__header">
                              <Icon.InfoOctagon className="WarningMessage__icon" />
                              <div>{t("Memo is required")}</div>
                            </div>
                          </div>
                          <div>
                            {t(
                              "A destination account requires the use of the memo field which is not present in the transaction you’re about to sign.",
                            )}
                          </div>
                          <div>
                            {t(
                              "Varial automatically disabled the option to sign this transaction.",
                            )}
                          </div>
                          <div>
                            {t(
                              "Check the destination account memo requirements and include it in the transaction.",
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>,
                ]}
              />
            )}
          </div>
        </SheetLayout>
      </SlideupModal>
    </>
  );
};

interface AssetDiffsProps {
  assetDiffs: Array<BlockaidAssetDiff>;
  icons: AssetIcons;
}

const AssetDiffs = ({ assetDiffs, icons }: AssetDiffsProps) => {
  const renderAssetDiffs = (diff: BlockaidAssetDiff) => {
    const asset = diff.asset as Record<string, unknown>;
    const code =
      typeof asset.symbol === "string"
        ? asset.symbol
        : typeof asset.code === "string"
          ? asset.code
          : null;
    const issuer =
      diff.asset_type === "NATIVE"
        ? ""
        : typeof asset.issuer === "string"
          ? asset.issuer
          : typeof asset.address === "string"
            ? asset.address
            : null;

    if (code === null || issuer === null) {
      return null;
    }

    const rawDecimals = asset.decimals;
    if (
      rawDecimals !== undefined &&
      (typeof rawDecimals !== "number" ||
        !Number.isFinite(rawDecimals) ||
        !Number.isInteger(rawDecimals) ||
        rawDecimals < 0)
    ) {
      return null;
    }
    const decimals =
      (rawDecimals as number | undefined) ?? CLASSIC_ASSET_DECIMALS;

    return (
      <div className="SignTransaction__AssetDiffRow">
        <div className="SignTransaction__AssetDiffRow__Asset">
          <AssetIcon
            assetIcons={!isNativeAssetPair(code, issuer) ? icons : {}}
            code={code}
            issuerKey={issuer}
          />
          {code}
        </div>
        {diff.in && (
          <div className="SignTransaction__AssetDiffRow__Amount Credit">
            {`+${formatTokenAmount(new BigNumber(diff.in.raw_value), decimals)}`}
          </div>
        )}
        {diff.out && (
          <div className="SignTransaction__AssetDiffRow__Amount Debit">
            {`-${formatTokenAmount(new BigNumber(diff.out.raw_value), decimals)}`}
          </div>
        )}
      </div>
    );
  };
  return (
    <div className="SignTransaction__AssetDiffs">
      {assetDiffs.map(renderAssetDiffs)}
    </div>
  );
};

interface TrustlineProps {
  operations: Operation.ChangeTrust[];
  icons: AssetIcons;
}

export const Trustline = ({ operations, icons }: TrustlineProps) => {
  const { t } = useTranslation();
  const renderTrustlineChanges = (operation: Operation.ChangeTrust) => {
    const { line, limit } = operation;
    const isRemoveTrustline = new BigNumber(limit).isZero();

    const renderTrustlineAsset = (line: Asset | LiquidityPoolAsset) => {
      if ("code" in line) {
        const { code, issuer } = line;
        return (
          <>
            <AssetIcon
              assetIcons={!isNativeAssetPair(code, issuer) ? icons : {}}
              code={code}
              issuerKey={issuer}
            />
            {code}
          </>
        );
      }
      const parameters = line.getLiquidityPoolParameters();
      const poolId = getLiquidityPoolId("constant_product", parameters);
      return (
        <>
          <AssetIcon assetIcons={{}} code={""} issuerKey={""} isLPShare />
          {xdr.encodeBytes(poolId, "hex")}
        </>
      );
    };

    return (
      <div className="SignTransaction__TrustlineRow">
        <div
          className="SignTransaction__TrustlineRow__Asset"
          data-testid="SignTransaction__TrustlineRow__Asset"
        >
          {renderTrustlineAsset(line)}
        </div>
        <div
          className="SignTransaction__TrustlineRow__Type"
          data-testid="SignTransaction__TrustlineRow__Type"
        >
          {isRemoveTrustline ? (
            <>
              <Icon.MinusCircle />
              <span>{t("Remove Trustline")}</span>
            </>
          ) : (
            <>
              <Icon.PlusCircle />
              <span>{t("Add Trustline")}</span>
            </>
          )}
        </div>
      </div>
    );
  };
  return (
    <div className="SignTransaction__Trustlines">
      {operations.map(renderTrustlineChanges)}
    </div>
  );
};
