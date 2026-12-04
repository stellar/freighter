// See types.ts for where this folder is mirrored.
//
// Walks a payload against a shape from `schema/` and reports every value
// that breaks it, with the path to that value.
import { isAccountId } from "./accountId";
import {
  AMOUNT_PATTERN,
  CaseNode,
  CLASSIC_ASSET_PATTERN,
  COLOR_PATTERN,
  Fields,
  HTTPS_URL_PATTERN,
  ID_PATTERN,
  ListNode,
  ObjectNode,
  RECIPIENT_PATTERN,
  SpecNode,
  TOKEN_PATTERN,
} from "./spec";
import { BannerValidationError, BannerValidationOptions } from "./types";

type Obj = Record<string, unknown>;

export interface CheckContext {
  errors: BannerValidationError[];
  // Every piece of English text in the payload, for the translations check.
  texts: Set<string>;
  // Paths whose text could not be read, e.g. a missing card or an unknown
  // page type. If there are any, translation keys are not matched against
  // the text, since keys for the unread text would be reported as matching
  // nothing.
  unreadText: Set<string>;
  // Button and footer link ids seen so far on the page.
  ids: Set<string>;
  imageHosts: string[];
  // The version the payload declares. A field added in a later version is
  // refused below it.
  schemaVersion: number;
}

export const createContext = (
  options: BannerValidationOptions,
  schemaVersion: number,
): CheckContext => ({
  schemaVersion,
  errors: [],
  texts: new Set(),
  unreadText: new Set(),
  ids: new Set(),
  imageHosts: options.allowedImageHosts.map((host) => host.toLowerCase()),
});

export const isObject = (value: unknown): value is Obj =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const PLAIN_KEY_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;

export const at = (path: string, key: string) => {
  if (!PLAIN_KEY_PATTERN.test(key)) {
    return `${path}[${JSON.stringify(key)}]`;
  }
  return path ? `${path}.${key}` : key;
};

export const fail = (ctx: CheckContext, path: string, message: string) => {
  ctx.errors.push({ path, message });
};

const isFilled = (value: unknown): value is string =>
  typeof value === "string" && value.trim() !== "";

// Returns the lowercased host of an https URL, or undefined.
const getHttpsHost = (value: unknown) => {
  const match = typeof value === "string" && HTTPS_URL_PATTERN.exec(value);
  return match ? match[1].toLowerCase() : undefined;
};

// Whether a shape has user-facing text anywhere inside it.
const holdsText = (node: SpecNode): boolean => {
  switch (node.kind) {
    case "text":
      return true;
    case "optional":
    case "since":
      return holdsText(node.node);
    case "list":
      return holdsText(node.item);
    case "object":
      return Object.keys(node.fields).some((key) =>
        holdsText(node.fields[key]),
      );
    case "variant":
      return Object.keys(node.cases).some((name) =>
        holdsText(node.cases[name]),
      );
    default:
      return false;
  }
};

// Reports a value that could not be walked, and notes any text lost with it.
const failUnread = (
  ctx: CheckContext,
  node: SpecNode,
  path: string,
  message: string,
) => {
  fail(ctx, path, message);
  if (holdsText(node)) {
    ctx.unreadText.add(path);
  }
};

type Walk = (
  ctx: CheckContext,
  node: SpecNode,
  value: unknown,
  path: string,
) => void;

// `ownKeys` are the fields a surrounding variant picked this shape by.
const checkObject = (
  ctx: CheckContext,
  node: ObjectNode<Fields>,
  value: Obj,
  path: string,
  ownKeys: string[],
  walk: Walk,
) => {
  const names = Object.keys(node.fields);
  Object.keys(value).forEach((key) => {
    if (!names.includes(key) && !ownKeys.includes(key)) {
      fail(ctx, at(path, key), "unknown field");
    }
  });
  names.forEach((name) => {
    const field = node.fields[name];
    if (value[name] !== undefined) {
      walk(ctx, field, value[name], at(path, name));
    } else if (field.kind !== "optional" && field.kind !== "since") {
      failUnread(ctx, field, at(path, name), "is required");
    }
  });
};

const checkCase = (
  ctx: CheckContext,
  node: CaseNode,
  value: Obj,
  path: string,
  ownKeys: string[],
  walk: Walk,
) => {
  if (node.kind === "object") {
    checkObject(ctx, node, value, path, ownKeys, walk);
    return;
  }
  const names = Object.keys(node.cases);
  const picked = value[node.key];
  if (typeof picked === "string" && names.includes(picked)) {
    const needed = node.since?.[picked];
    if (needed !== undefined && ctx.schemaVersion < needed) {
      fail(ctx, at(path, node.key), `needs schema_version ${needed}`);
      if (holdsText(node)) {
        ctx.unreadText.add(path);
      }
      return;
    }
    const keys = [...ownKeys, node.key];
    checkCase(ctx, node.cases[picked], value, path, keys, walk);
    return;
  }
  // Without a known shape there is no list of fields to check the rest
  // against, so only the picking field is reported.
  fail(
    ctx,
    at(path, node.key),
    picked === undefined
      ? "is required"
      : `must be one of: ${names.join(", ")}`,
  );
  if (holdsText(node)) {
    ctx.unreadText.add(path);
  }
};

