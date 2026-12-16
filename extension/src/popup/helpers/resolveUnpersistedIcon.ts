import { getIconUrlFromIssuer } from "@shared/api/helpers/getIconUrlFromIssuer";
import { findTokenListIcon } from "@shared/api/helpers/getIconFromTokenList";
import { AssetIcons } from "@shared/api/types";
import { AssetListResponse } from "@shared/constants/soroban/asset-list";
import { NetworkDetails } from "@shared/constants/stellar";
import { getCanonicalFromAsset } from "helpers/stellar";

interface ResolveUnpersistedIconParams {
  code: string;
  /** The issuer, or the contract of a token that has none. */
  issuerKey?: string;
  contractId?: string;
  cachedIcons: AssetIcons;
  /** The token lists, fetched on the first call that needs them. */
  getAssetsListsData: () => Promise<AssetListResponse[]>;
  networkDetails: NetworkDetails;
  /** Leaves out the issuer lookup, for a token that has no issuer. */
  skipIssuerLookup?: boolean;
}

/**
 * The icon of an asset a sign request names: from the cache, then the token
 * lists, then the issuer. Nothing it resolves is persisted, because the
 * lookup is driven by a dApp before the user approves anything.
 *
 * `listCanonical` is set when a token list supplied the icon.
 */
export const resolveUnpersistedIcon = async ({
  code,
  issuerKey,
  contractId,
  cachedIcons,
  getAssetsListsData,
  networkDetails,
  skipIssuerLookup = false,
}: ResolveUnpersistedIconParams): Promise<{
  icon: string;
  listCanonical?: string;
}> => {
  const cachedIcon = cachedIcons[getCanonicalFromAsset(code, issuerKey)];
  if (cachedIcon) return { icon: cachedIcon };

  const listed = findTokenListIcon({
    issuerId: issuerKey,
    contractId,
    code,
    assetsListsData: await getAssetsListsData(),
  });
  if (listed.icon && listed.canonicalAsset) {
    return { icon: listed.icon, listCanonical: listed.canonicalAsset };
  }
  if (skipIssuerLookup) return { icon: "" };

  return {
    icon: await getIconUrlFromIssuer({
      key: issuerKey ?? "",
      code,
      networkDetails,
      cache: false,
    }),
  };
};
