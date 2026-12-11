import React, { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button, Icon, Loader, Notification } from "@stellar/design-system";
import { Asset, BASE_FEE, Transaction, TransactionBuilder } from "stellar-sdk";

import { NetworkDetails } from "@shared/constants/stellar";
import { RequestState } from "constants/request";
import {
  getCanonicalFromAsset,
  stroopToXlm,
  truncateString,
  xlmToStroop,
} from "helpers/stellar";
import { SheetHeader, SheetHeaderLayout } from "popup/components/SheetHeader";
import { SheetLayout } from "popup/components/SheetLayout";
import { useNetworkFees } from "popup/helpers/useNetworkFees";
import { MultiPaneSlider } from "popup/components/SlidingPaneSwitcher";
import { KeyIdenticon } from "popup/components/identicons/KeyIdenticon";
import { AssetIcon } from "popup/components/account/AccountAssets";
import { CopyValue } from "popup/components/CopyValue";
import { TrustlineInfoSheet } from "popup/components/InternalTransaction/ReviewTransaction/components/TrustlineInfoSheet";
import { TransactionDetailsButton } from "popup/components/TransactionDetailsButton";
import { View } from "popup/basics/layout/View";
import StellarLogo from "popup/assets/stellar-logo.png";
import { Summary } from "popup/views/SignTransaction/Preview/Summary";
import { Details } from "popup/views/SignTransaction/Preview/Details";
import { OPERATION_TYPES, TRANSACTION_WARNING } from "constants/transaction";
import { Trustline } from "popup/views/SignTransaction";
import { BlockAidAssetScanExpanded } from "popup/components/WarningMessages";
import { BlockaidBanner } from "popup/components/BlockaidBanner";
import { SecurityLevel } from "popup/constants/blockaid";
import {
  useBlockaidOverrideState,
  getAssetSecurityLevel,
} from "popup/helpers/blockaid";
import {
  emitSigningRejected,
  SigningKind,
  SigningSource,
} from "popup/metrics/signing";

import { useGetChangeTrustData } from "./hooks/useChangeTrustData";
import { Fee } from "./Settings/Fee";
import { Timeout } from "./Settings/Timeout";
import { Memo } from "./Settings/Memo";
import { SubmitTransaction } from "./SubmitTx";

import "./styles.scss";

enum ActiveBodyContent {
  details = "details",
  fee = "fee",
  timeout = "timeout",
  memo = "memo",
  submitTx = "submit-tx",
}

interface ChangeTrustInternalProps {
  asset: {
    code: string;
    issuer: string;
    image: string | null;
    domain: string | null;
    contract?: string;
  };
  networkDetails: NetworkDetails;
  publicKey: string;
  addTrustline: boolean;
  onCancel: () => void;
  onSuccess?: () => void;
  // Fired once when the trustline transaction succeeds (before any button).
  // The external Add Token flow resolves the dApp request here so the response
  // tracks the actual transaction rather than the Done button.
  onTransactionSuccess?: () => void;
  // Dismiss after a FAILED submit. Defaults to onCancel; the external Add Token
  // flow passes a handler that rejects the dApp request so it doesn't hang.
  onClose?: () => void;
  // Initial fee (in XLM) for the transaction. The external Add Token (SAC)
  // flow passes the network-recommended fee it already displayed so the
  // charged fee matches the disclosed one. Defaults to the base fee.
  initialFee?: string;
  // When rendered as a full popup view (the external Add Token flow) rather
  // than inside the content-sized in-app modal, fill the available height so
  // the action buttons / submit footer pin to the bottom instead of floating.
  /** Hides SubmitTx's "you can close this screen" hint, which only makes
   * sense in the standalone popup. */
  hideCloseTabHint?: boolean;
  /** Rendered as a page (AddToken's trustline review) rather than inside a
   * sheet: gets its own scroll region and fills the page height. */
  isStandalone?: boolean;
  /**
   * The confirm pane's summary. `addTrustline` is the add-token sheet's, for
   * a classic token added from elsewhere in the app (a position whose
   * trustline was removed): "Add token" over the token and its code, with no
   * domain line; the trustline it creates; the reserve it locks, which opens
   * the trustline's explanation in place; the account, the fee and the
   * token's contract. Everything else (the Blockaid banner and its gating,
   * the settings, the submit and its result screens) is the review's own.
   * Defaults to Manage Assets' summary.
   */
  summaryLayout?: "default" | "addTrustline";
}

