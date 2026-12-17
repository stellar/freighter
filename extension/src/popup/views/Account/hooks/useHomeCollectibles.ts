import { useCallback, useEffect, useRef, useState } from "react";
import { useStore } from "react-redux";

import { Collectibles } from "@shared/api/types/types";
import { NetworkDetails } from "@shared/constants/stellar";
import { isCustomNetwork } from "@shared/helpers/stellar";
import { useGetCollectibles } from "helpers/hooks/useGetCollectibles";
import { AppState } from "popup/App";
import {
  accountKey,
  HomeSectionStatus,
} from "popup/views/Account/hooks/homeSection";
import { useHomePoll } from "popup/views/Account/hooks/useHomePoll";

export interface HomeCollectibles {
  /** A cached copy on screen counts as loaded. */
  status: HomeSectionStatus;
  /** Empty while loading, on failure, and on a custom network. */
  collections: Collectibles["collections"];
}

const NOTHING_LANDED: HomeCollectibles = {
  status: HomeSectionStatus.IDLE,
  collections: [],
};

interface Account {
  key: string;
  publicKey: string;
  networkDetails: NetworkDetails;
}

/**
 * The state a load starts from: the user's cached collectibles when there are
 * some (as `useGetCollectibles` serves them), shown as loaded, a custom
 * network as loaded with none, else loading.
 */
const getFirstState = (
  state: AppState,
  { publicKey, networkDetails }: Account,
): HomeCollectibles => {
  if (isCustomNetwork(networkDetails)) {
    return { status: HomeSectionStatus.LOADED, collections: [] };
  }
  const cached = state.cache.collections[networkDetails.network]?.[publicKey];
  const collections = (cached ?? [])
    .map((collection) => ({
      ...collection,
      collection: collection.collection
        ? {
            ...collection.collection,
            collectibles: collection.collection.collectibles?.filter(
              (item) => item.isUserStored === true,
            ),
          }
        : undefined,
    }))
    .filter((collection) => collection.collection?.collectibles?.length);
  return collections.length
    ? { status: HomeSectionStatus.LOADED, collections }
    : { status: HomeSectionStatus.LOADING, collections: [] };
};

/**
 * Home's collectibles, as one section with its own state.
 *
 * The user's cached collectibles show at once, as loaded. A request that
 * fails leaves the section in "error" (nothing has loaded yet); it is retried
 * every 15 s while it stays there, and left alone once loaded. A custom
 * network is loaded with none, with no request. A result is dropped unless
 * the account on screen is still the one it was read for, and so is one
 * older than a result already landed.
 */
export const useHomeCollectibles = ({
  publicKey,
  networkDetails,
  isOnline,
}: {
  publicKey: string | null;
  networkDetails: NetworkDetails | null;
  isOnline: boolean;
}): HomeCollectibles => {
  const store = useStore<AppState>();
  const { fetchData: fetchCollectibles } = useGetCollectibles({
    useCache: true,
  });
  const fetchCollectiblesRef = useRef(fetchCollectibles);
  fetchCollectiblesRef.current = fetchCollectibles;

  const key =
    publicKey && networkDetails
      ? accountKey(networkDetails.network, publicKey)
      : null;
  // The account on screen, which a read checks before it lands.
  const accountRef = useRef<Account | null>(null);
  accountRef.current =
    key && publicKey && networkDetails
      ? { key, publicKey, networkDetails }
      : null;

  const [section, setSection] = useState<{
    key: string | null;
    value: HomeCollectibles;
  }>({ key: null, value: NOTHING_LANDED });

  // Reads are numbered as they start, and one that started before a read
  // that already landed is dropped: after A→B→A, the first visit's read for
  // A can fail after the second visit's has loaded.
  const readCountRef = useRef(0);
  const newestLandedRef = useRef(0);

  const read = useCallback(async (account: Account) => {
    readCountRef.current += 1;
    const readNumber = readCountRef.current;
    const { error, ...collectibles } = await fetchCollectiblesRef.current({
      publicKey: account.publicKey,
      networkDetails: account.networkDetails,
    });
    if (
      accountRef.current?.key !== account.key ||
      readNumber < newestLandedRef.current
    ) {
      return;
    }
    newestLandedRef.current = readNumber;
    setSection({
      key: account.key,
      value: error
        ? { status: HomeSectionStatus.ERROR, collections: [] }
        : {
            status: HomeSectionStatus.LOADED,
            collections: collectibles.collections,
          },
    });
  }, []);

  const pollRead = useCallback(async () => {
    if (accountRef.current) {
      await read(accountRef.current);
    }
  }, [read]);

  const shownFor = (account: Account | null) => {
    if (!account) {
      return NOTHING_LANDED;
    }
    return section.key === account.key
      ? section.value
      : getFirstState(store.getState(), account);
  };
  const shown = shownFor(accountRef.current);

  const { track } = useHomePoll({
    pollKey: key,
    isEnabled: shown.status === HomeSectionStatus.ERROR,
    isOnline,
    read: pollRead,
  });

  useEffect(() => {
    const account = accountRef.current;
    if (!account) {
      return;
    }
    const first = getFirstState(store.getState(), account);
    setSection({ key: account.key, value: first });
    if (!isCustomNetwork(account.networkDetails)) {
      track(read(account));
    }
  }, [key, store, read, track]);

  return shown;
};
