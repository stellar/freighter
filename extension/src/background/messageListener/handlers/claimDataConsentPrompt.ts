import { DataStorageAccess } from "background/helpers/dataStorageAccess";
import { DATA_CONSENT_PROMPT_SEEN_ID } from "constants/localStorageTypes";

// Every surface unlocked by the same broadcast asks at once. Serialising the
// read-and-write means only the first one is told to show the prompt.
let claimQueue: Promise<unknown> = Promise.resolve();

export const claimDataConsentPrompt = ({
  localStore,
}: {
  localStore: DataStorageAccess;
}): Promise<{ shouldShowDataConsentPrompt: boolean }> => {
  const claim = claimQueue.then(async () => {
    if (await localStore.getItem(DATA_CONSENT_PROMPT_SEEN_ID)) {
      return { shouldShowDataConsentPrompt: false };
    }

    await localStore.setItem(DATA_CONSENT_PROMPT_SEEN_ID, true);

    return { shouldShowDataConsentPrompt: true };
  });

  claimQueue = claim.catch(() => undefined);

  return claim;
};
