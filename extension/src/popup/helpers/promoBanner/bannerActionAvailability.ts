import { BannerAction, BannerScreen } from "@shared/helpers/promoBanner/types";

// How a banner button is offered. A `disabled` button is drawn greyed out,
// and a `hidden` one is left off the page.
export type BannerActionAvailability = "available" | "disabled" | "hidden";

// What the account allows at the moment. A value is undefined while the
// balances have not loaded, which reads as usable.
export interface BannerActionAvailabilityState {
  // The account exists on the network.
  isFunded?: boolean;
  // Some token has a balance above zero.
  hasFunds?: boolean;
}

const getScreenAvailability = (
  screen: BannerScreen,
  { isFunded, hasFunds }: BannerActionAvailabilityState,
): BannerActionAvailability => {
  switch (screen) {
    case "swap":
    case "send":
      return hasFunds === false ? "disabled" : "available";
    case "add_token":
      return isFunded === false ? "hidden" : "available";
    default:
      return "available";
  }
};

// Swap and Send need something to spend, and Home hides Add token until
// the account is funded, because a trustline needs XLM. Their screens open
// on such an account but stop the user without saying why. A link, Receive
// and Discover are always offered.
//
// An action that requires a trustline is disabled on an account that is
// not funded, whatever its screen: the trustline cannot be added, and the
// action only runs after it.
export const getBannerActionAvailability = (
  action: BannerAction,
  state: BannerActionAvailabilityState,
): BannerActionAvailability => {
  if (action.type !== "screen") {
    return "available";
  }
  const availability = getScreenAvailability(action.screen, state);
  return availability === "available" &&
    action.requires !== undefined &&
    state.isFunded === false
    ? "disabled"
    : availability;
};
