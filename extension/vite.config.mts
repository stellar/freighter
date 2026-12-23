import { defineConfig } from "vite";

import { getPopupConfig } from "./build-config/popup.mts";
import { assertRequiredEnv } from "./build-config/shared.mts";

// Dev server for the popup. build-config/build.mjs builds the extension.
export default defineConfig(() => {
  assertRequiredEnv();
  return getPopupConfig({ devServer: true });
});
