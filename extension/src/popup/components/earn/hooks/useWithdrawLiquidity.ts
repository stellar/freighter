import { useCallback, useEffect, useRef, useState } from "react";
import { useSelector } from "react-redux";

import { publicKeySelector } from "popup/ducks/accountServices";
import { settingsNetworkDetailsSelector } from "popup/ducks/settings";
import {
  getWithdrawLiquidityState,
  parseRawTokens,
  readBlendReserveLiquidity,
  WithdrawLiquidityState,
} from "popup/helpers/blendLiquidity";
import { applyDevLiquidity } from "popup/helpers/devLiquiditySwitch";

/** A token whose withdrawable liquidity a screen reads. */
export interface WithdrawLiquidityToken {
  assetId: string;
  /** The account's position in it, raw units. */
  totalTokens: string;
}

/** What the app offers of each token, raw; null when unknown. */
type AvailableByAssetId = Record<string, bigint | null>;

/** Values read for one pool, account and network. */
interface ScopedValues {
  scope: string;
  values: AvailableByAssetId;
}

const NO_VALUES: AvailableByAssetId = {};
const ASSET_ID_SEPARATOR = ",";
const SCOPE_SEPARATOR = "|";
const ZERO = BigInt(0);

const getScope = (poolId: string | null, publicKey: string, network: string) =>
  [poolId ?? "", publicKey, network].join(SCOPE_SEPARATOR);

/** A token's raw position, for the dev switch; 0 when it can't be read. */
const getRawTotal = (tokens: WithdrawLiquidityToken[], assetId: string) =>
  parseRawTokens(
    tokens.find((token) => token.assetId === assetId)?.totalTokens,
  ) ?? ZERO;

/**
 * Stores `value` for `assetId` under `scope`, starting from nothing when the
 * scope changed. An unknown value never replaces one that was read.
 */
const storeValue = (
  previous: ScopedValues,
  scope: string,
  assetId: string,
  value: bigint | null,
): ScopedValues => {
  const values = previous.scope === scope ? previous.values : NO_VALUES;
  return {
    scope,
    values: { ...values, [assetId]: value ?? values[assetId] ?? null },
  };
};

/**
 * A token's state from the hook's values: normal until a read says
 * otherwise, and normal for a position whose raw total can't be read.
 */
export const getWithdrawTokenState = (
  token: WithdrawLiquidityToken,
  availableByAssetId: AvailableByAssetId,
): WithdrawLiquidityState => {
  const total = parseRawTokens(token.totalTokens);
  return total === null
    ? "normal"
    : getWithdrawLiquidityState(total, availableByAssetId[token.assetId]);
};

/**
 * What the app offers of each token in a pool now, a margin below what the
 * pool can pay out (`getReserveLiquidity`), read once when a screen opens:
 * every token in parallel, again only when the pool, account, network or set
 * of tokens changes. The positions refresh brings new totals every 30
 * seconds, and those never read again. No store is shared and nothing polls:
 * each screen holds its own values.
 *
 * A token absent from `availableByAssetId` hasn't been read yet; null means
 * every read of it failed. A failed later read keeps the value an earlier one
 * found. Results that land after the screen closed or moved to another pool
 * are dropped. In dev builds, the Debug page's switch shapes each result
 * first (`applyDevLiquidity`).
 */
export const useWithdrawLiquidity = ({
  poolId,
  tokens,
  isEnabled,
}: {
  poolId: string | null;
  tokens: WithdrawLiquidityToken[];
  isEnabled: boolean;
}) => {
  const publicKey = useSelector(publicKeySelector);
  const networkDetails = useSelector(settingsNetworkDetailsSelector);
  const { network } = networkDetails;
  // The reads key on the network's name: through a ref, an equal copy of the
  // details never reads again. Kept current by an effect, declared before the
  // reads' so it runs first, rather than written during render.
  const networkDetailsRef = useRef(networkDetails);
  useEffect(() => {
    networkDetailsRef.current = networkDetails;
  });
  // The totals as they are when a read lands, for the dev switch: they change
  // with every positions refresh, which never reads again.
  const tokensRef = useRef(tokens);
  useEffect(() => {
    tokensRef.current = tokens;
  });

  const assetIdsKey = Array.from(new Set(tokens.map(({ assetId }) => assetId)))
    .sort()
    .join(ASSET_ID_SEPARATOR);
  const scope = getScope(poolId, publicKey, network);
  const readKey = [scope, assetIdsKey].join(SCOPE_SEPARATOR);
  const isActive =
    isEnabled && Boolean(poolId) && Boolean(publicKey) && assetIdsKey !== "";

  const [stored, setStored] = useState<ScopedValues>({
    scope,
    values: NO_VALUES,
  });
  // The read whose every token has answered, for `isReading`.
  const [settledReadKey, setSettledReadKey] = useState<string | null>(null);

  useEffect(() => {
    if (!isEnabled || !poolId || !publicKey || !assetIdsKey) {
      return undefined;
    }
    const readScope = getScope(poolId, publicKey, network);
    let isCurrent = true;
    setSettledReadKey(null);

    Promise.allSettled(
      assetIdsKey.split(ASSET_ID_SEPARATOR).map(async (assetId) => {
        const read = await readBlendReserveLiquidity({
          poolId,
          assetId,
          publicKey,
          networkDetails: networkDetailsRef.current,
        });
        const liquidity = applyDevLiquidity({
          stage: "screen",
          read,
          total: getRawTotal(tokensRef.current, assetId),
        });
        if (isCurrent) {
          setStored((previous) =>
            storeValue(
              previous,
              readScope,
              assetId,
              liquidity?.available ?? null,
            ),
          );
        }
      }),
    ).then(() => {
      if (isCurrent) {
        setSettledReadKey([readScope, assetIdsKey].join(SCOPE_SEPARATOR));
      }
    });

    return () => {
      isCurrent = false;
    };
  }, [isEnabled, poolId, assetIdsKey, publicKey, network]);

  /** A fresh value the host read itself (the Review tap, a failed Confirm): no extra read. */
  const setAvailable = useCallback(
    (assetId: string, available: bigint) =>
      setStored((previous) => storeValue(previous, scope, assetId, available)),
    [scope],
  );

  return {
    availableByAssetId:
      isEnabled && stored.scope === scope ? stored.values : NO_VALUES,
    isReading: isActive && settledReadKey !== readKey,
    setAvailable,
  };
};
