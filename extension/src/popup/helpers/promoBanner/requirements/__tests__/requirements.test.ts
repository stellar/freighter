import { BannerRequirement } from "@shared/helpers/promoBanner/types";
import {
  canResolveRequirement,
  isRequirementMet,
} from "popup/helpers/promoBanner/requirements";

const USDC = "USDC:GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";
const trustline: BannerRequirement = {
  type: "trustline",
  asset: USDC,
  prompt: { title: "Add USDC", body: "You need USDC.", button: "Add" },
};

describe("a trustline requirement", () => {
  it("is met once the account holds the asset", () => {
    expect(isRequirementMet(trustline, { heldAssets: ["native", USDC] })).toBe(
      true,
    );
    expect(isRequirementMet(trustline, { heldAssets: ["native"] })).toBe(false);
  });

  it("cannot be judged while the balances have not loaded", () => {
    expect(isRequirementMet(trustline, {})).toBeUndefined();
  });

  it("can be resolved unless the account is known to be unfunded", () => {
    expect(canResolveRequirement(trustline, { isFunded: true })).toBe(true);
    expect(canResolveRequirement(trustline, {})).toBe(true);
    expect(canResolveRequirement(trustline, { isFunded: false })).toBe(false);
  });
});
