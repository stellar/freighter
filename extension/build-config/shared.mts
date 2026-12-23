import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Alias, InlineConfig, Plugin } from "vite";

export const EXTENSION_ROOT = fileURLToPath(new URL("..", import.meta.url));
export const REPO_ROOT = path.resolve(EXTENSION_ROOT, "..");
export const BUILD_PATH = process.env.BUILD_PATH
  ? path.resolve(process.env.BUILD_PATH)
  : path.resolve(EXTENSION_ROOT, "build");

// The background matches dev-server popup senders against this exact origin
// (see popupMessageListener), so it is single-sourced from the port.
export const DEV_SERVER_PORT = 9000;
const DEV_SERVER_ORIGIN = `http://localhost:${DEV_SERVER_PORT}/`;

const { version } = JSON.parse(
  readFileSync(path.resolve(EXTENSION_ROOT, "package.json"), "utf8"),
) as { version: string };
export const APP_VERSION = version;

const REQUIRED_ENV_VARS = ["INDEXER_URL", "INDEXER_V2_URL"];

/** Keys that release workflows pass in through the environment. */
const RELEASE_KEYS = [
  "AMPLITUDE_KEY",
  "AMPLITUDE_EXPERIMENT_DEPLOYMENT_KEY",
  "SENTRY_KEY",
] as const;

// Read before .env is loaded: an AMPLITUDE_KEY in a developer's .env is meant
// for the dev server only, and must not make local builds send analytics.
const releaseKeys = Object.fromEntries(
  RELEASE_KEYS.map((key) => [key, process.env[key]]),
);

const envFile = path.resolve(EXTENSION_ROOT, ".env");
if (existsSync(envFile)) {
  // Does not override variables that are already set.
  process.loadEnvFile(envFile);
}

/** Exits with instructions when a backend URL is missing. CI is exempt. */
export const assertRequiredEnv = () => {
  const missing = REQUIRED_ENV_VARS.filter((name) => !process.env[name]);
  if (missing.length === 0) {
    return;
  }
  console.error(
    [
      "",
      "\x1b[31mERROR: Missing required environment variables:\x1b[0m",
      ...missing.map((name) => `  - ${name}`),
      "",
      "Please create an extension/.env file with the following variables:",
      "  INDEXER_URL=<backend-url>",
      "  INDEXER_V2_URL=<backend-v2-url>",
      "",
      "See extension/README.md for configuration details.",
      "",
    ].join("\n"),
  );
  process.exit(1);
};

export const isProduction = process.env.PRODUCTION === "true";
const isExperimental = process.env.EXPERIMENTAL === "true";

// JSON.stringify(undefined) is undefined, which `define` would drop.
const literal = (value: unknown) => JSON.stringify(value) ?? "undefined";

/** Build-time constants, replaced in the source as literals. */
export const getDefine = ({ devServer }: { devServer: boolean }) => ({
  global: "globalThis",
  DEV_SERVER: literal(devServer),
  DEV_SERVER_URL: literal(devServer ? DEV_SERVER_ORIGIN : ""),
  DEV_EXTENSION: literal(devServer || !isProduction),
  EXPERIMENTAL: literal(isExperimental),
  APP_VERSION: literal(APP_VERSION),
  BUILD_TYPE: literal(
    devServer
      ? "development"
      : process.env.BUILD_TYPE || (isProduction ? "production" : "development"),
  ),
  AMPLITUDE_KEY: literal(
    devServer ? process.env.AMPLITUDE_KEY || "" : releaseKeys.AMPLITUDE_KEY,
  ),
  AMPLITUDE_EXPERIMENT_DEPLOYMENT_KEY: literal(
    devServer
      ? process.env.AMPLITUDE_EXPERIMENT_DEPLOYMENT_KEY || ""
      : releaseKeys.AMPLITUDE_EXPERIMENT_DEPLOYMENT_KEY,
  ),
  SENTRY_KEY: literal(releaseKeys.SENTRY_KEY),
  // Only the variables the source reads. Never expose all of process.env.
  "process.env.INDEXER_URL": literal(process.env.INDEXER_URL),
  "process.env.INDEXER_V2_URL": literal(process.env.INDEXER_V2_URL),
  "process.env.CI": literal(devServer ? undefined : process.env.CI),
  "process.env.IS_PLAYWRIGHT": literal(
    devServer ? undefined : process.env.IS_PLAYWRIGHT,
  ),
});

