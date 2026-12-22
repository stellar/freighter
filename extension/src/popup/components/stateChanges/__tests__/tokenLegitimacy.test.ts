import { Asset, Networks, StrKey } from "stellar-sdk";

import { SimulatedToken } from "@shared/api/types/state-changes";
import { AssetListResponse } from "@shared/constants/soroban/asset-list";
import { getNativeContractId } from "@shared/helpers/assetIdentity";

import {
  getTokenLegitimacy,
  getTokenScanId,
  isTokenVerified,
} from "../helpers/tokenLegitimacy";
import { TokenLegitimacy } from "../types";

const ISSUER = "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";
const USDC_CONTRACT = new Asset("USDC", ISSUER).contractId(Networks.PUBLIC);
const OTHER_CONTRACT = StrKey.encodeContract(Buffer.alloc(32, 7));

const classic: SimulatedToken = {
  token_id: USDC_CONTRACT,
  code: "USDC",
  issuer: ISSUER,
  decimals: 7,
};
const soroban: SimulatedToken = {
  token_id: OTHER_CONTRACT,
  symbol: "TKN",
  decimals: 7,
};
// Claims USDC's code and issuer, but is another contract.
const impostor: SimulatedToken = { ...classic, token_id: OTHER_CONTRACT };

const lists = (assets: Record<string, unknown>[]): AssetListResponse[] =>
  [{ name: "list", assets }] as unknown as AssetListResponse[];

describe("getTokenScanId", () => {
  it("has no id for XLM", () => {
    const xlm = { token_id: getNativeContractId(Networks.PUBLIC), decimals: 7 };

    expect(getTokenScanId(xlm, Networks.PUBLIC)).toBeNull();
  });

  it("uses code and issuer for a classic asset", () => {
    expect(getTokenScanId(classic, Networks.PUBLIC)).toBe(`USDC-${ISSUER}`);
  });

  it("uses the contract for a contract token, and for an impostor", () => {
    expect(getTokenScanId(soroban, Networks.PUBLIC)).toBe(
      `TKN-${OTHER_CONTRACT}`,
    );
    expect(getTokenScanId(impostor, Networks.PUBLIC)).toBeNull();
  });
});

describe("isTokenVerified", () => {
  it("is true for a listed contract", () => {
    expect(
      isTokenVerified(
        lists([{ contract: OTHER_CONTRACT }]),
        soroban,
        Networks.PUBLIC,
      ),
    ).toBe(true);
  });

  it("is true for a list entry that names the contract as its issuer", () => {
    expect(
      isTokenVerified(
        lists([{ code: "ANY", issuer: OTHER_CONTRACT }]),
        soroban,
        Networks.PUBLIC,
      ),
    ).toBe(true);
  });

  it("is true for a classic asset listed by code and issuer", () => {
    expect(
      isTokenVerified(
        lists([{ code: "USDC", issuer: ISSUER }]),
        classic,
        Networks.PUBLIC,
      ),
    ).toBe(true);
  });

  it("is false for an impostor of a listed asset, and for an unlisted token", () => {
    const usdcOnly = lists([{ code: "USDC", issuer: ISSUER }]);

    expect(isTokenVerified(usdcOnly, impostor, Networks.PUBLIC)).toBe(false);
    expect(isTokenVerified(usdcOnly, soroban, Networks.PUBLIC)).toBe(false);
    expect(isTokenVerified([], classic, Networks.PUBLIC)).toBe(false);
  });
});

describe("getTokenLegitimacy", () => {
  it.each([
    ["Malicious", true, TokenLegitimacy.MALICIOUS],
    ["Malicious", false, TokenLegitimacy.MALICIOUS],
    ["Warning", true, TokenLegitimacy.SUSPICIOUS],
    ["Spam", true, TokenLegitimacy.SUSPICIOUS],
    ["Benign", true, TokenLegitimacy.VERIFIED],
    ["Benign", false, undefined],
    [undefined, true, undefined],
  ])("scan %s, verified %s", (scanResultType, isVerified, expected) => {
    expect(getTokenLegitimacy({ scanResultType, isVerified })).toBe(expected);
  });
});
