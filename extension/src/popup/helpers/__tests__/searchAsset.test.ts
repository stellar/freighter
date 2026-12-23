import type { Mock } from "vitest";
import { Networks } from "stellar-sdk";

import {
  searchAsset,
  getNativeContractDetails,
  buildNativeAssetRow,
  mapStellarExpertRecord,
  getVerifiedTokens,
} from "../searchAsset";
import { NetworkDetails } from "@shared/constants/stellar";
import { getCanonicalFromAsset } from "@shared/helpers/stellar";
import { sendMessageToBackground } from "@shared/api/helpers/extensionMessaging";
import { SERVICE_TYPES } from "@shared/constants/services";
import {
  AssetListResponse,
  DEFAULT_ASSETS_LISTS,
} from "@shared/constants/soroban/asset-list";

vi.mock("@shared/api/helpers/extensionMessaging");
const mockedSend = sendMessageToBackground as Mock;

const MAINNET: NetworkDetails = {
  network: "PUBLIC",
  networkName: "Main Net",
  networkUrl: "https://horizon.stellar.org",
  networkPassphrase: "Public Global Stellar Network ; September 2015",
  sorobanRpcUrl: "https://soroban.stellar.org",
} as NetworkDetails;

describe("searchAsset", () => {
  afterEach(() => {
    vi.clearAllMocks();
    vi.restoreAllMocks();
  });

  it("searches through freighter-backend-v2, never StellarExpert directly", async () => {
    const fetchSpy = vi
      .spyOn(global, "fetch")
      .mockRejectedValue(new Error("direct fetch"));
    const body = { _embedded: { records: [{ asset: "USDC-GUSD" }] } };
    mockedSend.mockResolvedValue({ status: 200, body: { data: body } });

    const result = await searchAsset({
      asset: "usdc",
      networkDetails: MAINNET,
    });

    expect(mockedSend).toHaveBeenCalledWith(
      expect.objectContaining({
        type: SERVICE_TYPES.FETCH_BACKEND_V2,
        method: "GET",
        path: "/assets/search?network=PUBLIC&search=usdc",
      }),
    );
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(result).toEqual(body);
  });

  it("throws on a non-200 response instead of returning a non-records body", async () => {
    mockedSend.mockResolvedValue({ status: 502, body: { error: "upstream" } });

    await expect(
      searchAsset({ asset: "usdc", networkDetails: MAINNET }),
    ).rejects.toThrow("502");
  });
});

describe("getNativeContractDetails", () => {
  it("keeps the published mainnet contract address", () => {
    expect(
      getNativeContractDetails({
        network: "PUBLIC",
        networkPassphrase: Networks.PUBLIC,
      } as never).contract,
    ).toBe("CAS3J7GYLGXMF6TDJBBYYSE3HQ6BBSMLNUQ34T6TZMYMW2EVH34XOWMA");
  });

  it("returns a derived contract address on FUTURENET", () => {
    expect(
      getNativeContractDetails({
        network: "FUTURENET",
        networkPassphrase: Networks.FUTURENET,
      } as never).contract,
    ).toMatch(/^C[A-Z2-7]{55}$/);
  });
});

describe("buildNativeAssetRow", () => {
  const mainnet = {
    network: "PUBLIC",
    networkPassphrase: Networks.PUBLIC,
  } as never;

  it("carries no issuer, because the native asset has none", () => {
    expect(buildNativeAssetRow(mainnet).issuer).toBe("");
  });

  it("produces the native canonical identifier", () => {
    const row = buildNativeAssetRow(mainnet);

    expect(getCanonicalFromAsset(row.code, row.issuer)).toBe("native");
  });

  it("carries the native contract address", () => {
    expect(buildNativeAssetRow(mainnet).contract).toBe(
      "CAS3J7GYLGXMF6TDJBBYYSE3HQ6BBSMLNUQ34T6TZMYMW2EVH34XOWMA",
    );
  });
});

describe("mapStellarExpertRecord", () => {
  // stellar.expert returns issued assets as `CODE-ISSUER-TYPE` and the native
  // asset as its bare code, with no issuer and no domain.
  const XLM_CODED_ISSUER =
    "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";
  const USDC_ISSUER =
    "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";
  const CONTRACT = "CCV3NAKLIBBNSJNNTV2AZVRX6VODUDWK4TVYILE5MW6R45SSQJS5VCAM";

  it("builds the native asset's row with its contract id and no issuer", () => {
    const row = mapStellarExpertRecord({ asset: "XLM" }, MAINNET);

    expect(row.issuer).toBe("");
    expect(row.contract).toBe(
      "CAS3J7GYLGXMF6TDJBBYYSE3HQ6BBSMLNUQ34T6TZMYMW2EVH34XOWMA",
    );
    expect(getCanonicalFromAsset(row.code, row.issuer)).toBe("native");
  });

  it("keeps a classic asset that uses the native code as its own asset", () => {
    const row = mapStellarExpertRecord(
      { asset: `XLM-${XLM_CODED_ISSUER}-1`, domain: "example.test" },
      MAINNET,
    );

    expect(row.code).toBe("XLM");
    expect(row.issuer).toBe(XLM_CODED_ISSUER);
    expect(row.contract).toBeUndefined();
    expect(getCanonicalFromAsset(row.code, row.issuer)).toBe(
      `XLM:${XLM_CODED_ISSUER}`,
    );
  });

  it("maps an issued asset's code, issuer and domain", () => {
    const row = mapStellarExpertRecord(
      {
        asset: `USDC-${USDC_ISSUER}-1`,
        domain: "centre.io",
        tomlInfo: { image: "https://example.test/usdc.png" },
      },
      MAINNET,
    );

    expect(row).toMatchObject({
      code: "USDC",
      issuer: USDC_ISSUER,
      domain: "centre.io",
      image: "https://example.test/usdc.png",
    });
  });

  it("maps a contract token to a row keyed on its contract id", () => {
    const row = mapStellarExpertRecord(
      { asset: CONTRACT, code: "TKN", token_name: "Token" },
      MAINNET,
    );

    expect(row).toMatchObject({
      code: "TKN",
      issuer: CONTRACT,
      contract: CONTRACT,
      name: "Token",
    });
  });
});

describe("getVerifiedTokens", () => {
  const CONTRACT_ID =
    "CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75";

  const makeList = (name: string, icon: string): AssetListResponse => ({
    name,
    description: "",
    network: "public",
    version: "1.0",
    provider: name,
    assets: [
      {
        code: "USDC",
        issuer: "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN",
        contract: CONTRACT_ID,
        domain: `${name}.example`,
        icon,
        decimals: 7,
      },
    ],
  });

  it("uses the data of the first list that has the token and names every list", async () => {
    const result = await getVerifiedTokens({
      networkDetails: MAINNET,
      contractId: CONTRACT_ID,
      assetsLists: DEFAULT_ASSETS_LISTS,
      cachedAssetLists: [
        makeList("first", "https://first.example/usdc.png"),
        makeList("second", "https://second.example/usdc.png"),
      ],
    });

    expect(result).toHaveLength(1);
    expect(result[0].icon).toBe("https://first.example/usdc.png");
    expect(result[0].domain).toBe("first.example");
    expect(result[0].verifiedLists).toEqual(["first", "second"]);
  });
});
