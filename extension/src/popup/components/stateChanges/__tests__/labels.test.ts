import { SimulatedToken } from "@shared/api/types/state-changes";

import {
  getTokenDisplayCode,
  getTokensKey,
  makeAddressLabel,
} from "../helpers/labels";

const OWN = "GBTYAFHGNZSTE4VBWZYAGB3SRGJEPTI5I4Y22KZ4JTVAN56LESB6JZOF";
const OTHER = "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";

const token = (fields: Partial<SimulatedToken>): SimulatedToken => ({
  token_id: "C1",
  decimals: 7,
  ...fields,
});

describe("getTokenDisplayCode", () => {
  it("prefers the code, then the symbol, then the name", () => {
    expect(
      getTokenDisplayCode(token({ code: "A", symbol: "B", name: "C" })),
    ).toBe("A");
    expect(getTokenDisplayCode(token({ symbol: "B", name: "C" }))).toBe("B");
    expect(getTokenDisplayCode(token({ name: "C" }))).toBe("C");
  });

  it("is empty for a token without any, and for no token", () => {
    expect(getTokenDisplayCode(token({}))).toBe("");
    expect(getTokenDisplayCode(undefined)).toBe("");
  });
});

describe("getTokensKey", () => {
  it("does not depend on the order of the tokens", () => {
    const a = token({ token_id: "CA" });
    const b = token({ token_id: "CB" });

    expect(getTokensKey("net", [a, b])).toBe(getTokensKey("net", [b, a]));
    expect(getTokensKey("net", [a])).not.toBe(getTokensKey("net", [a, b]));
    expect(getTokensKey("net", [a])).not.toBe(getTokensKey("other", [a]));
  });
});

describe("makeAddressLabel", () => {
  const label = makeAddressLabel([{ publicKey: OWN, name: "Account 2" }]);

  it("names the user's own account", () => {
    expect(label(OWN)).toEqual({ text: "Account 2", isOwnAccount: true });
  });

  it("shortens any other address", () => {
    expect(label(OTHER)).toEqual({ text: "GA5Z…KZVN", isOwnAccount: false });
  });
});
