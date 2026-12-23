import { cp } from "node:fs/promises";
import path from "node:path";
import tailwindcss from "@tailwindcss/vite";
import { sentryVitePlugin } from "@sentry/vite-plugin";
import react from "@vitejs/plugin-react";
import { mergeConfig, type Plugin, type InlineConfig } from "vite";
import svgr from "vite-plugin-svgr";

import {
  APP_VERSION,
  BUILD_PATH,
  DEV_SERVER_PORT,
  EXTENSION_ROOT,
  REPO_ROOT,
  getBaseConfig,
} from "./shared.mts";

// Firefox's add-on store rejects files over 4 MiB. This is the size before
// minification at which Rolldown starts a new chunk, so it leaves headroom.
const MAX_CHUNK_SIZE = 3_000_000;

const writeManifest = (): Plugin => ({
  name: "freighter:manifest",
  apply: "build",
  closeBundle: () =>
    cp(
      path.resolve(EXTENSION_ROOT, "public/static/manifest/v3.json"),
      path.resolve(BUILD_PATH, "manifest.json"),
    ),
});

export const sentryPlugin = () =>
  sentryVitePlugin({
    org: process.env.SENTRY_ORG,
    project: process.env.SENTRY_PROJECT,
    authToken: process.env.SENTRY_AUTH_TOKEN,
    release: { name: `freighter@${APP_VERSION}` },
  });

/** The popup page: index.html, its chunks, and the static files. */
export const getPopupConfig = ({
  devServer,
}: {
  devServer: boolean;
}): InlineConfig =>
  mergeConfig(getBaseConfig({ devServer }), {
    base: "./",
    publicDir: "public/static",
    plugins: [
      react(),
      tailwindcss(),
      svgr({
        svgrOptions: {
          plugins: ["@svgr/plugin-svgo", "@svgr/plugin-jsx"],
          svgoConfig: {
            plugins: [
              // svgo's preset-default strips viewBox; without it an inline
              // svg can't scale, so CSS-resized icons render clipped.
              {
                name: "preset-default",
                params: { overrides: { removeViewBox: false } },
              },
              // Without prefixIds, minified ids ("a", "b", …) collide across
              // inline svgs on a page and url(#...) resolves to another icon.
              "prefixIds",
            ],
          },
        },
      }),
      writeManifest(),
      ...(devServer ? [] : [sentryPlugin()]),
    ],
    resolve: {
      // The dev server serves the popup as a plain web page with no extension
      // runtime, so `browser.*` has to resolve to no-ops.
      alias: devServer
        ? [
            {
              find: /^webextension-polyfill$/,
              replacement: path.resolve(
                REPO_ROOT,
                "config/shims/webextension-polyfill.ts",
              ),
            },
          ]
        : [],
    },
    server: { port: DEV_SERVER_PORT, strictPort: true },
    build: {
      modulePreload: { polyfill: false },
      rolldownOptions: {
        input: { index: path.resolve(EXTENSION_ROOT, "index.html") },
        output: {
          entryFileNames: "[name].min.js",
          chunkFileNames: "[name].[hash].min.js",
          assetFileNames: ({ names }: { names: string[] }) =>
            names.some((name) => /\.(woff2?|ttf|eot)$/.test(name))
              ? "fonts/[hash][extname]"
              : names.some((name) => name.endsWith(".css"))
                ? "[name].min[extname]"
                : "[hash][extname]",
          // The vendor chunks import each other. Without this, one runs before
          // the other has defined its modules and the popup stays blank.
          strictExecutionOrder: true,
          codeSplitting: {
            groups: [
              {
                name: "vendor",
                test: /[\\/]node_modules[\\/]/,
                maxSize: MAX_CHUNK_SIZE,
              },
            ],
          },
        },
      },
    },
  } satisfies InlineConfig);
