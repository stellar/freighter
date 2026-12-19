import { Dispatch } from "@reduxjs/toolkit";

import { PoolPosition } from "@shared/api/types/blend";
import { NetworkDetails } from "@shared/constants/stellar";
import {
  EarnWithdrawSeed,
  resetEarn,
  saveEarnWithdraw,
} from "popup/ducks/earn";
import { resetSubmission } from "popup/ducks/transactionSubmission";
import { getWithdrawBuckets } from "popup/helpers/blendWithdraw";

import { PositionTokenRow } from "./positionRows";

interface PositionTokenParams {
  row: PositionTokenRow;
  position: PoolPosition;
}

/**
 * What a withdrawal of `row` converts amounts with: its decimals, and the raw
 * buckets of the position's supply row for the token. Null when either is
 * missing, so no amount can be converted.
 */
const getWithdrawFigures = ({ row, position }: PositionTokenParams) => {
  if (row.decimals === null) {
    return null;
  }
  const supplyRow = (position.blend?.supply ?? []).find(
    (supply) => supply.assetId === row.assetId,
  );
  const buckets = supplyRow ? getWithdrawBuckets(supplyRow) : null;
  return supplyRow && buckets
    ? { decimals: row.decimals, supplyRow, buckets }
    : null;
};

/**
 * Whether a withdrawal can be seeded from `row`: the token screen enables
 * Withdraw by this, so a Withdraw that's enabled always opens the flow.
 */
export const canSeedEarnWithdraw = (params: PositionTokenParams) =>
  getWithdrawFigures(params) !== null;

/**
 * The withdrawal a Positions token row opens, on the account and network it
 * was opened on. Null only when the row can't be converted (see
 * `canSeedEarnWithdraw`).
 */
export const toEarnWithdrawSeed = ({
  row,
  position,
  publicKey,
  networkDetails,
}: PositionTokenParams & {
  publicKey: string;
  networkDetails: NetworkDetails;
}): EarnWithdrawSeed | null => {
  const figures = getWithdrawFigures({ row, position });
  if (!figures) {
    return null;
  }
  const { decimals, supplyRow, buckets } = figures;
  return {
    publicKey,
    network: networkDetails.network,
    poolId: position.id,
    poolName: position.name,
    assetId: row.assetId,
    code: row.code,
    issuer: row.issuer,
    decimals,
    collateralTokens: buckets.collateralTokens.toString(),
    suppliedTokens: buckets.suppliedTokens.toString(),
    totalTokens: buckets.totalTokens.toString(),
    priceUsd: supplyRow.priceUsd,
  };
};

/**
 * Opens a withdrawal on a fresh submission and a fresh Earn, as Positions
 * opens a deposit, so nothing an earlier flow left behind carries into it.
 */
export const seedEarnWithdraw = (
  dispatch: Dispatch,
  seed: EarnWithdrawSeed,
) => {
  dispatch(resetSubmission());
  dispatch(resetEarn());
  dispatch(saveEarnWithdraw(seed));
};
