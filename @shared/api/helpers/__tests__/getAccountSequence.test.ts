import type { Mock } from "vitest";
import { Keypair } from "stellar-sdk";

import { MAINNET_NETWORK_DETAILS } from "@shared/constants/stellar";

import { getAccountSequence } from "../getAccountSequence";
import { fetchBackendV2 } from "../fetchBackendV2";

vi.mock("../fetchBackendV2");
const mockedFetch = fetchBackendV2 as Mock;

const PUBLIC_KEY = Keypair.random().publicKey();
const MISSING = "The account's sequence is missing from the backend reply";

const reply = (account: Record<string, unknown> | undefined, status = 200) =>
  mockedFetch.mockResolvedValue({
    status,
    body: {
      data: {
        ledger_key_accounts: account ? { [PUBLIC_KEY]: account } : {},
      },
      error: {},
    },
  });

const read = () =>
  getAccountSequence({
    publicKey: PUBLIC_KEY,
    networkDetails: MAINNET_NETWORK_DETAILS,
  });

describe("getAccountSequence", () => {
  afterEach(() => vi.clearAllMocks());

  it("asks backend-v2 for the one account on the network", async () => {
    reply({ seq_num: "1" });

    await read();

    expect(mockedFetch).toHaveBeenCalledWith({
      method: "POST",
      path: "/ledger-key/accounts?network=PUBLIC",
      body: JSON.stringify({ public_keys: [PUBLIC_KEY] }),
    });
  });

  // Mainnet sequences are past 2^53, so the string is kept as sent.
  it("returns seq_num exactly", async () => {
    reply({ seq_num: "263882790666240123", sequence_number: 0 });

    await expect(read()).resolves.toBe("263882790666240123");
  });

  it("fails when the account is missing", async () => {
    reply(undefined);

    await expect(read()).rejects.toThrow(MISSING);
  });

  it("fails when only sequence_number is sent", async () => {
    reply({ sequence_number: 5 });

    await expect(read()).rejects.toThrow(MISSING);
  });

  it.each([[5], ["-1"], ["1e3"], [""]])(
    "fails on a seq_num that isn't a digit string (%s)",
    async (seq) => {
      reply({ seq_num: seq });

      await expect(read()).rejects.toThrow(MISSING);
    },
  );

  // The backend answers 400 when it finds no account.
  it("fails when the backend refuses", async () => {
    mockedFetch.mockResolvedValue({ status: 400, body: { error: "x" } });

    await expect(read()).rejects.toThrow("Failed to load the account - 400");
  });

  it("keeps the public key out of the error", async () => {
    reply(undefined);

    await expect(read()).rejects.not.toThrow(PUBLIC_KEY);
  });
});
