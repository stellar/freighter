import { useEffect, useRef } from "react";
import { useSelector } from "react-redux";
import { useLocation, useNavigate } from "react-router-dom";

import { claimDataConsentPrompt } from "@shared/api/internal";
import { ROUTES } from "popup/constants/routes";
import { settingsDataCollectionGrantsSelector } from "popup/ducks/settings";
import { DataCollectionGrants } from "popup/helpers/dataCollectionConsent";

const claimDataConsentPromptIfOwed = async (
  grants: DataCollectionGrants,
): Promise<boolean> => {
  if (grants.status !== "supported" || (grants.technical && grants.personal)) {
    return false;
  }

  try {
    return await claimDataConsentPrompt();
  } catch {
    // Fail closed: a messaging failure skips the prompt.
    return false;
  }
};

/**
 * Sends Firefox users who haven't granted every data type to the one-time
 * data consent prompt, which returns here. The background hands the prompt
 * out once, so this decides at most once per mount, and only after `isReady`
 * (Home has loaded a set-up wallet) and Firefox's grants have been read.
 */
export const useDataConsentPrompt = (isReady: boolean) => {
  const navigate = useNavigate();
  const location = useLocation();
  const grants = useSelector(settingsDataCollectionGrantsSelector);
  const hasDecided = useRef(false);
  const isMounted = useRef(true);
  useEffect(
    () => () => {
      isMounted.current = false;
    },
    [],
  );

  useEffect(() => {
    if (!isReady || grants.status === "unknown" || hasDecided.current) return;
    hasDecided.current = true;

    const showIfOwed = async () => {
      // A user who has already moved on isn't pulled back. The claim is spent
      // by then, so they aren't asked again; Settings still has the toggle.
      if ((await claimDataConsentPromptIfOwed(grants)) && isMounted.current) {
        navigate(ROUTES.dataConsentPrompt, {
          replace: true,
          state: { destination: `${location.pathname}${location.search}` },
        });
      }
    };
    showIfOwed();
  }, [isReady, grants, location.pathname, location.search, navigate]);
};
