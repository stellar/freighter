import { SimulatedToken } from "@shared/api/types/state-changes";
import { AssetListResponse } from "@shared/constants/soroban/asset-list";
import { isNativeContract } from "@shared/helpers/assetIdentity";
import { getCanonicalFromAsset } from "helpers/stellar";
import { assetMatchesListItem } from "popup/helpers/assetList";
import { toBlockaidResultLevel } from "popup/helpers/blockaid";
import { isSacContract } from "popup/helpers/soroban";

import { TokenLegitimacy } from "../types";

/**
 * True when the token is the contract of the classic asset its code and
 * issuer name. A code and issuer that do not lead back to the token's own
 * contract are not trusted.
 */
const isClassicAsset = (
  token: SimulatedToken,
  networkPassphrase: string,
): boolean =>
  !!token.code &&
  !!token.issuer &&
  isSacContract(
    getCanonicalFromAsset(token.code, token.issuer),
    token.token_id,
    networkPassphrase,
  );

/** The id the token scan knows the token by, or null when it has none. */
export const getTokenScanId = (
  token: SimulatedToken,
  networkPassphrase: string,
): string | null => {
  if (isNativeContract(token.token_id, networkPassphrase)) return null;
  if (isClassicAsset(token, networkPassphrase)) {
    return `${token.code}-${token.issuer}`;
  }

  const code = token.symbol || token.name;

  return code ? `${code}-${token.token_id}` : null;
};

/** True when the verified token lists vouch for this exact token. */
export const isTokenVerified = (
  assetLists: AssetListResponse[],
  token: SimulatedToken,
  networkPassphrase: string,
): boolean => {
  // The code and issuer only count once they lead back to the token itself.
  const asset = isClassicAsset(token, networkPassphrase)
    ? { contract: token.token_id, code: token.code, issuer: token.issuer }
    : { contract: token.token_id };

  return assetLists.some((list) =>
    (list.assets ?? []).some((record) => assetMatchesListItem(asset, record)),
  );
};

/**
 * The mark a token gets. A warning from the scan always wins. The positive
 * mark needs both a benign scan and a place on a verified list. Anything else,
 * a missing scan included, gets no mark.
 */
export const getTokenLegitimacy = ({
  scanResultType,
  isVerified,
}: {
  scanResultType?: string;
  isVerified: boolean;
}): TokenLegitimacy | undefined => {
  const level = toBlockaidResultLevel(scanResultType);

  if (level === "block") return TokenLegitimacy.MALICIOUS;
  if (level === "warn") return TokenLegitimacy.SUSPICIOUS;
  if (level === "safe" && isVerified) return TokenLegitimacy.VERIFIED;

  return undefined;
};
