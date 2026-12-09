// See types.ts for where this folder is mirrored.
//
// One valid payload and a list of cases, each made by changing a value or
// two in it. Both wallets' tests run every case, so the two copies of the
// validator are held to the same behavior.
import { PromoBannerPayload, ShowcasePage } from "./types";

export const FIXTURE_IMAGE_HOSTS = ["banners.example.org"];

const CONTRACT = "CA6PUJLBYKZKUEKLZJMKBZLEKP2OTHANDEOWSFF44FTSYLKQPIICCJBE";
const USDE = `USDe:${CONTRACT}`;

// The sample's page, typed as its layout so tests can read its rows.
export const validPage: ShowcasePage = {
  type: "showcase",
  theme: { type: "color", background_color: "#000000", text: "light" },
  hero: {
    backdrop_url: "https://banners.example.org/ethena/wave.png",
    image_url: "https://banners.example.org/ethena/coins.png",
    entrance: "rise",
    title: "Meet Ethena on Stellar",
    subtitle: "Discover USDe and sUSDe, now available on Stellar.",
    scroll_cue: "Scroll to discover tokens",
  },
  items: [
    {
      icon_url: "https://banners.example.org/ethena/usde.svg",
      title: "USDe",
      subtitle: "Synthetic Dollar",
      description: "A synthetic dollar designed to maintain a value of $1.",
      buttons: [
        {
          id: "swap_usde",
          style: "secondary",
          label: "Swap to USDe",
          action: {
            type: "screen",
            screen: "swap",
            params: { from: "native", to: USDE },
          },
        },
        {
          id: "receive_usde",
          style: "tertiary",
          label: "Receive USDe",
          action: { type: "screen", screen: "receive" },
        },
        {
          id: "transfer_usde",
          style: "text",
          label: "Transfer to Stellar",
          action: { type: "url", url: "https://stargate.finance/" },
        },
      ],
    },
    {
      icon_url: "https://banners.example.org/ethena/susde.svg",
      title: "sUSDe",
      subtitle: "Staked USDe",
      description:
        "A staked version of USDe that accrues variable protocol rewards.",
      buttons: [
        {
          id: "swap_susde",
          style: "secondary",
          label: "Swap to sUSDe",
          action: { type: "url", url: "https://www.sushi.com/stellar/swap" },
        },
        {
          id: "send_usde",
          style: "tertiary",
          label: "Send USDe",
          action: { type: "screen", screen: "send", params: { asset: USDE } },
        },
      ],
    },
  ],
  footer_link: {
    id: "learn_more",
    label: "Learn more about Ethena",
    action: { type: "url", url: "https://docs.ethena.fi/" },
  },
};

export const validPayload: PromoBannerPayload = {
  schema_version: 1,
  priority: 10,
  networks: ["PUBLIC"],
  dismissible: true,
  card: {
    title: "Meet Ethena on Stellar",
    subtitle: "USDe and sUSDe are now available.",
    theme: {
      type: "color",
      background_color: "#070908",
      glow: { color: "#013CB9", opacity: 0.67, position: "top_right" },
      text: "light",
    },
  },
  page: validPage,
  translations: {
    pt: {
      "Meet Ethena on Stellar": "Conheça a Ethena na Stellar",
      "USDe and sUSDe are now available.": "USDe e sUSDe já estão disponíveis.",
      "Swap to USDe": "Trocar para USDe",
      "Learn more about Ethena": "Saiba mais sobre a Ethena",
    },
  },
};

export interface BannerFixtureCase {
  name: string;
  payload: unknown;
  // "valid", "unsupported_version", or the paths of every expected error.
  expected: "valid" | "unsupported_version" | string[];
  // True when the rule compares one part of the payload with another, or
  // with the host list, which a JSON Schema cannot express.
  validatorOnly: boolean;
}

type Step = string | number;
// Where to write and what to write there. `undefined` removes the field.
type Edit = [Step[], unknown];
type Expected = BannerFixtureCase["expected"];

