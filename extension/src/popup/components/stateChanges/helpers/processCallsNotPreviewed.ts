import { TFunction } from "i18next";

import {
  CallEffect,
  CallEffectType,
  CallNotPreviewed,
  SimulatedToken,
} from "@shared/api/types/state-changes";
import { truncatedPublicKey } from "helpers/stellar";
import { formatAmount } from "popup/helpers/formatters";

import {
  NotPreviewedCall,
  NotPreviewedCallRow,
  OwnAccount,
  StateChangeTone,
} from "../types";
import { formatTokenForDisplay, toWholeUnits } from "./format";
import { getTokenDisplayCode, makeAddressLabel } from "./labels";

export interface ProcessCallsNotPreviewedParams {
  calls: CallNotPreviewed[];
  tokens: Map<string, SimulatedToken>;
  /** The wallet's accounts, shown by name instead of by address. */
  ownAccounts: OwnAccount[];
  t: TFunction;
}

// An effect's type is a plain string, so a new one is not an error.
const EFFECT: Record<keyof typeof CallEffectType, string> = CallEffectType;
const TOKEN_EFFECTS = new Set([EFFECT.TRANSFER, EFFECT.APPROVE, EFFECT.BURN]);

/**
 * Turns the calls the simulation did not use into the boxes the "Not
 * previewed" sheet shows. A standard token call lists what it would move or
 * allow. Any other call names only its contract.
 */
export const processCallsNotPreviewed = ({
  calls,
  tokens,
  ownAccounts,
  t,
}: ProcessCallsNotPreviewedParams): NotPreviewedCall[] => {
  const addressLabel = makeAddressLabel(ownAccounts);
  const address = (value: string) => addressLabel(value).text;

  const tokenRows = (effect: CallEffect, tokenId: string) => {
    const rows: NotPreviewedCallRow[] = [];
    const add = (label: string, text?: string, tone?: StateChangeTone) => {
      if (text) rows.push({ label, text, tone });
    };

    const token = tokens.get(tokenId);
    const code = getTokenDisplayCode(token);
    add(t("Token"), code || truncatedPublicKey(tokenId));

    // An amount is never shown without the token's decimals.
    if (token && effect.amount) {
      add(
        t("Amount"),
        formatTokenForDisplay(
          toWholeUnits(effect.amount, token.decimals),
          code,
        ).trim(),
        StateChangeTone.NEGATIVE,
      );
    }

    const isApprove = effect.type === EFFECT.APPROVE;
    add(
      isApprove ? t("Owner") : t("From"),
      effect.from && address(effect.from),
    );
    add(t("To"), effect.to && address(effect.to));
    add(t("Spender"), effect.spender && address(effect.spender));
    if (isApprove && effect.expiration_ledger !== undefined) {
      add(t("Expiry ledger"), formatAmount(String(effect.expiration_ledger)));
    }

    return rows;
  };

  return calls.map((call, index) => {
    const { effect } = call;
    const key = `${call.auth_entry_index ?? ""}-${call.path.join(".")}-${index}`;

    if (effect?.type === EFFECT.CREATE_CONTRACT) {
      return {
        key,
        title: t("Contract creation"),
        rows: [],
      };
    }

    const title = call.function || t("Unknown call");
    const tokenId = effect?.token_id || call.contract_id;

    if (effect && tokenId && TOKEN_EFFECTS.has(effect.type)) {
      return { key, title, rows: tokenRows(effect, tokenId) };
    }

    return {
      key,
      title,
      rows: call.contract_id
        ? [
            {
              label: t("Contract"),
              text: truncatedPublicKey(call.contract_id),
            },
          ]
        : [],
    };
  });
};
