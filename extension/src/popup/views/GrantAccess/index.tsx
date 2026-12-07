import React, { useEffect, useState } from "react";
import { useDispatch } from "react-redux";
import { Navigate, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Button, Icon, Loader, Notification } from "@stellar/design-system";

import { getUrlHostname, newTabHref, parsedSearchParam } from "helpers/urls";
import { rejectAccess, grantAccess } from "popup/ducks/access";
import { DomainScanModalInfo } from "popup/components/ModalInfo";
import { KeyIdenticon } from "popup/components/identicons/KeyIdenticon";
import { AppDispatch } from "popup/App";
import { RequestState } from "constants/request";
import { closeWindow, openTab } from "popup/helpers/navigate";
import { useGetGrantAccessData } from "./hooks/useGetGrantAccessData";
import { AppDataType } from "helpers/hooks/useGetAppData";
import { reRouteOnboarding } from "popup/helpers/route";
import { MultiPaneSlider } from "popup/components/SlidingPaneSwitcher";
import { BlockaidByLine } from "popup/components/WarningMessages";
import {
  ATTACK_TO_DISPLAY,
  getSiteSecurityStates,
  useBlockaidOverrideState,
} from "popup/helpers/blockaid";
import { SecurityLevel } from "popup/constants/blockaid";
import { useMarkQueueActive } from "popup/helpers/useMarkQueueActive";
import { useCloseWhileShown } from "popup/helpers/useCloseWhileShown";
import { SheetHeader } from "popup/components/SheetHeader";
import { SheetLayout } from "popup/components/SheetLayout";
import { SlideupModal } from "popup/components/SlideupModal";

import "popup/metrics/access";
import "./styles.scss";

