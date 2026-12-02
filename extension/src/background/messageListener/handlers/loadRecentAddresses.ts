import { DataStorageAccess } from "background/helpers/dataStorageAccess";
import { RECENT_ADDRESSES } from "constants/localStorageTypes";

// Stored oldest-first; the popup renders only the head of what this returns,
// so hand it back newest-first.
export const loadRecentAddresses = async ({
  localStore,
}: {
  localStore: DataStorageAccess;
}) => {
  const storedData: string[] =
    (await localStore.getItem(RECENT_ADDRESSES)) || [];
  return { recentAddresses: [...storedData].reverse() };
};
