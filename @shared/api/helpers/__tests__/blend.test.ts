import {
  getBlendEarnOptions,
  getBlendPools,
  getBlendPositions,
  getBlendPositionsBatch,
  getBlendSuppliedTokens,
} from "../blend";
import { captureException } from "@sentry/browser";

import { sendMessageToBackground } from "../extensionMessaging";
import { SERVICE_TYPES } from "@shared/constants/services";
import {
  BLEND_FIXED_POOL_IDS,
  EARN_REQUEST_TIMEOUT_MS,
} from "@shared/constants/blend";
import { PUBLIC_SACS } from "@shared/api/__tests__/fixtures/sac";
import { NETWORKS } from "@shared/constants/stellar";

jest.mock("../extensionMessaging");
jest.mock("@sentry/browser", () => ({ captureException: jest.fn() }));

const mockedSend = sendMessageToBackground as jest.Mock;
const networkDetails = { network: "PUBLIC" } as never;
const testnetDetails = { network: "TESTNET" } as never;

const POOL_ID = BLEND_FIXED_POOL_IDS[NETWORKS.PUBLIC]!;
const USDC_SAC = PUBLIC_SACS.USDC!;
const XLM_SAC = PUBLIC_SACS.XLM;
const PUBLIC_KEY = "GAX2VVWVHU5YQY5J3NJBXKHI3FFKZN54BE6GRJCWSIKSBZTQWJJNJMPC";
// A real mainnet pool Freighter doesn't support (YieldBlox).
const OTHER_POOL_ID =
  "CCCCIQSDILITHMM7PBSLVDT5MISSY7R26MNZXCX4H7J5JQ5FPIYOGYFS";

beforeEach(() => {
  mockedSend.mockReset();
});

