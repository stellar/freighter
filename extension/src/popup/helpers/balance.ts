import { Asset, Networks } from "stellar-sdk";
import { captureException } from "@sentry/browser";
import BigNumber from "bignumber.js";

import {
  getAssetFromCanonical,
  getCanonicalFromAsset,
  isAsset,
} from "helpers/stellar";
import { ApiTokenPrices, AssetToken, AssetVisibility } from "@shared/api/types";
import {
  AssetType,
  ClassicAsset,
  LiquidityPoolShareAsset,
  SorobanAsset,
} from "@shared/api/types/account-balance";
import { NetworkDetails } from "@shared/constants/stellar";
import {
  isNativeAssetId,
  isNativeBalance,
} from "@shared/helpers/assetIdentity";
import { getAssetSacAddress } from "@shared/helpers/soroban/token";
import { LP_IDENTIFIER } from "./account";
import { NO_FIAT_VALUE, formatFiatAmount } from "./formatters";
import { isAssetVisible } from "./settings";
import { getTokenBalance, isContractId } from "./soroban";

export const isClassicBalance = (balance: AssetType): balance is ClassicAsset =>
  "token" in balance && "issuer" in balance.token;

export const isSorobanBalance = (balance: AssetType): balance is SorobanAsset =>
  "contractId" in balance;

// SEP-41 totals are raw integers; scale them the same way the send flow does
// (getTokenBalance) before multiplying by a whole-token price.
export const getTotalInWholeUnits = (balance: AssetType): BigNumber =>
  isSorobanBalance(balance)
    ? new BigNumber(getTokenBalance(balance))
    : new BigNumber(balance.total);

export const findAssetBalance = (
  balances: AssetType[],
  asset: Asset | { issuer?: string; code: string },
) => {
  if (isAsset(asset) && asset.isNative()) {
    return balances.find((balance) => isNativeBalance(balance)) as
      | Exclude<AssetType, SorobanAsset | LiquidityPoolShareAsset>
      | undefined;
  }
  if (isContractId(asset.issuer)) {
    return balances.find(
      (balance) =>
        "contractId" in balance && balance.contractId === asset.issuer,
    ) as Exclude<AssetType, LiquidityPoolShareAsset> | undefined;
  }
  return balances.find((balance) => {
    const balanceIssuer =
      "token" in balance && "issuer" in balance.token
        ? balance.token.issuer.key
        : "";
    const balanceCode =
      "token" in balance && "code" in balance.token ? balance.token.code : "";
    return balanceIssuer === asset.issuer && balanceCode === asset.code;
  }) as Exclude<AssetType, LiquidityPoolShareAsset> | undefined;
};

export const getBalanceByAsset = (
  asset: Asset | { issuer?: string; code: string },
  balances: AssetType[],
) => {
  const code = asset.code;
  const issuer = asset.issuer;

  return balances.find((balance) => {
    if (!issuer) {
      return isNativeBalance(balance);
    }
    if (isContractId(issuer)) {
      return "contractId" in balance && balance.contractId === issuer;
    }

    // LP share - issuer is "lp" and code is the liquidityPoolId
    if (issuer === "lp" && "liquidityPoolId" in balance) {
      return balance.liquidityPoolId === code;
    }

    // G address issuer
    return (
      "token" in balance &&
      "issuer" in balance.token &&
      balance.token.issuer.key === issuer &&
      balance.token.code === code
    );
  });
};

/*
  Attempts to match a balance to a related contract ID, expects a token or SAC contract ID.
*/
export const getBalanceByKey = (
  contractId: string,
  balances: AssetType[],
  networkDetails: NetworkDetails,
) => {
  const key = balances.find((balance) => {
    const matchesIssuer =
      "contractId" in balance && contractId === balance.contractId;

    try {
      // if this is the native balance, check for a SAC match
      if (isNativeBalance(balance)) {
        const matchesSac =
          Asset.native().contractId(networkDetails.networkPassphrase) ===
          contractId;
        return matchesSac;
      }

      // if issuer is a G address, check for a SAC match
      if (
        "token" in balance &&
        "issuer" in balance.token &&
        !isContractId(balance.token.issuer.key)
      ) {
        const assetToken = balance.token as AssetToken;
        const canonicalName = getCanonicalFromAsset(
          balance.token.code,
          assetToken.issuer.key,
        );
        const sacAddress = getAssetSacAddress(
          canonicalName,
          networkDetails.networkPassphrase as Networks,
        );
        const matchesSac = contractId === sacAddress;
        return matchesSac;
      }
    } catch (e) {
      console.error(e);
      const id =
        "token" in balance ? balance.token.code : balance.liquidityPoolId;
      captureException(
        `Error checking for SAC match with id ${id}. Error: ${e}`,
      );
    }
    return matchesIssuer;
  });
  return key;
};