export const ChangeTrustInternal = ({
  asset,
  addTrustline,
  publicKey,
  networkDetails,
  onCancel,
  onSuccess,
  onTransactionSuccess,
  onClose,
  initialFee,
  hideCloseTabHint = false,
  isStandalone = false,
  summaryLayout = "default",
}: ChangeTrustInternalProps) => {
  const activeOptionsRef = useRef<HTMLDivElement>(null);
  const [activePaneIndex, setActivePaneIndex] = useState(0);
  // The expanded Blockaid "Do not proceed" sheet renders in-flow (replacing the
  // body in place) rather than as a horizontal slider pane. Its own boolean
  // gate keeps it out of the slider.
  const [isOnBlockaidSheet, setIsOnBlockaidSheet] = useState(false);
  // The add-trustline summary's reserve row opens the trustline's
  // explanation in-flow too, in place of the review and its actions.
  const [isOnTrustlineSheet, setIsOnTrustlineSheet] = useState(false);
  const [activeBodyContent, setActiveBodyContent] = useState(
    ActiveBodyContent.details,
  );
  // True once the user approves. This component renders only while the
  // trustline review is open, so anything else that unmounts it is the user
  // leaving without deciding — including the enclosing modal's backdrop,
  // which no button handler sees.
  const hasApprovedRef = useRef(false);

  useEffect(
    () => () => {
      if (!hasApprovedRef.current) {
        emitSigningRejected(SigningKind.Transaction, {
          source: SigningSource.Internal,
        });
      }
    },
    [],
  );

  /**
   * Approves the review and moves to the submit step.
   *
   * Every route to that step goes through here, including the one behind the
   * Blockaid warning. A route that skipped the latch would report an approval
   * and then a rejection for the same transaction.
   */
  const onApproveReview = () => {
    hasApprovedRef.current = true;
    setActiveBodyContent(ActiveBodyContent.submitTx);
  };

  const { t } = useTranslation();

  // Check override state (takes precedence, dev mode only)
  const blockaidOverrideState = useBlockaidOverrideState();
  const { recommendedFee } = useNetworkFees();

  const baseFeeStroops = stroopToXlm(BASE_FEE).toString();
  const [fee, setFee] = useState(initialFee ?? baseFeeStroops);
  const [timeout, setTimeout] = useState("180");
  const [memo, setMemo] = useState("");
  const [isSettingsSelectorOpen, setSettingsSelectorOpen] =
    React.useState(false);

  const { state } = useGetChangeTrustData({
    asset,
    assetImage: asset.image,
    addTrustline,
    publicKey,
    networkDetails,
    recommendedFee: fee,
  });

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (
        activeOptionsRef.current &&
        !activeOptionsRef.current.contains(event.target as Node)
      ) {
        setSettingsSelectorOpen(false);
      }
    }

    document.addEventListener("mousedown", handleClickOutside);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, [activeOptionsRef]);

  if (
    state.state === RequestState.LOADING ||
    state.state === RequestState.IDLE
  ) {
    return (
      <div data-testid="ChangeTrustInternal" className="ChangeTrustInternal">
        <div className="ChangeTrustInternal__Loading">
          <Loader size="2rem" />
        </div>
      </div>
    );
  }

  if (state.state === RequestState.ERROR) {
    return (
      <div data-testid="ChangeTrustInternal" className="ChangeTrustInternal">
        <div className="ChangeTrustInternal__Error">
          <Notification
            variant="error"
            title={t("Failed to build transaction.")}
          >
            {t("An unknown error has occured while building this transaction.")}
          </Notification>
        </div>
      </div>
    );
  }

  const canonical = getCanonicalFromAsset(asset.code, asset.issuer);
  // After early returns, we know state.data is defined, so xdr is defined
  const xdrDefined = state.data.transactionXDR;
  const flaggedKeys = state.data.flaggedKeys;
  const icons = { [canonical]: asset.image };

  let sequence = "";
  const transaction = TransactionBuilder.fromXdr(
    xdrDefined,
    networkDetails.networkPassphrase,
  ) as Transaction;
  if (!("innerTransaction" in transaction)) {
    sequence = transaction.sequence;
  }

  // Check if memo is required based on flaggedKeys (populated by background script)
  // flaggedKeys is already validated when the transaction is built, so no need to re-validate
  const isMemoRequired = Object.values(flaggedKeys).some(
    ({ tags }) => tags.includes(TRANSACTION_WARNING.memoRequired) && !memo,
  );
  const operations = transaction.operations;
  const trustlineChanges = transaction.operations.filter(
    (op) => op.type === "changeTrust",
  );

  // Determine if asset is malicious (Malicious result_type takes precedence over overrides)
  const isMalicious =
    state.data?.scanResult?.result_type === "Malicious" ||
    blockaidOverrideState === SecurityLevel.MALICIOUS;

  // Determine if blockaid warnings should be shown.
  // shouldTreatAssetAsUnableToScan applies the network gate (only mainnet),
  // so we no longer need to AND with isMainnet here.
  const shouldShowBlockaidWarning =
    state.data &&
    (isMalicious ||
      state.data.isAssetSuspicious ||
      state.data.isAssetUnableToScan);

  /**
   * Horizontal slider panes (Blockaid renders in-flow via isOnBlockaidSheet,
   * not as a slider pane):
   * - [Confirm Transaction, Details]
   */
  const paneConfig = {
    confirmIndex: 0,
    detailsIndex: 1,
  };

  // Build panes in order (no hooks on JSX)
  const panes: React.ReactNode[] = [];

  // Blockaid expanded sheet — rendered in-flow, not as a slider pane.
  const blockaidPane = (
    <BlockAidAssetScanExpanded
      scanResult={state.data.scanResult}
      onClose={() => {
        setIsOnBlockaidSheet(false);
      }}
    />
  );

  const blockaidBanner = (
    <BlockaidBanner
      securityLevel={getAssetSecurityLevel({
        blockaidData: state.data.scanResult,
        blockaidOverrideState,
        networkDetails,
      })}
      entity="token"
      onClick={() => setIsOnBlockaidSheet(true)}
      dataTestId="blockaid-banner-change-trust"
    />
  );

  const isAddTrustlineSummary = summaryLayout === "addTrustline";
  // A classic token's contract is its SAC, which its code and issuer derive.
  // Only the add-trustline summary shows it; the build never uses it.
  const tokenAddress = isAddTrustlineSummary
    ? new Asset(asset.code, asset.issuer).contractId(
        networkDetails.networkPassphrase,
      )
    : "";

  // Confirm Transaction pane
  const confirmPane = isAddTrustlineSummary ? (
    <div
      className="ChangeTrustInternal__Body"
      data-testid="ChangeTrustInternal__Body"
    >
      <div
        className="ChangeTrustInternal__Body__Wrapper ChangeTrustInternal__AddTrustline"
        data-testid="ChangeTrustInternal__AddTrustline"
      >
        <div className="ChangeTrustInternal__AddTrustline__Header">
          <span
            className="ChangeTrustInternal__AddTrustline__Title"
            data-testid="ChangeTrustInternal__AddTrustline__Title"
          >
            {t("Add token")}
          </span>
          <div className="ChangeTrustInternal__AddTrustline__Logo">
            <AssetIcon
              assetIcons={icons}
              code={asset.code}
              issuerKey={asset.issuer}
            />
          </div>
          <span
            className="ChangeTrustInternal__AddTrustline__Code"
            data-testid="ChangeTrustInternal__AddTrustline__Code"
          >
            {asset.code}
          </span>
        </div>
        {blockaidBanner}
        <div className="ChangeTrustInternal__Metadata">
          <div
            className="ChangeTrustInternal__Metadata__Row"
            data-testid="ChangeTrustInternal__AddTrustline__CreateTrustline"
          >
            <div className="ChangeTrustInternal__Metadata__Label">
              <span>{t("Create trustline")}</span>
            </div>
            <div className="ChangeTrustInternal__Metadata__Value ChangeTrustInternal__AddTrustline__Token">
              <span>{asset.code}</span>
              <AssetIcon
                assetIcons={icons}
                code={asset.code}
                issuerKey={asset.issuer}
              />
            </div>
          </div>
        </div>
        <button
          type="button"
          className="ChangeTrustInternal__AddTrustline__Reserve"
          onClick={() => setIsOnTrustlineSheet(true)}
          data-testid="ChangeTrustInternal__AddTrustline__Reserve"
        >
          <span className="ChangeTrustInternal__AddTrustline__Reserve__Label">
            <Icon.InfoCircle />
            {t("0.5 XLM is required as a reserve")}
          </span>
          <Icon.ChevronRight />
        </button>
        <div className="ChangeTrustInternal__Metadata">
          <div
            className="ChangeTrustInternal__Metadata__Row"
            data-testid="ChangeTrustInternal__AddTrustline__Account"
          >
            <div className="ChangeTrustInternal__Metadata__Label">
              <span>{t("Account")}</span>
            </div>
            <div className="ChangeTrustInternal__Metadata__Value">
              <KeyIdenticon publicKey={publicKey} />
            </div>
          </div>
          <div
            className="ChangeTrustInternal__Metadata__Row"
            data-testid="ChangeTrustInternal__AddTrustline__Fee"
          >
            <div className="ChangeTrustInternal__Metadata__Label">
              <span>{t("Fee")}</span>
            </div>
            <div className="ChangeTrustInternal__Metadata__Value">
              <span>{`${fee} XLM`}</span>
            </div>
          </div>
          <div
            className="ChangeTrustInternal__Metadata__Row"
            data-testid="ChangeTrustInternal__AddTrustline__TokenAddress"
          >
            <div className="ChangeTrustInternal__Metadata__Label">
              <span>{t("Token address")}</span>
            </div>
            <div className="ChangeTrustInternal__Metadata__Value">
              <CopyValue
                value={tokenAddress}
                displayValue={truncateString(tokenAddress)}
              />
            </div>
          </div>
        </div>
        <TransactionDetailsButton
          className="ChangeTrustInternal__TransactionDetailsBtn"
          testId="change-trust-details-btn"
          onClick={() => setActivePaneIndex(paneConfig.detailsIndex)}
        />
      </div>
    </div>
  ) : (
    <div
      className="ChangeTrustInternal__Body"
      data-testid="ChangeTrustInternal__Body"
    >
      <div className="ChangeTrustInternal__Body__Wrapper">
        <div
          className="ChangeTrustInternal__TitleRow"
          data-testid="ChangeTrustInternal__TitleRow"
        >
          <img src={StellarLogo} alt={t("Stellar Logo")} />
          <div className="ChangeTrustInternal__TitleRow__Detail">
            <span className="ChangeTrustInternal__TitleRow__Title">
              {t("Confirm Transaction")}
            </span>
            <span
              className="SignTransaction__TitleRow__Domain"
              data-testid="ChangeTrustInternal__TitleRow__Domain"
            >
              {asset.domain}
            </span>
          </div>
        </div>
        {blockaidBanner}
        {trustlineChanges.length > 0 && (
          <Trustline operations={trustlineChanges} icons={icons} />
        )}
        <div className="ChangeTrustInternal__Metadata">
          <div className="ChangeTrustInternal__Metadata__Row">
            <div className="ChangeTrustInternal__Metadata__Label">
              <Icon.Wallet01 />
              <span>{t("Wallet")}</span>
            </div>
            <div className="ChangeTrustInternal__Metadata__Value">
              <KeyIdenticon publicKey={publicKey} />
            </div>
          </div>
          <div className="ChangeTrustInternal__Metadata__Row">
            <div
              className="ChangeTrustInternal__Metadata__Label"
              data-testid="ChangeTrustInternal__Metadata__Label__Fee"
            >
              <Icon.Route />
              <span>{t("Fee")}</span>
            </div>
            <div
              className="ChangeTrustInternal__Metadata__Value"
              data-testid="ChangeTrustInternal__Metadata__Value__Fee"
            >
              <span>{`${fee} XLM`}</span>
            </div>
          </div>
        </div>
        <TransactionDetailsButton
          className="ChangeTrustInternal__TransactionDetailsBtn"
          testId="change-trust-details-btn"
          onClick={() => setActivePaneIndex(paneConfig.detailsIndex)}
        />
      </div>
    </div>
  );

  // Transaction details pane. Its header is pinned by the sheet layout while
  // the pane is active, like mobile's details sheet.
  const detailsHeader = (
    <SheetHeader
      layout={SheetHeaderLayout.Centered}
      title={t("Transaction Details")}
      onClose={() => setActivePaneIndex(paneConfig.confirmIndex)}
    />
  );
  const isOnDetailsPane =
    activePaneIndex === paneConfig.detailsIndex && !isOnBlockaidSheet;
  const detailsPane = (
    <div className="ChangeTrustInternal__Body">
      <div className="ChangeTrustInternal__Body__Wrapper">
        <div className="ChangeTrustInternal__TransactionDetails">
          <div className="ChangeTrustInternal__TransactionDetails__Summary">
            <Summary
              sequenceNumber={sequence}
              fee={xlmToStroop(fee).toString()}
              memo={{ value: memo, type: "text" }}
              xdr={xdrDefined}
              operationNames={operations.map(
                (op) =>
                  OPERATION_TYPES[op.type as keyof typeof OPERATION_TYPES] ||
                  op.type,
              )}
            />
          </div>
          <Details
            operations={operations}
            flaggedKeys={flaggedKeys}
            isMemoRequired={isMemoRequired}
          />
        </div>
      </div>
    </div>
  );

  // Build slider panes in order (Blockaid sheet is rendered in-flow, not here)
  panes.push(confirmPane, detailsPane);

  // Button rendering functions
  const renderBlockaidPaneButtons = () => (
    <>
      <Button
        isFullWidth
        isRounded
        size="lg"
        variant={isMalicious ? "destructive" : "secondary"}
        onClick={(e) => {
          e.preventDefault();
          setIsOnBlockaidSheet(false);
        }}
      >
        {t("Cancel")}
      </Button>
      <button
        type="button"
        className={`ReviewTx__TextAction ReviewTx__TextAction--${
          isMalicious ? "error" : "default"
        }`}
        onClick={(e) => {
          e.preventDefault();
          setIsOnBlockaidSheet(false);
        }}
      >
        {t("Continue")}
      </button>
    </>
  );

  const renderBlockaidWarningButtons = () => (
    <>
      <Button
        isFullWidth
        isRounded
        size="lg"
        variant={isMalicious ? "destructive" : "secondary"}
        onClick={onCancel}
      >
        {t("Cancel")}
      </Button>
      <button
        type="button"
        className={`ReviewTx__TextAction ReviewTx__TextAction--${
          isMalicious ? "error" : "default"
        }`}
        onClick={(e) => {
          e.preventDefault();
          onApproveReview();
        }}
      >
        {t("Confirm anyway")}
      </button>
    </>
  );

  const renderSafeCaseButtons = () => (
    <>
      <Button
        isRounded
        size="lg"
        variant="tertiary"
        onClick={() => setSettingsSelectorOpen(true)}
      >
        <Icon.Settings04 />
      </Button>

      <Button
        isFullWidth
        isRounded
        size="lg"
        variant="tertiary"
        onClick={onCancel}
      >
        {t("Cancel")}
      </Button>
      <Button
        variant="secondary"
        isFullWidth
        isRounded
        size="lg"
        onClick={onApproveReview}
      >
        {t("Confirm")}
      </Button>
    </>
  );

  // The fee / timeout / memo / submit-tx panes are self-contained sub-screens
  // that render their own <View.Content> (and header/footer). Only the
  // "details" pane relies on this wrapper's inset for its horizontal padding.
  // Suppress this wrapper's padding for self-contained panes to avoid doubling
  // the inset around those sheets.
  const isSelfContainedPane =
    activeBodyContent === ActiveBodyContent.fee ||
    activeBodyContent === ActiveBodyContent.timeout ||
    activeBodyContent === ActiveBodyContent.memo ||
    activeBodyContent === ActiveBodyContent.submitTx;

  const isOnReview = activeBodyContent === ActiveBodyContent.details;

  const sheet = (
    <div
      data-testid="ChangeTrustInternal"
      className={`ChangeTrustInternal${
        isStandalone ? " ChangeTrustInternal--standalone" : ""
      }`}
    >
      {isOnReview && isOnTrustlineSheet && (
        // The reserve's explanation, in place of the review and its actions:
        // it has its own X and Got it, as in the swap review.
        <SheetLayout>
          <TrustlineInfoSheet
            tokenCode={asset.code}
            onClose={() => setIsOnTrustlineSheet(false)}
          />
        </SheetLayout>
      )}
      {isOnReview && !isOnTrustlineSheet && (
        <SheetLayout
          fill={isStandalone}
          header={isOnDetailsPane ? detailsHeader : undefined}
          footer={
            <div className="ChangeTrustInternal__Actions">
              <div
                className={`ChangeTrustInternal__Actions__BtnRow ${!shouldShowBlockaidWarning && !isOnBlockaidSheet ? "ChangeTrustInternal__Actions__BtnRow--side-by-side" : ""}`}
              >
                {isSettingsSelectorOpen ? (
                  <div
                    className="ChangeTrustInternal__options-actions"
                    ref={activeOptionsRef}
                  >
                    <div
                      className="ChangeTrustInternal__options-actions__row"
                      onClick={() =>
                        setActiveBodyContent(ActiveBodyContent.fee)
                      }
                    >
                      <div className="action-copy">
                        <div className="ChangeTrustInternal__options-actions__label">
                          {t("Fee")}: {`${fee} XLM`}
                        </div>
                        <Icon.Route />
                      </div>
                    </div>
                    <div
                      className="ChangeTrustInternal__options-actions__row"
                      onClick={() =>
                        setActiveBodyContent(ActiveBodyContent.timeout)
                      }
                    >
                      <div className="action-copy">
                        <div className="ChangeTrustInternal__options-actions__label">
                          {t("Timeout (seconds)")}: {`${timeout}(s)`}
                        </div>
                        <Icon.Clock />
                      </div>
                    </div>
                    <div
                      className="ChangeTrustInternal__options-actions__row"
                      onClick={() =>
                        setActiveBodyContent(ActiveBodyContent.memo)
                      }
                    >
                      <div className="action-copy">
                        <div className="ChangeTrustInternal__options-actions__label">
                          {t("Memo")}
                        </div>
                        <Icon.File02 />
                      </div>
                    </div>
                  </div>
                ) : null}
                {isOnBlockaidSheet
                  ? renderBlockaidPaneButtons()
                  : shouldShowBlockaidWarning
                    ? renderBlockaidWarningButtons()
                    : renderSafeCaseButtons()}
              </div>
            </div>
          }
        >
          {isOnBlockaidSheet ? (
            blockaidPane
          ) : (
            <MultiPaneSlider activeIndex={activePaneIndex} panes={panes} />
          )}
        </SheetLayout>
      )}
      {activeBodyContent === ActiveBodyContent.fee && (
        <Fee
          fee={fee}
          onSaveFee={setFee}
          recommendedFee={recommendedFee}
          goBack={() => setActiveBodyContent(ActiveBodyContent.details)}
        />
      )}
      {activeBodyContent === ActiveBodyContent.timeout && (
        <Timeout
          timeout={timeout}
          onSave={setTimeout}
          goBack={() => setActiveBodyContent(ActiveBodyContent.details)}
        />
      )}
      {activeBodyContent === ActiveBodyContent.memo && (
        <Memo
          memo={memo}
          onSave={setMemo}
          goBack={() => setActiveBodyContent(ActiveBodyContent.details)}
        />
      )}
      {activeBodyContent === ActiveBodyContent.submitTx && (
        <SubmitTransaction
          asset={asset}
          addTrustline={addTrustline}
          icons={icons}
          fee={fee}
          goBack={() => setActiveBodyContent(ActiveBodyContent.details)}
          onSuccess={onSuccess ?? onCancel}
          onTransactionSuccess={onTransactionSuccess}
          onClose={onClose ?? onCancel}
          hideCloseTabHint={hideCloseTabHint}
        />
      )}
    </div>
  );

  // The fee / timeout / memo / submit-tx panes are self-contained sub-screens
  // with their own View.Content; the details body pins its actions through
  // SheetLayout instead. A page host still needs View.Content for its scroll
  // region; inside a sheet the card itself scrolls.
  return isSelfContainedPane || isStandalone ? (
    <View.Content hasNoPadding>{sheet}</View.Content>
  ) : (
    sheet
  );
};
