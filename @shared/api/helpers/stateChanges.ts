import { getNativeContractId } from "@shared/helpers/assetIdentity";

import {
  CallNotPreviewed,
  SimulatedStateChange,
  SimulatedToken,
  SimulateStateChangesResult,
  SimulateStateChangesStatus,
  SimulationRejectionCode,
  StateChangeVariant,
  StateChangesViewState,
  StateChangesResponse,
} from "../types/state-changes";

/** The result of a simulation that has nothing to show. */
export const SIMULATION_UNAVAILABLE: SimulateStateChangesResult = {
  status: SimulateStateChangesStatus.UNAVAILABLE,
};

const NATIVE_TOKEN_CODE = "XLM";
const NATIVE_TOKEN_DECIMALS = 7;

type FieldKind = "string" | "number" | "stringArray" | "optionalStringArray";

/** The fields each variant must carry to be rendered. */
const VARIANT_FIELDS: Record<
  Exclude<StateChangeVariant, StateChangeVariant.UNKNOWN>,
  Record<string, FieldKind>
> = {
  [StateChangeVariant.BALANCE]: { token_id: "string", amount: "string" },
  [StateChangeVariant.ACCOUNT_CREATED]: { creator_address: "string" },
  [StateChangeVariant.ACCOUNT_MERGED]: { destination_address: "string" },
  [StateChangeVariant.SIGNER_ADDED]: {
    signer_address: "string",
    new_weight: "number",
  },
  [StateChangeVariant.SIGNER_UPDATED]: {
    signer_address: "string",
    old_weight: "number",
    new_weight: "number",
  },
  [StateChangeVariant.SIGNER_REMOVED]: {
    signer_address: "string",
    old_weight: "number",
  },
  [StateChangeVariant.THRESHOLD]: {
    threshold: "string",
    old_threshold: "number",
    new_threshold: "number",
  },
  [StateChangeVariant.ACCOUNT_FLAGS]: { flags: "stringArray" },
  [StateChangeVariant.HOME_DOMAIN_SET]: { home_domain: "string" },
  [StateChangeVariant.HOME_DOMAIN_UPDATED]: {
    old_home_domain: "string",
    new_home_domain: "string",
  },
  [StateChangeVariant.HOME_DOMAIN_CLEARED]: { old_home_domain: "string" },
  [StateChangeVariant.DATA_ENTRY_ADDED]: { name: "string", value: "string" },
  [StateChangeVariant.DATA_ENTRY_UPDATED]: {
    name: "string",
    old_value: "string",
    new_value: "string",
  },
  [StateChangeVariant.DATA_ENTRY_REMOVED]: {
    name: "string",
    old_value: "string",
  },
  [StateChangeVariant.ALLOWANCE]: {
    token_id: "string",
    spender: "string",
    amount: "string",
    expiration_ledger: "number",
  },
  [StateChangeVariant.TRUSTLINE_ADDED]: { limit: "string" },
  [StateChangeVariant.TRUSTLINE_UPDATED]: {
    old_limit: "string",
    new_limit: "string",
  },
  [StateChangeVariant.TRUSTLINE_REMOVED]: {},
  [StateChangeVariant.BALANCE_AUTHORIZATION]: { flags: "optionalStringArray" },
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isStringArray = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === "string");

const hasKind = (value: unknown, kind: FieldKind): boolean => {
  switch (kind) {
    case "string":
      return typeof value === "string";
    case "number":
      return typeof value === "number" && Number.isFinite(value);
    case "stringArray":
      return isStringArray(value);
    case "optionalStringArray":
      return value === undefined || value === null || isStringArray(value);
    default:
      return false;
  }
};

const isOptional = (value: unknown, type: "string" | "number"): boolean =>
  value === undefined || value === null || typeof value === type;

const isCallEffect = (value: unknown): boolean =>
  isRecord(value) &&
  typeof value.type === "string" &&
  ["token_id", "from", "to", "spender", "amount"].every((name) =>
    isOptional(value[name], "string"),
  ) &&
  isOptional(value.expiration_ledger, "number");

const isCallNotPreviewed = (call: unknown): call is CallNotPreviewed =>
  isRecord(call) &&
  Array.isArray(call.path) &&
  call.path.every((step) => Number.isInteger(step)) &&
  isOptional(call.auth_entry_index, "number") &&
  isOptional(call.contract_id, "string") &&
  isOptional(call.function, "string") &&
  (call.effect === undefined ||
    call.effect === null ||
    isCallEffect(call.effect));

const asString = (value: unknown): string =>
  typeof value === "string" ? value : "";

/**
 * Reads one row. A row of an unknown variant, or one missing a field its
 * variant needs, comes back as `Unknown` so that nothing renders from it.
 */
const parseStateChange = (raw: unknown): SimulatedStateChange | null => {
  if (!isRecord(raw)) return null;

  const base = {
    type: asString(raw.type),
    reason: asString(raw.reason),
    account_address: asString(raw.account_address),
    operation_index:
      typeof raw.operation_index === "number" ? raw.operation_index : null,
  };
  const unknown: SimulatedStateChange = {
    ...base,
    variant: StateChangeVariant.UNKNOWN,
  };

  const fields =
    typeof raw.variant === "string" &&
    Object.prototype.hasOwnProperty.call(VARIANT_FIELDS, raw.variant)
      ? VARIANT_FIELDS[raw.variant as keyof typeof VARIANT_FIELDS]
      : undefined;
  if (!fields) return unknown;

  const isComplete = Object.entries(fields).every(([name, kind]) =>
    hasKind(raw[name], kind),
  );
  if (!isComplete) return unknown;

  return { ...raw, ...base } as unknown as SimulatedStateChange;
};

