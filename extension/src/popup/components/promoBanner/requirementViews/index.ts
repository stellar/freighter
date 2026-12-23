import { BannerRequirement } from "@shared/helpers/promoBanner/types";
import { RequirementOfType } from "popup/helpers/promoBanner/requirements/types";

import { trustlineViews } from "./TrustlineRequirement";
import { RequirementViews } from "./types";

// What each kind of requirement draws, by its `type`. A kind added to the
// schema has to be listed here before this compiles.
const REQUIREMENT_VIEWS: {
  [T in BannerRequirement["type"]]: RequirementViews<RequirementOfType<T>>;
} = {
  trustline: trustlineViews,
};

export const getRequirementViews = (
  requirement: BannerRequirement,
): RequirementViews<BannerRequirement> =>
  REQUIREMENT_VIEWS[requirement.type] as RequirementViews<BannerRequirement>;
