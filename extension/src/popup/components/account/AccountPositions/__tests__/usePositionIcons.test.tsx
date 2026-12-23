import type { MockInstance } from "vitest";
import React from "react";
import { renderHook, waitFor } from "@testing-library/react";
import BigNumber from "bignumber.js";
import { Asset } from "stellar-sdk";

import * as ApiInternal from "@shared/api/internal";
import { AssetType } from "@shared/api/types/account-balance";
import { AccountPositions } from "@shared/api/types/blend";
import { MAINNET_NETWORK_DETAILS } from "@shared/constants/stellar";
import { getTestStore, Wrapper } from "popup/__testHelpers__";
import { reducer as cacheReducer } from "popup/ducks/cache";
import { usePositionIcons } from "popup/components/account/AccountPositions/usePositionIcons";

const PASSPHRASE = MAINNET_NETWORK_DETAILS.networkPassphrase;
const USDC_ISSUER = "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";
const USDC_CANONICAL = `USDC:${USDC_ISSUER}`;
const USDC_SAC = new Asset("USDC", USDC_ISSUER).contractId(PASSPHRASE);
const XLM_SAC = Asset.native().contractId(PASSPHRASE);
// A Soroban-only token: its own contract is its issuer.
const FOO_TOKEN = "CADQOBYHA4DQOBYHA4DQOBYHA4DQOBYHA4DQOBYHA4DQOBYHA4DQP5KR";
const USDC_ICON = "https://example.com/usdc.png";
const HOME_ICONS = { "AQUA:GBNZ": "https://example.com/aqua.png" };

const supplyRow = (
  assetId: string,
  symbol: string | null,
  name: string | null,
) => ({
  assetId,
  symbol,
  name,
  decimals: 7,
  suppliedTokens: "0",
  collateralTokens: "10000000",
  totalTokens: "10000000",
  usdValue: 1,
  apy: 0.1,
  emissionsApr: 0,
  interestEarned: "0",
  interestEarnedUsd: 0,
  claimableBlnd: "0",
  claimableUsd: null,
  priceUsd: 1,
});

const positionsWith = () =>
  ({
    address: "G123",
    totalValueUsd: 3,
    netApy: 0.1,
    positions: [
      {
        protocol: "blend",
        id: "CPOOL",
        name: "Fixed",
        netUsd: 3,
        suppliedUsd: 3,
        borrowedUsd: 0,
        netApy: 0.1,
        blend: {
          supply: [
            supplyRow(USDC_SAC, "USDC", USDC_CANONICAL),
            supplyRow(XLM_SAC, null, null),
            supplyRow(FOO_TOKEN, "FOO", "Foo Token"),
          ],
          borrow: [],
        },
      },
    ],
    backstop: [],
  }) as unknown as AccountPositions;

const xlm = {
  token: { type: "native", code: "XLM" },
  total: new BigNumber("100"),
} as unknown as AssetType;
const usdc = {
  token: { code: "USDC", issuer: { key: USDC_ISSUER } },
  total: new BigNumber("0"),
} as unknown as AssetType;

const renderIcons = (heldBalances: AssetType[]) =>
  renderHook(
    ({ positions }: { positions: AccountPositions }) =>
      usePositionIcons({
        positions,
        assetIcons: HOME_ICONS,
        heldBalances,
        networkDetails: MAINNET_NETWORK_DETAILS,
      }),
    {
      initialProps: { positions: positionsWith() },
      wrapper: ({ children }: { children: React.ReactNode }) => (
        <Wrapper
          routes={["/"]}
          state={{
            settings: {
              networkDetails: MAINNET_NETWORK_DETAILS,
              assetsLists: {},
            },
            // Token lists already in the session, as Home leaves them.
            cache: {
              ...cacheReducer(undefined, { type: "init" }),
              tokenLists: [{ assets: [] }],
            },
          }}
        >
          {children}
        </Wrapper>
      ),
    },
  );

describe("usePositionIcons", () => {
  let getAssetIcons: MockInstance;

  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(ApiInternal, "getAssetIconCache").mockResolvedValue({
      icons: { "OLD:GOLD": "https://example.com/old" },
    });
    getAssetIcons = vi
      .spyOn(ApiInternal, "getAssetIcons")
      .mockResolvedValue({ [USDC_CANONICAL]: USDC_ICON });
  });

  it("looks up a classic token the account doesn't hold, once, and adds it to Home's icons", async () => {
    const { result, rerender } = renderIcons([xlm]);

    await waitFor(() =>
      expect(result.current).toEqual({
        ...HOME_ICONS,
        [USDC_CANONICAL]: USDC_ICON,
      }),
    );
    // Only USDC: XLM's icon is bundled and FOO has no issuer to ask. The
    // stored icons are consulted first.
    expect(getAssetIcons).toHaveBeenCalledTimes(1);
    expect(getAssetIcons).toHaveBeenCalledWith(
      expect.objectContaining({
        balances: null,
        additionalAssetIds: [USDC_CANONICAL],
        cachedIcons: { "OLD:GOLD": "https://example.com/old" },
      }),
    );
    // Saved to the session's icons too.
    expect(getTestStore()?.getState().cache.icons[USDC_CANONICAL]).toBe(
      USDC_ICON,
    );

    // The 30-second refresh brings the same positions as a new object.
    rerender({ positions: positionsWith() });
    await waitFor(() => expect(result.current[USDC_CANONICAL]).toBe(USDC_ICON));
    expect(getAssetIcons).toHaveBeenCalledTimes(1);
  });

  it("leaves a token the account holds to Home", async () => {
    const { result } = renderIcons([xlm, usdc]);

    // Nothing to look up, so Home's icons come back as they are.
    expect(result.current).toEqual(HOME_ICONS);
    await waitFor(() => expect(getAssetIcons).not.toHaveBeenCalled());
  });
});