/**
 * The most decimals a token can have. An amount scaled by more would be
 * misleading or too long to format.
 */
const MAX_TOKEN_DECIMALS = 70;

const parseToken = (raw: unknown): SimulatedToken | null => {
  if (!isRecord(raw) || typeof raw.token_id !== "string") return null;
  if (
    typeof raw.decimals !== "number" ||
    !Number.isInteger(raw.decimals) ||
    raw.decimals < 0 ||
    raw.decimals > MAX_TOKEN_DECIMALS
  ) {
    return null;
  }

  const optional = (value: unknown) =>
    typeof value === "string" ? value : undefined;

  return {
    token_id: raw.token_id,
    decimals: raw.decimals,
    code: optional(raw.code),
    issuer: optional(raw.issuer),
    name: optional(raw.name),
    symbol: optional(raw.symbol),
  };
};

/**
 * Reads the `data` object of a response. Returns null when it does not
 * have the expected shape.
 */
export const parseStateChangesResponse = (
  raw: unknown,
): StateChangesResponse | null => {
  if (!isRecord(raw)) return null;
  if (typeof raw.latest_ledger !== "number") return null;
  if (!Array.isArray(raw.state_changes) || !Array.isArray(raw.tokens)) {
    return null;
  }
  if (
    typeof raw.calls_compared !== "boolean" ||
    !Array.isArray(raw.calls_not_previewed)
  ) {
    return null;
  }

  const stateChanges: SimulatedStateChange[] = [];
  for (const row of raw.state_changes) {
    const parsed = parseStateChange(row);
    if (!parsed) return null;
    stateChanges.push(parsed);
  }

  const callsNotPreviewed = raw.calls_not_previewed.filter(isCallNotPreviewed);
  if (callsNotPreviewed.length !== raw.calls_not_previewed.length) return null;

  return {
    latest_ledger: raw.latest_ledger,
    state_changes: stateChanges,
    tokens: raw.tokens
      .map(parseToken)
      .filter((token): token is SimulatedToken => token !== null),
    calls_compared: raw.calls_compared,
    calls_not_previewed: callsNotPreviewed,
  };
};

const REJECTION_CODES = new Set<string>(Object.values(SimulationRejectionCode));

/** Reads the rejection code out of an error response body, if it has one. */
export const parseRejectionCode = (
  errorBody: unknown,
): SimulationRejectionCode | null => {
  if (!isRecord(errorBody) || !isRecord(errorBody.extras)) return null;
  const { code } = errorBody.extras;

  return typeof code === "string" && REJECTION_CODES.has(code)
    ? (code as SimulationRejectionCode)
    : null;
};

/** The variants that have no row in the sign views. */
const VARIANTS_WITHOUT_ROW = new Set<StateChangeVariant>([
  StateChangeVariant.UNKNOWN,
  StateChangeVariant.ACCOUNT_CREATED,
]);

/** The rows of a response that the sign views show, in the backend's order. */
export const getDisplayableStateChanges = (
  response: StateChangesResponse,
): SimulatedStateChange[] =>
  response.state_changes.filter(
    (change) => !VARIANTS_WITHOUT_ROW.has(change.variant),
  );

/**
 * The tokens of a response by token id. XLM is always included, since its
 * contract and decimals are fixed per network.
 */
export const getStateChangeTokens = (
  response: StateChangesResponse,
  networkPassphrase: string,
): Map<string, SimulatedToken> => {
  const nativeContract = getNativeContractId(networkPassphrase);
  const tokens = new Map<string, SimulatedToken>([
    [
      nativeContract,
      {
        token_id: nativeContract,
        code: NATIVE_TOKEN_CODE,
        decimals: NATIVE_TOKEN_DECIMALS,
      },
    ],
  ]);
  response.tokens.forEach((token) => tokens.set(token.token_id, token));

  return tokens;
};

const hasUnresolvedToken = (
  response: StateChangesResponse,
  networkPassphrase: string,
): boolean => {
  const tokens = getStateChangeTokens(response, networkPassphrase);

  return getDisplayableStateChanges(response).some(
    (change) =>
      "token_id" in change &&
      typeof change.token_id === "string" &&
      !tokens.has(change.token_id),
  );
};

/**
 * The rejections that mean the request would fail if submitted now: the
 * simulation failed, or an auth entry lacks an authorization its call needs.
 */
const MAY_FAIL_CODES = new Set<SimulationRejectionCode>([
  SimulationRejectionCode.SIMULATION_FAILED,
  SimulationRejectionCode.AUTH_ENTRY_INSUFFICIENT,
]);

/**
 * Maps a result to the state the section shows. A response with a
 * token row whose token has no metadata is unavailable: an amount is never
 * shown without its decimals.
 */
export const getStateChangesViewState = (
  result: SimulateStateChangesResult,
  networkPassphrase: string,
): StateChangesViewState => {
  switch (result.status) {
    case SimulateStateChangesStatus.OK:
      if (hasUnresolvedToken(result.response, networkPassphrase)) {
        return StateChangesViewState.UNAVAILABLE;
      }

      return getDisplayableStateChanges(result.response).length > 0
        ? StateChangesViewState.CHANGES
        : StateChangesViewState.NO_ROWS;
    case SimulateStateChangesStatus.REJECTED:
      return MAY_FAIL_CODES.has(result.code)
        ? StateChangesViewState.MAY_FAIL
        : StateChangesViewState.UNAVAILABLE;
    default:
      return StateChangesViewState.UNAVAILABLE;
  }
};
