import type { Mock } from "vitest";
vi.mock("webextension-polyfill", () => ({
  default: {
    runtime: {},
    permissions: {
      getAll: vi.fn(),
      request: vi.fn(),
      remove: vi.fn(),
    },
  },
}));

import browser from "webextension-polyfill";

import {
  PERSONAL_DATA,
  TECHNICAL_DATA,
  readDataCollectionGrants,
  requestDataCollection,
  removeDataCollection,
} from "popup/helpers/dataCollectionConsent";

const getAll = browser.permissions.getAll as Mock;

describe("readDataCollectionGrants", () => {
  beforeEach(() => vi.clearAllMocks());

  it("is unsupported when the browser has no built-in data consent (Chrome)", async () => {
    getAll.mockResolvedValue({ permissions: ["storage"], origins: [] });
    expect(await readDataCollectionGrants()).toEqual({
      status: "unsupported",
      technical: false,
      personal: false,
    });
  });

  it("reads nothing granted", async () => {
    getAll.mockResolvedValue({ permissions: [], data_collection: [] });
    expect(await readDataCollectionGrants()).toEqual({
      status: "supported",
      technical: false,
      personal: false,
    });
  });

  it("reads technical only", async () => {
    getAll.mockResolvedValue({ data_collection: [TECHNICAL_DATA] });
    expect(await readDataCollectionGrants()).toEqual({
      status: "supported",
      technical: true,
      personal: false,
    });
  });

  it("needs every personal type for personal", async () => {
    getAll.mockResolvedValue({
      data_collection: [TECHNICAL_DATA, PERSONAL_DATA[0]],
    });
    expect((await readDataCollectionGrants()).personal).toBe(false);

    getAll.mockResolvedValue({
      data_collection: [TECHNICAL_DATA, ...PERSONAL_DATA],
    });
    expect((await readDataCollectionGrants()).personal).toBe(true);
  });

  it("fails closed on Firefox when reading the grants throws", async () => {
    getAll.mockRejectedValue(new Error("boom"));
    (browser.runtime as { getBrowserInfo?: () => void }).getBrowserInfo =
      vi.fn();
    expect(await readDataCollectionGrants()).toEqual({
      status: "supported",
      technical: false,
      personal: false,
    });
    delete (browser.runtime as { getBrowserInfo?: () => void }).getBrowserInfo;
  });

  it("stays unsupported on Chrome when reading the grants throws", async () => {
    getAll.mockRejectedValue(new Error("boom"));
    expect((await readDataCollectionGrants()).status).toBe("unsupported");
  });
});

describe("requestDataCollection / removeDataCollection", () => {
  beforeEach(() => vi.clearAllMocks());

  it("requests the given types synchronously, so the user gesture survives", () => {
    (browser.permissions.request as Mock).mockResolvedValue(true);
    requestDataCollection([TECHNICAL_DATA]);
    // No await before this assertion: Firefox rejects a request made after
    // the click handler has yielded.
    expect(browser.permissions.request).toHaveBeenCalledWith({
      data_collection: [TECHNICAL_DATA],
    });
  });

  it("removes the given types", async () => {
    (browser.permissions.remove as Mock).mockResolvedValue(true);
    await removeDataCollection(PERSONAL_DATA);
    expect(browser.permissions.remove).toHaveBeenCalledWith({
      data_collection: PERSONAL_DATA,
    });
  });
});
