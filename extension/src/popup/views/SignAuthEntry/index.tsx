import React, { useEffect, useState } from "react";
import { Button, Icon } from "@stellar/design-system";
import { Navigate, useLocation } from "react-router-dom";
import { useSelector } from "react-redux";
import { useTranslation } from "react-i18next";
import { Address, hash, xdr } from "stellar-sdk";
import { PASSPHRASE_TO_NETWORK_NAME } from "@shared/constants/stellar";

import { HardwareSign } from "popup/components/hardwareConnect/HardwareSign";
import {
  DomainNotAllowedWarningMessage,
  WarningMessageVariant,
  WarningMessage,
  SSLWarningMessage,
} from "popup/components/WarningMessages";
import {
  isNonSSLEnabledSelector,
  settingsNetworkDetailsSelector,
} from "popup/ducks/settings";
import { ShowOverlayStatus } from "popup/ducks/transactionSubmission";
import { VerifyAccount } from "popup/views/VerifyAccount";

import {
  EntryToSign,
  getPunycodedDomain,
  newTabHref,
  parsedSearchParam,
} from "helpers/urls";
import { useIsDomainListedAllowed } from "popup/helpers/useIsDomainListedAllowed";
import { useGetSignAuthEntryData } from "./hooks/useGetSignAuthEntryData";
import { RequestState } from "constants/request";
import { Loading } from "popup/components/Loading";
import { AppDataType } from "helpers/hooks/useGetAppData";
import { closeWindow, openTab } from "popup/helpers/navigate";
import { useSetupSigningFlow } from "popup/helpers/useSetupSigningFlow";
import { rejectAuthEntry, signEntry } from "popup/ducks/access";
import { publicKeySelector } from "popup/ducks/accountServices";
import { reRouteOnboarding } from "popup/helpers/route";
import { KeyIdenticon } from "popup/components/identicons/KeyIdenticon";
import { getSiteFavicon } from "popup/helpers/getSiteFavicon";
import { AuthEntries } from "popup/components/AuthEntry";
import { parseAuthEntryPreimage } from "popup/helpers/soroban";
import { truncateString } from "helpers/stellar";
import { useMarkQueueActive } from "popup/helpers/useMarkQueueActive";
import { SheetLayout } from "popup/components/SheetLayout";
import { SlideupModal } from "popup/components/SlideupModal";
import { SheetHeader, SheetHeaderLayout } from "popup/components/SheetHeader";
import { TransactionDetailsButton } from "popup/components/TransactionDetailsButton";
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

import "./styles.scss";

