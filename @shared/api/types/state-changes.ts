import { NetworkDetails } from "@shared/constants/stellar";

/** Why the backend could not simulate a request. */
export enum SimulationRejectionCode {
  INVALID_TRANSACTION_XDR = "INVALID_TRANSACTION_XDR",
  INVALID_AUTH_ENTRY_XDR = "INVALID_AUTH_ENTRY_XDR",
  UNSUPPORTED_TRANSACTION = "UNSUPPORTED_TRANSACTION",
  SIMULATION_FAILED = "SIMULATION_FAILED",
  AUTH_ENTRY_INSUFFICIENT = "AUTH_ENTRY_INSUFFICIENT",
}

export enum StateChangeVariant {
  BALANCE = "BalanceChange",
  ACCOUNT_CREATED = "AccountCreatedChange",
  ACCOUNT_MERGED = "AccountMergedChange",
  SIGNER_ADDED = "SignerAddedChange",
  SIGNER_UPDATED = "SignerUpdatedChange",
  SIGNER_REMOVED = "SignerRemovedChange",
  THRESHOLD = "ThresholdChange",
  ACCOUNT_FLAGS = "AccountFlagsChange",
  HOME_DOMAIN_SET = "HomeDomainSetChange",
  HOME_DOMAIN_UPDATED = "HomeDomainUpdatedChange",
  HOME_DOMAIN_CLEARED = "HomeDomainClearedChange",
  DATA_ENTRY_ADDED = "DataEntryAddedChange",
  DATA_ENTRY_UPDATED = "DataEntryUpdatedChange",
  DATA_ENTRY_REMOVED = "DataEntryRemovedChange",
  ALLOWANCE = "AllowanceChange",
  TRUSTLINE_ADDED = "TrustlineAddedChange",
  TRUSTLINE_UPDATED = "TrustlineUpdatedChange",
  TRUSTLINE_REMOVED = "TrustlineRemovedChange",
  BALANCE_AUTHORIZATION = "BalanceAuthorizationChange",
  /** A row this app version does not know, or one with missing fields. */
  UNKNOWN = "Unknown",
}

interface StateChangeBase {
  type: string;
  reason: string;
  account_address: string;
  operation_index: number | null;
}

interface TrustlineTarget {
  token_id?: string;
  liquidity_pool_id?: string;
}

export interface BalanceChange extends StateChangeBase {
  variant: StateChangeVariant.BALANCE;
  token_id: string;
  /** Integer string in the token's smallest unit. */
  amount: string;
  to_muxed_id?: string;
}

export interface AccountCreatedChange extends StateChangeBase {
  variant: StateChangeVariant.ACCOUNT_CREATED;
  creator_address: string;
}

export interface AccountMergedChange extends StateChangeBase {
  variant: StateChangeVariant.ACCOUNT_MERGED;
  destination_address: string;
}

export interface SignerAddedChange extends StateChangeBase {
  variant: StateChangeVariant.SIGNER_ADDED;
  signer_address: string;
  new_weight: number;
}

export interface SignerUpdatedChange extends StateChangeBase {
  variant: StateChangeVariant.SIGNER_UPDATED;
  signer_address: string;
  old_weight: number;
  new_weight: number;
}

export interface SignerRemovedChange extends StateChangeBase {
  variant: StateChangeVariant.SIGNER_REMOVED;
  signer_address: string;
  old_weight: number;
}

export interface ThresholdChange extends StateChangeBase {
  variant: StateChangeVariant.THRESHOLD;
  threshold: string;
  old_threshold: number;
  new_threshold: number;
}

export interface AccountFlagsChange extends StateChangeBase {
  variant: StateChangeVariant.ACCOUNT_FLAGS;
  flags: string[];
}

export interface HomeDomainSetChange extends StateChangeBase {
  variant: StateChangeVariant.HOME_DOMAIN_SET;
  home_domain: string;
}

export interface HomeDomainUpdatedChange extends StateChangeBase {
  variant: StateChangeVariant.HOME_DOMAIN_UPDATED;
  old_home_domain: string;
  new_home_domain: string;
}

export interface HomeDomainClearedChange extends StateChangeBase {
  variant: StateChangeVariant.HOME_DOMAIN_CLEARED;
  old_home_domain: string;
}

export interface DataEntryAddedChange extends StateChangeBase {
  variant: StateChangeVariant.DATA_ENTRY_ADDED;
  name: string;
  value: string;
}

export interface DataEntryUpdatedChange extends StateChangeBase {
  variant: StateChangeVariant.DATA_ENTRY_UPDATED;
  name: string;
  old_value: string;
  new_value: string;
}

