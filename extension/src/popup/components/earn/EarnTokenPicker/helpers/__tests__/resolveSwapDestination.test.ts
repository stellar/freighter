import type { Mock } from "vitest";
import { Asset } from "stellar-sdk";

import { EARN_REQUEST_TIMEOUT_MS } from "@shared/constants/blend";
import { TESTNET_NETWORK_DETAILS } from "@shared/constants/stellar";
import { getTokenDetails } from "@shared/api/internal";

import { resolveSwapDestination } from "../resolveSwapDestination";
import { EarnTokenOption } from "../../hooks/useGetEarnTokensData";

vi.mock("@shared/api/internal", async () => ({
  ...(await vi.importActual<typeof import("@shared/api/internal")>(
    "@shared/api/internal",
  )),
  getTokenDetails: vi.fn(),
}));

const { networkPassphrase } = TESTNET_NETWORK_DETAILS;
const EURC_ISSUER = "GDHU6WRG4IEQXM5NZ4BMPKOXHW76MZM4Y2IEMFDVXBSDP6SJY4ITNPP2";
// Another account issuing a token under the same code.
const OTHER_ISSUER = "GCK3D3V2XNLLKRFGFFFDEJXA4O2J4X36HET2FE446AV3M4U7DPHO3PEM";
const EURC_SAC = new Asset("EURC", EURC_ISSUER).contractId(networkPassphrase);
const XLM_SAC = Asset.native().contractId(networkPassphrase);

const eurc: EarnTokenOption = {
  assetId: EURC_SAC,
  code: "EURC",
  issuer: undefined,
  iconUrl: null,
  decimals: 7,
  total: "0",
  hasTrustline: false,
  apy: 0.1059,
  poolId: "CPOOL",
};

const resolve = (option: EarnTokenOption = eurc) =>
  resolveSwapDestination({
    option,
    publicKey: "GPUBLIC",
    networkDetails: TESTNET_NETWORK_DETAILS,
  });

describe("resolveSwapDestination", () => {
  afterEach(() => vi.clearAllMocks());

  it("reads the canonical off the token's SAC when the row has no issuer", async () => {
    (getTokenDetails as Mock).mockResolvedValue({
      name: `EURC:${EURC_ISSUER}`,
    });

    expect(await resolve()).toEqual(
      expect.objectContaining({ canonical: `EURC:${EURC_ISSUER}` }),
    );
  });

  // Aborted past Earn's request timeout, which getTokenDetails reports as no
  // details: the swap isn't started, rather than the tap waiting forever.
  it("gives up on a lookup that never answers", async () => {
    vi.useFakeTimers();
    try {
      (getTokenDetails as Mock).mockImplementation(
        ({ signal }: { signal: AbortSignal }) =>
          new Promise((resolve) => {
            signal.addEventListener("abort", () => resolve(null));
          }),
      );

      const result = resolve();
      await vi.advanceTimersByTimeAsync(EARN_REQUEST_TIMEOUT_MS);

      expect(await result).toBeNull();
      const [{ signal }] = (getTokenDetails as Mock).mock.calls[0];
      expect(signal.aborted).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("declines a name that resolves to another token", async () => {
    // The swap buys what the pool takes, or nothing.
    (getTokenDetails as Mock).mockResolvedValue({ name: "native" });

    expect(await resolve()).toBeNull();
  });

  it("declines the same code from another issuer", async () => {
    (getTokenDetails as Mock).mockResolvedValue({
      name: `EURC:${OTHER_ISSUER}`,
    });

    expect(await resolve()).toBeNull();
  });

  it("declines a name that is not an asset's", async () => {
    (getTokenDetails as Mock).mockResolvedValue({ name: "Euro Coin" });

    expect(await resolve()).toBeNull();
  });

  it("resolves XLM from its SAC", async () => {
    (getTokenDetails as Mock).mockResolvedValue({ name: "native" });

    expect(await resolve({ ...eurc, assetId: XLM_SAC, code: "XLM" })).toEqual(
      expect.objectContaining({
        canonical: "native",
        details: expect.objectContaining({ requiresTrustline: false }),
      }),
    );
  });

  it("checks a known issuer against the pool's token too", async () => {
    expect(await resolve({ ...eurc, issuer: EURC_ISSUER })).toEqual(
      expect.objectContaining({ canonical: `EURC:${EURC_ISSUER}` }),
    );
    expect(await resolve({ ...eurc, issuer: OTHER_ISSUER })).toBeNull();
    // Known issuers need no lookup.
    expect(getTokenDetails).not.toHaveBeenCalled();
  });

  // A contract issuer is what the catalog gives a token it can't tie to a
  // classic asset, which a SAC reported without its canonical also is.
  it("asks the contract when the row's issuer is a contract", async () => {
    (getTokenDetails as Mock).mockResolvedValue({
      name: `EURC:${EURC_ISSUER}`,
    });

    expect(await resolve({ ...eurc, issuer: EURC_SAC })).toEqual(
      expect.objectContaining({
        canonical: `EURC:${EURC_ISSUER}`,
        details: expect.objectContaining({ issuer: EURC_ISSUER }),
      }),
    );
    expect(getTokenDetails).toHaveBeenCalledTimes(1);
  });

  it("declines a contract token, which Swap can't buy", async () => {
    const tokenContract = new Asset("FOO", OTHER_ISSUER).contractId(
      networkPassphrase,
    );
    (getTokenDetails as Mock).mockResolvedValue({ name: "Foo Token" });

    expect(
      await resolve({
        ...eurc,
        assetId: tokenContract,
        code: "FOO",
        issuer: tokenContract,
      }),
    ).toBeNull();
  });

  it("declines when the token has no name", async () => {
    (getTokenDetails as Mock).mockResolvedValue(null);

    expect(await resolve()).toBeNull();
  });
});
