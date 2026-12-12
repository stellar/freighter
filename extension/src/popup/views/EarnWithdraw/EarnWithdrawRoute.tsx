import React, { JSX } from "react";
import { useSelector } from "react-redux";
import { Navigate } from "react-router-dom";

import { Loading } from "popup/components/Loading";
import { canWithdrawSelector } from "popup/components/earn/helpers/positionsAvailability";
import { ROUTES } from "popup/constants/routes";
import { publicKeySelector } from "popup/ducks/accountServices";
import { earnWithdrawSeedSelector } from "popup/ducks/earn";
import { isRemoteConfigInitializedSelector } from "popup/ducks/remoteConfig";
import { settingsNetworkDetailsSelector } from "popup/ducks/settings";

/**
 * Holds the withdrawal route to what Positions' Withdraw is held to: the
 * `positions_enabled` and `earn_withdraw` flags on a network with a pool, and
 * a withdrawal a token row seeded for this account on this network. A typed or
 * restored `#/earn-withdraw` has no seed, and a seed from another account or
 * network isn't this one's to sign, so both go Home.
 *
 * The flags read as off until they have loaded, so this waits for them rather
 * than turning every fresh load away.
 */
export const EarnWithdrawRoute = ({ children }: { children: JSX.Element }) => {
  const isRemoteConfigInitialized = useSelector(
    isRemoteConfigInitializedSelector,
  );
  const canWithdraw = useSelector(canWithdrawSelector);
  const seed = useSelector(earnWithdrawSeedSelector);
  const publicKey = useSelector(publicKeySelector);
  const networkDetails = useSelector(settingsNetworkDetailsSelector);

  if (!isRemoteConfigInitialized) {
    return <Loading />;
  }

  const isSeedCurrent =
    seed !== null &&
    seed.publicKey === publicKey &&
    seed.network === networkDetails.network;
  if (!canWithdraw || !isSeedCurrent) {
    return <Navigate to={ROUTES.account} replace />;
  }

  return children;
};