describe("getBlendEarnOptions", () => {
  it("GETs earn-options with the network in the path", async () => {
    // The query must live in `path` — authedFetch signs pathname + search, so a
    // query appended anywhere downstream would break the JWT signature.
    mockedSend.mockResolvedValue({
      status: 200,
      body: { data: { options: [] } },
    });

    await getBlendEarnOptions({ networkDetails });

    expect(mockedSend).toHaveBeenCalledWith({
      type: SERVICE_TYPES.FETCH_BACKEND_V2,
      activePublicKey: null,
      method: "GET",
      path: "/protocols/blend/earn-options?network=PUBLIC",
      timeoutMs: EARN_REQUEST_TIMEOUT_MS,
    });
  });

  it("maps snake_case wire fields to camelCase", async () => {
    mockedSend.mockResolvedValue({
      status: 200,
      body: {
        data: {
          options: [
            {
              asset_id: USDC_SAC,
              symbol: "USDC",
              name: "USD Coin",
              decimals: 7,
              pools: [
                {
                  id: POOL_ID,
                  name: "Fixed Pool v2",
                  supply_apy: 0.1694,
                  emissions_supply_apr: null,
                  supplied_usd: 50050000,
                },
              ],
            },
          ],
        },
      },
    });

    expect(await getBlendEarnOptions({ networkDetails })).toEqual([
      {
        assetId: USDC_SAC,
        symbol: "USDC",
        name: "USD Coin",
        decimals: 7,
        pools: [
          {
            id: POOL_ID,
            name: "Fixed Pool v2",
            supplyApy: 0.1694,
            emissionsSupplyApr: null,
            suppliedUsd: 50050000,
          },
        ],
      },
    ]);
  });

  it("preserves the null/zero distinction on rates", async () => {
    // null means "no fresh oracle price"; 0 means the rate really is zero. The
    // UI renders these differently, so coalescing would be a data bug.
    mockedSend.mockResolvedValue({
      status: 200,
      body: {
        data: {
          options: [
            {
              asset_id: XLM_SAC,
              symbol: "XLM",
              name: null,
              decimals: null,
              pools: [
                {
                  id: POOL_ID,
                  name: null,
                  supply_apy: 0,
                  emissions_supply_apr: null,
                  supplied_usd: null,
                },
              ],
            },
          ],
        },
      },
    });

    const [option] = await getBlendEarnOptions({ networkDetails });

    expect(option.decimals).toBeNull();
    expect(option.pools[0].supplyApy).toBe(0);
    expect(option.pools[0].emissionsSupplyApr).toBeNull();
    expect(option.pools[0].suppliedUsd).toBeNull();
  });

  describe("keeps only the supported pool", () => {
    const offer = (id: string, supplyApy: number) => ({
      id,
      name: null,
      supply_apy: supplyApy,
      emissions_supply_apr: null,
      supplied_usd: null,
    });
    const respondWith = (options: object[]) =>
      mockedSend.mockResolvedValue({
        status: 200,
        body: { data: { options } },
      });

    it("drops other pools' offers, however good their rate", async () => {
      respondWith([
        {
          asset_id: USDC_SAC,
          symbol: "USDC",
          name: null,
          decimals: 7,
          pools: [offer(OTHER_POOL_ID, 0.4), offer(POOL_ID, 0.17)],
        },
      ]);

      const [option] = await getBlendEarnOptions({ networkDetails });

      expect(option.pools.map((pool) => [pool.id, pool.supplyApy])).toEqual([
        [POOL_ID, 0.17],
      ]);
    });

    it("drops a token only another pool accepts", async () => {
      respondWith([
        {
          asset_id: XLM_SAC,
          symbol: "XLM",
          name: null,
          decimals: 7,
          pools: [offer(OTHER_POOL_ID, 0.05)],
        },
        {
          asset_id: USDC_SAC,
          symbol: "USDC",
          name: null,
          decimals: 7,
          pools: [offer(POOL_ID, 0.17)],
        },
      ]);

      const options = await getBlendEarnOptions({ networkDetails });

      expect(options.map((option) => option.assetId)).toEqual([USDC_SAC]);
    });

    it("matches the pool to the network", async () => {
      respondWith([
        {
          asset_id: USDC_SAC,
          symbol: "USDC",
          name: null,
          decimals: 7,
          pools: [offer(POOL_ID, 0.17)],
        },
      ]);

      expect(
        await getBlendEarnOptions({ networkDetails: testnetDetails }),
      ).toEqual([]);
    });
  });

  it("throws on a non-200", async () => {
    mockedSend.mockResolvedValue({ status: 500, body: { error: "upstream" } });

    await expect(getBlendEarnOptions({ networkDetails })).rejects.toThrow();
  });

  it("throws on a 200 with no data payload", async () => {
    mockedSend.mockResolvedValue({ status: 200, body: {} });

    await expect(getBlendEarnOptions({ networkDetails })).rejects.toThrow();
  });
});

