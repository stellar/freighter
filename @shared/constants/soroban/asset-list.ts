import { NETWORKS } from "@shared/constants/stellar";

export type AssetsListKey = NETWORKS.PUBLIC | NETWORKS.TESTNET;

export type AssetsLists = {
  [K in AssetsListKey]: AssetsListItem[];
};

export interface AssetsListItem {
  url: string;
  isEnabled: boolean;
}

export const DEFAULT_ASSETS_LISTS: AssetsLists = {
  // The order sets the priority of a list. When more than one list has an
  // asset, the asset data (icon, name, domain) comes from the first list.
  [NETWORKS.PUBLIC]: [
    {
      url: "https://assets.stellar.org/assetlist.json",
      isEnabled: true,
    },
    {
      url: "https://raw.githubusercontent.com/soroswap/token-list/main/tokenList.json",
      isEnabled: true,
    },
    {
      url: "https://api.stellar.expert/explorer/public/asset-list/top50",
      isEnabled: true,
    },
    {
      url: "https://lobstr.co/api/v1/sep/assets/curated.json",
      isEnabled: true,
    },
  ],
  [NETWORKS.TESTNET]: [
    {
      url: "https://api.stellar.expert/explorer/testnet/asset-list/top50",
      isEnabled: true,
    },
  ],
};

export interface AssetListReponseItem {
  code: string;
  issuer: string;
  // contract, org and name are best-effort: schemaValidatedAssetList keeps an
  // asset even when these are absent or fail validation (the bad field is
  // stripped), so consumers must treat them as optional.
  contract?: string;
  org?: string;
  domain: string;
  icon: string;
  decimals: number;
  name?: string;
}

export interface AssetListResponse {
  name: string;
  description: string;
  network: string;
  version: string;
  provider: string;
  assets: AssetListReponseItem[];
}
