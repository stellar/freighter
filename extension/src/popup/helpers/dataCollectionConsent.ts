import browser from "webextension-polyfill";

// Must match browser_specific_settings.gecko.data_collection_permissions.optional
// in manifest/v3.json: Firefox rejects a request for a type the manifest
// doesn't declare.
export const TECHNICAL_DATA = "technicalAndInteraction";
export const PERSONAL_DATA = [
  "personallyIdentifyingInfo",
  "financialAndPaymentInfo",
];
export const ALL_DATA_TYPES = [TECHNICAL_DATA, ...PERSONAL_DATA];

export interface DataCollectionGrants {
  /**
   * unknown: not read yet. unsupported: no built-in data consent (Chrome), so
   * the data-sharing setting decides. supported: Firefox's grants decide.
   */
  status: "unknown" | "unsupported" | "supported";
  technical: boolean;
  personal: boolean;
}

export const DATA_COLLECTION_UNKNOWN: DataCollectionGrants = {
  status: "unknown",
  technical: false,
  personal: false,
};

const UNSUPPORTED: DataCollectionGrants = {
  status: "unsupported",
  technical: false,
  personal: false,
};

type DataCollectionPermissions = { data_collection?: string[] };

export const readDataCollectionGrants =
  async (): Promise<DataCollectionGrants> => {
    if (typeof browser?.permissions?.getAll !== "function") return UNSUPPORTED;

    try {
      const all =
        (await browser.permissions.getAll()) as DataCollectionPermissions;
      // Firefox 140+ always includes the key; its absence is the documented
      // feature test.
      if (!Array.isArray(all.data_collection)) return UNSUPPORTED;

      const granted = all.data_collection;
      return {
        status: "supported",
        technical: granted.includes(TECHNICAL_DATA),
        personal: PERSONAL_DATA.every((type) => granted.includes(type)),
      };
    } catch (e) {
      console.error("Failed to read data collection permissions", e);
      // Fail closed on Firefox: "unsupported" would let the data-sharing
      // setting, which defaults to on, send data Firefox never granted.
      // getBrowserInfo is Firefox-only; elsewhere keep the setting.
      return typeof browser.runtime?.getBrowserInfo === "function"
        ? { status: "supported", technical: false, personal: false }
        : UNSUPPORTED;
    }
  };

/** Call directly from a click handler, before any await, or Firefox refuses. */
export const requestDataCollection = (types: string[]): Promise<boolean> =>
  browser.permissions.request({
    data_collection: types,
  } as browser.Permissions.Permissions);

export const removeDataCollection = (types: string[]): Promise<boolean> =>
  browser.permissions.remove({
    data_collection: types,
  } as browser.Permissions.Permissions);

/** Re-reads the grants when they change elsewhere, such as about:addons. */
export const watchDataCollectionGrants = (onChange: () => void) => {
  browser.permissions?.onAdded?.addListener(onChange);
  browser.permissions?.onRemoved?.addListener(onChange);
};
