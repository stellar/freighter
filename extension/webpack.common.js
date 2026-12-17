const CopyWebpackPlugin = require("copy-webpack-plugin");
const ESLintPlugin = require("eslint-webpack-plugin");
const HtmlWebPackPlugin = require("html-webpack-plugin");
const MiniCssExtractPlugin = require("mini-css-extract-plugin");
const TsconfigPathsPlugin = require("tsconfig-paths-webpack-plugin");
const ForkTsCheckerWebpackPlugin = require("fork-ts-checker-webpack-plugin");
const path = require("path");
const webpack = require("webpack");

const { DEFAULT_STATS } = require("../config/webpack");
const packageJson = require("./package.json");

const BUILD_PATH = path.resolve(__dirname, "./build");

const commonConfig = (
  env = {
    EXPERIMENTAL: false,
    AMPLITUDE_KEY: "",
    AMPLITUDE_EXPERIMENT_DEPLOYMENT_KEY: "",
    SENTRY_KEY: "",
    // BUILD_TYPE may be explicitly passed as "development", "beta", or "production"; defaults to "development" when omitted
    BUILD_TYPE: "development",
  },
) => ({
  cache: true,
  entry: {
    background: path.resolve(__dirname, "./public/background.ts"),
    index: ["babel-polyfill", path.resolve(__dirname, "./src/popup/index.tsx")],
    contentScript: [path.resolve(__dirname, "./public/contentScript.ts")],
  },
  watchOptions: {
    ignored: ["node_modules/**/*", "build/**/*"],
  },
  devtool: "source-map",
  output: {
    path: BUILD_PATH,
    filename: (pathData) => {
      const name = pathData.chunk.name;
      /* don't add a hash to background and contentScript files 
      because manifest.json is hardcoded to look for background.min.js 
      and contentScript.min.js */

      return name && !name.includes("index")
        ? `${name.split("~")[0]}.min.js`
        : "[name].min.js";
    },
  },
  resolve: {
    extensions: [".ts", ".tsx", ".js"],
    alias: {
      // Strip Amplitude's autocapture plugin from the bundle. It statically
      // pulls in "visual tagging" / "background capture" code that loads
      // remotely-hosted scripts from cdn.amplitude.com, which gets the build
      // rejected by the Chrome Web Store / Firefox AMO. We run with
      // `autocapture: false` so this code is dead anyway. See the stub for the
      // full rationale.
      "@amplitude/plugin-autocapture-browser": path.resolve(
        __dirname,
        "./webpack/amplitude-autocapture-stub.js",
      ),
    },
    plugins: [
      new TsconfigPathsPlugin({
        configFile: path.resolve(__dirname, "./tsconfig.json"),
      }),
    ],
    fallback: {
      fs: false,
      stream: require.resolve("stream-browserify"),
      util: require.resolve("util/"),
      url: require.resolve("url/"),
      https: require.resolve("https-browserify"),
      http: require.resolve("stream-http"),
      os: require.resolve("os-browserify/browser"),
      path: require.resolve("path-browserify"),
      buffer: require.resolve("buffer"),
      "process/browser": require.resolve("process/browser"),
    },
  },
  module: {
    rules: [
      {
        test: /\.html$/,
        use: [
          {
            loader: "html-loader",
            options: {
              sources: {
                // theme-init.js is copied from public/static as is and must
                // keep its name and stay a plain script, not a bundled asset.
                urlFilter: (attribute, value) => value !== "theme-init.js",
              },
            },
          },
        ],
      },
      {
        test: /\.(ts|tsx)$/,
        exclude: /node-modules/,
        use: [
          {
            loader: "ts-loader",
            options: {
              transpileOnly: true,
            },
          },
          "thread-loader",
        ],
      },
      {
        test: /\.(js)$/,
        use: ["babel-loader"],
        include: /webextension-polyfill/,
      },
      {
        test: /\.png$/,
        type: "asset/resource",
      },
      {
        test: /\.svg$/i,
        type: "asset",
        resourceQuery: { not: [/react/] }, // exclude react component if *.svg?react
      },
      {
        test: /\.svg$/i,
        issuer: /\.[jt]sx?$/,
        resourceQuery: /react/, // *.svg?react
        use: [
          {
            loader: "@svgr/webpack",
            options: {
              // svgo's preset-default strips viewBox; without it an inline
              // svg can't scale, so CSS-resized icons render clipped.
              svgoConfig: {
                plugins: [
                  {
                    name: "preset-default",
                    params: { overrides: { removeViewBox: false } },
                  },
                  // svgoConfig replaces svgr's defaults wholesale, which would
                  // drop prefixIds — without it, cleanupIds-minified ids ("a",
                  // "b", …) collide across inline svgs on the same page and
                  // url(#...) resolves to another icon's defs.
                  "prefixIds",
                ],
              },
            },
          },
        ],
      },
      {
        test: /tailwind.css$/i,
        include: path.resolve(__dirname, "./src/popup/styles/vendor/"),
        use: ["style-loader", "css-loader", "postcss-loader"],
      },
      {
        test: /\.(css|sass|scss)$/,
        exclude: path.resolve(__dirname, "./src/popup/styles/vendor/"),
        use: [
          MiniCssExtractPlugin.loader,
          {
            loader: "css-loader",
            options: {
              sourceMap: true,
            },
          },
          {
            loader: "sass-loader",
            options: {
              api: "modern-compiler",
            },
          },
        ],
      },
      {
        test: /\.(woff(2)?|ttf|eot)(\?v=\d+\.\d+\.\d+)?$/,
        type: "asset/resource",
        generator: {
          filename: "fonts/[hash][ext]",
        },
      },
    ],
  },
  plugins: [
    new ESLintPlugin({
      extensions: [".ts", ".tsx"],
      failOnWarning: false,
      configType: "flat",
    }),
    new CopyWebpackPlugin({
      patterns: [
        {
          from: path.resolve(__dirname, "./public/static"),
          to: BUILD_PATH,
        },
        {
          from: path.resolve(__dirname, "./public/static/manifest/v3.json"),
          to: `${BUILD_PATH}/manifest.json`,
        },
      ],
    }),
    new HtmlWebPackPlugin({
      template: path.resolve(__dirname, "./public/index.html"),
      chunks: ["index"],
      filename: `${BUILD_PATH}/index.html`,
    }),
    new webpack.DefinePlugin({
      EXPERIMENTAL: env.EXPERIMENTAL,
      AMPLITUDE_KEY: JSON.stringify(env.AMPLITUDE_KEY),
      AMPLITUDE_EXPERIMENT_DEPLOYMENT_KEY: JSON.stringify(
        env.AMPLITUDE_EXPERIMENT_DEPLOYMENT_KEY,
      ),
      SENTRY_KEY: JSON.stringify(env.SENTRY_KEY),
      APP_VERSION: JSON.stringify(packageJson.version),
      BUILD_TYPE: JSON.stringify(env.BUILD_TYPE || "development"),
    }),
    new MiniCssExtractPlugin({
      filename: "[name].min.css",
      chunkFilename: "[name].min.css",
    }),
    new webpack.ProvidePlugin({
      Buffer: ["buffer", "Buffer"],
    }),
    new webpack.ProvidePlugin({
      process: "process/browser",
    }),
    new ForkTsCheckerWebpackPlugin(),
  ],
  stats: DEFAULT_STATS,
});

module.exports.commonConfig = commonConfig;
module.exports.BUILD_PATH = BUILD_PATH;
