import { Asset, Networks, StrKey } from "stellar-sdk";

import { AssetListResponse } from "@shared/constants/soroban/asset-list";
import { NetworkDetails } from "@shared/constants/stellar";
import { PUBLIC_SACS } from "@shared/api/__tests__/fixtures/sac";
import {
  getCatalogAssetIdentity,
  getCatalogIconKey,
  getCatalogIssuer,
  resolveEarnAssetIcons,
} from "../earnAssetIcons";

// A token-list hit is also written to the background's icon cache.
vi.mock("@shared/api/helpers/extensionMessaging", async () => ({
  ...(await vi.importActual<
    typeof import("@shared/api/helpers/extensionMessaging")
  >("@shared/api/helpers/extensionMessaging")),
  sendMessageToBackground: vi.fn().mockResolvedValue({}),
}));

const USDC_ISSUER = "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";
const networkDetails = {
  networkPassphrase: Networks.PUBLIC,
} as NetworkDetails;
// A contract token with no classic asset behind it (SEP-41).
const FOO_CONTRACT = StrKey.encodeContract(Buffer.alloc(32, 7));

describe("getCatalogIssuer", () => {
  it("reads the issuer out of the catalog's canonical", () => {
    expect(getCatalogIssuer(`USDC:${USDC_ISSUER}`)).toBe(USDC_ISSUER);
  });

  it("returns nothing for the null name native XLM reports", () => {
    expect(getCatalogIssuer(null)).toBeUndefined();
    expect(getCatalogIssuer(undefined)).toBeUndefined();
  });

  it("rejects a name that is not a canonical", () => {
    // A friendly name, a bare code, and a canonical whose issuer half is junk.
    expect(getCatalogIssuer("Stellar Lumens")).toBeUndefined();
    expect(getCatalogIssuer("USDC")).toBeUndefined();
    expect(getCatalogIssuer("USDC:not-a-key")).toBeUndefined();
    expect(getCatalogIssuer("A:B:C")).toBeUndefined();
  });
});

describe("getCatalogIconKey", () => {
  it("keys a classic asset by canonical", () => {
    expect(
      getCatalogIconKey({
        code: "USDC",
        issuer: USDC_ISSUER,
        assetId: PUBLIC_SACS.USDC!,
        networkDetails,
      }),
    ).toBe(`USDC:${USDC_ISSUER}`);
  });

  it("recognises native XLM by its SAC when the catalog names it nothing", () => {
    expect(
      getCatalogIconKey({
        code: "",
        assetId: Asset.native().contractId(Networks.PUBLIC),
        networkDetails,
      }),
    ).toBe("native");
  });

  it("has no key for an asset with neither issuer nor the native SAC", () => {
    expect(
      getCatalogIconKey({
        code: "",
        assetId: PUBLIC_SACS.USDC!,
        networkDetails,
      }),
    ).toBe("");
  });
});

