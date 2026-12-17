import { useCallback, useEffect, useRef, useState } from "react";
import { useStore } from "react-redux";
import { captureException } from "@sentry/browser";

import {
  BlendCatalogPool,
  BlendEarnAssetOption,
} from "@shared/api/types/blend";
import { NetworkDetails } from "@shared/constants/stellar";
import { AppState } from "popup/App";
import {
  getCachedEarnOptions,
  getCachedEarnPools,
  readEarnOptions,
  readEarnPools,
} from "popup/components/earn/helpers/earnCatalog";
import { waitForEarnCatalogNeeded } from "popup/components/earn/helpers/positionsAvailability";
import { EARN_CATALOG_POLL_INTERVAL_MS } from "popup/constants/home";
import { useHomePoll } from "popup/views/Account/hooks/useHomePoll";

interface Catalog {
  pools: BlendCatalogPool[];
  /** Null until read. */
  earnOptions: BlendEarnAssetOption[] | null;
}

const getCachedCatalog = (
  state: AppState,
  networkDetails: NetworkDetails,
): Catalog => ({
  pools: getCachedEarnPools(state, networkDetails) ?? [],
  earnOptions: getCachedEarnOptions(state, networkDetails),
});

/**
 * Earn's catalog on Home: the pools (their status says whether Earn's pool is
 * frozen) and the tokens they take with their rates (they price the Positions
 * empty state's "Earn up to"). Both also fill the session cache Earn's token
 * picker lists from.
 *
 * The copy cached for the network shows at once. The lists are read wherever
 * Positions shows or Earn takes deposits, once the flags settle, each landing
 * on its own; a list whose read fails keeps the copy on screen. They are
 * re-read every 30 s, on a timer of their own. A result is dropped unless its
 * network is still the one on screen.
 */
export const useEarnCatalog = ({
  networkDetails,
  isOnline,
}: {
  networkDetails: NetworkDetails | null;
  isOnline: boolean;
}): Catalog => {
  const store = useStore<AppState>();
  const key = networkDetails?.network ?? null;
  // The network on screen, which a read checks before it lands.
  const networkRef = useRef<NetworkDetails | null>(null);
  networkRef.current = networkDetails;

  const [section, setSection] = useState<{
    key: string | null;
    value: Catalog;
  }>({ key: null, value: { pools: [], earnOptions: null } });
  // Set with the state, so the two lists landing before the next render build
  // on each other.
  const sectionRef = useRef(section);

  const land = useCallback(
    (startKey: string, change: (current: Catalog) => Catalog) => {
      if (networkRef.current?.network !== startKey) {
        return;
      }
      const current =
        sectionRef.current.key === startKey
          ? sectionRef.current.value
          : getCachedCatalog(store.getState(), networkRef.current);
      const next = { key: startKey, value: change(current) };
      sectionRef.current = next;
      setSection(next);
    },
    [store],
  );

  const readCatalog = useCallback(
    async (network: NetworkDetails) => {
      const startKey = network.network;
      try {
        if (!(await waitForEarnCatalogNeeded(store, network))) {
          return;
        }
      } catch (error) {
        captureException(
          `Error reading Earn's catalog flags on Home - ${error}`,
        );
        return;
      }
      // Each list lands as it arrives; one that fails keeps its copy.
      await Promise.all([
        readEarnPools({ store, networkDetails: network }).then(
          (pools) => land(startKey, (current) => ({ ...current, pools })),
          (error) => {
            captureException(`Error fetching pools on Home - ${error}`);
          },
        ),
        readEarnOptions({ store, networkDetails: network }).then(
          (earnOptions) =>
            land(startKey, (current) => ({ ...current, earnOptions })),
          (error) => {
            captureException(`Error fetching earn options on Home - ${error}`);
          },
        ),
      ]);
    },
    [store, land],
  );

  const pollRead = useCallback(async () => {
    if (networkRef.current) {
      await readCatalog(networkRef.current);
    }
  }, [readCatalog]);

  const { track } = useHomePoll({
    pollKey: key,
    isEnabled: key !== null,
    isOnline,
    intervalMs: EARN_CATALOG_POLL_INTERVAL_MS,
    read: pollRead,
  });

  useEffect(() => {
    const network = networkRef.current;
    if (!network) {
      return;
    }
    const first = {
      key: network.network,
      value: getCachedCatalog(store.getState(), network),
    };
    sectionRef.current = first;
    setSection(first);
    track(readCatalog(network));
  }, [key, store, readCatalog, track]);

  // Until the load's effect has run, the cached copy is already what shows.
  if (!networkDetails) {
    return { pools: [], earnOptions: null };
  }
  return section.key === key
    ? section.value
    : getCachedCatalog(store.getState(), networkDetails);
};
