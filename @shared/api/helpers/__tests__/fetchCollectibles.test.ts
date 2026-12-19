import { captureException } from "@sentry/browser";
import {
  fetchCollectibleMetadata,
  fetchCollectibles,
} from "../fetchCollectibles";
import { fetchMetadataJson } from "../fetchMetadataJson";
import { TESTNET_NETWORK_DETAILS } from "@shared/constants/stellar";
import { SERVICE_TYPES } from "@shared/constants/services";
import { sendMessageToBackground } from "../extensionMessaging";

jest.mock("@sentry/browser", () => ({
  captureException: jest.fn(),
}));

jest.mock("../fetchMetadataJson", () => ({
  fetchMetadataJson: jest.fn(),
}));

jest.mock("../extensionMessaging", () => ({
  sendMessageToBackground: jest.fn(),
}));

const mockedCaptureException = captureException as jest.Mock;
const mockedFetchMetadataJson = fetchMetadataJson as jest.Mock;
const mockedSendMessageToBackground = sendMessageToBackground as jest.Mock;

describe("fetchCollectibleMetadata", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("should read metadata embedded in a data URI without fetching", async () => {
    const inlineMetadata = {
      name: "Stroopies 0",
      image: "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg'/>",
      attributes: [{ trait_type: "role", value: 3 }],
    };

    const metadata = await fetchCollectibleMetadata(
      `data:application/json,${JSON.stringify(inlineMetadata)}`,
    );

    expect(mockedFetchMetadataJson).not.toHaveBeenCalled();
    expect(metadata).toEqual({
      name: "Stroopies 0",
      description: undefined,
      image: "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg'/>",
      externalUrl: undefined,
      attributes: [{ traitType: "role", value: 3 }],
    });
  });

  it("should return null for a data URI that cannot be parsed", async () => {
    const metadata = await fetchCollectibleMetadata("data:text/html,<p>hi</p>");

    expect(mockedFetchMetadataJson).not.toHaveBeenCalled();
    expect(metadata).toBeNull();
  });

  it("should keep traits with a value of 0 and drop traits with no value", async () => {
    mockedFetchMetadataJson.mockResolvedValue({
      name: "Collectible Name",
      attributes: [
        { trait_type: "arms", value: 0 },
        { trait_type: "hat", value: 8 },
        { trait_type: "color", value: "blue" },
        { trait_type: "empty", value: "" },
        { trait_type: "missing" },
        { trait_type: "nullish", value: null },
        { value: "no trait type" },
      ],
    });

    const metadata = await fetchCollectibleMetadata(
      "https://nftcalendar.io/token/1",
    );

    expect(metadata?.attributes).toEqual([
      { traitType: "arms", value: 0 },
      { traitType: "hat", value: 8 },
      { traitType: "color", value: "blue" },
    ]);
  });
});

