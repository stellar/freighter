import { BannerRequirement } from "@shared/helpers/promoBanner/types";

import { trustlineRules } from "./trustline";
import {
  RequirementAccount,
  RequirementOfType,
  RequirementRules,
} from "./types";

export type { RequirementAccount } from "./types";

// Every kind of requirement, by its `type`. A kind added to the schema has
// to be listed here before this compiles.
const REQUIREMENT_RULES: {
  [T in BannerRequirement["type"]]: RequirementRules<RequirementOfType<T>>;
} = {
  trustline: trustlineRules,
};

const rulesFor = (requirement: BannerRequirement) =>
  REQUIREMENT_RULES[requirement.type] as RequirementRules<BannerRequirement>;

export const isRequirementMet = (
  requirement: BannerRequirement,
  account: RequirementAccount,
): boolean | undefined => rulesFor(requirement).isMet(requirement, account);

export const canResolveRequirement = (
  requirement: BannerRequirement,
  account: RequirementAccount,
): boolean => rulesFor(requirement).canResolve(requirement, account);
