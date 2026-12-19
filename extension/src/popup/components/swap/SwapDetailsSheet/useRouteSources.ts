import { useEffect, useState } from "react";
import { useSelector } from "react-redux";

import { getCombinedAssetListData } from "@shared/api/helpers/token-list";
import { AssetListResponse } from "@shared/constants/soroban/asset-list";
import { NetworkDetails } from "@shared/constants/stellar";
import { settingsSelector } from "popup/ducks/settings";
import { iconsSelector, tokensListsSelector } from "popup/ducks/cache";

/**
 * Token icons from the asset lists, read only: a failure leaves the generic
 * icons, and nothing is cached. Venue icons come on the route itself.
 */
export const useRouteSources = (networkDetails: NetworkDetails) => {
  const { assetsLists } = useSelector(settingsSelector);
  const cachedTokenLists = useSelector(tokensListsSelector);
  const cachedIcons = useSelector(iconsSelector);
  const [tokenLists, setTokenLists] =
    useState<AssetListResponse[]>(cachedTokenLists);

  useEffect(() => {
    let isActive = true;
    getCombinedAssetListData({
      networkDetails,
      assetsLists,
      cachedAssetLists: cachedTokenLists,
    })
      .then((lists) => isActive && setTokenLists(lists))
      .catch(() => {});
    return () => {
      isActive = false;
    };
    // Once per open of the sheet.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return { tokenLists, cachedIcons };
};
