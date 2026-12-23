import { useEffect } from "react";
import { useSelector } from "react-redux";

import { allPromoBannersSelector } from "popup/ducks/remoteConfig";

import { syncBannerTranslations } from "./bannerTranslations";

// Keeps i18next in step with the banners in the store: registers each valid
// banner's translations, replaces a block that changed, and removes the
// translations of a banner that is gone.
export const useSyncBannerTranslations = (): void => {
  const banners = useSelector(allPromoBannersSelector);

  useEffect(() => {
    syncBannerTranslations(banners);
  }, [banners]);
};
