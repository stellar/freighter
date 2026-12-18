import { useEffect, useMemo, useState } from "react";
import { useSelector } from "react-redux";

import { getCombinedAssetListData } from "@shared/api/helpers/token-list";
import { SimulatedToken } from "@shared/api/types/state-changes";
import { AssetListResponse } from "@shared/constants/soroban/asset-list";
import { NetworkDetails } from "@shared/constants/stellar";
import { isNativeContract } from "@shared/helpers/assetIdentity";
import { getTokensKey } from "popup/components/stateChanges/helpers/labels";
import {
  getTokenLegitimacy,
  getTokenScanId,
  isTokenVerified,
} from "popup/components/stateChanges/helpers/tokenLegitimacy";
import { TokenLegitimacy } from "popup/components/stateChanges/types";
import { tokensListsSelector } from "popup/ducks/cache";
import { settingsSelector } from "popup/ducks/settings";
import { isBlockaidEnabled, scanAssetBulk } from "popup/helpers/blockaid";
import { withTimeout } from "popup/helpers/withTimeout";

export const TOKEN_LEGITIMACY_TIMEOUT_MS = 3000;

type LegitimacyByTokenId = Map<string, TokenLegitimacy>;

const NO_MARKS: LegitimacyByTokenId = new Map();

interface UseTokenLegitimacyResult {
  /** The mark of each token, by token id. A token without a mark is absent. */
  legitimacy: LegitimacyByTokenId;
  isLoading: boolean;
}

/**
 * The legitimacy mark of each token, from the token scan and the verified
 * token lists. Tokens get no mark on a network the scan does not cover, or
 * when the answer does not come in time.
 */
export const useTokenLegitimacy = (
  tokens: SimulatedToken[],
  networkDetails?: NetworkDetails,
): UseTokenLegitimacyResult => {
  const cachedTokenLists = useSelector(tokensListsSelector);
  const { assetsLists } = useSelector(settingsSelector);
  const [settled, setSettled] = useState<{
    key: string;
    legitimacy: LegitimacyByTokenId;
  } | null>(null);

  const networkPassphrase = networkDetails?.networkPassphrase ?? "";

  const checkedTokens = useMemo(
    () =>
      networkDetails && isBlockaidEnabled(networkDetails)
        ? tokens.filter(
            (token) => !isNativeContract(token.token_id, networkPassphrase),
          )
        : [],
    [tokens, networkDetails, networkPassphrase],
  );

  const key = getTokensKey(networkPassphrase, checkedTokens);

  useEffect(() => {
    if (!networkDetails || checkedTokens.length === 0) return undefined;

    let isSettled = false;
    const controller = new AbortController();
    const settle = (legitimacy: LegitimacyByTokenId) => {
      if (isSettled) return;
      isSettled = true;
      setSettled({ key, legitimacy });
    };
    const load = async () => {
      const scanIds = new Map<string, string>();
      checkedTokens.forEach((token) => {
        const scanId = getTokenScanId(token, networkPassphrase);
        if (scanId) scanIds.set(token.token_id, scanId);
      });

      const [scans, assetLists] = await Promise.all([
        // A failed scan marks nothing: no warning, and no positive mark.
        scanAssetBulk(
          [...scanIds.values()],
          networkDetails,
          controller.signal,
          { failOnErrorResponse: true },
        ),
        // Without the lists no token gets the positive mark.
        getCombinedAssetListData({
          networkDetails,
          assetsLists,
          cachedAssetLists: cachedTokenLists,
        }).catch((): AssetListResponse[] => []),
      ]);

      const legitimacy: LegitimacyByTokenId = new Map();
      checkedTokens.forEach((token) => {
        const scanId = scanIds.get(token.token_id);
        const mark = getTokenLegitimacy({
          scanResultType: scanId
            ? scans?.results?.[scanId]?.result_type
            : undefined,
          isVerified: isTokenVerified(assetLists, token, networkPassphrase),
        });
        if (mark) legitimacy.set(token.token_id, mark);
      });

      return legitimacy;
    };

    withTimeout(load(), TOKEN_LEGITIMACY_TIMEOUT_MS, "tokenLegitimacy")
      .then(settle)
      .catch(() => {
        settle(NO_MARKS);
        controller.abort();
      });

    return () => {
      isSettled = true;
      controller.abort();
    };
    // The key stands for the tokens and the network.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  if (checkedTokens.length === 0) {
    return { legitimacy: NO_MARKS, isLoading: false };
  }

  return settled?.key === key
    ? { legitimacy: settled.legitimacy, isLoading: false }
    : { legitimacy: NO_MARKS, isLoading: true };
};
