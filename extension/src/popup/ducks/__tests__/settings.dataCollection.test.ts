import {
  reducer,
  setDataCollectionGrants,
  settingsDataSharingSelector,
  settingsPersonalDataSelector,
  settingsWalletLinkedIdSelector,
} from "popup/ducks/settings";

const stateWith = (
  isDataSharingAllowed: boolean,
  grants?: Parameters<typeof setDataCollectionGrants>[0],
) => {
  let settings = reducer(undefined, { type: "init" });
  settings = { ...settings, isDataSharingAllowed };
  if (grants) settings = reducer(settings, setDataCollectionGrants(grants));
  return { settings } as any;
};

describe("data collection consent selectors", () => {
  it("send nothing before the grants are read", () => {
    const state = stateWith(true);
    expect(settingsDataSharingSelector(state)).toBe(false);
    expect(settingsWalletLinkedIdSelector(state)).toBe(false);
    expect(settingsPersonalDataSelector(state)).toBe(false);
  });

  describe("without built-in consent (Chrome)", () => {
    const unsupported = {
      status: "unsupported" as const,
      technical: false,
      personal: false,
    };

    it("follows the data-sharing setting", () => {
      expect(settingsDataSharingSelector(stateWith(true, unsupported))).toBe(
        true,
      );
      expect(settingsDataSharingSelector(stateWith(false, unsupported))).toBe(
        false,
      );
    });

    it("keeps the wallet-linked id, amounts and dApp sites", () => {
      expect(settingsWalletLinkedIdSelector(stateWith(true, unsupported))).toBe(
        true,
      );
      expect(settingsPersonalDataSelector(stateWith(true, unsupported))).toBe(
        true,
      );
    });
  });

  describe("with built-in consent (Firefox)", () => {
    const grants = (technical: boolean, personal: boolean) => ({
      status: "supported" as const,
      technical,
      personal,
    });

    it("sends only when technical data is granted, whatever the old setting says", () => {
      expect(
        settingsDataSharingSelector(stateWith(true, grants(false, false))),
      ).toBe(false);
      expect(
        settingsDataSharingSelector(stateWith(false, grants(true, false))),
      ).toBe(true);
    });

    it("allows amounts and dApp sites only when personal data is granted", () => {
      expect(
        settingsPersonalDataSelector(stateWith(true, grants(true, false))),
      ).toBe(false);
      expect(
        settingsPersonalDataSelector(stateWith(true, grants(true, true))),
      ).toBe(true);
    });

    it("never links the wallet, even with every grant", () => {
      expect(
        settingsWalletLinkedIdSelector(stateWith(true, grants(true, true))),
      ).toBe(false);
    });
  });
});
