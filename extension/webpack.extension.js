const { merge } = require("webpack-merge");
const webpack = require("webpack");
const I18nextWebpackPlugin = require("i18next-scanner-webpack").default;
const { commonConfig } = require("./webpack.common.js");
const Dotenv = require("dotenv-webpack");
const dotenv = require("dotenv");
const { sentryWebpackPlugin } = require("@sentry/webpack-plugin");
const SpeedMeasurePlugin = require("speed-measure-webpack-plugin");
const TerserPlugin = require("terser-webpack-plugin");
const packageJson = require("./package.json");

// Load .env file and validate required variables (skip in CI - secrets are handled separately)
dotenv.config();

if (!process.env.CI) {
  const REQUIRED_ENV_VARS = ["INDEXER_URL", "INDEXER_V2_URL"];
  const missingVars = REQUIRED_ENV_VARS.filter(
    (varName) => !process.env[varName],
  );

  if (missingVars.length > 0) {
    console.error(
      "\n\x1b[31m%s\x1b[0m",
      "ERROR: Missing required environment variables:",
    );
    missingVars.forEach((varName) => {
      console.error(`  - ${varName}`);
    });
    console.error(
      "\nPlease create an extension/.env file with the following variables:",
    );
    console.error("  INDEXER_URL=<backend-url>");
    console.error("  INDEXER_V2_URL=<backend-v2-url>");
    console.error("\nSee extension/README.md for configuration details.\n");
    process.exit(1);
  }
}

const smp = new SpeedMeasurePlugin();

const LOCALES = ["en", "pt"];

const prodConfig = (
  env = {
    PRODUCTION: false,
    TRANSLATIONS: false,
    AMPLITUDE_KEY: "",
    AMPLITUDE_EXPERIMENT_DEPLOYMENT_KEY: "",
    SENTRY_KEY: "",
  },
) =>
  smp.wrap({
    optimization: {
      minimize: true,
      minimizer: [new TerserPlugin()],
    },
    mode: "production",
    optimization: {
      minimize: env.PRODUCTION,
      splitChunks: {
        // ignore non-index.min.js chunk
        chunks: (chunk) => chunk.name === "index",
        // Firefox addon store has a max file size of 4mb
        maxSize: 4000000,
      },
    },

    plugins: [
      new webpack.DefinePlugin({
        DEV_SERVER: false,
        DEV_SERVER_URL: JSON.stringify(""),
        DEV_EXTENSION: !env.PRODUCTION,
      }),
      ...(env.TRANSLATIONS
        ? [
            new I18nextWebpackPlugin({
              async: true,
              dest: "./",
              extensions: [".ts", ".tsx"],
              options: {
                createOldCatalogs: false,
                locales: LOCALES,
                defaultNamespace: "translation",
                ns: ["translation"],
                output: "src/popup/locales/$LOCALE/$NAMESPACE.json",
                sort: true,
                // i18next-parser replaced `useKeysAsDefaultValue` with
                // `defaultValue`; the old name is silently ignored, which
                // wrote every new key as "" and rendered blank labels in the
                // UI. Keep both so the intent survives either version.
                useKeysAsDefaultValue: true,
                defaultValue: (_locale, _ns, key) => key,
                keepRemoved: true,
                removeUnusedKeys: false,
                keySeparator: false,
                // i18next-parser (wrapped by i18next-scanner-webpack) uses
                // `namespaceSeparator`, not `nsSeparator`. Without this, a key
                // containing ": " (e.g. "Maximum spendable: {{amount}}") is
                // split into a stray namespace file. Keep both names set.
                nsSeparator: false,
                namespaceSeparator: false,
                func: {
                  list: ["t", "i18next.t", "i18n.t"],
                  extensions: [".ts", ".tsx"],
                },
              },
            }),
          ]
        : []),
      new Dotenv({ systemvars: true }),
      sentryWebpackPlugin({
        org: process.env.SENTRY_ORG,
        project: process.env.SENTRY_PROJECT,
        authToken: process.env.SENTRY_AUTH_TOKEN,
        release: {
          name: `freighter@${packageJson.version}`,
        },
      }),
    ],
    // This if to fine tune logged output. Since this is an extension, not a
    // webapp, we don't face the same bundle size constraints of the web.
    performance: {
      hints: false,
    },
  });

module.exports = (env = {}) => {
  // The Amplitude keys come from `--env` in CI. A local build falls back to
  // `.env`, as webpack.dev.js does.
  const mergedEnv = {
    ...env,
    AMPLITUDE_KEY: env.AMPLITUDE_KEY || process.env.AMPLITUDE_KEY || "",
    AMPLITUDE_EXPERIMENT_DEPLOYMENT_KEY:
      env.AMPLITUDE_EXPERIMENT_DEPLOYMENT_KEY ||
      process.env.AMPLITUDE_EXPERIMENT_DEPLOYMENT_KEY ||
      "",
  };
  return merge(prodConfig(mergedEnv), commonConfig(mergedEnv));
};