describe("getBlendPools", () => {
  it("GETs pools with the network in the path", async () => {
    mockedSend.mockResolvedValue({
      status: 200,
      body: { data: { pools: [] } },
    });

    await getBlendPools({ networkDetails });

    expect(mockedSend).toHaveBeenCalledWith({
      type: SERVICE_TYPES.FETCH_BACKEND_V2,
      activePublicKey: null,
      method: "GET",
      path: "/protocols/blend/pools?network=PUBLIC",
      timeoutMs: EARN_REQUEST_TIMEOUT_MS,
    });
  });

  it("keeps only the supported pool", async () => {
    mockedSend.mockResolvedValue({
      status: 200,
      body: {
        data: {
          pools: [
            { id: OTHER_POOL_ID, name: "YieldBlox", reserves: [] },
            { id: POOL_ID, name: "Fixed v2.1", reserves: [] },
          ],
        },
      },
    });

    const pools = await getBlendPools({ networkDetails });

    expect(pools.map((pool) => pool.id)).toEqual([POOL_ID]);
  });

  it("maps the pool and its reserves", async () => {
    mockedSend.mockResolvedValue({
      status: 200,
      body: {
        data: {
          pools: [
            {
              id: POOL_ID,
              name: "Fixed Pool v2",
              status: "ACTIVE",
              supplied_usd: 50050000,
              borrowed_usd: 16150000,
              interest_apy: 0.0424,
              net_apy: 0.1694,
              backstop_usd: 1530000,
              reserves: [
                {
                  asset_id: USDC_SAC,
                  symbol: "USDC",
                  name: "USD Coin",
                  decimals: 7,
                  enabled: true,
                  utilization: 0.32,
                  supply_apy: 0.0424,
                  borrow_apy: 0.09,
                  emissions_supply_apr: null,
                  supplied_usd: 50050000,
                  borrowed_usd: 16150000,
                  price_usd: 1,
                },
              ],
            },
          ],
        },
      },
    });

    const [pool] = await getBlendPools({ networkDetails });

    expect(pool.interestApy).toBe(0.0424);
    expect(pool.netApy).toBe(0.1694);
    expect(pool.backstopUsd).toBe(1530000);
    expect(pool.status).toBe("ACTIVE");
    expect(pool.reserves[0]).toEqual({
      assetId: USDC_SAC,
      symbol: "USDC",
      name: "USD Coin",
      decimals: 7,
      enabled: true,
      utilization: 0.32,
      supplyApy: 0.0424,
      borrowApy: 0.09,
      emissionsSupplyApr: null,
      suppliedUsd: 50050000,
      borrowedUsd: 16150000,
      priceUsd: 1,
    });
  });

  it.each([
    ["omitted", {}],
    ["null", { backstop_usd: null }],
  ])(
    "maps a %s backstop to null rather than undefined or zero",
    async (_label, backstop) => {
      mockedSend.mockResolvedValue({
        status: 200,
        body: {
          data: {
            pools: [
              {
                id: POOL_ID,
                name: "Fixed Pool v2",
                status: "ACTIVE",
                supplied_usd: 50050000,
                borrowed_usd: 16150000,
                interest_apy: 0.0424,
                net_apy: 0.1694,
                ...backstop,
                reserves: [],
              },
            ],
          },
        },
      });

      const [pool] = await getBlendPools({ networkDetails });

      expect(pool.backstopUsd).toBeNull();
    },
  );

  it("throws on a non-200", async () => {
    mockedSend.mockResolvedValue({ status: 503, body: {} });

    await expect(getBlendPools({ networkDetails })).rejects.toThrow();
  });
});

describe("getBlendSuppliedTokens", () => {
  const buildBody = (supply: unknown[]) => ({
    status: 200,
    body: {
      data: [
        {
          address: PUBLIC_KEY,
          total_value_usd: 500.12,
          net_apy: 0.1694,
          positions: [
            {
              protocol: "blend",
              id: POOL_ID,
              name: "Fixed Pool v2",
              net_usd: 500.12,
              supplied_usd: 500.12,
              borrowed_usd: 0,
              net_apy: 0.1694,
              blend: { supply, borrow: [] },
            },
          ],
          backstop: [],
        },
      ],
    },
  });

  const call = () =>
    getBlendSuppliedTokens({
      publicKey: PUBLIC_KEY,
      poolId: POOL_ID,
      assetId: USDC_SAC,
      networkDetails,
    });

  it("POSTs the address batch with the network in the path", async () => {
    mockedSend.mockResolvedValue({ status: 200, body: { data: [] } });

    await call();

    expect(mockedSend).toHaveBeenCalledWith({
      type: SERVICE_TYPES.FETCH_BACKEND_V2,
      activePublicKey: null,
      method: "POST",
      path: "/accounts/positions?network=PUBLIC",
      body: JSON.stringify({ addresses: [PUBLIC_KEY] }),
      timeoutMs: EARN_REQUEST_TIMEOUT_MS,
    });
  });

  it("reads total_tokens, not supplied_tokens", async () => {
    // Deposits use SupplyCollateral, so the balance lands in collateral_tokens.
    // Reading supplied_tokens here would always report zero.
    mockedSend.mockResolvedValue(
      buildBody([
        {
          asset_id: USDC_SAC,
          supplied_tokens: "0",
          collateral_tokens: "5000000000",
          total_tokens: "5000000000",
        },
      ]),
    );

    expect(await call()).toBe("5000000000");
  });

  it("returns 0 when the account has no position", async () => {
    mockedSend.mockResolvedValue({ status: 200, body: { data: [] } });

    expect(await call()).toBe("0");
  });

  it("returns 0 when the pool is present but the asset is not", async () => {
    mockedSend.mockResolvedValue(
      buildBody([
        {
          asset_id: XLM_SAC,
          supplied_tokens: "0",
          collateral_tokens: "3700000000",
          total_tokens: "3700000000",
        },
      ]),
    );

    expect(await call()).toBe("0");
  });

  it("returns 0 when the account holds positions only in another pool", async () => {
    mockedSend.mockResolvedValue({
      status: 200,
      body: {
        data: [
          {
            address: PUBLIC_KEY,
            positions: [
              {
                protocol: "blend",
                id: "COTHERPOOL",
                blend: {
                  supply: [{ asset_id: USDC_SAC, total_tokens: "999" }],
                  borrow: [],
                },
              },
            ],
            backstop: [],
          },
        ],
      },
    });

    expect(await call()).toBe("0");
  });

  it("returns 0 when the pool row carries no blend detail", async () => {
    mockedSend.mockResolvedValue({
      status: 200,
      body: {
        data: [
          {
            address: PUBLIC_KEY,
            positions: [{ protocol: "blend", id: POOL_ID }],
            backstop: [],
          },
        ],
      },
    });

    expect(await call()).toBe("0");
  });

  it("throws on a non-200 so the caller can fall back", async () => {
    mockedSend.mockResolvedValue({ status: 500, body: {} });

    await expect(call()).rejects.toThrow();
  });
});

