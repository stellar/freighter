import { Store } from "redux";

import { isEarnSupportedNetwork } from "@shared/constants/blend";
import { NetworkDetails } from "@shared/constants/stellar";
import { AppState } from "popup/App";
import {
  earnDepositSelector,
  earnWithdrawSelector,
  positionsEnabledSelector,
  waitForRemoteConfig,
} from "popup/ducks/remoteConfig";
import { settingsNetworkDetailsSelector } from "popup/ducks/settings";

/**
 * Whether Home has a Positions tab: the `positions_enabled` flag is on, on a
 * network where Earn has a pool. The tab row and the Home view both ask this.
 */
export const canShowPositionsSelector = (state: AppState): boolean =>
  positionsEnabledSelector(state) &&
  isEarnSupportedNetwork(settingsNetworkDetailsSelector(state));

/**
 * Whether Positions offers Withdraw: the Positions tab shows and the
 * `earn_withdraw` flag is on.
 */
export const canWithdrawSelector = (state: AppState): boolean =>
  canShowPositionsSelector(state) && earnWithdrawSelector(state);

/**
 * The same rule for a read about to start on `networkDetails`, once the flags
 * have loaded. False means no positions request, and no catalog request unless
 * Earn takes deposits (`waitForEarnCatalogNeeded`).
 */
export const waitForPositionsAvailable = async (
  store: Store<AppState>,
  networkDetails: NetworkDetails,
): Promise<boolean> => {
  if (!isEarnSupportedNetwork(networkDetails)) {
    return false;
  }
  await waitForRemoteConfig(store);
  return positionsEnabledSelector(store.getState());
};

/**
 * Whether Earn takes deposits on `networkDetails` (the `earn_deposit` flag, on
 * a network where Earn has a pool), once the flags have loaded: Home's Earn
 * tile and the Positions tab's deposit entries show by the same rule.
 */
export const waitForEarnDepositAvailable = async (
  store: Store<AppState>,
  networkDetails: NetworkDetails,
): Promise<boolean> => {
  if (!isEarnSupportedNetwork(networkDetails)) {
    return false;
  }
  await waitForRemoteConfig(store);
  return earnDepositSelector(store.getState());
};

/**
 * Whether Home reads Earn's catalog (the pools and the tokens they take) on
 * `networkDetails`, once the flags have loaded: wherever Positions shows or
 * Earn takes deposits. Positions reads it for its pools' status and its empty
 * state's "Earn up to"; Earn's token picker lists from the copy Home read.
 */
export const waitForEarnCatalogNeeded = async (
  store: Store<AppState>,
  networkDetails: NetworkDetails,
): Promise<boolean> => {
  const [isPositions, isDeposit] = await Promise.all([
    waitForPositionsAvailable(store, networkDetails),
    waitForEarnDepositAvailable(store, networkDetails),
  ]);
  return isPositions || isDeposit;
};
