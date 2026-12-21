import { mockDataStorage } from "background/messageListener/helpers/test-helpers";
import { DATA_CONSENT_PROMPT_SEEN_ID } from "constants/localStorageTypes";

import { claimDataConsentPrompt } from "../handlers/claimDataConsentPrompt";

describe("claimDataConsentPrompt", () => {
  beforeEach(async () => {
    await mockDataStorage.remove(DATA_CONSENT_PROMPT_SEEN_ID);
  });

  it("says yes once, then no", async () => {
    const first = await claimDataConsentPrompt({
      localStore: mockDataStorage,
    });
    const second = await claimDataConsentPrompt({
      localStore: mockDataStorage,
    });

    expect(first).toEqual({ shouldShowDataConsentPrompt: true });
    expect(second).toEqual({ shouldShowDataConsentPrompt: false });
    expect(await mockDataStorage.getItem(DATA_CONSENT_PROMPT_SEEN_ID)).toBe(
      true,
    );
  });

  it("lets only one of several concurrent surfaces show it", async () => {
    const results = await Promise.all([
      claimDataConsentPrompt({ localStore: mockDataStorage }),
      claimDataConsentPrompt({ localStore: mockDataStorage }),
      claimDataConsentPrompt({ localStore: mockDataStorage }),
    ]);

    expect(results.filter((r) => r.shouldShowDataConsentPrompt)).toHaveLength(
      1,
    );
  });
});
