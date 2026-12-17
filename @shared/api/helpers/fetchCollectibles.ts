import { captureException } from "@sentry/browser";
import {
  CollectiblesResponse,
  Collection,
  CollectibleMetadata,
  CollectibleMetadataResponse,
} from "../types";
import { NetworkDetails } from "@shared/constants/stellar";
import { compareTokenIds } from "@shared/helpers/collectibles";
import { fetchMetadataJson } from "./fetchMetadataJson";
import {
  isMetadataDataUri,
  parseMetadataDataUri,
} from "./parseMetadataDataUri";
import { fetchBackendV2 } from "./fetchBackendV2";
import { redactErrorBody } from "./redactErrorBody";

/**
 * How long the collectibles request may take before the background aborts it
 * and it fails as any other failed request does, so a backend that never
 * answers can't leave the Collectibles tab loading. The same 15 seconds as
 * Earn's requests and mobile's backend client.
 */
const COLLECTIBLES_REQUEST_TIMEOUT_MS = 15_000;

/**
 * Fetches metadata for a collectible from its token URI.
 * The metadata follows the NFT metadata standard and includes name, description,
 * image, external URL, and attributes.
 *
 * @param {string} tokenUri - The URI where the collectible metadata is hosted (https), or a `data:application/json` URI that embeds it
 * @returns {Promise<CollectibleMetadata | null>} The collectible metadata object, or null if the fetch fails or the response is invalid
 */
export const fetchCollectibleMetadata = async (tokenUri: string) => {
  let metadata: CollectibleMetadata | null = {
    name: "",
    description: "",
    image: "",
    externalUrl: "",
    attributes: [],
  };

  try {
    // Some contracts return the metadata document itself as a `data:` URI
    // instead of a link to it; read those inline rather than fetching.
    const data = isMetadataDataUri(tokenUri)
      ? parseMetadataDataUri<CollectibleMetadataResponse>(tokenUri)
      : await fetchMetadataJson<CollectibleMetadataResponse>(tokenUri);

    if (!data) {
      return null;
    }

    metadata.name = data.name;
    metadata.description = data.description;
    metadata.externalUrl = data.external_url;
    metadata.attributes = (data.attributes || [])
      .map((attr) => {
        // 0 is a real trait value, so only skip values that are missing
        const hasValue =
          attr.value !== undefined && attr.value !== null && attr.value !== "";
        if (attr.trait_type && hasValue) {
          return {
            traitType: attr.trait_type,
            value: attr.value,
          };
        }
        return null;
      })
      .filter((attr) => attr !== null);
    metadata.image = data.image;

    return metadata;
  } catch (e) {
    // Do not capture to Sentry — third-party metadata hosts fail often and
    // we can't fix them. The helper rejects on any failure and the UI
    // expects null here.
    return null;
  }
};

/**
 * Fetches collectibles (NFTs) for a given account from Freighter BE v2.
 * This function queries the API and enriches each collectible with metadata
 * fetched from its token URI. The API filters collectibles by owner.
 *
 * @param {Object} params - The parameters object
 * @param {string} params.publicKey - The public key of the account to fetch collectibles for
 * @param {Array<{id: string, token_ids: string[]}>} params.contracts - Array of contract objects, each containing a contract ID and an array of token IDs to query
 * @param {NetworkDetails} params.networkDetails - Network configuration details (e.g., testnet, mainnet)
 * @returns {Promise<Collection[]>} Array of collection objects, in the backend's order, each containing collectibles owned by the specified public key, sorted by token ID (see `compareTokenIds`). Empty when none are found. A collection the backend could not read comes back as an `{ error }` entry.
 * @throws When the request fails (a non-200 status or a network failure), so a failed read is not mistaken for owning none. It is reported to Sentry here before it is thrown; callers may report it again.
 *
 * @example
 * ```typescript
 * const collectibles = await fetchCollectibles({
 *   publicKey: "GABC...",
 *   contracts: [{ id: "C123...", token_ids: ["1", "2"] }],
 *   networkDetails: { network: "testnet", ... }
 * });
 * ```
 */
export const fetchCollectibles = async ({
  publicKey,
  contracts,
  networkDetails,
}: {
  publicKey: string;
  contracts: { id: string; token_ids: string[] }[];
  networkDetails: NetworkDetails;
}) => {
  let fetchedCollections = [] as Collection[];

  try {
    const { status, body } = await fetchBackendV2({
      method: "POST",
      path: `/collectibles?network=${networkDetails.network}`,
      body: JSON.stringify({ owner: publicKey, contracts }),
      timeoutMs: COLLECTIBLES_REQUEST_TIMEOUT_MS,
    });

    if (status !== 200) {
      throw new Error(
        `Failed to fetch collectibles - ${status}: ${redactErrorBody(body)}`,
      );
    }

    const { data } = body as { data: CollectiblesResponse };

    for (let i = 0; i < data.collections.length; i++) {
      const { collection } = data.collections[i];
      if (collection) {
        if (collection.collectibles.length > 0) {
          // for each collectible, fetch the metadata from the token URI
          fetchedCollections.push({
            collection: {
              address: collection.address,
              name: collection.name,
              symbol: collection.symbol,
              // Sorted by token ID: the backend lists a collection's
              // collectibles in the order its token reads finish, which
              // changes from one read to the next.
              collectibles: (
                await Promise.all(
                  collection.collectibles.map(async (collectible) => {
                    const metadata = await fetchCollectibleMetadata(
                      collectible.token_uri,
                    );
                    return {
                      collectionAddress: collection.address,
                      collectionName: collection.name,
                      metadata,
                      owner: collectible.owner,
                      tokenUri: collectible.token_uri,
                      tokenId: collectible.token_id,
                    };
                  }),
                )
              ).sort((a, b) => compareTokenIds(a.tokenId, b.tokenId)),
            },
          });
        }
      } else {
        const { error } = data.collections[i];
        if (error) {
          fetchedCollections.push({
            error: {
              collectionAddress: error.collection_address,
              errorMessage: error.error_message,
            },
          });
        }
      }
    }
  } catch (e) {
    captureException(`Error fetching collectibles: ${e}`);
    throw e;
  }

  return fetchedCollections;
};
