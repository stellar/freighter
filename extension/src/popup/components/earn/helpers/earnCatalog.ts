import { Store } from "redux";

import { getBlendEarnOptions, getBlendPools } from "@shared/api/helpers/blend";
import {
  BlendCatalogPool,
  BlendEarnAssetOption,
} from "@shared/api/types/blend";
import { NetworkDetails } from "@shared/constants/stellar";
import { AppState } from "popup/App";
import {
  earnOptionsSelector,
  earnPoolsSelector,
  saveEarnOptions,
  saveEarnPools,
} from "popup/ducks/cache";

/** Earn's catalog: the pools, and the tokens they take with their rates. */
export interface EarnCatalog {
  pools: BlendCatalogPool[];
  earnOptions: BlendEarnAssetOption[];
}

interface CatalogReadParams {
  store: Store<AppState>;
  networkDetails: NetworkDetails;
}

/**
 * Reads in flight, per store and per list and network. A popup has one store,
 * so Home's read and the token picker's share one request rather than racing
 * two, and a store's reads never reach another's.
 */
const readsInFlight = new WeakMap<
  Store<AppState>,
  Map<string, Promise<unknown>>
>();

/**
 * Runs `read` unless the same list is already being read for this network,
 * and saves what it returns under the network it was asked for, which a
 * network switch while it runs doesn't change. A failed read saves nothing,
 * so the cached copy stays.
 */
const readShared = <T>(
  { store, networkDetails }: CatalogReadParams,
  list: "pools" | "earnOptions",
  read: () => Promise<T>,
  save: (result: T) => void,
): Promise<T> => {
  let reads = readsInFlight.get(store);
  if (!reads) {
    reads = new Map();
    readsInFlight.set(store, reads);
  }
  const key = `${list}:${networkDetails.network}`;
  const inFlight = reads.get(key);
  if (inFlight) {
    return inFlight as Promise<T>;
  }

  const request = read()
    .then((result) => {
      save(result);
      return result;
    })
    .finally(() => {
      reads.delete(key);
    });
  reads.set(key, request);
  return request;
};

/** The pool catalog: every pool's status, rates and reserves. */
export const readEarnPools = (params: CatalogReadParams) =>
  readShared(
    params,
    "pools",
    () => getBlendPools({ networkDetails: params.networkDetails }),
    (pools) =>
      params.store.dispatch(
        saveEarnPools({ networkDetails: params.networkDetails, pools }),
      ),
  );

/** The tokens Earn takes, each with the pools that take it and their rates. */
export const readEarnOptions = (params: CatalogReadParams) =>
  readShared(
    params,
    "earnOptions",
    () => getBlendEarnOptions({ networkDetails: params.networkDetails }),
    (options) =>
      params.store.dispatch(
        saveEarnOptions({ networkDetails: params.networkDetails, options }),
      ),
  );

/** Both lists, read together. Fails if either does. */
export const readEarnCatalog = async (
  params: CatalogReadParams,
): Promise<EarnCatalog> => {
  const [pools, earnOptions] = await Promise.all([
    readEarnPools(params),
    readEarnOptions(params),
  ]);
  return { pools, earnOptions };
};

/** The pool catalog this session last read on the network, if any. */
export const getCachedEarnPools = (
  state: AppState,
  networkDetails: NetworkDetails,
): BlendCatalogPool[] | null =>
  earnPoolsSelector(state)[networkDetails.network]?.pools ?? null;

/** The tokens Earn takes, as this session last read them on the network. */
export const getCachedEarnOptions = (
  state: AppState,
  networkDetails: NetworkDetails,
): BlendEarnAssetOption[] | null =>
  earnOptionsSelector(state)[networkDetails.network]?.options ?? null;

/**
 * The whole catalog as this session last read it on the network, or null
 * until both lists have been read. However old: whoever lists from it reads
 * it again (see `useGetEarnTokensData`).
 */
export const getCachedEarnCatalog = (
  state: AppState,
  networkDetails: NetworkDetails,
): EarnCatalog | null => {
  const pools = getCachedEarnPools(state, networkDetails);
  const earnOptions = getCachedEarnOptions(state, networkDetails);
  return pools && earnOptions ? { pools, earnOptions } : null;
};
