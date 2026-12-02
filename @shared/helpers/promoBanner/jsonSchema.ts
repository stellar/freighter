// Only in freighter. Turns the shapes in `schema/` into the JSON Schema
// published next to this file, for checking a payload outside the wallet
// (in an editor, or in Amplitude's payload field).
//
// promoBannerPayload.v1.schema.json is generated: do not edit it by hand.
// After changing a shape, from the repo root:
//
//   UPDATE_BANNER_SCHEMA=1 npx jest --selectProjects jsdom \
//     --runTestsByPath @shared/helpers/__tests__/promoBanner.test.ts \
//     --modulePathIgnorePatterns '<rootDir>/.claude/'
//   npx prettier --write @shared/helpers/promoBanner
//
// The same test fails when the file and the shapes disagree.
import { action } from "./schema/action";
import { button, footerLink } from "./schema/link";
import { page } from "./schema/pages";
import { showcaseItem } from "./schema/pages/showcase";
import { card, payload } from "./schema/payload";
import { theme } from "./schema/themes";
import {
  CaseNode,
  COLOR_PATTERN,
  HTTPS_URL_PATTERN,
  ID_PATTERN,
  LANGUAGE_PATTERN,
  NOT_BLANK_PATTERN,
  SpecNode,
  TOKEN_PATTERN,
} from "./spec";

type Json = Record<string, unknown>;

// Shapes used in more than one place, written once under `definitions`.
const DEFINITIONS: Record<string, SpecNode> = {
  card,
  theme,
  action,
  button,
  footerLink,
  showcaseItem,
  page,
};

const pattern = (regex: RegExp): Json => ({
  type: "string",
  pattern: regex.source,
});

// Every object a case can be, with the fields it was picked by held to
// their values. Nested variants come out as one flat list.
const caseSchemas = (
  node: CaseNode,
  picked: Record<string, string>,
  toSchema: (node: SpecNode) => Json,
): Json[] => {
  if (node.kind === "variant") {
    return Object.keys(node.cases).flatMap((name) =>
      caseSchemas(node.cases[name], { ...picked, [node.key]: name }, toSchema),
    );
  }
  const properties: Json = {};
  Object.keys(picked).forEach((key) => {
    properties[key] = { const: picked[key] };
  });
  const names = Object.keys(node.fields);
  names.forEach((name) => {
    properties[name] = toSchema(node.fields[name]);
  });
  const required = [
    ...Object.keys(picked),
    ...names.filter((name) => node.fields[name].kind !== "optional"),
  ];
  return [
    {
      type: "object",
      additionalProperties: false,
      properties,
      ...(required.length > 0 ? { required } : {}),
    },
  ];
};

const bare = (node: SpecNode, toSchema: (node: SpecNode) => Json): Json => {
  switch (node.kind) {
    case "optional":
      return toSchema(node.node);
    case "text":
      return pattern(NOT_BLANK_PATTERN);
    case "string":
      return { ...pattern(NOT_BLANK_PATTERN), maxLength: node.max };
    case "color":
      return pattern(COLOR_PATTERN);
    // The allowed image hosts differ by environment, so the schema only
    // holds an image to https.
    case "httpsUrl":
    case "imageUrl":
      return pattern(HTTPS_URL_PATTERN);
    case "token":
      return pattern(TOKEN_PATTERN);
    case "id":
      return pattern(ID_PATTERN);
    case "number":
      return {
        type: "number",
        ...(node.min === undefined ? {} : { minimum: node.min }),
        ...(node.max === undefined ? {} : { maximum: node.max }),
      };
    case "boolean":
      return { type: "boolean" };
    case "oneOf":
      return { enum: [...node.values] };
    case "literal":
      return { const: node.value };
    case "translations":
      return {
        type: "object",
        additionalProperties: false,
        patternProperties: {
          [LANGUAGE_PATTERN.source]: {
            type: "object",
            additionalProperties: pattern(NOT_BLANK_PATTERN),
          },
        },
      };
    case "list":
      return {
        type: "array",
        minItems: 1,
        ...(node.max === undefined ? {} : { maxItems: node.max }),
        ...(node.unique ? { uniqueItems: true } : {}),
        items: toSchema(node.item),
      };
    case "object":
      return caseSchemas(node, {}, toSchema)[0];
    default:
      return { oneOf: caseSchemas(node, {}, toSchema) };
  }
};

const withDescription = (node: SpecNode, schema: Json): Json =>
  node.description === undefined
    ? schema
    : { ...schema, description: node.description };

// A shape listed in DEFINITIONS becomes a reference to it.
const toSchema = (node: SpecNode): Json => {
  const name = Object.keys(DEFINITIONS).find(
    (key) => DEFINITIONS[key] === node,
  );
  return name === undefined
    ? withDescription(node, bare(node, toSchema))
    : { $ref: `#/definitions/${name}` };
};

export const payloadJsonSchema = (): Json => {
  const definitions: Json = {};
  Object.keys(DEFINITIONS).forEach((name) => {
    definitions[name] = bare(DEFINITIONS[name], toSchema);
  });
  return {
    $schema: "http://json-schema.org/draft-07/schema#",
    $id: "promoBannerPayload.v1.schema.json",
    title: "Promo banner payload, version 1",
    description:
      "Payload of a promo_banner_<id> Amplitude flag. Generated from the shapes in schema/, so do not edit it by hand. The wallet also checks three things this file cannot: image_url and icon_url must be on the approved image host, button and footer link ids must be unique on the page, and every key in a translations block must exactly match a piece of English text in the payload.",
    ...bare(payload, toSchema),
    anyOf: [{ required: ["page"] }, { required: ["action"] }],
    definitions,
  };
};
