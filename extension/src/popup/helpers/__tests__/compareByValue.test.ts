import { compareByValueDesc, ItemValue } from "../compareByValue";

const order = (items: (ItemValue & { id: string })[]) =>
  [...items].sort(compareByValueDesc).map((item) => item.id);

describe("compareByValueDesc", () => {
  it("lists the highest USD value first", () => {
    expect(
      order([
        { id: "low", usd: 10 },
        { id: "high", usd: 500.12 },
        { id: "mid", usd: "42.5" },
      ]),
    ).toEqual(["high", "mid", "low"]);
  });

  it("lists priced items before unpriced ones, whatever their amounts", () => {
    // An amount is never measured against a USD value.
    expect(
      order([
        { id: "unpriced", usd: null, amount: "1000000" },
        { id: "priced", usd: 1, amount: "1" },
      ]),
    ).toEqual(["priced", "unpriced"]);
  });

  it("keeps a zero USD value in the priced group", () => {
    expect(
      order([
        { id: "unpriced", usd: undefined, amount: "5" },
        { id: "zero", usd: 0, amount: "5" },
      ]),
    ).toEqual(["zero", "unpriced"]);
  });

  it("lists unpriced items by amount, an unknown amount counting as zero", () => {
    expect(
      order([
        { id: "unknown", usd: null, amount: null },
        { id: "small", usd: null, amount: "2.5" },
        { id: "large", usd: null, amount: "300" },
      ]),
    ).toEqual(["large", "small", "unknown"]);
  });

  it("keeps the original order of equal items", () => {
    expect(
      order([
        { id: "first", usd: 7 },
        { id: "second", usd: 7 },
        { id: "third", usd: null, amount: "1" },
        { id: "fourth", usd: null, amount: "1" },
      ]),
    ).toEqual(["first", "second", "third", "fourth"]);
  });
});
