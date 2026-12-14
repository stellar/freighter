import { RequirementOfType, RequirementRules } from "./types";

// A trustline to a classic asset. It is met once the account holds the
// asset, with any balance. The account has to be funded to add one, since
// a trustline needs XLM for its reserve and its fee.
export const trustlineRules: RequirementRules<RequirementOfType<"trustline">> =
  {
    isMet: (requirement, { heldAssets }) =>
      heldAssets === undefined
        ? undefined
        : heldAssets.includes(requirement.asset),
    canResolve: (_requirement, { isFunded }) => isFunded !== false,
  };