describe("getBlendPositions", () => {
  const call = () =>
    getBlendPositions({ publicKey: PUBLIC_KEY, networkDetails });

  it("POSTs the address with the network in the path", async () => {
    // The query must live in `path` — authedFetch signs pathname + search.
    mockedSend.mockResolvedValue({
      status: 200,
      body: { data: [{ address: PUBLIC_KEY, positions: [], backstop: [] }] },
    });

    await call();

    expect(mockedSend).toHaveBeenCalledWith({
      type: SERVICE_TYPES.FETCH_BACKEND_V2,
      activePublicKey: null,
      method: "POST",
      path: "/accounts/positions?network=PUBLIC",
      body: JSON.stringify({ addresses: [PUBLIC_KEY] }),
      timeoutMs: EARN_REQUEST_TIMEOUT_MS,
    });
  });

  it("maps snake_case wire fields to camelCase", async () => {
    mockedSend.mockResolvedValue({
      status: 200,
      body: {
        data: [
          {
            address: PUBLIC_KEY,
            total_value_usd: 500.12,
            net_apy: 0.1694,
            positions: [
              {
                protocol: "blend",
                id: POOL_ID,
                name: "Fixed Pool v2",
                net_usd: 500.12,
                supplied_usd: 500.12,
                borrowed_usd: 0,
                net_apy: 0.1694,
                blend: {
                  supply: [
                    {
                      asset_id: USDC_SAC,
                      symbol: "USDC",
                      name: "USDC:GCK3D3V2XNLLKRFGFFFDEJXA4O2J4X36HET2FE446AV3M4U7DPHO3PEM",
                      decimals: 7,
                      supplied_tokens: "0",
                      collateral_tokens: "5001223000",
                      total_tokens: "5001223000",
                      usd_value: 500.12,
                      apy: 0.1694,
                      emissions_apr: 0,
                      interest_earned: "1234000",
                      interest_earned_usd: 0.12,
                      claimable_blnd: "0",
                      claimable_usd: null,
                      price_usd: 1.0,
                    },
                  ],
                  borrow: [],
                },
              },
            ],
            backstop: [],
          },
        ],
      },
    });

    const result = await call();

    expect(result.totalValueUsd).toBe(500.12);
    expect(result.positions[0].id).toBe(POOL_ID);
    expect(result.positions[0].netUsd).toBe(500.12);
    const supply = result.positions[0].blend!.supply[0];
    expect(supply.assetId).toBe(USDC_SAC);
    expect(supply.totalTokens).toBe("5001223000");
    expect(supply.interestEarnedUsd).toBe(0.12);
    expect(supply.emissionsApr).toBe(0);
  });

  it("preserves null as unavailable rather than coalescing to zero", async () => {
    mockedSend.mockResolvedValue({
      status: 200,
      body: {
        data: [
          {
            address: PUBLIC_KEY,
            total_value_usd: null,
            net_apy: null,
            positions: [
              {
                protocol: "blend",
                id: POOL_ID,
                name: null,
                net_usd: null,
                supplied_usd: null,
                borrowed_usd: null,
                net_apy: null,
              },
            ],
            backstop: [],
          },
        ],
      },
    });

    const result = await call();

    expect(result.totalValueUsd).toBeNull();
    expect(result.positions[0].netApy).toBeNull();
  });

  // The indexer keeps a pool the account has fully left, to carry what it
  // earned there, and the backend sends it with its emptied rows dropped.
  it("leaves out a pool the account has fully left", async () => {
    mockedSend.mockResolvedValue({
      status: 200,
      body: {
        data: [
          {
            address: PUBLIC_KEY,
            positions: [
              {
                protocol: "blend",
                id: POOL_ID,
                supplied_usd: 0,
                blend: { supply: [], borrow: [] },
              },
            ],
            backstop: [],
          },
        ],
      },
    });

    expect((await call()).positions).toEqual([]);
  });

  // Positions show supplied tokens only, so a pool the account only borrows
  // from would show nothing, as on mobile.
  it("leaves out a pool the account only borrows from", async () => {
    mockedSend.mockResolvedValue({
      status: 200,
      body: {
        data: [
          {
            address: PUBLIC_KEY,
            positions: [
              {
                protocol: "blend",
                id: POOL_ID,
                blend: {
                  supply: [],
                  borrow: [{ asset_id: USDC_SAC, borrowed_tokens: "50" }],
                },
              },
            ],
            backstop: [],
          },
        ],
      },
    });

    expect((await call()).positions).toEqual([]);
  });

  // Positions list every pool the account supplies tokens to; only deposits
  // stay with the supported pool, and that is the screens' call.
  it("keeps every pool the account supplies tokens to, with their backstop rows", async () => {
    const supplied = {
      supply: [{ asset_id: USDC_SAC, total_tokens: "100" }],
      borrow: [],
    };
    mockedSend.mockResolvedValue({
      status: 200,
      body: {
        data: [
          {
            address: PUBLIC_KEY,
            positions: [
              { protocol: "blend", id: OTHER_POOL_ID, blend: supplied },
              { protocol: "blend", id: POOL_ID, blend: supplied },
            ],
            backstop: [
              { pool_id: OTHER_POOL_ID, q4w: [] },
              { pool_id: POOL_ID, q4w: [] },
            ],
          },
        ],
      },
    });

    const result = await call();

    expect(result.positions.map((position) => position.id)).toEqual([
      OTHER_POOL_ID,
      POOL_ID,
    ]);
    expect(result.backstop.map((row) => row.poolId)).toEqual([
      OTHER_POOL_ID,
      POOL_ID,
    ]);
  });

  it("leaves out another pool the account has fully left", async () => {
    mockedSend.mockResolvedValue({
      status: 200,
      body: {
        data: [
          {
            address: PUBLIC_KEY,
            positions: [
              {
                protocol: "blend",
                id: OTHER_POOL_ID,
                supplied_usd: 0,
                blend: { supply: [], borrow: [] },
              },
              {
                protocol: "blend",
                id: POOL_ID,
                blend: {
                  supply: [{ asset_id: USDC_SAC, total_tokens: "100" }],
                  borrow: [],
                },
              },
            ],
            backstop: [],
          },
        ],
      },
    });

    expect((await call()).positions.map((position) => position.id)).toEqual([
      POOL_ID,
    ]);
  });

  // The screens show every row as a Blend pool, so a row from a protocol added
  // later stays out until they can show it.
  it("leaves out positions from another protocol", async () => {
    mockedSend.mockResolvedValue({
      status: 200,
      body: {
        data: [
          {
            address: PUBLIC_KEY,
            positions: [
              {
                protocol: "otherprotocol",
                id: OTHER_POOL_ID,
                name: "Other Vault",
                supplied_usd: 10,
              },
              {
                protocol: "blend",
                id: POOL_ID,
                blend: {
                  supply: [{ asset_id: USDC_SAC, total_tokens: "100" }],
                  borrow: [],
                },
              },
            ],
            backstop: [],
          },
        ],
      },
    });

    expect((await call()).positions.map((position) => position.id)).toEqual([
      POOL_ID,
    ]);
  });

  it("keeps a pool with no detail, whose contents are unknown", async () => {
    mockedSend.mockResolvedValue({
      status: 200,
      body: {
        data: [
          {
            address: PUBLIC_KEY,
            positions: [{ protocol: "blend", id: POOL_ID }],
            backstop: [],
          },
        ],
      },
    });

    const result = await call();

    expect(result.positions).toHaveLength(1);
    expect(result.positions[0].blend).toBeUndefined();
  });

  it("returns an empty result when the batch carries no entry for the address", async () => {
    // The contract guarantees one entry per requested address; an empty result
    // is the right degradation if that ever slips, not a throw.
    mockedSend.mockResolvedValue({ status: 200, body: { data: [] } });

    const result = await call();

    expect(result).toEqual({
      address: PUBLIC_KEY,
      totalValueUsd: null,
      netApy: null,
      positions: [],
      backstop: [],
    });
  });

  it("tolerates a pool row carrying no blend detail", async () => {
    mockedSend.mockResolvedValue({
      status: 200,
      body: {
        data: [
          {
            address: PUBLIC_KEY,
            positions: [{ protocol: "blend", id: POOL_ID }],
            backstop: [],
          },
        ],
      },
    });

    const result = await call();

    expect(result.positions[0].blend).toBeUndefined();
  });

  it("maps backstop rows including their q4w queue", async () => {
    mockedSend.mockResolvedValue({
      status: 200,
      body: {
        data: [
          {
            address: PUBLIC_KEY,
            positions: [],
            backstop: [
              {
                pool_id: POOL_ID,
                pool_name: "Fixed Pool v2",
                shares: "100",
                lp_tokens: "120",
                usd_value: 12.5,
                claimable_blnd: "3",
                claimable_usd: null,
                q4w: [
                  {
                    amount: "20",
                    lp_tokens: "20",
                    usd_value: 2.1,
                    expiration: 1790000000,
                  },
                ],
              },
            ],
          },
        ],
      },
    });

    const result = await call();

    expect(result.backstop[0].poolId).toBe(POOL_ID);
    expect(result.backstop[0].q4w[0].expiration).toBe(1790000000);
  });

  it("throws on a non-200", async () => {
    mockedSend.mockResolvedValue({ status: 500, body: {} });

    await expect(call()).rejects.toThrow();
  });

  it("throws when a 200 carries no data payload", async () => {
    mockedSend.mockResolvedValue({ status: 200, body: {} });

    await expect(call()).rejects.toThrow();
  });
});