describe("getCatalogAssetIdentity", () => {
  const USDC_SAC = PUBLIC_SACS.USDC!;

  // The reported bug: the live catalog gives native XLM a null symbol and a null
  // name, so an account holding no XLM had nothing to name the row with and it
  // rendered a truncated contract address instead.
  it("names native XLM from its SAC when the catalog reports nothing", () => {
    expect(
      getCatalogAssetIdentity({
        symbol: null,
        name: null,
        assetId: Asset.native().contractId(Networks.PUBLIC),
        networkDetails,
      }),
    ).toEqual({
      code: "XLM",
      issuer: undefined,
      canonical: "native",
      isNative: true,
    });
  });

  it("prefers the reported symbol", () => {
    const identity = getCatalogAssetIdentity({
      symbol: "USDC",
      name: `USDC:${USDC_ISSUER}`,
      assetId: USDC_SAC,
      networkDetails,
    });
    expect(identity.code).toBe("USDC");
    expect(identity.issuer).toBe(USDC_ISSUER);
    expect(identity.canonical).toBe(`USDC:${USDC_ISSUER}`);
    expect(identity.isNative).toBe(false);
  });

  it("falls back to the canonical's code half when the symbol is missing", () => {
    const identity = getCatalogAssetIdentity({
      symbol: null,
      name: `USDC:${USDC_ISSUER}`,
      assetId: USDC_SAC,
      networkDetails,
    });
    expect(identity.code).toBe("USDC");
    expect(identity.canonical).toBe(`USDC:${USDC_ISSUER}`);
  });

  // Freighter keys a contract token it holds as "CODE:CONTRACT"; one the
  // account doesn't hold has to land on the same key to get its icon and price.
  it("names a contract token by its own contract", () => {
    expect(
      getCatalogAssetIdentity({
        symbol: "FOO",
        name: "Foo Token",
        assetId: FOO_CONTRACT,
        networkDetails,
      }),
    ).toEqual({
      code: "FOO",
      issuer: FOO_CONTRACT,
      canonical: `FOO:${FOO_CONTRACT}`,
      isNative: false,
    });
  });

  // A classic asset's issuer comes off its own SAC alone. Any other contract
  // is a contract token, named by its own address, whatever name it reports.
  it("reads a classic asset's issuer only off that asset's SAC", () => {
    expect(
      getCatalogAssetIdentity({
        symbol: "USDC",
        name: `USDC:${USDC_ISSUER}`,
        assetId: FOO_CONTRACT,
        networkDetails,
      }),
    ).toEqual({
      code: "USDC",
      issuer: FOO_CONTRACT,
      canonical: `USDC:${FOO_CONTRACT}`,
      isNative: false,
    });
  });

  it("gives no contract issuer to a token reported without a name", () => {
    // It could as well be a SAC whose canonical is missing.
    const identity = getCatalogAssetIdentity({
      symbol: "USDC",
      name: null,
      assetId: USDC_SAC,
      networkDetails,
    });
    expect(identity.code).toBe("USDC");
    expect(identity.issuer).toBeUndefined();
    expect(identity.canonical).toBe("");
  });

  it("gives no contract issuer to a token without a code", () => {
    const identity = getCatalogAssetIdentity({
      symbol: null,
      name: "Foo Token",
      assetId: FOO_CONTRACT,
      networkDetails,
    });
    expect(identity.issuer).toBeUndefined();
    expect(identity.canonical).toBe("");
  });

  it("leaves an unnameable asset without a code or key", () => {
    const identity = getCatalogAssetIdentity({
      symbol: null,
      name: null,
      assetId: USDC_SAC,
      networkDetails,
    });
    expect(identity.code).toBe("");
    expect(identity.canonical).toBe("");
    expect(identity.isNative).toBe(false);
  });
});

describe("resolveEarnAssetIcons", () => {
  const USDC_SAC = new Asset("USDC", USDC_ISSUER).contractId(Networks.PUBLIC);
  const USDC_ICON = "https://example.com/usdc.png";
  const usdc = { code: "USDC", issuer: USDC_ISSUER, assetId: USDC_SAC };

  const listsWith = (record: object) =>
    [{ assets: [record] }] as unknown as AssetListResponse[];

  // StellarExpert and Soroswap list USDC with both its issuer and its SAC. The
  // picker reads icons by "CODE:G…", so that is where the hit has to land.
  it("files a list hit under the canonical the picker reads", async () => {
    const icons = await resolveEarnAssetIcons({
      assets: [usdc],
      networkDetails,
      cachedIcons: {},
      assetsListsData: listsWith({
        code: "USDC",
        issuer: USDC_ISSUER,
        contract: USDC_SAC,
        icon: USDC_ICON,
      }),
    });

    expect(icons).toEqual({ [`USDC:${USDC_ISSUER}`]: USDC_ICON });
  });

  it("uses a cached icon without reading the lists", async () => {
    const icons = await resolveEarnAssetIcons({
      assets: [usdc],
      networkDetails,
      cachedIcons: { [`USDC:${USDC_ISSUER}`]: USDC_ICON },
      assetsListsData: [],
    });

    expect(icons).toEqual({ [`USDC:${USDC_ISSUER}`]: USDC_ICON });
  });

  it("looks a contract token up by its contract", async () => {
    const icons = await resolveEarnAssetIcons({
      assets: [{ code: "FOO", issuer: FOO_CONTRACT, assetId: FOO_CONTRACT }],
      networkDetails,
      cachedIcons: {},
      assetsListsData: listsWith({
        code: "FOO",
        contract: FOO_CONTRACT,
        icon: "https://example.com/foo.png",
      }),
    });

    expect(icons).toEqual({
      [`FOO:${FOO_CONTRACT}`]: "https://example.com/foo.png",
    });
  });

  it("looks nothing up for native XLM, whose icon is bundled", async () => {
    const icons = await resolveEarnAssetIcons({
      assets: [
        {
          code: "XLM",
          assetId: Asset.native().contractId(Networks.PUBLIC),
        },
      ],
      networkDetails,
      cachedIcons: {},
      assetsListsData: [],
    });

    expect(icons).toEqual({});
  });
});
