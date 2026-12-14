// See types.ts for where this folder is mirrored.
//
// The building blocks every payload shape in `schema/` is written with. A
// shape is plain data: check.ts walks it to validate a payload, and `Infer`
// turns it into a TypeScript type. A field is declared once and both
// follow. Because a shape is data, a tool outside the wallet can read it
// too, for example to generate a JSON Schema for checking payloads.

// Banner ids, button ids and the footer link id all end up as metric
// property values, so they share one character set.
export const ID_PATTERN = /^[a-z0-9_]{1,48}$/;
export const COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;
export const LANGUAGE_PATTERN = /^[a-z]{2}$/;
// Shape only, no checksum: the screen the token is sent to validates it.
export const TOKEN_PATTERN = /^(?:native|[a-zA-Z0-9]{1,12}:[GC][A-Z2-7]{55})$/;
// Group 1 is the host. A user name before the host (`https://a@b/`) is
// refused, since it makes the real host easy to misread. A port is refused
// too: no banner needs one, and the image host check compares the host
// alone.
//
// The host is a dotted DNS name: labels of 1 to 63 letters, digits or
// hyphens that neither start nor end with a hyphen, and a last label that
// starts with a letter. So `a..b`, a trailing dot, a single word and an IP
// address are refused here, not when the user opens the link.
export const HTTPS_URL_PATTERN =
  /^https:\/\/((?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)+[a-zA-Z](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)(?:[/?#]\S*)?$/;
export const NOT_BLANK_PATTERN = /\S/;

interface Base {
  // A note for people and for tools that read the shapes. The wallet never
  // reads it.
  description?: string;
}

// Non-empty text shown to the user. Collected for the translations check.
export interface TextNode extends Base {
  kind: "text";
}
export interface ColorNode extends Base {
  kind: "color";
}
export interface HttpsUrlNode extends Base {
  kind: "httpsUrl";
}
// An https URL on one of the allowed image hosts.
export interface ImageUrlNode extends Base {
  kind: "imageUrl";
}
export interface TokenNode extends Base {
  kind: "token";
}
// An id that no other button or link on the page uses.
export interface IdNode extends Base {
  kind: "id";
}
// Non-empty text of up to `max` characters that is not shown or translated.
export interface StringNode extends Base {
  kind: "string";
  max: number;
}
export interface NumberNode extends Base {
  kind: "number";
  min?: number;
  max?: number;
}
export interface BooleanNode extends Base {
  kind: "boolean";
}
export interface OneOfNode<V extends string | number> extends Base {
  kind: "oneOf";
  values: readonly V[];
}
export interface LiteralNode<V extends string | number> extends Base {
  kind: "literal";
  value: V;
}
// language code -> English text -> translation. validate.ts checks it once
// the rest of the payload has been read.
export interface TranslationsNode extends Base {
  kind: "translations";
}
export interface OptionalNode<N> extends Base {
  kind: "optional";
  node: N;
}
export interface ListNode<N> extends Base {
  kind: "list";
  item: N;
  // A list always needs at least one entry.
  max?: number;
  unique?: boolean;
}
export interface ObjectNode<F> extends Base {
  kind: "object";
  fields: F;
}
// One of several shapes, picked by the value of the field named `key`.
export interface VariantNode<K extends string, C> extends Base {
  kind: "variant";
  key: K;
  cases: C;
}

export type SpecNode =
  | TextNode
  | ColorNode
  | HttpsUrlNode
  | ImageUrlNode
  | TokenNode
  | IdNode
  | StringNode
  | NumberNode
  | BooleanNode
  | OneOfNode<string | number>
  | LiteralNode<string | number>
  | TranslationsNode
  | OptionalNode<SpecNode>
  | ListNode<SpecNode>
  | ObjectNode<Fields>
  | VariantNode<string, Cases>;

export interface Fields {
  [name: string]: SpecNode;
}
export type CaseNode = ObjectNode<Fields> | VariantNode<string, Cases>;
export interface Cases {
  [name: string]: CaseNode;
}

export const text = (): TextNode => ({ kind: "text" });
export const color = (): ColorNode => ({ kind: "color" });
export const httpsUrl = (): HttpsUrlNode => ({ kind: "httpsUrl" });
export const imageUrl = (): ImageUrlNode => ({ kind: "imageUrl" });
export const token = (): TokenNode => ({ kind: "token" });
export const id = (): IdNode => ({ kind: "id" });
export const string = (options: { max: number }): StringNode => ({
  kind: "string",
  ...options,
});
export const number = (
  options: { min?: number; max?: number } = {},
): NumberNode => ({ kind: "number", ...options });
export const boolean = (): BooleanNode => ({ kind: "boolean" });
export const oneOf = <V extends string | number>(
  values: readonly V[],
): OneOfNode<V> => ({
  kind: "oneOf",
  values,
});
export const literal = <V extends string | number>(
  value: V,
): LiteralNode<V> => ({ kind: "literal", value });
export const translations = (): TranslationsNode => ({ kind: "translations" });
export const optional = <N extends SpecNode>(node: N): OptionalNode<N> => ({
  kind: "optional",
  node,
});
export const list = <N extends SpecNode>(
  item: N,
  options: { max?: number; unique?: boolean } = {},
): ListNode<N> => ({ kind: "list", item, ...options });
export const object = <F extends Fields>(fields: F): ObjectNode<F> => ({
  kind: "object",
  fields,
});
export const variant = <K extends string, C extends Cases>(
  key: K,
  cases: C,
): VariantNode<K, C> => ({ kind: "variant", key, cases });
export const describe = <N extends SpecNode>(
  node: N,
  description: string,
): N => ({
  ...node,
  description,
});

type Simplify<T> = T extends infer O ? { [K in keyof O]: O[K] } : never;

type OptionalKeys<F> = {
  [K in keyof F]: F[K] extends OptionalNode<unknown> ? K : never;
}[keyof F];

type InferFields<F> = Simplify<
  { [K in Exclude<keyof F, OptionalKeys<F>>]: Infer<F[K]> } & {
    [K in OptionalKeys<F>]?: Infer<F[K]>;
  }
>;

// An object or variant as written, before an object with no fields is
// narrowed to "must stay empty".
type InferShape<N> =
  N extends ObjectNode<infer F>
    ? InferFields<F>
    : N extends VariantNode<infer K, infer C>
      ? {
          [Name in keyof C]: Simplify<{ [P in K]: Name } & InferShape<C[Name]>>;
        }[keyof C]
      : never;

// The TypeScript type of a payload that passes a shape.
export type Infer<N> =
  N extends OptionalNode<infer I>
    ? Infer<I>
    : N extends
          | TextNode
          | ColorNode
          | HttpsUrlNode
          | ImageUrlNode
          | TokenNode
          | IdNode
          | StringNode
      ? string
      : N extends NumberNode
        ? number
        : N extends BooleanNode
          ? boolean
          : N extends OneOfNode<infer V>
            ? V
            : N extends LiteralNode<infer V>
              ? V
              : N extends TranslationsNode
                ? Record<string, Record<string, string>>
                : N extends ListNode<infer I>
                  ? Infer<I>[]
                  : N extends ObjectNode<infer F>
                    ? keyof F extends never
                      ? Record<string, never>
                      : InferFields<F>
                    : InferShape<N>;