describe("fetchCollectibles", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("should route the /collectibles call through FETCH_BACKEND_V2 message", async () => {
    mockedSendMessageToBackground.mockResolvedValue({
      status: 200,
      body: { data: { collections: [] } },
    });

    await fetchCollectibles({
      publicKey: "G1",
      contracts: [{ id: "C1", token_ids: ["1"] }],
      networkDetails: { network: "PUBLIC" } as never,
    });

    expect(mockedSendMessageToBackground).toHaveBeenCalledWith({
      type: SERVICE_TYPES.FETCH_BACKEND_V2,
      activePublicKey: null,
      method: "POST",
      path: "/collectibles?network=PUBLIC",
      body: JSON.stringify({
        owner: "G1",
        contracts: [{ id: "C1", token_ids: ["1"] }],
      }),
      timeoutMs: 15_000,
    });
  });

  it("should return collectibles", async () => {
    const metadata = {
      name: "Collectible Name",
      description: "Collectible Description",
      image: "https://nftcalendar.io/image.png",
      external_url: "https://nftcalendar.io",
      attributes: [
        {
          trait_type: "Trait Type",
          value: "Trait Value",
        },
      ],
    };

    mockedFetchMetadataJson.mockResolvedValue(metadata);

    mockedSendMessageToBackground.mockResolvedValue({
      status: 200,
      body: {
        data: {
          collections: [
            {
              collection: {
                address: "C1",
                name: "C1",
                symbol: "SYM",
                collectibles: [
                  {
                    owner: "G1",
                    token_id: "1",
                    token_uri: "https://nftcalendar.io/token/1",
                  },
                ],
              },
            },
            {
              collection: {
                address: "C1",
                name: "C1",
                symbol: "SYM",
                collectibles: [
                  {
                    owner: "G2",
                    token_id: "2",
                    token_uri: "https://nftcalendar.io/token/2",
                  },
                ],
              },
            },
          ],
        },
      },
    });

    const collectibles = await fetchCollectibles({
      publicKey: "G1",
      contracts: [{ id: "C1", token_ids: ["1"] }],
      networkDetails: TESTNET_NETWORK_DETAILS,
    });

    expect(collectibles).toEqual([
      {
        collection: {
          address: "C1",
          name: "C1",
          symbol: "SYM",
          collectibles: [
            {
              collectionAddress: "C1",
              collectionName: "C1",
              metadata: {
                name: "Collectible Name",
                description: "Collectible Description",
                image: "https://nftcalendar.io/image.png",
                externalUrl: "https://nftcalendar.io",
                attributes: [
                  {
                    traitType: "Trait Type",
                    value: "Trait Value",
                  },
                ],
              },
              owner: "G1",
              tokenId: "1",
              tokenUri: "https://nftcalendar.io/token/1",
            },
          ],
        },
      },
      {
        collection: {
          address: "C1",
          name: "C1",
          symbol: "SYM",
          collectibles: [
            {
              collectionAddress: "C1",
              collectionName: "C1",
              metadata: {
                name: "Collectible Name",
                description: "Collectible Description",
                image: "https://nftcalendar.io/image.png",
                externalUrl: "https://nftcalendar.io",
                attributes: [
                  {
                    traitType: "Trait Type",
                    value: "Trait Value",
                  },
                ],
              },
              owner: "G2",
              tokenId: "2",
              tokenUri: "https://nftcalendar.io/token/2",
            },
          ],
        },
      },
    ]);

    expect(mockedFetchMetadataJson).toHaveBeenCalledWith(
      "https://nftcalendar.io/token/1",
    );
    expect(mockedFetchMetadataJson).toHaveBeenCalledWith(
      "https://nftcalendar.io/token/2",
    );
  });

  it("should sort each collection's collectibles by token ID and keep the collection order", async () => {
    mockedFetchMetadataJson.mockResolvedValue(null);

    const collectible = (tokenId: string) => ({
      owner: "G1",
      token_id: tokenId,
      token_uri: `https://nftcalendar.io/token/${tokenId}`,
    });

    mockedSendMessageToBackground.mockResolvedValue({
      status: 200,
      body: {
        data: {
          collections: [
            {
              collection: {
                address: "C2",
                name: "Second",
                symbol: "TWO",
                collectibles: ["10", "b", "2", "a", "1"].map(collectible),
              },
            },
            {
              collection: {
                address: "C1",
                name: "First",
                symbol: "ONE",
                collectibles: ["3", "100", "20"].map(collectible),
              },
            },
          ],
        },
      },
    });

    const collections = await fetchCollectibles({
      publicKey: "G1",
      contracts: [],
      networkDetails: TESTNET_NETWORK_DETAILS,
    });

    expect(
      collections.map(({ collection }) => ({
        address: collection?.address,
        tokenIds: collection?.collectibles.map(({ tokenId }) => tokenId),
      })),
    ).toEqual([
      { address: "C2", tokenIds: ["1", "2", "10", "a", "b"] },
      { address: "C1", tokenIds: ["3", "20", "100"] },
    ]);
  });

  it("should return collectibles for owner with no metadata", async () => {
    mockedFetchMetadataJson.mockRejectedValue(
      new Error("metadata unavailable"),
    );

    mockedSendMessageToBackground.mockResolvedValue({
      status: 200,
      body: {
        data: {
          collections: [
            {
              collection: {
                address: "C1",
                name: "C1",
                symbol: "SYM",
                collectibles: [
                  {
                    owner: "G1",
                    token_id: "1",
                    token_uri: "https://nftcalendar.io/token/1",
                  },
                ],
              },
            },
          ],
        },
      },
    });

    const collectibles = await fetchCollectibles({
      publicKey: "G1",
      contracts: [{ id: "C1", token_ids: ["1"] }],
      networkDetails: TESTNET_NETWORK_DETAILS,
    });

    expect(collectibles).toEqual([
      {
        collection: {
          address: "C1",
          name: "C1",
          symbol: "SYM",
          collectibles: [
            {
              collectionAddress: "C1",
              collectionName: "C1",
              metadata: null,
              owner: "G1",
              tokenId: "1",
              tokenUri: "https://nftcalendar.io/token/1",
            },
          ],
        },
      },
    ]);
  });
  it("should reject when the backend answers with a non-200 status", async () => {
    mockedSendMessageToBackground.mockResolvedValue({
      status: 500,
      body: { error: "unavailable" },
    });

    await expect(
      fetchCollectibles({
        publicKey: "G1",
        contracts: [{ id: "C1", token_ids: ["1"] }],
        networkDetails: TESTNET_NETWORK_DETAILS,
      }),
    ).rejects.toThrow("Failed to fetch collectibles - 500");
    expect(mockedCaptureException).toHaveBeenCalledTimes(1);
  });

  it("should reject when the request fails", async () => {
    mockedSendMessageToBackground.mockRejectedValue(new Error("network down"));

    await expect(
      fetchCollectibles({
        publicKey: "G1",
        contracts: [{ id: "C1", token_ids: ["1"] }],
        networkDetails: TESTNET_NETWORK_DETAILS,
      }),
    ).rejects.toThrow("network down");
    expect(mockedCaptureException).toHaveBeenCalledTimes(1);
  });

  it("should resolve with the error entry when a collection fails inside a 200", async () => {
    mockedSendMessageToBackground.mockResolvedValue({
      status: 200,
      body: {
        data: {
          collections: [
            {
              error: {
                collection_address: "C1",
                error_message: "not found",
              },
            },
          ],
        },
      },
    });

    const collectibles = await fetchCollectibles({
      publicKey: "G1",
      contracts: [{ id: "C1", token_ids: ["1"] }],
      networkDetails: TESTNET_NETWORK_DETAILS,
    });

    expect(collectibles).toEqual([
      { error: { collectionAddress: "C1", errorMessage: "not found" } },
    ]);
    expect(mockedCaptureException).not.toHaveBeenCalled();
  });
});
