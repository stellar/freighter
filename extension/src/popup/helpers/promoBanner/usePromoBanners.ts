import { useCallback, useEffect, useMemo, useState } from "react";
import { useSelector } from "react-redux";
import { captureException } from "@sentry/browser";

import {
  dismissPromoBanner,
  getDismissedPromoBannerIds,
} from "@shared/api/internal";
import { PromoBanner } from "@shared/helpers/promoBanner/types";

import { promoBannersSelector } from "./selectors";

interface PromoBanners {
  // The banners to draw: valid, on the active network, not dismissed,
  // highest priority first. Empty until the dismissed list has loaded.
  banners: PromoBanner[];
  // Resolves to true once the dismissal is saved.
  dismiss: (bannerId: string) => Promise<boolean>;
}

export const usePromoBanners = (): PromoBanners => {
  const liveBanners = useSelector(promoBannersSelector);
  // Null while loading, and after a failed read: a banner the user closed
  // must not come back because storage could not be reached.
  const [dismissedIds, setDismissedIds] = useState<string[] | null>(null);
  const hasBanners = liveBanners.length > 0;

  useEffect(() => {
    // With no banner there is nothing to look up.
    if (!hasBanners) {
      return undefined;
    }
    let isCurrent = true;
    getDismissedPromoBannerIds()
      .then((ids) => {
        if (isCurrent) {
          setDismissedIds((current) => [
            ...new Set([...(current ?? []), ...ids]),
          ]);
        }
      })
      .catch((error) => captureException(error));
    return () => {
      isCurrent = false;
    };
  }, [hasBanners]);

  const banners = useMemo(
    () =>
      dismissedIds === null
        ? []
        : liveBanners.filter((banner) => !dismissedIds.includes(banner.id)),
    [liveBanners, dismissedIds],
  );

  const dismiss = useCallback(async (bannerId: string) => {
    try {
      setDismissedIds(await dismissPromoBanner(bannerId));
      return true;
    } catch (error) {
      captureException(error);
      return false;
    }
  }, []);

  return { banners, dismiss };
};