/** Fails the build when the source reads a variable getDefine does not list. */
const checkEnvVars = (): Plugin => {
  const known = new Set(Object.keys(getDefine({ devServer: false })));
  return {
    name: "freighter:check-env-vars",
    enforce: "pre",
    transform(code, id) {
      if (id.includes("node_modules")) {
        return;
      }
      for (const [name] of code.matchAll(/\bprocess\.env\.\w+/g)) {
        if (!known.has(name)) {
          this.error(
            `${name} would be undefined in the extension. Add it to getDefine in extension/build-config/shared.mts.`,
          );
        }
      }
    },
  };
};

/** Import roots that resolve from extension/src, mirroring tsconfig `paths`. */
export const sourceAliases: Alias[] = [
  {
    find: /^(popup|background|helpers|constants|contentScript|types)\//,
    replacement: `${path.resolve(EXTENSION_ROOT, "src")}/$1/`,
  },
  {
    find: /^background$/,
    replacement: path.resolve(EXTENSION_ROOT, "src/background/index.ts"),
  },
  { find: /^@shared\//, replacement: `${path.resolve(REPO_ROOT, "@shared")}/` },
];

const npm = (file: string) => path.resolve(REPO_ROOT, "node_modules", file);

/** Browser stand-ins for the Node built-ins our dependencies import. */
const nodeAliases: Alias[] = [
  { find: /^(node:)?buffer\/?$/, replacement: npm("buffer/index.js") },
  { find: /^(node:)?stream$/, replacement: npm("stream-browserify/index.js") },
  { find: /^(node:)?util$/, replacement: npm("util/util.js") },
  { find: /^(node:)?url$/, replacement: npm("url/url.js") },
  { find: /^(node:)?https$/, replacement: npm("https-browserify/index.js") },
  { find: /^(node:)?http$/, replacement: npm("stream-http/index.js") },
  { find: /^(node:)?os$/, replacement: npm("os-browserify/browser.js") },
  { find: /^(node:)?path$/, replacement: npm("path-browserify/index.js") },
];

/** Node globals that our code and dependencies use without importing them. */
const inject = {
  Buffer: ["buffer", "Buffer"] as [string, string],
  process: "process/browser",
};

/** Warnings about code we don't control that has no effect here. */
const isExpectedWarning = ({
  code,
  message,
}: {
  code?: string;
  message: string;
}) =>
  // React Server Components markers in dependencies. The extension has none.
  (code === "MODULE_LEVEL_DIRECTIVE" &&
    message.includes('"use client"') &&
    message.includes("node_modules/")) ||
  // Vite's preload helper, in scripts that are a single file with nothing to
  // preload.
  (code === "EMPTY_IMPORT_META" && message.includes("vite/preload-helper"));

/** Settings common to the popup, background and content script builds. */
export const getBaseConfig = ({
  devServer,
}: {
  devServer: boolean;
}): InlineConfig => ({
  root: EXTENSION_ROOT,
  configFile: false,
  define: getDefine({ devServer }),
  plugins: [checkEnvVars()],
  resolve: {
    alias: [
      ...sourceAliases,
      ...nodeAliases,
      // Strips code that loads remote scripts, which the extension stores
      // reject. The stub explains why.
      {
        find: "@amplitude/plugin-autocapture-browser",
        replacement: path.resolve(
          EXTENSION_ROOT,
          "build-config/amplitude-autocapture-stub.js",
        ),
      },
    ],
  },
  build: {
    outDir: BUILD_PATH,
    // build.mjs empties the directory once, before the builds share it.
    emptyOutDir: false,
    sourcemap: true,
    minify: isProduction,
    // Firefox: strict_min_version in the manifest. Chrome: first version with
    // the sidePanel API the manifest asks for.
    target: ["chrome114", "firefox140"],
    reportCompressedSize: false,
    rolldownOptions: {
      transform: { inject },
      onwarn: (warning, warn) => {
        if (!isExpectedWarning(warning)) {
          warn(warning);
        }
      },
    },
  },
  // The dev server compiles the source and the dependencies separately, and
  // reads neither from `build`.
  ...(devServer && {
    // Vite passes `inject` on to Oxc, but its types leave it out.
    oxc: { inject } as InlineConfig["oxc"],
    optimizeDeps: { rolldownOptions: { transform: { inject } } },
  }),
});