export const findAddressBalance = (
  balances: AssetType[],
  address: string,
  network: Networks,
) => {
  if (isNativeAssetId(address)) {
    return balances.find((balance) => isNativeBalance(balance));
  }
  if (isContractId(address)) {
    // first check for contract ID match, then check for SAC match
    return balances.find((balance) => {
      if ("contractId" in balance) {
        return address === balance.contractId;
      }
      if ("token" in balance && "issuer" in balance.token) {
        const canonical = getCanonicalFromAsset(
          balance.token.code,
          balance.token.issuer.key,
        );
        const sacAddress = getAssetSacAddress(canonical, network);
        return sacAddress === address;
      }
      return false;
    });
  }

  return balances.find((balance) => {
    const balanceIssuer =
      "token" in balance && "issuer" in balance.token
        ? balance.token.issuer.key
        : "";
    return balanceIssuer === address;
  });
};

export const getPriceDeltaColor = (delta: BigNumber) => {
  if (delta.isZero()) {
    return "negative";
  }

  if (delta.isNegative()) {
    return "negative";
  }
  if (delta.isPositive()) {
    return "positive";
  }
  return "";
};

/**
 * Returns a stable identity key for a balance. Two balances refer to the
 * same on-chain asset iff they share this key. Used by display logic
 * that needs to track balance identity across re-fetches (e.g.
 * `useStableSortedBalances`).
 *
 * Uses the same conventions as the rest of the codebase:
 * - LP shares: `<poolId>:lp` (the established `LP_IDENTIFIER` suffix).
 * - Native, classic, and Soroban tokens: `getCanonicalFromAsset(code,
 *   issuer.key)`. For Soroban balances, `issuer.key` is the contract ID,
 *   so this produces `CODE:CONTRACT_ID` consistent with what the price
 *   map, `getAssetFromCanonical`, and the swap/send `prices[asset]`
 *   lookups all use.
 */
export const getBalanceCanonicalKey = (b: AssetType): string => {
  if ("liquidityPoolId" in b) return `${b.liquidityPoolId}${LP_IDENTIFIER}`;
  if ("token" in b) {
    return getCanonicalFromAsset(
      b.token.code,
      "issuer" in b.token ? b.token.issuer.key : undefined,
    );
  }
  return "";
};

/**
 * The balances left once the hidden assets are taken out, by the same rules
 * as the balances map's `filterHiddenBalances`: native XLM always stays, and
 * anything else stays unless the hidden map marks it.
 */
export const omitHiddenBalances = (
  balances: AssetType[],
  hiddenAssets: Record<string, AssetVisibility>,
): AssetType[] =>
  balances.filter(
    (b) =>
      isNativeBalance(b) ||
      isAssetVisible(hiddenAssets, getBalanceCanonicalKey(b)),
  );

/**
 * A balance's USD value: its price times its total in whole units. Null when
 * it has no price (LP shares never do), and when the price is malformed. A
 * `currentPrice` of `"0"` is a valid price.
 */
export const getBalanceUsdValue = (
  b: AssetType,
  prices: ApiTokenPrices | null | undefined,
): BigNumber | null => {
  if (!prices || !("token" in b)) return null;
  const priceStr = prices[getBalanceCanonicalKey(b)]?.currentPrice;
  if (priceStr === undefined || priceStr === null || priceStr === "") {
    return null;
  }
  const value = new BigNumber(priceStr).multipliedBy(getTotalInWholeUnits(b));
  return value.isFinite() ? value : null;
};

/**
 * Re-orders balances for display by descending USD value.
 *
 * LP shares are never priced; SEP-41 balances are priced on the v2 path and
 * valued in whole units via `getTotalInWholeUnits`. Unpriced balances keep
 * the relative order produced by `sortBalances` and sort below all
 * priced balances. A `currentPrice` of `"0"` is a valid USD value and
 * keeps the asset in the priced group; a malformed `currentPrice` is
 * treated as unpriced.
 */
