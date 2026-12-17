import { compareTokenIds } from "@shared/helpers/collectibles";

const sortIds = (ids: string[]) => [...ids].sort(compareTokenIds);

describe("compareTokenIds", () => {
  it("orders numeric IDs by value, not as text", () => {
    expect(sortIds(["10", "2", "1", "33", "3"])).toEqual([
      "1",
      "2",
      "3",
      "10",
      "33",
    ]);
  });

  it("orders IDs too large for a JS number by value", () => {
    const huge = "123456789012345678901234567890";
    const hugePlusOne = "123456789012345678901234567891";
    const larger = "1234567890123456789012345678900";

    expect(sortIds([larger, hugePlusOne, "9", huge])).toEqual([
      "9",
      huge,
      hugePlusOne,
      larger,
    ]);
    // Number would round both of these to the same value.
    expect(compareTokenIds(huge, hugePlusOne)).toBeLessThan(0);
    expect(compareTokenIds(hugePlusOne, huge)).toBeGreaterThan(0);
  });

  it("puts numeric IDs before non-numeric ones, which compare as text", () => {
    expect(sortIds(["b", "10", "a", "-1", "2", "1.5"])).toEqual([
      "2",
      "10",
      "-1",
      "1.5",
      "a",
      "b",
    ]);
  });

  it("compares leading-zero IDs by value, then by text when equal", () => {
    expect(sortIds(["10", "007", "8", "7"])).toEqual(["007", "7", "8", "10"]);
    expect(compareTokenIds("0", "00")).toBeLessThan(0);
  });

  it("orders different non-numeric IDs by code unit", () => {
    expect(compareTokenIds("B", "a")).toBeLessThan(0);
    expect(compareTokenIds("a", "B")).toBeGreaterThan(0);
  });

  it("returns 0 for equal IDs", () => {
    expect(compareTokenIds("42", "42")).toBe(0);
    expect(compareTokenIds("abc", "abc")).toBe(0);
  });

  it("gives the same order whatever the input order", () => {
    const ids = ["3", "x", "20", "1", "b", "100"];
    const expected = ["1", "3", "20", "100", "b", "x"];

    expect(sortIds(ids)).toEqual(expected);
    expect(sortIds([...ids].reverse())).toEqual(expected);
  });
});