describe("Blend error reporting", () => {
  beforeEach(() => {
    (captureException as jest.Mock).mockClear();
  });

  // Same as the other v2 clients: the Sentry message goes through
  // redactErrorBody, and the thrown error keeps the body for the caller.
  it("reports the body redacted, and throws it as it came", async () => {
    const body = { error: `no positions for ${PUBLIC_KEY}` };
    mockedSend.mockResolvedValue({ status: 500, body });

    await expect(
      getBlendSuppliedTokens({
        publicKey: PUBLIC_KEY,
        poolId: POOL_ID,
        assetId: USDC_SAC,
        networkDetails,
      }),
    ).rejects.toThrow(JSON.stringify(body));

    const [message] = (captureException as jest.Mock).mock.calls[0];
    expect(message).toContain("Failed to fetch Blend positions - 500");
    expect(message).not.toContain(PUBLIC_KEY);
  });

  it("names the endpoint that failed", async () => {
    mockedSend.mockResolvedValue({ status: 200, body: {} });

    await expect(getBlendPools({ networkDetails })).rejects.toThrow();

    expect(captureException).toHaveBeenCalledWith(
      "Failed to fetch Blend pools - 200: {}",
    );
  });
});

// A pool reports each of its tokens' decimals itself, so the value is only as
// sound as the pool. Only a scale a token can have is kept, as on mobile.
describe("a supplied token's decimals", () => {
  const supplyRowDecimals = async (decimals: unknown) => {
    mockedSend.mockResolvedValue({
      status: 200,
      body: {
        data: [
          {
            address: PUBLIC_KEY,
            positions: [
              {
                protocol: "blend",
                id: OTHER_POOL_ID,
                blend: {
                  supply: [{ asset_id: USDC_SAC, decimals, total_tokens: "1" }],
                  borrow: [],
                },
              },
            ],
            backstop: [],
          },
        ],
      },
    });
    const { positions } = await getBlendPositions({
      publicKey: PUBLIC_KEY,
      networkDetails,
    });
    return positions[0].blend!.supply[0].decimals;
  };

  it.each([0, 18, 70])("keeps a reported scale of %p", async (decimals) => {
    expect(await supplyRowDecimals(decimals)).toBe(decimals);
  });

  it.each([100000, -1, 71, 7.5])(
    "reads a reported scale of %p as unknown",
    async (decimals) => {
      expect(await supplyRowDecimals(decimals)).toBeNull();
    },
  );
});