const withEdits = (edits: Edit[]): unknown => {
  const root = JSON.parse(JSON.stringify(validPayload)) as unknown;
  edits.forEach(([path, value]) => {
    let node = root as Record<Step, unknown>;
    path.slice(0, -1).forEach((step) => {
      node = node[step] as Record<Step, unknown>;
    });
    node[path[path.length - 1]] = value;
  });
  // A second pass through JSON drops the fields set to undefined.
  return JSON.parse(JSON.stringify(root)) as unknown;
};

const change = (name: string, edits: Edit[], expected: Expected) => ({
  name,
  payload: withEdits(edits),
  expected,
  validatorOnly: false,
});

// A case for a rule the JSON Schema cannot express.
const validatorOnly = (name: string, edits: Edit[], expected: Expected) => ({
  ...change(name, edits, expected),
  validatorOnly: true,
});

const raw = (name: string, payload: unknown, expected: Expected) => ({
  name,
  payload,
  expected,
  validatorOnly: false,
});

// The path the validator reports for one entry of a translations block.
const entry = (language: string, english: string) =>
  `translations.${language}[${JSON.stringify(english)}]`;

const linkAction = { type: "url", url: "https://example.org/" };
const imageTheme = {
  type: "image",
  image_url: "https://banners.example.org/card.png",
  background_color: "#070908",
};
const swapButton = (id: string) => ({
  id,
  style: "primary",
  label: "Swap to USDe",
  action: { type: "screen", screen: "swap" },
});

const PUBLIC_KEY = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";
// PUBLIC_KEY with its last character changed, so the checksum is wrong.
const MISTYPED_KEY = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA4";
// 56 base32 characters that start with G and decode to no key.
const NOT_AN_ACCOUNT = `G${"A".repeat(55)}`;
const CONTRACT_ADDRESS =
  "CCNOV6XVI2O5BSTA3232GIRUQULDEBV7IWGKM6QKI6II5OIIQTU24JJN";
const prefilledSend = {
  type: "screen",
  screen: "send",
  params: { asset: "native", amount: "10.5", recipient: PUBLIC_KEY },
};

const closeButton = {
  id: "later",
  style: "secondary",
  label: "Maybe later",
  action: { type: "close" },
};
const spotlightPage = {
  type: "spotlight",
  theme: {
    type: "color",
    background_color: "#0B4FC4",
    gradient: { to: "#000000", angle: 180 },
    text: "light",
  },
  hero: {
    image_url: "https://banners.example.org/usdc/networks.png",
    entrance: "rise",
    title: "Receive USDC across networks",
    subtitle: "From Ethereum, Polygon, or Base to your Stellar wallet.",
  },
  buttons: [
    {
      id: "start",
      style: "primary",
      label: "Get started",
      action: { type: "screen", screen: "receive" },
    },
    closeButton,
  ],
};
const usdcRequirement = {
  trustline: `USDC:${PUBLIC_KEY}`,
  prompt: {
    title: "Add USDC to receive it",
    body: "You need to add USDC to your wallet before you can receive it.",
    button: "Add USDC",
  },
};
// A spotlight page whose first button needs the given requirement.
const requiring = (requires: unknown) => ({
  ...spotlightPage,
  buttons: [
    {
      ...spotlightPage.buttons[0],
      action: { type: "screen", screen: "receive", requires },
    },
    closeButton,
  ],
});
const REQUIRES = "page.buttons[0].action.requires";

// The sample with its page swapped for a spotlight one. The sample's
// translations name the showcase page's text, so they go.
const spotlight = (version: number, page: unknown = spotlightPage): Edit[] => [
  [["schema_version"], version],
  [["page"], page],
  [["translations"], undefined],
];

const CARD_THEME: Step[] = ["card", "theme"];
const PAGE_THEME: Step[] = ["page", "theme"];
const FIRST_BUTTON: Step[] = ["page", "items", 0, "buttons", 0];
const SECOND_BUTTON: Step[] = ["page", "items", 0, "buttons", 1];
const SEND_BUTTON: Step[] = ["page", "items", 1, "buttons", 1];
const FOOTER: Step[] = ["page", "footer_link"];
const PT: Step[] = ["translations", "pt"];

