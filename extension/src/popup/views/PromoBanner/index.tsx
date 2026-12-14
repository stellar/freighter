import React, { useEffect, useRef } from "react";
import { useSelector } from "react-redux";
import {
  Navigate,
  NavigateFunction,
  useLocation,
  useNavigate,
} from "react-router-dom";
import { captureException } from "@sentry/browser";

import { dismissPromoBanner } from "@shared/api/internal";

import { BannerAction } from "@shared/helpers/promoBanner/types";
import { BannerPage } from "popup/components/promoBanner/BannerPage";
import { useBannerRequirementGate } from "popup/components/promoBanner/BannerRequirementSheet";
import { ROUTES } from "popup/constants/routes";
import { isRemoteConfigInitializedSelector } from "popup/ducks/remoteConfig";
import { useEscapeToClose } from "popup/helpers/hooks/useEscapeToClose";
import { PROMO_BANNER_ID_PARAM } from "popup/helpers/promoBanner/constants";
import { runBannerAction } from "popup/helpers/promoBanner/runBannerAction";
import { useBannerActionAvailability } from "popup/helpers/promoBanner/useBannerActionAvailability";
import { promoBannersSelector } from "popup/helpers/promoBanner/selectors";
import {
  emitPromoBannerCtaTapped,
  emitPromoBannerOpened,
  emitPromoBannerPageClosed,
  scrollPercent,
} from "popup/metrics/promoBanner";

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

  // The page's engagement events. One visit is the time the page is on
  // screen: `opened` is sent when it appears and `page_closed` when the user
  // leaves it, by any way out. That is the X, Esc, the browser's back
  // button, a wallet screen opened from a button, or the popup closing.
  // Coming back from a button's screen is another visit.
  // The lowest point of the page that has been on screen, and the page's
  // height when it was last measured. The height grows as images load, so
  // the share is worked out when the visit ends.
  const deepestSeenPx = useRef(0);
  const pageHeightPx = useRef(0);
  const openedBannerId = banner?.page ? banner.id : null;

  useEffect(() => {
    if (!openedBannerId) {
      return undefined;
    }
    const openedAt = Date.now();
    emitPromoBannerOpened(openedBannerId);

    let isClosed = false;
    const close = () => {
      if (isClosed) {
        return;
      }
      isClosed = true;
      emitPromoBannerPageClosed({
        bannerId: openedBannerId,
        maxScrollPct: scrollPercent({
          scrollTop: deepestSeenPx.current,
          clientHeight: 0,
          scrollHeight: pageHeightPx.current,
        }),
        durationMs: Date.now() - openedAt,
      });
    };
    // The popup closing unloads the document without unmounting anything.
    window.addEventListener("pagehide", close);
    return () => {
      window.removeEventListener("pagehide", close);
      close();
    };
  }, [openedBannerId]);

  const trackScroll = (scroller: HTMLDivElement) => {
    deepestSeenPx.current = Math.max(
      deepestSeenPx.current,
      scroller.scrollTop + scroller.clientHeight,
    );
    pageHeightPx.current = scroller.scrollHeight;
  };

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

  const {
    runWhenMet,
    sheet: requirementSheet,
    isSheetOpen: isRequirementSheetOpen,
  } = useBannerRequirementGate();
  // Esc closes the page like the X does, and not the popup. With the
  // requirement sheet open, Esc is the sheet's, and the page stays.
  useEscapeToClose(() => {
    if (!isRequirementSheetOpen) {
      handleClose();
    }
  });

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
    if (action.type === "close") {
      emitPromoBannerCtaTapped({ bannerId: banner.id, ctaId, action });
      handleClose();
      return;
    }
    // A tap counts when its action runs, as on mobile. A press that stops
    // at a requirement counts once the requirement is met, and not at all
    // when the user leaves the sheet.
    runWhenMet(action, banner, () => {
      emitPromoBannerCtaTapped({ bannerId: banner.id, ctaId, action });
      runAction(action, ctaId, scrollTop);
    });
  };

  // A spotlight page is one step: its button is where the banner leads. Once
  // that action runs the banner has done its job, so the page leaves the
  // history and the card is retired, and closing the action's screen shows
  // Home without the banner. The card is retired through the dismissal
  // store. It is not reported as dismissed, since the user did not close it.
  //
  // A showcase page has several buttons, so it stays: the user comes back
  // to it from a button's screen and can use the others.
  const runFinalAction = (action: BannerAction, ctaId: string) => {
    const retired = dismissPromoBanner(banner.id).catch((error) => {
      captureException(error);
    });
    if (action.type === "screen") {
      // With none of the app's pages behind it, Home goes in first, so the
      // screen has Home to close to.
      const isFirstPage = location.key === "default";
      if (isFirstPage) {
        navigate(ROUTES.account, { replace: true });
      }
      // The screen takes the page's place in history.
      const replacePage = ((to: string) =>
        navigate(to, { replace: !isFirstPage })) as NavigateFunction;
      runBannerAction(action, {
        navigate: replacePage,
        bannerId: banner.id,
        ctaId,
      });
      return;
    }
    runBannerAction(action, { navigate, bannerId: banner.id, ctaId });
    // Home reads the dismissals when it is drawn, so the page closes once
    // this one is saved.
    retired.finally(handleClose);
  };

  const runAction = (
    action: BannerAction,
    ctaId: string,
    scrollTop: number,
  ) => {
    if (banner.page?.type === "spotlight") {
      runFinalAction(action, ctaId);
      return;
    }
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
    <>
      <BannerPage
        banner={banner}
        onClose={handleClose}
        onAction={handleAction}
        returnScrollTop={locationState.scrollTop}
        getActionAvailability={getActionAvailability}
        onScroll={trackScroll}
      />
      {requirementSheet}
    </>
  );
};