export const GrantAccess = () => {
  const { t } = useTranslation();
  const location = useLocation();
  const dispatch = useDispatch<AppDispatch>();

  const params = parsedSearchParam(location.search);
  const url =
    "url" in params && typeof params.url === "string" ? params.url : "";
  const uuid =
    "uuid" in params && typeof params.uuid === "string" ? params.uuid : "";
  const domain = getUrlHostname(url);
  const { state, fetchData } = useGetGrantAccessData(url);

  // Mark this queue item as active to prevent TTL cleanup while popup is open
  useMarkQueueActive(uuid);
  const closeWhileShown = useCloseWhileShown();

  const [isGranting, setIsGranting] = useState(false);
  const [activePaneIndex, setActivePaneIndex] = useState(0);
  const blockaidOverrideState = useBlockaidOverrideState();

  useEffect(() => {
    fetchData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (
    state.state === RequestState.IDLE ||
    state.state === RequestState.LOADING
  ) {
    return (
      <div className="GrantAccess__loader">
        <Loader size="5rem" />
      </div>
    );
  }

  if (state.state === RequestState.ERROR) {
    return (
      <div className="AddAsset__fetch-fail">
        <Notification
          variant="error"
          title={t("Failed to fetch your account data.")}
        >
          {t("Your account data could not be fetched at this time.")}
        </Notification>
      </div>
    );
  }

  if (state.data?.type === AppDataType.REROUTE) {
    if (state.data.shouldOpenTab) {
      openTab(newTabHref(state.data.routeTarget));
      closeWindow();
    }
    return (
      <Navigate
        to={`${state.data.routeTarget}${location.search}`}
        state={{ from: location }}
        replace
      />
    );
  }

  reRouteOnboarding({
    type: state.data.type,
    applicationState: state.data.applicationState,
    state: state.state,
  });

  const { publicKey, networkDetails } = state.data;

  const rejectAndClose = () => {
    dispatch(rejectAccess({ uuid, url }));
    window.close();
  };

  const grantAndClose = async () => {
    setIsGranting(true);

    await dispatch(grantAccess({ url, uuid }));
    closeWhileShown();
  };

  const scanData = state.data.scanData;

  // Determine security states with override support
  const { isMalicious, isUnableToScan } = getSiteSecurityStates(
    scanData,
    blockaidOverrideState,
    networkDetails,
  );

  const shouldShowWarning = isMalicious || isUnableToScan;

  let attackTypes = [] as string[];
  if (scanData) {
    attackTypes = Object.keys(
      "attack_types" in scanData ? scanData.attack_types : {},
    );
  }

  // Inject override message if override is active but no attack types present
  const hasOverrideWithoutMessages =
    blockaidOverrideState &&
    blockaidOverrideState === SecurityLevel.MALICIOUS &&
    attackTypes.length === 0;

  return (
    <>
      {/* The request floats as a card over the dimmed window, like every other
          sheet and like mobile's dApp sheets. Dismissing it (backdrop, Escape)
          rejects the request, the same as Cancel. */}
      <SlideupModal
        isModalOpen
        setIsModalOpen={() => rejectAndClose()}
        ariaLabel={t("Connection Request")}
      >
        <SheetLayout
          footer={
            <div className="GrantAccess__Footer">
              {!shouldShowWarning && (
                <span className="GrantAccess__Warning">
                  Only confirm if you trust this site
                </span>
              )}
              {shouldShowWarning ? (
                <div className="GrantAccess__ButtonsContainerMalicious">
                  <Button
                    size="lg"
                    isFullWidth
                    isRounded
                    variant={isMalicious ? "destructive" : "secondary"}
                    onClick={rejectAndClose}
                  >
                    <span className="GrantAccess__CancelBtn">
                      {t("Cancel")}
                    </span>
                  </Button>
                  <Button
                    data-testid="grant-access-connect-anyway-button"
                    className={
                      isMalicious
                        ? "GrantAccess__ConnectAnywayBtn Error"
                        : "GrantAccess__ConnectAnywayBtn"
                    }
                    size="lg"
                    isFullWidth
                    isRounded
                    variant={isMalicious ? "error" : "tertiary"}
                    isLoading={isGranting}
                    onClick={() => grantAndClose()}
                  >
                    {t("Connect anyway")}
                  </Button>
                </div>
              ) : (
                <div className="GrantAccess__ButtonsContainer">
                  <Button
                    size="lg"
                    isFullWidth
                    isRounded
                    variant="tertiary"
                    onClick={rejectAndClose}
                  >
                    <span className="GrantAccess__CancelBtn">
                      {t("Cancel")}
                    </span>
                  </Button>
                  <Button
                    data-testid="grant-access-connect-button"
                    size="lg"
                    isFullWidth
                    isRounded
                    variant="secondary"
                    isLoading={isGranting}
                    onClick={() => grantAndClose()}
                  >
                    {t("Connect")}
                  </Button>
                </div>
              )}
            </div>
          }
        >
          <MultiPaneSlider
            activeIndex={activePaneIndex}
            panes={[
              <DomainScanModalInfo
                domain={domain}
                isMalicious={isMalicious}
                isUnableToScan={isUnableToScan}
                onClick={() => setActivePaneIndex(1)}
                subject={t(
                  `Allow ${domain} to view your wallet address, balance, activity and request approval for transactions`,
                )}
              >
                <div
                  className="GrantAccess__SigningWith"
                  data-testid="grant-access-view"
                >
                  <div className="GrantAccess__Detail">
                    <div className="GrantAccess__Detail__Label">
                      <Icon.Wallet01 />
                      <span>{t("Wallet")}</span>
                    </div>
                    <div className="GrantAccess__Detail__Value">
                      <KeyIdenticon publicKey={publicKey} />
                    </div>
                  </div>
                  <div className="GrantAccess__Detail">
                    <div className="GrantAccess__Detail__Label">
                      <Icon.Globe02 />
                      <span>{t("Network")}</span>
                    </div>
                    <div className="GrantAccess__Detail__Value">
                      <span>{networkDetails.networkName}</span>
                    </div>
                  </div>
                </div>
              </DomainScanModalInfo>,
              <div className="GrantAccess__BlockaidDetails">
                <SheetHeader
                  title={t("Do not proceed")}
                  onClose={() => setActivePaneIndex(0)}
                />
                <div className="GrantAccess__BlockaidDetails__SubTitle">
                  {t(
                    "This transaction does not appear safe for the following reasons",
                  )}
                </div>
                <div className="GrantAccess__BlockaidDetails__Details">
                  {!isUnableToScan &&
                    attackTypes.length > 0 &&
                    attackTypes.map((attack, index) => (
                      <div
                        key={index}
                        className={
                          isMalicious
                            ? "GrantAccess__BlockaidDetails__DetailRowError"
                            : "GrantAccess__BlockaidDetails__DetailRow"
                        }
                      >
                        {isMalicious ? <Icon.XCircle /> : <Icon.MinusCircle />}
                        <span>
                          {
                            ATTACK_TO_DISPLAY[
                              attack as keyof typeof ATTACK_TO_DISPLAY
                            ]
                          }
                        </span>
                      </div>
                    ))}
                  {hasOverrideWithoutMessages && (
                    <div
                      className={
                        blockaidOverrideState === SecurityLevel.MALICIOUS
                          ? "GrantAccess__BlockaidDetails__DetailRowError"
                          : "GrantAccess__BlockaidDetails__DetailRow"
                      }
                    >
                      {blockaidOverrideState === SecurityLevel.MALICIOUS ? (
                        <Icon.XCircle />
                      ) : (
                        <Icon.MinusCircle />
                      )}
                      <span>{t("This site was flagged as malicious")}</span>
                    </div>
                  )}
                  {isUnableToScan && (
                    <div className="GrantAccess__BlockaidDetails__DetailRow">
                      <Icon.MinusCircle />
                      <span>{t("Unable to scan site")}</span>
                    </div>
                  )}
                  <BlockaidByLine address={""} />
                </div>
              </div>,
            ]}
          />
        </SheetLayout>
      </SlideupModal>
    </>
  );
};
