import { getEarnSourceFromSearch } from "popup/constants/earn";

describe("getEarnSourceFromSearch", () => {
  it("reads Position details' Deposit as its own source", () => {
    expect(getEarnSourceFromSearch("?source=pool_card")).toBe("pool_card");
  });

  it("still reads an unknown source as Home", () => {
    expect(getEarnSourceFromSearch("?source=nope")).toBe("home");
  });
});
