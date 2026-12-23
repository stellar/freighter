/**
 * Builds the unpacked extension into extension/build.
 *
 *   node build-config/build.mjs [--watch]
 *
 * Reads PRODUCTION, EXPERIMENTAL, BUILD_TYPE, AMPLITUDE_KEY,
 * AMPLITUDE_EXPERIMENT_DEPLOYMENT_KEY and SENTRY_KEY from the environment.
 */
import { mkdir, readdir, rm } from "node:fs/promises";
import path from "node:path";
import { build, runnerImport } from "vite";

import { verifyBuild } from "./verifyBuild.mjs";

const load = async (file) =>
  (await runnerImport(path.resolve(import.meta.dirname, file))).module;

const { BUILD_PATH, assertRequiredEnv, isProduction } =
  await load("shared.mts");
const { getPopupConfig } = await load("popup.mts");
const { getScriptConfig } = await load("scripts.mts");

const watch = process.argv.includes("--watch");

if (!process.env.CI) {
  assertRequiredEnv();
}

// Empty the directory instead of replacing it, so a browser that has the
// unpacked extension loaded keeps pointing at the same folder.
await mkdir(BUILD_PATH, { recursive: true });
const oldEntries = await readdir(BUILD_PATH);
if (process.env.BUILD_PATH && oldEntries.length > 0) {
  // BUILD_PATH can point anywhere, so only empty a previous build.
  if (!oldEntries.includes("manifest.json")) {
    throw new Error(`${BUILD_PATH} is not empty and is not an extension build`);
  }
}
for (const entry of oldEntries) {
  await rm(path.join(BUILD_PATH, entry), { recursive: true });
}

await Promise.all(
  [
    getPopupConfig({ devServer: false }),
    getScriptConfig("background"),
    getScriptConfig("contentScript"),
  ].map((config) =>
    build({ ...config, build: { ...config.build, watch: watch ? {} : null } }),
  ),
);

if (!watch) {
  await verifyBuild({ buildPath: BUILD_PATH, isProduction });
}
