import { useEffect, useMemo, useRef, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { captureException } from "@sentry/browser";

import { getAssetIconCache } from "@shared/api/internal";
import { getCombinedAssetListData } from "@shared/api/helpers/token-list";
import { AssetIcons } from "@shared/api/types";
import { AssetType } from "@shared/api/types/account-balance";
import { AccountPositions } from "@shared/api/types/blend";
import { NetworkDetails } from "@shared/constants/stellar";
import { getCanonicalFromAsset } from "@shared/helpers/stellar";
import { AppDispatch } from "popup/App";
import { publicKeySelector } from "popup/ducks/accountServices";
import {
  iconsSelector,
  saveIconsForBalances,
  saveTokenLists,
  tokensListsSelector,
} from "popup/ducks/cache";
import { settingsSelector } from "popup/ducks/settings";
import {
  EarnIconAsset,
  resolveEarnAssetIcons,
} from "popup/components/earn/helpers/earnAssetIcons";
import {
  getSupplyRowIdentity,
  isMissingTrustline,
} from "popup/components/earn/helpers/positionRows";

/**
 * Home's icons, plus icons for the classic tokens the account supplies but no
 * longer holds (its trustline removed after the deposit, say).
 *
 * Home looks icons up only for the balances, so such a token had none on the
 * Positions screens, nor on the add-token review Withdraw opens for it. This
 * looks them up through Earn's path for tokens the account doesn't hold
 * (`resolveEarnAssetIcons`): the stored icons first, then the token lists,
 * then the issuer's stellar.toml. XLM's icon is bundled and a contract token
 * has no issuer to ask, so neither is looked up.
 *
 * Each token is looked up once per network, so the positions' 30-second
 * refresh asks again for nothing. Icons are cosmetic: a failed lookup leaves
 * the placeholder.
 */
export const usePositionIcons = ({
  positions,
  assetIcons,
  heldBalances,
  networkDetails,
}: {
  positions: AccountPositions | null;
  assetIcons: AssetIcons;
  /** Hidden tokens included; null while unknown, which looks up nothing. */
  heldBalances: AssetType[] | null;
  networkDetails: NetworkDetails;
}): AssetIcons => {
  const reduxDispatch = useDispatch<AppDispatch>();
  const publicKey = useSelector(publicKeySelector);
  const sessionIcons = useSelector(iconsSelector);
  const cachedTokenLists = useSelector(tokensListsSelector);
  const { assetsLists } = useSelector(settingsSelector);
  const { networkPassphrase } = networkDetails;
  // "<passphrase>|<canonical>" for every token already looked up.
  const requested = useRef(new Set<string>());
  // Looked-up icons by network, so a switch shows none from the other.
  const [lookedUpIcons, setLookedUpIcons] = useState<
    Record<string, AssetIcons>
  >({});

  // The classic tokens supplied but not held, by canonical.
  const unheldTokens = useMemo(() => {
    const tokens = new Map<string, EarnIconAsset>();
    (positions?.positions ?? []).forEach((position) =>
      (position.blend?.supply ?? []).forEach((row) => {
        const { code, issuer } = getSupplyRowIdentity(row, networkDetails);
        if (issuer && isMissingTrustline({ code, issuer }, heldBalances)) {
          tokens.set(getCanonicalFromAsset(code, issuer), {
            code,
            issuer,
            assetId: row.assetId,
          });
        }
      }),
    );
    return tokens;
  }, [positions, heldBalances, networkDetails]);

  useEffect(() => {
    const toLookUp = [...unheldTokens].filter(
      ([canonical]) =>
        !requested.current.has(`${networkPassphrase}|${canonical}`),
    );
    if (!toLookUp.length) {
      return;
    }
    toLookUp.forEach(([canonical]) =>
      requested.current.add(`${networkPassphrase}|${canonical}`),
    );

    const lookUp = async () => {
      try {
        const { icons: storedIcons } = await getAssetIconCache({
          activePublicKey: publicKey,
        });
        let assetsListsData = cachedTokenLists;
        if (!assetsListsData.length) {
          assetsListsData = await getCombinedAssetListData({
            networkDetails,
            assetsLists,
          });
          reduxDispatch(saveTokenLists(assetsListsData));
        }
        const icons = await resolveEarnAssetIcons({
          assets: toLookUp.map(([, asset]) => asset),
          networkDetails,
          cachedIcons: { ...storedIcons, ...sessionIcons },
          assetsListsData,
        });
        reduxDispatch(saveIconsForBalances({ icons }));
        setLookedUpIcons((current) => ({
          ...current,
          [networkPassphrase]: { ...current[networkPassphrase], ...icons },
        }));
      } catch (error) {
        captureException(`Failed to look up Positions token icons - ${error}`);
      }
    };
    void lookUp();
    // Only a token not looked up yet starts a lookup; the caches and lists it
    // reads are whatever the session holds at that moment.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unheldTokens, networkPassphrase]);

  // Home's icon wins for a token the account holds again.
  return useMemo(
    () => ({ ...lookedUpIcons[networkPassphrase], ...assetIcons }),
    [lookedUpIcons, networkPassphrase, assetIcons],
  );
};