export interface DataEntryRemovedChange extends StateChangeBase {
  variant: StateChangeVariant.DATA_ENTRY_REMOVED;
  name: string;
  old_value: string;
}

export interface AllowanceChange extends StateChangeBase {
  variant: StateChangeVariant.ALLOWANCE;
  token_id: string;
  spender: string;
  /** Integer string in the token's smallest unit. */
  amount: string;
  expiration_ledger: number;
}

export interface TrustlineAddedChange extends StateChangeBase, TrustlineTarget {
  variant: StateChangeVariant.TRUSTLINE_ADDED;
  limit: string;
}

export interface TrustlineUpdatedChange
  extends StateChangeBase, TrustlineTarget {
  variant: StateChangeVariant.TRUSTLINE_UPDATED;
  old_limit: string;
  new_limit: string;
}

export interface TrustlineRemovedChange
  extends StateChangeBase, TrustlineTarget {
  variant: StateChangeVariant.TRUSTLINE_REMOVED;
}

export interface BalanceAuthorizationChange
  extends StateChangeBase, TrustlineTarget {
  variant: StateChangeVariant.BALANCE_AUTHORIZATION;
  flags?: string[];
}

export interface UnknownChange extends StateChangeBase {
  variant: StateChangeVariant.UNKNOWN;
}

export type SimulatedStateChange =
  | BalanceChange
  | AccountCreatedChange
  | AccountMergedChange
  | SignerAddedChange
  | SignerUpdatedChange
  | SignerRemovedChange
  | ThresholdChange
  | AccountFlagsChange
  | HomeDomainSetChange
  | HomeDomainUpdatedChange
  | HomeDomainClearedChange
  | DataEntryAddedChange
  | DataEntryUpdatedChange
  | DataEntryRemovedChange
  | AllowanceChange
  | TrustlineAddedChange
  | TrustlineUpdatedChange
  | TrustlineRemovedChange
  | BalanceAuthorizationChange
  | UnknownChange;

/** Display metadata for a token the state changes reference. */
export interface SimulatedToken {
  token_id: string;
  code?: string;
  issuer?: string;
  name?: string;
  symbol?: string;
  decimals: number;
}

export enum CallEffectType {
  TRANSFER = "TRANSFER",
  APPROVE = "APPROVE",
  BURN = "BURN",
  CREATE_CONTRACT = "CREATE_CONTRACT",
}

/** What a call would do, read from its arguments. It is a hint. */
export interface CallEffect {
  type: string;
  token_id?: string;
  from?: string;
  to?: string;
  spender?: string;
  amount?: string;
  expiration_ledger?: number;
}

/**
 * A call the account is asked to allow that the simulation did not use.
 * `path` is its position in the auth entry's call tree: empty for the root,
 * then the index of each sub-call on the way down.
 */
export interface CallNotPreviewed {
  auth_entry_index?: number;
  contract_id?: string;
  function?: string;
  path: number[];
  effect?: CallEffect;
}

export interface StateChangesResponse {
  latest_ledger: number;
  state_changes: SimulatedStateChange[];
  tokens: SimulatedToken[];
  /** False when the allowed calls could not be compared with the simulation. */
  calls_compared: boolean;
  calls_not_previewed: CallNotPreviewed[];
}

interface SimulateStateChangesBaseParams {
  /** The account asked to sign. Only its state changes are returned. */
  accountAddress: string;
  networkDetails: NetworkDetails;
  signal?: AbortSignal;
}

export type SimulateStateChangesParams = SimulateStateChangesBaseParams &
  (
    | { transactionXdr: string; authEntryXdr?: undefined }
    | { authEntryXdr: string; transactionXdr?: undefined }
  );

export enum SimulateStateChangesStatus {
  OK = "ok",
  /** The backend read the request and could not simulate it. */
  REJECTED = "rejected",
  /** No usable answer: network error, timeout, bad response. */
  UNAVAILABLE = "unavailable",
}

export type SimulateStateChangesResult =
  | { status: SimulateStateChangesStatus.OK; response: StateChangesResponse }
  | {
      status: SimulateStateChangesStatus.REJECTED;
      code: SimulationRejectionCode;
    }
  | { status: SimulateStateChangesStatus.UNAVAILABLE };

/** The state the state changes section of a sign view is in. */
export enum StateChangesViewState {
  LOADING = "loading",
  CHANGES = "changes",
  NO_ROWS = "noRows",
  MAY_FAIL = "mayFail",
  UNAVAILABLE = "unavailable",
}