export const sortBalancesByValue = (
  balances: AssetType[],
  prices: ApiTokenPrices | null | undefined,
): AssetType[] => {
  if (!prices || Object.keys(prices).length === 0) {
    return balances;
  }

  return balances
    .map((b, i) => ({ b, i, v: getBalanceUsdValue(b, prices) }))
    .sort((a, z) => {
      if (a.v && z.v) return z.v.comparedTo(a.v) || a.i - z.i;
      if (a.v) return -1;
      if (z.v) return 1;
      return a.i - z.i;
    })
    .map((x) => x.b);
};

/**
 * Sums the USD value of the held balances, and reports whether any held
 * balance has a price. One lookup gives both, so the label and the total
 * always count the same prices.
 *
 * The price map can hold tokens the account does not hold, such as a swap
 * destination in the price cache. Those do not count. A token with a null or
 * empty price adds nothing.
 */
export const getTotalUsd = (prices: ApiTokenPrices, balances: AssetType[]) =>
  Object.keys(prices).reduce(
    (acc, canonical) => {
      const currentPrice = prices[canonical]?.currentPrice;
      if (!currentPrice) {
        return acc;
      }
      const balance = getBalanceByAsset(
        getAssetFromCanonical(canonical),
        balances,
      );
      if (!balance) {
        return acc;
      }
      return {
        totalUsd: acc.totalUsd.plus(
          new BigNumber(currentPrice).multipliedBy(
            getTotalInWholeUnits(balance),
          ),
        ),
        hasPrices: true,
      };
    },
    { totalUsd: new BigNumber(0), hasPrices: false },
  );

/**
 * Picks what to show for an account's total USD value.
 *
 * Zero and "no value" are different answers. Zero is a fact when there is
 * nothing to value; the placeholder means the total could not be determined.
 */
export const getTotalUsdLabel = ({
  hasError,
  hasPriceFeed,
  isFunded,
  hasPrices = false,
  totalUsd,
}: {
  /** Account data failed to load. */
  hasError: boolean;
  /** Whether the network prices tokens at all. */
  hasPriceFeed: boolean;
  isFunded: boolean;
  /**
   * At least one held balance has a price. See {@link getTotalUsd}. Omit
   * where no prices were fetched.
   */
  hasPrices?: boolean;
  /** Omit where no total was computed; the branches that ignore it win. */
  totalUsd?: BigNumber;
}) => {
  // Balances are unknown, so any figure would be a claim rather than a total.
  if (hasError) {
    return NO_FIAT_VALUE;
  }

  // Nothing to value: the network prices no tokens, or the account holds
  // none. A bare formatFiatAmount() is "$0.00" — a real zero, not a stand-in
  // for a total that could not be read.
  if (!hasPriceFeed || !isFunded) {
    return formatFiatAmount();
  }

  // A funded account on a network that prices tokens, yet nothing priced —
  // the total exists but could not be read. One priced token is enough: the
  // total is then a partial sum.
  if (!hasPrices) {
    return NO_FIAT_VALUE;
  }

  return formatFiatAmount(totalUsd?.toString());
};

/**
 * True when the account holds enough native lumens to cover `feeXlm`.
 *
 * Only the native balance can pay a fee, so this is anchored on the balance's
 * type rather than its code.
 */
export const hasEnoughXlmForFee = (
  balances: AssetType[],
  feeXlm: BigNumber,
): boolean =>
  balances.some(
    (balance) => isNativeBalance(balance) && balance.available.gt(feeXlm),
  );

/**
 * Whether an asset may offer "Remove".
 *
 * Classic assets are removed by closing their trustline, and SACs are not
 * removable at all. A custom token is removable only while it is on screen
 * because of the user's local token list: once the backend returns it on its
 * own, dropping the local entry would not stop it coming back, so it can only
 * be hidden.
 *
 * The native and liquidity-pool guards are load bearing on Asset Details,
 * which opens a sheet for every balance. Manage assets never reaches them --
 * useGetAssetDomainsWithBalances drops the native row, and LP rows are not
 * clickable -- so without the guards XLM would offer a changeTrust that cannot
 * succeed.
 */
export const getIsRemovable = ({
  contract,
  isSac,
  isNative,
  isLiquidityPool,
  localOnlyTokenIds,
}: {
  contract: string;
  isSac: boolean;
  isNative?: boolean;
  isLiquidityPool?: boolean;
  localOnlyTokenIds?: string[];
}) => {
  if (isNative || isLiquidityPool || isSac) {
    return false;
  }
  // No contract means a classic asset, removed by closing its trustline. This
  // is the same test isAssetSac and shouldChangeTrust use to tell the two apart.
  if (!contract) {
    return true;
  }
  return !!localOnlyTokenIds?.includes(contract);
};
