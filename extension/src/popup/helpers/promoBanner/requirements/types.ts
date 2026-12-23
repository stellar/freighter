import { BannerRequirement } from "@shared/helpers/promoBanner/types";

// What a requirement is judged against. A value is undefined while the
// balances have not loaded.
export interface RequirementAccount {
  // The canonical ids of the account's balances.
  heldAssets?: string[];
  // The account exists on the network.
  isFunded?: boolean;
}

export type RequirementOfType<T extends BannerRequirement["type"]> = Extract<
  BannerRequirement,
  { type: T }
>;

// The rules of one kind of requirement. They are plain functions, so the
// helpers that decide how a button is offered can use them without drawing
// anything. The sheet a kind shows is in components/promoBanner/
// requirementViews.
export interface RequirementRules<R extends BannerRequirement> {
  // Whether the account already has what is required. Undefined when that
  // cannot be told yet, which holds nothing back: asking for something the
  // account may already have would be wrong.
  isMet: (requirement: R, account: RequirementAccount) => boolean | undefined;
  // Whether the wallet's step can put it right for this account. When it
  // cannot, the button is disabled and a press is dropped.
  canResolve: (requirement: R, account: RequirementAccount) => boolean;
}