// A list of the wrong length is still walked, so the entries it does have
// are checked too.
const checkList = (
  ctx: CheckContext,
  node: ListNode<SpecNode>,
  value: unknown,
  path: string,
  walk: Walk,
) => {
  const size =
    node.max === undefined
      ? "must be a list with at least one entry"
      : `must be a list of 1 to ${node.max}`;
  if (!Array.isArray(value)) {
    failUnread(ctx, node, path, size);
    return;
  }
  const entries = value as unknown[];
  if (entries.length < 1 || entries.length > (node.max ?? entries.length)) {
    fail(ctx, path, size);
  }
  entries.forEach((entry, index) => {
    const entryPath = `${path}[${index}]`;
    if (node.unique && entries.indexOf(entry) !== index) {
      fail(ctx, entryPath, "is listed twice");
    } else {
      walk(ctx, node.item, entry, entryPath);
    }
  });
};

// Checks a value that is present. A missing one is the business of the
// object it would be in.
export const checkNode: Walk = (ctx, node, value, path) => {
  switch (node.kind) {
    case "optional":
      checkNode(ctx, node.node, value, path);
      break;
    case "since":
      if (ctx.schemaVersion < node.version) {
        failUnread(ctx, node, path, `needs schema_version ${node.version}`);
      } else {
        checkNode(ctx, node.node, value, path);
      }
      break;
    case "text":
      if (isFilled(value)) {
        ctx.texts.add(value);
      } else {
        failUnread(ctx, node, path, "must be non-empty text");
      }
      break;
    case "color":
      if (typeof value !== "string" || !COLOR_PATTERN.test(value)) {
        fail(ctx, path, "must be a #RRGGBB color");
      }
      break;
    case "httpsUrl":
      if (getHttpsHost(value) === undefined) {
        fail(ctx, path, "must be an https URL");
      }
      break;
    case "imageUrl": {
      const host = getHttpsHost(value);
      if (host === undefined) {
        fail(ctx, path, "must be an https URL");
      } else if (!ctx.imageHosts.includes(host)) {
        fail(ctx, path, "host not allowed");
      }
      break;
    }
    case "token":
      if (node.classic) {
        if (typeof value !== "string" || !CLASSIC_ASSET_PATTERN.test(value)) {
          fail(ctx, path, "must be a classic asset, CODE:ISSUER");
        } else if (!isAccountId(value.slice(value.indexOf(":") + 1))) {
          // The wallet builds a transaction that names this issuer, so a
          // mistyped one has to fail here and not at the user's tap.
          fail(ctx, path, "the issuer is not a valid account address");
        }
      } else if (typeof value !== "string" || !TOKEN_PATTERN.test(value)) {
        fail(ctx, path, "not a valid token");
      }
      break;
    case "amount":
      if (typeof value !== "string" || !AMOUNT_PATTERN.test(value)) {
        fail(ctx, path, "must be a positive amount with up to 7 decimals");
      }
      break;
    case "recipient":
      if (typeof value !== "string" || !RECIPIENT_PATTERN.test(value)) {
        fail(ctx, path, "not a valid address");
      }
      break;
    case "id":
      if (typeof value !== "string" || !ID_PATTERN.test(value)) {
        fail(
          ctx,
          path,
          "must be 1 to 48 lowercase letters, digits or underscores",
        );
      } else if (ctx.ids.has(value)) {
        fail(ctx, path, "is already used on this page");
      } else {
        ctx.ids.add(value);
      }
      break;
    case "string":
      if (!isFilled(value) || value.length > node.max) {
        fail(ctx, path, `must be 1 to ${node.max} characters`);
      }
      break;
    case "number": {
      const { min, max } = node;
      if (
        typeof value !== "number" ||
        !Number.isFinite(value) ||
        value < (min ?? value) ||
        value > (max ?? value)
      ) {
        fail(
          ctx,
          path,
          min === undefined || max === undefined
            ? "must be a number"
            : `must be a number from ${min} to ${max}`,
        );
      }
      break;
    }
    case "boolean":
      if (typeof value !== "boolean") {
        fail(ctx, path, "must be true or false");
      }
      break;
    case "oneOf":
      if (typeof value !== "string" || !node.values.includes(value)) {
        fail(ctx, path, `must be one of: ${node.values.join(", ")}`);
      }
      break;
    case "literal":
      if (value !== node.value) {
        fail(ctx, path, `must be ${JSON.stringify(node.value)}`);
      }
      break;
    case "schemaVersion":
      if (!node.versions.includes(value as number)) {
        fail(ctx, path, `must be one of: ${node.versions.join(", ")}`);
      }
      break;
    case "list":
      checkList(ctx, node, value, path, checkNode);
      break;
    case "object":
    case "variant":
      if (isObject(value)) {
        checkCase(ctx, node, value, path, [], checkNode);
      } else {
        failUnread(ctx, node, path, "must be an object");
      }
      break;
    default:
      // "translations" is checked by validate.ts, after everything else.
      break;
  }
};
