import { SERVICE_TYPES } from "@shared/constants/services";
import { DismissPromoBannerMessage } from "@shared/api/types/message-request";
import { mockDataStorage } from "background/messageListener/helpers/test-helpers";
import { DISMISSED_PROMO_BANNER_IDS } from "constants/localStorageTypes";

import {
  dismissPromoBanner,
  getDismissedPromoBanners,
} from "../handlers/dismissedPromoBanners";

const dismiss = (bannerId: unknown) =>
  dismissPromoBanner({
    request: {
      type: SERVICE_TYPES.DISMISS_PROMO_BANNER,
      bannerId,
    } as DismissPromoBannerMessage,
    localStore: mockDataStorage,
  });

const read = () => getDismissedPromoBanners({ localStore: mockDataStorage });

describe("promo banner dismissal", () => {
  beforeEach(async () => {
    await mockDataStorage.remove(DISMISSED_PROMO_BANNER_IDS);
  });

  it("starts with no dismissed banners", async () => {
    expect(await read()).toEqual({ dismissedPromoBannerIds: [] });
  });

  it("records each banner on its own and keeps earlier ones", async () => {
    expect(await dismiss("ethena")).toEqual({
      dismissedPromoBannerIds: ["ethena"],
    });
    expect(await dismiss("summer_2026")).toEqual({
      dismissedPromoBannerIds: ["ethena", "summer_2026"],
    });
    expect(await read()).toEqual({
      dismissedPromoBannerIds: ["ethena", "summer_2026"],
    });
  });

  it("does not record the same banner twice", async () => {
    await dismiss("ethena");
    await dismiss("ethena");
    expect(await mockDataStorage.getItem(DISMISSED_PROMO_BANNER_IDS)).toEqual([
      "ethena",
    ]);
  });

  it("keeps both banners when two are dismissed together", async () => {
    await Promise.all([dismiss("ethena"), dismiss("summer_2026")]);
    expect(await read()).toEqual({
      dismissedPromoBannerIds: ["ethena", "summer_2026"],
    });
  });

  it("refuses an id that is not a banner id", async () => {
    expect(await dismiss("Not An Id")).toEqual({ error: "Invalid banner id" });
    expect(await dismiss(undefined)).toEqual({ error: "Invalid banner id" });
    expect(await read()).toEqual({ dismissedPromoBannerIds: [] });
  });

  it("reads a damaged stored value as an empty list", async () => {
    await mockDataStorage.setItem(DISMISSED_PROMO_BANNER_IDS, "ethena");
    expect(await read()).toEqual({ dismissedPromoBannerIds: [] });
    await mockDataStorage.setItem(DISMISSED_PROMO_BANNER_IDS, ["a", 3, null]);
    expect(await read()).toEqual({ dismissedPromoBannerIds: ["a"] });
  });
});
