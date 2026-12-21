import React, { useEffect, useRef, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { StrKey } from "stellar-sdk";
import { useFormik } from "formik";
import {
  Button,
  Input,
  Link,
  Notification,
  Icon,
} from "@stellar/design-system";
import { useTranslation } from "react-i18next";

import {
  isContractDestination,
  isFederationAddress,
  isSameAccount,
  isValidFederatedDomain,
  truncatedPublicKey,
} from "helpers/stellar";

import { AppDispatch } from "popup/App";
import { Loading } from "popup/components/Loading";
import { SubviewHeader } from "popup/components/SubviewHeader";
import { IdenticonImg } from "popup/components/identicons/IdenticonImg";
import { FormRows } from "popup/basics/Forms";
import { emitMetric } from "helpers/metrics";
import { shouldShowAccountDoesntExistWarning } from "popup/helpers/sendWarnings";
import { METRIC_NAMES } from "popup/constants/metricsNames";
import { STELLAR_DOCS_CREATE_ACCOUNT_URL } from "popup/constants/externalLinks";
import { View } from "popup/basics/layout/View";
import {
  allAccountsSelector,
  publicKeySelector,
} from "popup/ducks/accountServices";
import {
  saveDestination,
  saveDestinationAsset,
  saveFederationAddress,
  saveMemoAndType,
  saveRecipientName,
  transactionDataSelector,
} from "popup/ducks/transactionSubmission";
import type { FederationMemoType } from "popup/helpers/federationMemo";

import { RequestState } from "constants/request";
import { useSendToData, getAddressFromInput } from "./hooks/useSendToData";

import { closeWindow, openTab } from "popup/helpers/navigate";
import { newTabHref } from "helpers/urls";
import { Navigate, useLocation } from "react-router-dom";
import { AppDataType } from "helpers/hooks/useGetAppData";
import { reRouteOnboarding } from "popup/helpers/route";

import "../styles.scss";

const MAX_VISIBLE_RECENT_ADDRESSES = 10;
const DESTINATION_DEBOUNCE_MS = 400;

type ResolvedSuggestionData = {
  type: AppDataType.RESOLVED;
  validatedAddress: string;
  fedAddress: string;
  federationMemo: string;
  federationMemoType: FederationMemoType | "";
  destinationBalances?: { isFunded: boolean };
  recentAddresses: string[];
};

const isResolvedSuggestionData = (
  data: unknown,
): data is ResolvedSuggestionData =>
  Boolean(
    data &&
    typeof data === "object" &&
    "type" in data &&
    (data as { type?: AppDataType }).type === AppDataType.RESOLVED &&
    "validatedAddress" in data,
  );

export const AccountDoesntExistWarning = () => {
  const { t } = useTranslation();

  return (
    <div className="SendTo__info-block">
      <Notification
        variant="primary"
        title={t("The destination account doesn't exist")}
      >
        <div>
          {`${t("Send at least 1 XLM to create account.")} `}
          <Link
            variant="primary"
            href={STELLAR_DOCS_CREATE_ACCOUNT_URL}
            rel="noreferrer"
            target="_blank"
          >
            {t("Learn more about account creation")}
          </Link>
        </div>
      </Notification>
    </div>
  );
};

const InvalidAddressWarning = () => {
  const { t } = useTranslation();

  return (
    <div className="SendTo__info-block">
      <Notification
        variant="warning"
        icon={<Icon.InfoOctagon />}
        title={t("INVALID STELLAR ADDRESS")}
      >
        {t(
          `Addresses are uppercase and begin with letters "G", "M", "C", or "W"`,
        )}
      </Notification>
    </div>
  );
};

export const SendTo = ({
  goBack,
  goToNext,
}: {
  goBack: () => void;
  goToNext: () => void;
}) => {
  const { t } = useTranslation();
  const location = useLocation();
  const dispatch: AppDispatch = useDispatch<AppDispatch>();
  const { destination, federationAddress, asset, isCollectible } = useSelector(
    transactionDataSelector,
  );
  const allAccounts = useSelector(allAccountsSelector);
  const activePublicKey = useSelector(publicKeySelector);
  const { state: sendDataState, fetchData } = useSendToData();
  const [debouncedDestination, setDebouncedDestination] = useState(
    federationAddress || destination || "",
  );
  const [isPasted, setIsPasted] = useState(false);
  const otherAccounts = (allAccounts ?? []).filter(
    ({ publicKey }) => publicKey !== activePublicKey,
  );

  const handleContinue = (
    validatedDestination: string,
    validatedFedAdress?: string,
    {
      recipientName = "",
      federationMemo,
      federationMemoType,
    }: {
      recipientName?: string;
      federationMemo?: string;
      federationMemoType?: FederationMemoType | "";
    } = {},
  ) => {
    dispatch(saveDestination(validatedDestination));
    dispatch(saveDestinationAsset(""));
    dispatch(saveFederationAddress(validatedFedAdress || ""));
    dispatch(saveRecipientName(recipientName));
    if (validatedFedAdress && federationMemo !== undefined) {
      dispatch(
        saveMemoAndType({
          memo: federationMemo,
          memoType: federationMemoType || "",
        }),
      );
    } else {
      dispatch(saveMemoAndType({ memo: "", memoType: "" }));
    }
    goToNext();
  };

  const formik = useFormik({
    initialValues: { destination: federationAddress || destination || "" },
    onSubmit: ({ destination: input }) => {
      if (
        sendDataState.state === RequestState.SUCCESS &&
        sendDataState.data.type === AppDataType.RESOLVED &&
        (sendDataState.data.fedAddress ||
          sendDataState.data.validatedAddress) === input
      ) {
        handleContinue(
          sendDataState.data.validatedAddress,
          sendDataState.data.fedAddress,
          {
            federationMemo: sendDataState.data.federationMemo,
            federationMemoType: sendDataState.data.federationMemoType,
          },
        );
      }
    },
    validateOnChange: false,
    validate: (values) => {
      if (
        isValidPublicKey(values.destination) ||
        isContractDestination(values.destination)
      ) {
        return {};
      }
      return { destination: t("invalid destination address") };
    },
  });

  const isValidPublicKey = (publicKey: string) => {
    if (StrKey.isValidMed25519PublicKey(publicKey)) {
      return true;
    }
    if (isValidFederatedDomain(publicKey)) {
      return true;
    }
    if (StrKey.isValidEd25519PublicKey(publicKey)) {
      return true;
    }
    return false;
  };

  useEffect(() => {
    const timeoutId = setTimeout(async () => {
      setDebouncedDestination(formik.values.destination);
      const errors = await formik.validateForm(formik.values);
      await fetchData(formik.values.destination, errors);
    }, DESTINATION_DEBOUNCE_MS);

    return () => {
      clearTimeout(timeoutId);
    };
    // fetchData and formik.validateForm are stable refs — omitting intentionally
    // to avoid re-triggering the debounce when only those refs change identity.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [formik.values.destination]);

  const hasError = sendDataState.state === RequestState.ERROR;
  const isLoading =
    sendDataState.state === RequestState.IDLE ||
    sendDataState.state === RequestState.LOADING;
  const isFetching = sendDataState.state === RequestState.LOADING;
  const isSearchSettled = formik.values.destination === debouncedDestination;
  const resolvedSendData = isResolvedSuggestionData(sendDataState.data)
    ? sendDataState.data
    : null;

  // Until this input's lookup starts, the state still holds the previous result.
  const currentResult =
    resolvedSendData &&
    (resolvedSendData.fedAddress || resolvedSendData.validatedAddress) ===
      formik.values.destination
      ? resolvedSendData
      : null;

  // Track whether any successful fetch has completed (used for initial spinner).
  const hasLoadedOnceRef = useRef(false);
  if (resolvedSendData) {
    hasLoadedOnceRef.current = true;
  }

  // Cache recent addresses independently — only update when the fetch returns
  // real data. The validation-error path returns recentAddresses: [] which must
  // not clear a previously populated list.
  const cachedRecentAddressesRef = useRef<string[]>([]);
  if (resolvedSendData?.recentAddresses.length) {
    cachedRecentAddressesRef.current = resolvedSendData.recentAddresses;
  }

  // Show a full-screen loader on the very first fetch so Recents / My Accounts
  // don't render until the data is ready (avoids a layout shift / reflow flash).
  const isInitialLoad = isLoading && !hasLoadedOnceRef.current;

  // Exclude any recent address that resolves to the active account (including
  // its muxed M... forms) - you can't send to yourself.
  const visibleRecentAddresses = cachedRecentAddressesRef.current
    .filter((address) => !isSameAccount(address, activePublicKey))
    .slice(0, MAX_VISIBLE_RECENT_ADDRESSES);

  // While the input is only part of an address, suggest the recent addresses
  // that contain it.
  const searchTerm = debouncedDestination.trim().toLowerCase();
  const suggestedAddresses =
    searchTerm &&
    !isValidPublicKey(debouncedDestination) &&
    !isContractDestination(debouncedDestination)
      ? visibleRecentAddresses.filter((address) =>
          address.toLowerCase().includes(searchTerm),
        )
      : [];

  const selectRecentAddress = async (address: string) => {
    const addressFromInput = await getAddressFromInput(address);
    // A recent that resolves to the active account (e.g. a
    // federation address the synchronous list filter can't
    // resolve) is a self-send. Don't continue - surface the
    // error through the normal input flow instead.
    if (isSameAccount(addressFromInput.validatedAddress, activePublicKey)) {
      formik.setFieldValue("destination", address);
      return;
    }
    emitMetric(METRIC_NAMES.paymentRecipientRecentSelected);
    await fetchData(address, {});
    handleContinue(
      addressFromInput.validatedAddress,
      addressFromInput.fedAddress,
      {
        federationMemo: addressFromInput.federationMemo,
        federationMemoType: addressFromInput.federationMemoType,
      },
    );
  };

  const renderRecentAddress = (address: string, testId: string) => (
    <li key={address}>
      <button
        type="button"
        data-testid={testId}
        onClick={() => selectRecentAddress(address)}
        className="SendTo__subheading-identicon"
      >
        <div className="SendTo__subheading-identicon__identicon">
          <IdenticonImg publicKey={address} />
        </div>
        <span>
          {isFederationAddress(address) ? address : truncatedPublicKey(address)}
        </span>
      </button>
    </li>
  );

  if (isInitialLoad) {
    return <Loading />;
  }

  if (sendDataState.data?.type === AppDataType.REROUTE) {
    if (sendDataState.data.shouldOpenTab) {
      openTab(newTabHref(sendDataState.data.routeTarget));
      closeWindow();
    }
    return (
      <Navigate
        to={`${sendDataState.data.routeTarget}${location.search}`}
        state={{ from: location }}
        replace
      />
    );
  }

  if (!hasError && !isLoading) {
    reRouteOnboarding({
      type: sendDataState.data.type,
      applicationState: sendDataState.data.applicationState,
      state: sendDataState.state,
    });
  }

  return (
    <React.Fragment>
      <SubviewHeader title={t("Send to")} customBackAction={goBack} />
      <View.Content hasTopInput>
        <FormRows>
          <Input
            fieldSize="md"
            autoComplete="off"
            id="destination-input"
            name="destination"
            placeholder={t("Enter address")}
            onChange={(e) => {
              // A paste fires an input event with inputType "insertFromPaste"
              setIsPasted(
                (e.nativeEvent as InputEvent).inputType === "insertFromPaste",
              );
              formik.handleChange(e);
            }}
            value={formik.values.destination}
            leftElement={<Icon.UserCircle />}
            data-testid="send-to-input"
          />
        </FormRows>
        <div className="SendTo__address-wrapper" data-testid="send-to-view">
          {/* Suggestions area — gated on fetch state */}
          {sendDataState.error || sendDataState.state === RequestState.ERROR ? (
            <Notification
              variant="error"
              title={
                sendDataState.error instanceof Error
                  ? sendDataState.error.message
                  : t("Unknown error occured")
              }
            />
          ) : (
            debouncedDestination !== "" &&
            isSearchSettled && (
              <div>
                {formik.isValid && currentResult ? (
                  <>
                    {shouldShowAccountDoesntExistWarning({
                      assetCanonical: asset,
                      destination: currentResult.validatedAddress,
                      isCollectible,
                      isFunded: currentResult.destinationBalances?.isFunded,
                    }) && <AccountDoesntExistWarning />}
                    <div className="SendTo__subheading">
                      {isPasted ? t("Pasted address") : t("Entered address")}
                    </div>
                    <button
                      type="button"
                      className="SendTo__subheading-identicon"
                      data-testid="send-to-suggestion-button"
                      onClick={() => {
                        handleContinue(
                          currentResult.validatedAddress,
                          currentResult.fedAddress,
                          {
                            federationMemo: currentResult.federationMemo,
                            federationMemoType:
                              currentResult.federationMemoType,
                          },
                        );
                      }}
                    >
                      <div className="SendTo__subheading-identicon__identicon">
                        <IdenticonImg
                          publicKey={currentResult.validatedAddress}
                        />
                      </div>
                      <span>
                        {truncatedPublicKey(currentResult.validatedAddress)}
                      </span>
                    </button>
                  </>
                ) : suggestedAddresses.length > 0 ? (
                  <>
                    <div className="SendTo__subheading">{t("Suggestions")}</div>
                    <div className="SendTo__simplebar">
                      <ul className="SendTo__recent-accts-ul">
                        {suggestedAddresses.map((address) =>
                          renderRecentAddress(
                            address,
                            "send-to-recent-suggestion-button",
                          ),
                        )}
                      </ul>
                    </div>
                  </>
                ) : isFetching ? null : (
                  <InvalidAddressWarning />
                )}
              </div>
            )
          )}
          {/* Recents and My Accounts are always visible */}
          {visibleRecentAddresses.length > 0 && (
            <div className="SendTo__subheading">
              <Icon.Clock />
              {t("Recents")}
            </div>
          )}
          <div className="SendTo__simplebar">
            <ul className="SendTo__recent-accts-ul">
              {visibleRecentAddresses.map((address) =>
                renderRecentAddress(address, "recent-address-button"),
              )}
            </ul>
          </div>
          {otherAccounts.length > 0 && (
            <>
              <div className="SendTo__subheading">
                <Icon.UserCircle />
                {t("My Accounts")}
              </div>
              <div className="SendTo__simplebar">
                <ul className="SendTo__recent-accts-ul">
                  {otherAccounts.map((account) => (
                    <li key={account.publicKey}>
                      <button
                        type="button"
                        data-testid="my-account-button"
                        onClick={async () => {
                          await fetchData(account.publicKey, {});
                          handleContinue(account.publicKey, undefined, {
                            recipientName: account.name || "",
                          });
                        }}
                        className="SendTo__subheading-identicon"
                      >
                        <div className="SendTo__subheading-identicon__identicon">
                          <IdenticonImg publicKey={account.publicKey} />
                        </div>
                        <span>
                          {account.name
                            ? `${account.name} (${truncatedPublicKey(account.publicKey)})`
                            : truncatedPublicKey(account.publicKey)}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            </>
          )}
        </div>
      </View.Content>
      <View.Footer>
        {!isLoading &&
        !hasError &&
        isSearchSettled &&
        formik.values.destination &&
        currentResult &&
        formik.isValid ? (
          <Button
            size="lg"
            isFullWidth
            isRounded
            variant="secondary"
            onClick={() => formik.submitForm()}
            data-testid="send-to-btn-continue"
          >
            {t("Continue")}
          </Button>
        ) : null}
      </View.Footer>
    </React.Fragment>
  );
};