export const SignAuthEntry = () => {
  const location = useLocation();
  const { t } = useTranslation();
  const isNonSSLEnabled = useSelector(isNonSSLEnabledSelector);
  const { networkName, networkPassphrase } = useSelector(
    settingsNetworkDetailsSelector,
  );

  const params = parsedSearchParam(location.search) as EntryToSign;
  const { accountToSign, domain } = params;
  const { isDomainListedAllowed } = useIsDomainListedAllowed({
    domain,
  });
  const publicKey = useSelector(publicKeySelector);

  // Mark this queue item as active to prevent TTL cleanup while popup is open
  useMarkQueueActive(params.uuid);

  const [isOnDetails, setIsOnDetails] = useState(false);
  const [isOnNotPreviewed, setIsOnNotPreviewed] = useState(false);

  const { state: signAuthEntryData, fetchData } = useGetSignAuthEntryData(
    accountToSign,
    params.url,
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
    rejectAuthEntry,
    signEntry,
    params.entry,
    params.uuid,
    undefined,
    params.url,
  );

  const stateChanges = useStateChangeGroups({
    authEntryXdr: params.entry,
    accountAddress: publicKey,
    networkDetails:
      signAuthEntryData.data?.type === AppDataType.RESOLVED
        ? signAuthEntryData.data.networkDetails
        : undefined,
  });
  const hasStateChanges = stateChanges.isEnabled;
  const { hasCallsNotPreviewed, hasWarningsInSection } = stateChanges;

  useEffect(() => {
    const getData = async () => {
      await fetchData();
    };
    getData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const isLoading =
    signAuthEntryData.state === RequestState.IDLE ||
    signAuthEntryData.state === RequestState.LOADING;

  if (isLoading) {
    return <Loading />;
  }

  const hasError = signAuthEntryData.state === RequestState.ERROR;
  if (signAuthEntryData.data?.type === AppDataType.REROUTE) {
    if (signAuthEntryData.data.shouldOpenTab) {
      openTab(newTabHref(signAuthEntryData.data.routeTarget));
      closeWindow();
    }
    return (
      <Navigate
        to={`${signAuthEntryData.data.routeTarget}${location.search}`}
        state={{ from: location }}
        replace
      />
    );
  }

  if (!hasError) {
    reRouteOnboarding({
      type: signAuthEntryData.data.type,
      applicationState: signAuthEntryData.data.applicationState,
      state: signAuthEntryData.state,
    });
  }

  // Parse the XDR early so we can validate the embedded network ID before
  // showing any signing UI. An unparseable entry is rejected immediately.
  let preimage: xdr.HashIdPreimage;
  try {
    preimage = xdr.HashIdPreimage.fromXdr(params.entry, "base64");
  } catch (_e) {
    return (
      <WarningMessage
        variant={WarningMessageVariant.warning}
        handleCloseClick={() => rejectAndClose()}
        isActive
        header={t("Invalid Authorization Entry")}
      >
        <p>{t("The authorization entry XDR could not be parsed.")}</p>
      </WarningMessage>
    );
  }

  // Cryptographically validate the networkId embedded in the XDR against the
  // wallet's active network. This is stronger than trusting the dApp-supplied
  // networkPassphrase string (which may be absent or spoofed).
  let sorobanAuth: ReturnType<typeof parseAuthEntryPreimage>;
  try {
    sorobanAuth = parseAuthEntryPreimage(preimage);
    // v17: `networkId` is a `Hash` wrapper (not a Buffer), so compare via
    // its structural `equals` rather than Buffer.equals.
    const embeddedNetworkId = sorobanAuth.networkId;
    const entryNetworkName =
      Object.entries(PASSPHRASE_TO_NETWORK_NAME).find(([passphrase]) =>
        embeddedNetworkId.equals(new xdr.Hash(hash(Buffer.from(passphrase)))),
      )?.[1] ?? params.networkPassphrase;
    const expectedNetworkId = new xdr.Hash(
      hash(Buffer.from(networkPassphrase)),
    );
    if (!embeddedNetworkId.equals(expectedNetworkId)) {
      return (
        <WarningMessage
          variant={WarningMessageVariant.warning}
          handleCloseClick={() => rejectAndClose()}
          isActive
          header={`${t("Varial is set to")} ${networkName}`}
        >
          <p>
            {entryNetworkName
              ? t("The authorization entry is for {{network}}.", {
                  network: entryNetworkName,
                })
              : t(
                  "The authorization entry is for a different network than the one you are connected to.",
                )}
          </p>
          <p>
            {t("Signing this authorization is not possible at the moment.")}
          </p>
        </WarningMessage>
      );
    }
  } catch (_e) {
    return (
      <WarningMessage
        variant={WarningMessageVariant.warning}
        handleCloseClick={() => rejectAndClose()}
        isActive
        header={t("Invalid Authorization Entry")}
      >
        <p>
          {t("The authorization entry is malformed or contains invalid data.")}
        </p>
      </WarningMessage>
    );
  }

  // The CAP-71 address-bound preimage carries the address the signature is
  // bound to. We only support authorizing on behalf of the active account, so
  // a bound address that isn't the active account (e.g. delegated auth, or a
  // smart-wallet/contract authorizer) is blocked the same way a network
  // mismatch is — signing it is not supported for now.
  const boundAddress =
    sorobanAuth instanceof xdr.HashIdPreimageSorobanAuthorizationWithAddress
      ? Address.fromScAddress(sorobanAuth.address).toString()
      : undefined;

  if (boundAddress && boundAddress !== publicKey) {
    return (
      <WarningMessage
        variant={WarningMessageVariant.warning}
        handleCloseClick={() => rejectAndClose()}
        isActive
        header={t("Varial is set to a different account")}
      >
        <p>
          {t("This authorization is for {{address}}.", {
            address: truncateString(boundAddress),
          })}
        </p>
        <p>{t("Signing this authorization is not possible at the moment.")}</p>
      </WarningMessage>
    );
  }

  if (!params.url.startsWith("https") && !isNonSSLEnabled) {
    return <SSLWarningMessage url={params.url} />;
  }

  const punycodedDomain = getPunycodedDomain(domain);
  const isDomainValid = punycodedDomain === domain;

  const favicon = getSiteFavicon(domain);
  const validDomain = isDomainValid ? punycodedDomain : `xn-${punycodedDomain}`;

  const invocation = sorobanAuth.invocation;

  let authEntryTitle = "Confirm Authorizations";
  if (hasStateChanges) authEntryTitle = t("Confirm authorization");
  if (hasCallsNotPreviewed) authEntryTitle = t("Unexpected authorization");

  // When the changes cannot be shown, the other warnings join the section's.
  const domainWarning = !isDomainListedAllowed ? (
    <DomainNotAllowedWarningMessage domain={domain} />
  ) : undefined;

  return isPasswordRequired ? (
    <VerifyAccount
      isApproval
      customBackAction={() => setIsPasswordRequired(false)}
      customSubmit={verifyPasswordThenSign}
    />
  ) : (
    <>
      {hwStatus === ShowOverlayStatus.IN_PROGRESS && hardwareWalletType && (
        <HardwareSign
          walletType={hardwareWalletType}
          isSignSorobanAuthorization
          uuid={params.uuid}
          url={params.url}
        />
      )}
      <React.Fragment>
        {/* The request floats as a card over the dimmed window, like every other
          sheet and like mobile's dApp sheets. Dismissing it (backdrop, Escape)
          rejects the request, the same as Cancel. */}
        <SlideupModal
          isModalOpen
          setIsModalOpen={() => rejectAndClose()}
          // Same literal as the title row, which is not translated either.
          ariaLabel="Confirm Authorizations"
        >
          <SheetLayout
            header={
              isOnNotPreviewed ? (
                <SheetHeader
                  layout={SheetHeaderLayout.Centered}
                  title={t("Not previewed")}
                  onClose={() => setIsOnNotPreviewed(false)}
                />
              ) : isOnDetails ? (
                <SheetHeader
                  layout={SheetHeaderLayout.Centered}
                  title={t("Authorization details")}
                  onClose={() => setIsOnDetails(false)}
                />
              ) : hasStateChanges ? (
                <SignTitleRow
                  favicon={favicon}
                  title={authEntryTitle}
                  domain={validDomain}
                />
              ) : undefined
            }
            footer={
              <>
                {hasStateChanges && <TrustNotice />}
                <div className="SignAuthEntry__Footer">
                  <Button
                    isFullWidth
                    isRounded
                    size="lg"
                    variant="tertiary"
                    onClick={() => rejectAndClose()}
                  >
                    {t("Cancel")}
                  </Button>
                  <Button
                    data-testid="sign-auth-entry-approve-button"
                    disabled={
                      !isDomainListedAllowed || stateChanges.isConfirmBlocked
                    }
                    isFullWidth
                    isRounded
                    size="lg"
                    // Calls the preview does not cover need a closer look.
                    variant={hasCallsNotPreviewed ? "destructive" : "secondary"}
                    isLoading={isConfirming}
                    onClick={() => handleApprove()}
                  >
                    {t("Confirm")}
                  </Button>
                </div>
              </>
            }
          >
            {isOnNotPreviewed ? (
              <CallsNotPreviewedList calls={stateChanges.callsNotPreviewed} />
            ) : isOnDetails ? (
              // boundAddress is shown in the metadata block, so it is
              // intentionally omitted here to avoid duplication.
              <AuthEntries entries={[{ invocation }]} />
            ) : (
              <>
                <div className="SignAuthEntry__Body">
                  {!hasStateChanges && (
                    <div className="SignAuthEntry__TitleRow">
                      <img
                        className="PunycodedDomain__favicon"
                        src={favicon}
                        alt={t("Site favicon")}
                      />
                      <div className="SignAuthEntry__TitleRow__Detail">
                        <span className="SignAuthEntry__TitleRow__Title">
                          {authEntryTitle}
                        </span>
                        <span className="SignAuthEntry__TitleRow__Domain">
                          {validDomain}
                        </span>
                      </div>
                    </div>
                  )}
                  {!hasWarningsInSection && domainWarning}
                  {hasCallsNotPreviewed && (
                    <CallsNotPreviewedBanner
                      count={stateChanges.callsNotPreviewed.length}
                      onClick={() => setIsOnNotPreviewed(true)}
                    />
                  )}
                  {hasStateChanges && (
                    <StateChangesSection
                      state={stateChanges.state}
                      groups={stateChanges.groups}
                      requestType={StateChangesRequestType.AUTH_ENTRY}
                      networkPassphrase={stateChanges.networkPassphrase}
                      icons={stateChanges.icons}
                      banners={hasWarningsInSection ? domainWarning : undefined}
                    />
                  )}
                  <div className="SignAuthEntry__Metadata">
                    <div className="SignAuthEntry__Metadata__Row">
                      <div className="SignAuthEntry__Metadata__Label">
                        {!hasStateChanges && <Icon.Wallet01 />}
                        <span>
                          {hasStateChanges ? t("Account") : t("Wallet")}
                        </span>
                      </div>
                      <div className="SignAuthEntry__Metadata__Value">
                        <KeyIdenticon publicKey={publicKey} />
                      </div>
                    </div>
                    <div className="SignAuthEntry__Metadata__Row">
                      <div className="SignAuthEntry__Metadata__Label">
                        {!hasStateChanges && <Icon.Globe02 />}
                        <span>{t("Network")}</span>
                      </div>
                      <div className="SignAuthEntry__Metadata__Value">
                        <span>{networkName}</span>
                      </div>
                    </div>
                    {boundAddress && (
                      // Address-bound authorization (CAP-71): show the address this
                      // signature is bound to so the user knows who is authorizing.
                      <div className="SignAuthEntry__Metadata__Row">
                        <div className="SignAuthEntry__Metadata__Label">
                          <Icon.UserCircle />
                          <span>{t("Authorized address")}</span>
                        </div>
                        <div className="SignAuthEntry__Metadata__Value">
                          <KeyIdenticon publicKey={boundAddress} />
                        </div>
                      </div>
                    )}
                  </div>
                  {hasStateChanges && (
                    <TransactionDetailsButton
                      className="SignAuthEntry__DetailsBtn"
                      testId="sign-auth-entry-details-btn"
                      label={t("Authorization details")}
                      onClick={() => setIsOnDetails(true)}
                    />
                  )}
                </div>
                {!hasStateChanges && <AuthEntries entries={[{ invocation }]} />}
              </>
            )}
          </SheetLayout>
        </SlideupModal>
      </React.Fragment>
    </>
  );
};