describe("getBlendPositionsBatch", () => {
  const KEYS = [
    "GAX2VVWVHU5YQY5J3NJBXKHI3FFKZN54BE6GRJCWSIKSBZTQWJJNJMPC",
    "GBZXN7PIRZGNMHGA7MUUUF4GWPY5AYPV6LY4UV2GL6VJGIQRXFDNMADI",
    "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN",
    "GDQNY3PBOJOKYZSRMK2S7LHHGWZIUISD4QORETLMXEWXBI7KFZZMKTL3",
    "GCEZWKCA5VLDNRLN3RPRJMRZOX3Z6G5CHCGSNFHEYVXM3XOJMDS674JZ",
    "GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN7",
  ];

  it("reads a batch of addresses in one request", async () => {
    mockedSend.mockResolvedValue({
      status: 200,
      body: {
        data: KEYS.map((address, index) => ({
          address,
          total_value_usd: index,
          net_apy: null,
          positions: [],
          backstop: [],
        })),
      },
    });

    const result = await getBlendPositionsBatch({
      publicKeys: KEYS,
      networkDetails,
    });

    expect(mockedSend).toHaveBeenCalledTimes(1);
    expect(mockedSend).toHaveBeenCalledWith({
      type: SERVICE_TYPES.FETCH_BACKEND_V2,
      activePublicKey: null,
      method: "POST",
      path: "/accounts/positions?network=PUBLIC",
      body: JSON.stringify({ addresses: KEYS }),
      timeoutMs: EARN_REQUEST_TIMEOUT_MS,
    });
    expect(Object.keys(result)).toEqual(KEYS);
    KEYS.forEach((key, index) => {
      expect(result[key]).toEqual({
        address: key,
        totalValueUsd: index,
        netApy: null,
        positions: [],
        backstop: [],
      });
    });
  });

  it("gives an account missing from the reply no positions", async () => {
    mockedSend.mockResolvedValue({
      status: 200,
      body: {
        data: [{ address: KEYS[0], positions: [], backstop: [] }],
      },
    });

    const result = await getBlendPositionsBatch({
      publicKeys: [KEYS[0], KEYS[1]],
      networkDetails,
    });

    expect(result[KEYS[1]]).toEqual({
      address: KEYS[1],
      totalValueUsd: null,
      netApy: null,
      positions: [],
      backstop: [],
    });
  });
});
