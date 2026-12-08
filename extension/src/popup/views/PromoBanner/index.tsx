import React from "react";
import { useSelector } from "react-redux";
import { Navigate, useLocation, useNavigate } from "react-router-dom";

import { BannerAction } from "@shared/helpers/promoBanner/types";
import { BannerPage } from "popup/components/promoBanner/BannerPage";
import { ROUTES } from "popup/constants/routes";
import { isRemoteConfigInitializedSelector } from "popup/ducks/remoteConfig";
import { useEscapeToClose } from "popup/helpers/hooks/useEscapeToClose";
import { PROMO_BANNER_ID_PARAM } from "popup/helpers/promoBanner/constants";
import { runBannerAction } from "popup/helpers/promoBanner/runBannerAction";
import { useBannerActionAvailability } from "popup/helpers/promoBanner/useBannerActionAvailability";
import { promoBannersSelector } from "popup/helpers/promoBanner/selectors";

interface PromoBannerLocationState {
  // How far the page was scrolled when it left for a button's screen.
  scrollTop?: number;
}

/**
 * The expanded page of a remote banner, opened from its Home card. The
 * banner is named by the `id` query param. Closing goes back to Home.
 */
export const PromoBanner = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const locationState = (location.state ?? {}) as PromoBannerLocationState;
  const bannerId = new URLSearchParams(location.search).get(
    PROMO_BANNER_ID_PARAM,
  );
  const isInitialized = useSelector(isRemoteConfigInitializedSelector);
  const banner = useSelector(promoBannersSelector).find(
    ({ id }) => id === bannerId,
  );

  const handleClose = () => {
    // Opened from Home's card, the page sits on top of Home, so it goes back
    // there. With none of the app's pages behind it (history's first entry,
    // keyed "default"), it replaces itself with Home.
    if (location.key === "default") {
      navigate(ROUTES.account, { replace: true });
      return;
    }
    navigate(-1);
  };

  const getActionAvailability = useBannerActionAvailability();

  // Esc closes the page like the X does, and not the popup.
  useEscapeToClose(handleClose);

  // Flags load once per popup open, so a reload of this route waits for them.
  if (!isInitialized) {
    return null;
  }
  // The flag was switched off, or the banner is for another network.
  if (!banner?.page) {
    return <Navigate to={ROUTES.account} replace />;
  }

  const handleAction = (
    action: BannerAction,
    ctaId: string,
    scrollTop: number,
  ) => {
    if (action.type === "screen") {
      // A wallet screen that closes by going back, as Receive does, lands
      // on this history entry, so note in it where the page is. Swap and
      // Send close to Home.
      navigate(`${location.pathname}${location.search}`, {
        replace: true,
        state: { ...locationState, scrollTop },
      });
    }
    runBannerAction(action, { navigate, bannerId: banner.id, ctaId });
  };

  return (
    <BannerPage
      banner={banner}
      onClose={handleClose}
      onAction={handleAction}
      returnScrollTop={locationState.scrollTop}
      getActionAvailability={getActionAvailability}
    />
  );
};
