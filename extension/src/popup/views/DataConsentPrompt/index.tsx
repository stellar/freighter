import React, { useRef } from "react";
import { Button, Heading, Icon } from "@stellar/design-system";
import { useDispatch } from "react-redux";
import { useTranslation } from "react-i18next";
import { useLocation, useNavigate } from "react-router-dom";
import get from "lodash/get";

import { AppDispatch } from "popup/App";
import { View } from "popup/basics/layout/View";
import { PRIVACY_POLICY_URL } from "popup/constants/externalLinks";
import { ROUTES } from "popup/constants/routes";
import { setDataCollectionGrants } from "popup/ducks/settings";
import {
  ALL_DATA_TYPES,
  readDataCollectionGrants,
  requestDataCollection,
} from "popup/helpers/dataCollectionConsent";

import "./styles.scss";

/**
 * One-time Firefox data consent prompt. UnlockAccount routes here, with the
 * original destination in location state, when Firefox hasn't granted every
 * data type; the background has already marked it seen. Firefox's own
 * prompt, opened by the button, is where the user allows or denies.
 */
export const DataConsentPrompt = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const dispatch = useDispatch<AppDispatch>();
  const destination = get(
    location,
    "state.destination",
    ROUTES.account,
  ) as string;
  const hasContinued = useRef(false);

  // Firefox only shows its prompt for a request made while handling the
  // click, so the request goes out before anything is awaited.
  const handleContinue = () => {
    if (hasContinued.current) return;
    hasContinued.current = true;

    requestDataCollection(ALL_DATA_TYPES)
      .catch((e) =>
        console.error("Failed to request data collection permissions", e),
      )
      .then(async () => {
        dispatch(setDataCollectionGrants(await readDataCollectionGrants()));
      })
      .finally(() => navigate(destination, { replace: true }));
  };

  // The wording is the Settings "Usage data sharing" toggle's, which legal
  // approved: change both together.
  return (
    <React.Fragment>
      <div className="DataConsentPrompt__background" aria-hidden="true" />
      <div className="DataConsentPrompt__content">
        <View.Content>
          <div className="DataConsentPrompt__column">
            <Heading
              as="h1"
              size="sm"
              weight="medium"
              addlClassName="DataConsentPrompt__title"
            >
              {t("Usage data sharing")}
            </Heading>
            <p className="DataConsentPrompt__description">
              {t(
                "Help us improve Varial by sharing usage, device, and activity data, including your public keys, IP address, and a persistent ID that links your wallet across extension and mobile, with our analytics and crash-reporting providers. You can turn this off at any time. See our Privacy Policy for details.",
              )}
            </p>
            <a
              className="DataConsentPrompt__link"
              href={PRIVACY_POLICY_URL}
              target="_blank"
              rel="noreferrer"
              data-testid="privacyPolicyLink"
            >
              {t("Learn more about data sharing")}
              <Icon.LinkExternal01 />
            </a>
          </div>
        </View.Content>
      </div>

      <View.Footer>
        <div className="DataConsentPrompt__action">
          <Button
            size="lg"
            isFullWidth
            isRounded
            variant="secondary"
            data-testid="data-consent-continue"
            onClick={handleContinue}
          >
            {t("Continue")}
          </Button>
        </div>
      </View.Footer>
    </React.Fragment>
  );
};
