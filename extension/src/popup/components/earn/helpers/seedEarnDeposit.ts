import { Dispatch } from "@reduxjs/toolkit";

import { BlendCatalogPool } from "@shared/api/types/blend";
import { getCanonicalFromAsset } from "@shared/helpers/stellar";
import {
  saveEarnPool,
  saveSelectedAssetApy,
  saveSelectedAssetId,
} from "popup/ducks/earn";
import {
  saveAsset,
  saveDestination,
  saveIsToken,
} from "popup/ducks/transactionSubmission";

/**
 * The token a deposit is for, as both the token picker's rows and Positions'
 * rows carry it.
 */
export interface EarnDepositToken {
  /** The token's contract address (its SAC for a classic asset). */
  assetId: string;
  code: string;
  issuer?: string;
  /** Supply interest rate; null when the pool has no fresh price. */
  apy: number | null;
  /** The pool contract the deposit goes to. */
  poolId: string;
}

/**
 * Sets up a deposit of one token into one pool: the six values the amount
 * screen reads, which renders blank without any one of them. Every way into a
 * deposit goes through here (the token picker, and a token's Deposit in
 * Positions), so the two can't drift apart.
 *
 * Resets are the callers' own, since they differ: the picker keeps an entered
 * amount when the same token is picked again, while Positions always starts
 * from a fresh submission.
 */
export const seedEarnDeposit = (
  dispatch: Dispatch,
  { pool, token }: { pool: BlendCatalogPool | null; token: EarnDepositToken },
) => {
  dispatch(saveEarnPool(pool));
  dispatch(saveSelectedAssetApy(token.apy));
  dispatch(saveSelectedAssetId(token.assetId));
  dispatch(saveAsset(getCanonicalFromAsset(token.code, token.issuer)));
  // The pool contract is the transaction's destination; isContractId() on it
  // routes the flow down the Soroban simulation path rather than the classic
  // one.
  dispatch(saveDestination(token.poolId));
  dispatch(saveIsToken(true));
};
