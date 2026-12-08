import { useCallback, useMemo } from "react";
import { useSelector } from "react-redux";
import BigNumber from "bignumber.js";

import { BannerAction } from "@shared/helpers/promoBanner/types";
import { publicKeySelector } from "popup/ducks/accountServices";
import { balancesSelector } from "popup/ducks/cache";
import { settingsNetworkDetailsSelector } from "popup/ducks/settings";

import {
  BannerActionAvailability,
  BannerActionAvailabilityState,
  getBannerActionAvailability,
} from "./bannerActionAvailability";

// Tells a banner page how to offer each of its buttons, from the balances
// Home last loaded for the active account and network. The answer follows
// the store, so a button becomes usable when the balance arrives.
export const useBannerActionAvailability = (): ((
  action: BannerAction,
) => BannerActionAvailability) => {
  const networkDetails = useSelector(settingsNetworkDetailsSelector);
  const publicKey = useSelector(publicKeySelector);
  const accountBalances =
    useSelector(balancesSelector)[networkDetails.network]?.[publicKey];

  const state = useMemo<BannerActionAvailabilityState>(() => {
    if (!accountBalances) {
      return {};
    }
    const { balances, isFunded } = accountBalances;
    return {
      isFunded: isFunded ?? undefined,
      hasFunds: balances
        ? Object.values(balances).some((balance) =>
            new BigNumber(balance.total ?? 0).isGreaterThan(0),
          )
        : undefined,
    };
  }, [accountBalances]);

  return useCallback(
    (action: BannerAction) => getBannerActionAvailability(action, state),
    [state],
  );
};
