import { SimulatedToken } from "@shared/api/types/state-changes";

export enum StateChangeTone {
  DEFAULT = "default",
  POSITIVE = "positive",
  NEGATIVE = "negative",
}

/** The mark on a token's icon. A token without a mark has none of these. */
export enum TokenLegitimacy {
  VERIFIED = "verified",
  SUSPICIOUS = "suspicious",
  MALICIOUS = "malicious",
}

/** One value on the right side of a row. */
export interface StateChangeValue {
  text: string;
  tone: StateChangeTone;
  /** A smaller line under the value. */
  secondary?: string;
  /** Set when the value names a token, to show its icon. */
  token?: SimulatedToken;
  /** The mark on the token's icon, when it has one. */
  legitimacy?: TokenLegitimacy;
  /** Set when the value names one of the wallet's accounts. */
  ownAccountAddress?: string;
}

export enum StateChangeRowLayout {
  /** A label on the left and one or more values on the right. */
  VALUES = "values",
  /** A label with its text below it, for text that can be long. */
  STACKED = "stacked",
  /** A title, then label and text pairs below it. */
  DETAILS = "details",
}

export type StateChangeRow =
  | {
      layout: StateChangeRowLayout.VALUES;
      label: string;
      values: StateChangeValue[];
    }
  | { layout: StateChangeRowLayout.STACKED; label: string; text: string }
  | {
      layout: StateChangeRowLayout.DETAILS;
      label: string;
      pairs: { label: string; text: string }[];
    };

/** A group of the state changes section. Its rows are separated by dividers. */
export interface StateChangeGroup {
  key: string;
  rows: StateChangeRow[];
}

export interface NotPreviewedCallRow {
  label: string;
  text: string;
  tone?: StateChangeTone;
}

/** One box of the "Not previewed" sheet: a call the simulation did not use. */
export interface NotPreviewedCall {
  key: string;
  title: string;
  rows: NotPreviewedCallRow[];
}

export interface OwnAccount {
  publicKey: string;
  name: string;
}
