import { AddRecentAddressMessage } from "@shared/api/types/message-request";
import { DataStorageAccess } from "background/helpers/dataStorageAccess";
import { RECENT_ADDRESSES } from "constants/localStorageTypes";

// Stored oldest-first; this and loadRecentAddresses both return newest-first.
export const addRecentAddress = async ({
  request,
  localStore,
}: {
  request: AddRecentAddressMessage;
  localStore: DataStorageAccess;
}) => {
  const { address } = request;
  const storedData: string[] =
    (await localStore.getItem(RECENT_ADDRESSES)) || [];
  const recentAddresses = [
    ...storedData.filter((stored) => stored !== address),
    address,
  ];
  await localStore.setItem(RECENT_ADDRESSES, recentAddresses);

  return { recentAddresses: [...recentAddresses].reverse() };
};