// The path the validator reports for a field under a button.
const at = (base: Step[], rest: string) =>
  `${base
    .map((step, index) => {
      if (typeof step === "number") {
        return `[${step}]`;
      }
      return index === 0 ? step : `.${step}`;
    })
    .join("")}.${rest}`;

export const fixtureCases: BannerFixtureCase[] = [
  change("the full sample", [], "valid"),
  raw(
    "the smallest payload: a card and an action",
    { schema_version: 1, card: { title: "Hello" }, action: linkAction },
    "valid",
  ),
  change(
    "a card with both a page and an action",
    [[["action"], linkAction]],
    "valid",
  ),
  change("an image card theme", [[CARD_THEME, imageTheme]], "valid"),
  change(
    "a color card theme with a gradient",
    [[[...CARD_THEME, "gradient"], { to: "#1A1A40", angle: 120 }]],
    "valid",
  ),
  change(
    "every in-app screen",
    [
      [
        ["page", "items", 0, "buttons"],
        [
          swapButton("a"),
          {
            ...swapButton("b"),
            action: { type: "screen", screen: "discover", params: {} },
          },
          {
            ...swapButton("c"),
            action: {
              type: "screen",
              screen: "add_token",
              params: { query: CONTRACT },
            },
          },
        ],
      ],
    ],
    "valid",
  ),

  // schema_version
  change(
    "a newer schema_version",
    [[["schema_version"], 4]],
    "unsupported_version",
  ),
  change(
    "no schema_version",
    [[["schema_version"], undefined]],
    ["schema_version"],
  ),
  change(
    "a schema_version that is not a whole number",
    [[["schema_version"], "1"]],
    ["schema_version"],
  ),
  change("schema_version 0", [[["schema_version"], 0]], ["schema_version"]),
  // Version 2: an amount and a recipient for the Send screen
  change(
    "version 2 with no version 2 field",
    [[["schema_version"], 2]],
    "valid",
  ),
  change(
    "version 2 Send with an amount and a recipient",
    [
      [["schema_version"], 2],
      [[...SEND_BUTTON, "action"], prefilledSend],
    ],
    "valid",
  ),
  change(
    "version 2 Send with a contract recipient and a whole amount",
    [
      [["schema_version"], 2],
      [
        [...SEND_BUTTON, "action"],
        {
          type: "screen",
          screen: "send",
          params: { amount: "25", recipient: CONTRACT_ADDRESS },
        },
      ],
    ],
    "valid",
  ),
  change(
    "a version 2 field in a version 1 payload",
    [[[...SEND_BUTTON, "action"], prefilledSend]],
    [
      at(SEND_BUTTON, "action.params.amount"),
      at(SEND_BUTTON, "action.params.recipient"),
    ],
  ),
  ...["0", "0.0", "-1", "1.", ".5", "1.12345678", "1e3", "01", 10].map(
    (amount) =>
      change(
        `version 2 Send with the amount ${JSON.stringify(amount)}`,
        [
          [["schema_version"], 2],
          [
            [...SEND_BUTTON, "action"],
            { type: "screen", screen: "send", params: { amount } },
          ],
        ],
        [at(SEND_BUTTON, "action.params.amount")],
      ),
  ),
  ...["GABC", "native", `g${PUBLIC_KEY.slice(1)}`, 7].map((recipient) =>
    change(
      `version 2 Send with the recipient ${JSON.stringify(recipient)}`,
      [
        [["schema_version"], 2],
        [
          [...SEND_BUTTON, "action"],
          { type: "screen", screen: "send", params: { recipient } },
        ],
      ],
      [at(SEND_BUTTON, "action.params.recipient")],
    ),
  ),
  change(
    "version 2 Swap with an amount, which only Send takes",
    [
      [["schema_version"], 2],
      [
        [...FIRST_BUTTON, "action"],
        { type: "screen", screen: "swap", params: { amount: "1" } },
      ],
    ],
    [at(FIRST_BUTTON, "action.params.amount")],
  ),

  // payload shape
  raw("a payload that is a string", "{}", [""]),
  raw("a payload that is null", null, [""]),
  raw("a payload that is a list", [], [""]),
  change("an unknown top-level field", [[["auto_open"], true]], ["auto_open"]),
  change(
    "neither a page nor an action",
    [
      [["page"], undefined],
      [["translations"], undefined],
    ],
    [""],
  ),

  // top-level fields
  change(
    "a priority that is not a number",
    [[["priority"], "high"]],
    ["priority"],
  ),
  change(
    "an unknown network",
    [[["networks"], ["PUBLIC", "MAINNET"]]],
    ["networks[1]"],
  ),
  change("an empty networks list", [[["networks"], []]], ["networks"]),
  change(
    "a repeated network",
    [[["networks"], ["PUBLIC", "PUBLIC"]]],
    ["networks[1]"],
  ),
  change(
    "a dismissible that is not a boolean",
    [[["dismissible"], "yes"]],
    ["dismissible"],
  ),

  // card
  change("no card", [[["card"], undefined]], ["card"]),
  change("an empty card title", [[["card", "title"], ""]], ["card.title"]),
  change(
    "a card title of only spaces",
    [[["card", "title"], "   "]],
    ["card.title"],
  ),
  change(
    "a card subtitle that is not text",
    [[["card", "subtitle"], 5]],
    ["card.subtitle"],
  ),
  change(
    "an unknown card field",
    [[["card", "image_url"], imageTheme.image_url]],
    ["card.image_url"],
  ),

  // card theme
  change(
    "an unknown theme type",
    [[[...CARD_THEME, "type"], "custom"]],
    ["card.theme.type"],
  ),
  change(
    "a theme color that is not #RRGGBB",
    [[[...CARD_THEME, "background_color"], "#fff"]],
    ["card.theme.background_color"],
  ),
  change(
    "a color theme with no background_color",
    [[[...CARD_THEME, "background_color"], undefined]],
    ["card.theme.background_color"],
  ),
  change(
    "a color theme with an image_url",
    [[[...CARD_THEME, "image_url"], imageTheme.image_url]],
    ["card.theme.image_url"],
  ),
  change(
    "an image theme with a glow",
    [
      [
        CARD_THEME,
        {
          ...imageTheme,
          glow: { color: "#013CB9", opacity: 0.5, position: "top_left" },
        },
      ],
    ],
    ["card.theme.glow"],
  ),
  change(
    "an image theme with no image_url",
    [[CARD_THEME, { type: "image", background_color: "#070908" }]],
    ["card.theme.image_url"],
  ),
  change(
    "a gradient angle over 360",
    [[[...CARD_THEME, "gradient"], { to: "#1A1A40", angle: 361 }]],
    ["card.theme.gradient.angle"],
  ),
  change(
    "a gradient with no end color",
    [[[...CARD_THEME, "gradient"], { angle: 90 }]],
    ["card.theme.gradient.to"],
  ),
  change(
    "a glow opacity over 1",
    [[[...CARD_THEME, "glow", "opacity"], 1.5]],
    ["card.theme.glow.opacity"],
  ),
  change(
    "an unknown glow position",
    [[[...CARD_THEME, "glow", "position"], "center"]],
    ["card.theme.glow.position"],
  ),
  change(
    "a glow with a CSS field",
    [[[...CARD_THEME, "glow", "blur"], "30px"]],
    ["card.theme.glow.blur"],
  ),
  change(
    "an unknown text tone",
    [[[...CARD_THEME, "text"], "white"]],
    ["card.theme.text"],
  ),

  // page
  change("an unknown page type", [[["page", "type"], "blocks"]], ["page.type"]),
  change("a page with an image theme", [[PAGE_THEME, imageTheme]], "valid"),
  change(
    "a page color theme with a gradient and a glow",
    [
      [
        PAGE_THEME,
        {
          type: "color",
          background_color: "#070908",
          gradient: { to: "#1A1A40", angle: 160 },
          glow: { color: "#013CB9", opacity: 0.5, position: "top_right" },
          text: "light",
        },
      ],
    ],
    "valid",
  ),
  change("a page with no theme", [[PAGE_THEME, undefined]], "valid"),
  change(
    "an unknown page theme type",
    [[[...PAGE_THEME, "type"], "video"]],
    ["page.theme.type"],
  ),
  change(
    "a page theme color that is not #RRGGBB",
    [[[...PAGE_THEME, "background_color"], "black"]],
    ["page.theme.background_color"],
  ),
  change(
    "a page theme with a glow that has no position",
    [[[...PAGE_THEME, "glow"], { color: "#013CB9", opacity: 0.5 }]],
    ["page.theme.glow.position"],
  ),
  validatorOnly(
    "a page theme image on a host that is not allowed",
    [
      [
        PAGE_THEME,
        { ...imageTheme, image_url: "https://evil.example.com/page.png" },
      ],
    ],
    ["page.theme.image_url"],
  ),
  change(
    "a page with the retired appearance field",
    [[["page", "appearance"], "dark"]],
    ["page.appearance"],
  ),
  change(
    "a hero with no title",
    [[["page", "hero", "title"], undefined]],
    ["page.hero.title"],
  ),
  change(
    "a hero with no art and no entrance",
    [
      [["page", "hero", "backdrop_url"], undefined],
      [["page", "hero", "image_url"], undefined],
      [["page", "hero", "entrance"], "none"],
    ],
    "valid",
  ),
  change(
    "a hero that fades in",
    [[["page", "hero", "entrance"], "fade"]],
    "valid",
  ),
  change(
    "an unknown hero entrance",
    [[["page", "hero", "entrance"], "bounce"]],
    ["page.hero.entrance"],
  ),
  change(
    "an http hero backdrop",
    [[["page", "hero", "backdrop_url"], "http://banners.example.org/wave.png"]],
    ["page.hero.backdrop_url"],
  ),
  validatorOnly(
    "a hero backdrop on a host that is not allowed",
    [[["page", "hero", "backdrop_url"], "https://evil.example.com/wave.png"]],
    ["page.hero.backdrop_url"],
  ),
  change(
    "a hero with an effect field",
    [[["page", "hero", "effect"], "parallax"]],
    ["page.hero.effect"],
  ),
  change(
    "no items",
    [
      [["page", "items"], []],
      [[...PT, "Swap to USDe"], undefined],
    ],
    ["page.items"],
  ),
  change(
    "seven items",
    [
      [
        ["page", "items"],
        [0, 1, 2, 3, 4, 5, 6].map((n) => ({
          title: "USDe",
          buttons: [swapButton(`swap_${n}`)],
        })),
      ],
    ],
    ["page.items"],
  ),
  change(
    "an item with no buttons",
    [[["page", "items", 1, "buttons"], []]],
    ["page.items[1].buttons"],
  ),
  change(
    "an item with four buttons",
    [[["page", "items", 1, "buttons"], ["w", "x", "y", "z"].map(swapButton)]],
    ["page.items[1].buttons"],
  ),
  change(
    "an unknown button style",
    [[[...FIRST_BUTTON, "style"], "ghost"]],
    ["page.items[0].buttons[0].style"],
  ),
  change(
    "a button with no label",
    [[[...SECOND_BUTTON, "label"], undefined]],
    ["page.items[0].buttons[1].label"],
  ),
  change(
    "a button id with a capital letter",
    [[[...FIRST_BUTTON, "id"], "Swap"]],
    ["page.items[0].buttons[0].id"],
  ),
  validatorOnly(
    "two buttons with one id",
    [[["page", "items", 1, "buttons", 0, "id"], "swap_usde"]],
    ["page.items[1].buttons[0].id"],
  ),
  validatorOnly(
    "a footer link that reuses a button id",
    [[[...FOOTER, "id"], "swap_usde"]],
    ["page.footer_link.id"],
  ),
  change(
    "a footer link with a style",
    [[[...FOOTER, "style"], "text"]],
    ["page.footer_link.style"],
  ),

  // actions
  change(
    "an http link",
    [[[...FOOTER, "action", "url"], "http://docs.ethena.fi/"]],
    ["page.footer_link.action.url"],
  ),
  change(
    "a link that is not a web address",
    [[[...FOOTER, "action", "url"], "mailto:hello@example.org"]],
    ["page.footer_link.action.url"],
  ),
  change(
    "a link with a user name before the host",
    [[[...FOOTER, "action", "url"], "https://docs.ethena.fi@example.org/"]],
    ["page.footer_link.action.url"],
  ),
  change(
    "a link with a port",
    [[[...FOOTER, "action", "url"], "https://a.org:8443/"]],
    ["page.footer_link.action.url"],
  ),
  change(
    "a link with a port no address can have",
    [[[...FOOTER, "action", "url"], "https://a.org:99999/"]],
    ["page.footer_link.action.url"],
  ),
  change(
    "an unknown action type",
    [[[...FOOTER, "action"], { type: "deeplink", url: "https://a.org/" }]],
    ["page.footer_link.action.type"],
  ),
  change(
    "an unknown screen",
    [[[...SECOND_BUTTON, "action", "screen"], "settings"]],
    ["page.items[0].buttons[1].action.screen"],
  ),
  change(
    "a url action with a screen",
    [[[...FOOTER, "action", "screen"], "swap"]],
    ["page.footer_link.action.screen"],
  ),
  change(
    "a token that is not CODE:ISSUER",
    [[[...FIRST_BUTTON, "action", "params", "to"], "USDe"]],
    ["page.items[0].buttons[0].action.params.to"],
  ),
  change(
    "a token with a short issuer",
    [[[...SEND_BUTTON, "action", "params", "asset"], "USDe:CA6PUJ"]],
    ["page.items[1].buttons[1].action.params.asset"],
  ),
  change(
    "a swap with an amount",
    [[[...FIRST_BUTTON, "action", "params", "amount"], "100"]],
    ["page.items[0].buttons[0].action.params.amount"],
  ),
  change(
    "a receive with params",
    [[[...SECOND_BUTTON, "action", "params"], { asset: "native" }]],
    ["page.items[0].buttons[1].action.params.asset"],
  ),
  change(
    "an empty add_token query",
    [
      [
        [...SECOND_BUTTON, "action"],
        { type: "screen", screen: "add_token", params: { query: "" } },
      ],
    ],
    ["page.items[0].buttons[1].action.params.query"],
  ),

  // the spotlight page and the close action
  change("a spotlight page", spotlight(3), "valid"),
  change("a spotlight page below schema_version 3", spotlight(2), [
    "page.type",
  ]),
  change(
    "a spotlight page with three buttons",
    spotlight(3, {
      ...spotlightPage,
      buttons: [...spotlightPage.buttons, swapButton("c")],
    }),
    ["page.buttons"],
  ),
  change(
    "a spotlight page with no buttons",
    spotlight(3, { ...spotlightPage, buttons: undefined }),
    ["page.buttons"],
  ),
  change(
    "a spotlight page with a showcase page's fields",
    spotlight(3, {
      ...spotlightPage,
      hero: { ...spotlightPage.hero, scroll_cue: "Scroll" },
      footer_link: { id: "more", label: "More", action: linkAction },
    }),
    ["page.footer_link", "page.hero.scroll_cue"],
  ),
  change(
    "a close button on a showcase page",
    [
      [["schema_version"], 3],
      [[...SECOND_BUTTON], { ...closeButton, id: "receive_usde" }],
    ],
    "valid",
  ),
  change(
    "a close button below schema_version 3",
    [[[...SECOND_BUTTON, "action"], { type: "close" }]],
    ["page.items[0].buttons[1].action.type"],
  ),
  change(
    "a close action with other fields",
    [
      [["schema_version"], 3],
      [[...SECOND_BUTTON, "action"], { type: "close", url: "https://a.org/" }],
    ],
    ["page.items[0].buttons[1].action.url"],
  ),
  validatorOnly(
    "close as the card's own action",
    [
      [["schema_version"], 3],
      [["action"], { type: "close" }],
    ],
    ["action.type"],
  ),

  // what an action requires
  change(
    "a screen action that requires a trustline",
    spotlight(3, requiring(usdcRequirement)),
    "valid",
  ),
  change(
    "a requirement below schema_version 3",
    [[[...SECOND_BUTTON, "action", "requires"], usdcRequirement]],
    ["page.items[0].buttons[1].action.requires"],
  ),
  change(
    "a required trustline to XLM",
    spotlight(3, requiring({ ...usdcRequirement, trustline: "native" })),
    [`${REQUIRES}.trustline`],
  ),
  change(
    "a required trustline to a contract token",
    spotlight(3, requiring({ ...usdcRequirement, trustline: USDE })),
    [`${REQUIRES}.trustline`],
  ),
  change(
    "a required trustline whose issuer has a bad checksum",
    spotlight(
      3,
      requiring({ ...usdcRequirement, trustline: `USDC:${MISTYPED_KEY}` }),
    ),
    [`${REQUIRES}.trustline`],
  ),
  change(
    "a required trustline whose issuer is not an account key",
    spotlight(
      3,
      requiring({ ...usdcRequirement, trustline: `USDC:${NOT_AN_ACCOUNT}` }),
    ),
    [`${REQUIRES}.trustline`],
  ),
  change(
    "a requirement with no prompt",
    spotlight(3, requiring({ trustline: usdcRequirement.trustline })),
    [`${REQUIRES}.prompt`],
  ),
  change(
    "a requirement that carries a transaction",
    spotlight(3, requiring({ ...usdcRequirement, xdr: "AAAA" })),
    [`${REQUIRES}.xdr`],
  ),
  change(
    "a url action with a requirement",
    spotlight(3, {
      ...spotlightPage,
      buttons: [
        {
          ...spotlightPage.buttons[0],
          action: { ...linkAction, requires: usdcRequirement },
        },
      ],
    }),
    ["page.buttons[0].action.requires"],
  ),

  // images
  validatorOnly(
    "an icon on a host that is not allowed",
    [[["page", "items", 1, "icon_url"], "https://evil.example.com/usde.svg"]],
    ["page.items[1].icon_url"],
  ),
  validatorOnly(
    "a hero image on a host that only starts like an allowed one",
    [
      [
        ["page", "hero", "image_url"],
        "https://banners.example.org.evil.com/hero.png",
      ],
    ],
    ["page.hero.image_url"],
  ),
  change(
    "an http image",
    [[["page", "hero", "image_url"], "http://banners.example.org/hero.png"]],
    ["page.hero.image_url"],
  ),
  change(
    "an image on an allowed host with a port",
    [
      [
        ["page", "hero", "image_url"],
        "https://banners.example.org:8443/hero.png",
      ],
    ],
    ["page.hero.image_url"],
  ),

  // translations
  validatorOnly(
    "a translation key that matches no text",
    [[[...PT, "Swap to USD"], "Trocar para USD"]],
    [entry("pt", "Swap to USD")],
  ),
  validatorOnly(
    "English edited without its translation",
    [
      [["card", "title"], "Ethena is here"],
      [["page", "hero", "title"], "Ethena is here"],
    ],
    [entry("pt", "Meet Ethena on Stellar")],
  ),
  change(
    "a language code that is not two letters",
    [[["translations"], { "pt-BR": {} }]],
    [`translations[${JSON.stringify("pt-BR")}]`],
  ),
  change(
    "an empty translation",
    [[[...PT, "Swap to USDe"], ""]],
    [entry("pt", "Swap to USDe")],
  ),
  change(
    "a language block that is not an object",
    [[PT, "Conheça"]],
    ["translations.pt"],
  ),

  // several mistakes at once
  change(
    "three unrelated mistakes",
    [
      [["page", "items", 1, "icon_url"], "https://evil.example.com/usde.svg"],
      [[...FIRST_BUTTON, "action", "params", "to"], "USDe"],
      [[...PT, "Swap to USD"], "Trocar para USD"],
    ],
    [
      "page.items[0].buttons[0].action.params.to",
      "page.items[1].icon_url",
      entry("pt", "Swap to USD"),
    ],
  ),
];
