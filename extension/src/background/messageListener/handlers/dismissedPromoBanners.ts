import { DismissPromoBannerMessage } from "@shared/api/types/message-request";
import { ID_PATTERN } from "@shared/helpers/promoBanner/spec";
import { DataStorageAccess } from "background/helpers/dataStorageAccess";
import { DISMISSED_PROMO_BANNER_IDS } from "constants/localStorageTypes";

// Ids of flags that no longer exist stay in the list. They are short, and
// campaigns are few.
const readIds = async (localStore: DataStorageAccess): Promise<string[]> => {
  const stored = await localStore.getItem(DISMISSED_PROMO_BANNER_IDS);
  return Array.isArray(stored)
    ? stored.filter((id): id is string => typeof id === "string")
    : [];
};

export const getDismissedPromoBanners = async ({
  localStore,
}: {
  localStore: DataStorageAccess;
}): Promise<{ dismissedPromoBannerIds: string[] }> => ({
  dismissedPromoBannerIds: await readIds(localStore),
});

// A dismissal reads the whole list and writes it back. Run them one at a
// time so that two banners closed together don't overwrite each other.
let dismissalQueue: Promise<unknown> = Promise.resolve();

const withDismissalLock = <T>(fn: () => Promise<T>): Promise<T> => {
  const result = dismissalQueue.then(fn);
  dismissalQueue = result.catch(() => undefined);
  return result;
};

export const dismissPromoBanner = async ({
  request,
  localStore,
}: {
  request: DismissPromoBannerMessage;
  localStore: DataStorageAccess;
}): Promise<{ dismissedPromoBannerIds: string[] } | { error: string }> => {
  const { bannerId } = request;
  if (typeof bannerId !== "string" || !ID_PATTERN.test(bannerId)) {
    return { error: "Invalid banner id" };
  }

  return withDismissalLock(async () => {
    const ids = await readIds(localStore);
    if (ids.includes(bannerId)) {
      return { dismissedPromoBannerIds: ids };
    }

    const next = [...ids, bannerId];
    await localStore.setItem(DISMISSED_PROMO_BANNER_IDS, next);
    return { dismissedPromoBannerIds: next };
  });
};
