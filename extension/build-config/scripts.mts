import path from "node:path";
import { mergeConfig, type InlineConfig } from "vite";

import { EXTENSION_ROOT, getBaseConfig } from "./shared.mts";
import { sentryPlugin } from "./popup.mts";

export type ScriptName = "background" | "contentScript";

/**
 * The background and content script. The manifest loads both as classic
 * scripts by fixed name, so each is one self-contained IIFE: no imports, no
 * chunks, no hash.
 */
export const getScriptConfig = (name: ScriptName): InlineConfig =>
  mergeConfig(getBaseConfig({ devServer: false }), {
    publicDir: false,
    plugins: [sentryPlugin()],
    build: {
      // The preload helper touches `document`, which a service worker lacks.
      modulePreload: false,
      rolldownOptions: {
        input: {
          [name]: path.resolve(EXTENSION_ROOT, `public/${name}.ts`),
        },
        output: {
          format: "iife",
          codeSplitting: false,
          entryFileNames: "[name].min.js",
        },
      },
    },
  } satisfies InlineConfig);
