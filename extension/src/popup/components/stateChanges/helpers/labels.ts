import { SimulatedToken } from "@shared/api/types/state-changes";
import { truncatedPublicKey } from "helpers/stellar";

import { OwnAccount } from "../types";

/** What a token is called: its code, or the symbol or name of one without. */
export const getTokenDisplayCode = (token?: SimulatedToken): string =>
  token?.code || token?.symbol || token?.name || "";

/** A key that changes when the network or the set of tokens does. */
export const getTokensKey = (
  networkPassphrase: string,
  tokens: SimulatedToken[],
): string =>
  `${networkPassphrase}:${tokens
    .map((token) => token.token_id)
    .sort()
    .join(",")}`;

/**
 * Labels an address: one of the user's own accounts by its name, any other by
 * its short form.
 */
export const makeAddressLabel = (ownAccounts: OwnAccount[]) => {
  const names = new Map(
    ownAccounts.map((account) => [account.publicKey, account.name]),
  );

  return (address: string): { text: string; isOwnAccount: boolean } => {
    const name = names.get(address);

    return {
      text: name ?? truncatedPublicKey(address),
      isOwnAccount: name !== undefined,
    };
  };
};
