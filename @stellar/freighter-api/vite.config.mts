import { readFileSync } from "node:fs";
import path from "node:path";
import { defineConfig } from "vite";

const resolvePath = (file: string) => path.resolve(import.meta.dirname, file);

const { version } = JSON.parse(
  readFileSync(resolvePath("./package.json"), "utf8"),
) as { version: string };

export default defineConfig(({ mode }) => {
  const isDev = mode === "development";

  return {
    publicDir: false,
    define: {
      DEV_SERVER: JSON.stringify(isDev),
      DEV_SERVER_URL: JSON.stringify(""),
      DEV_EXTENSION: JSON.stringify(isDev),
      __PACKAGE_VERSION__: JSON.stringify(version),
    },
    resolve: {
      alias: [
        { find: /^@shared\//, replacement: `${resolvePath("../../@shared")}/` },
        {
          find: /^webextension-polyfill$/,
          replacement: resolvePath(
            "../../config/shims/webextension-polyfill.ts",
          ),
        },
      ],
    },
    build: {
      outDir: "build",
      sourcemap: true,
      target: "es2019",
      lib: {
        entry: resolvePath("./src/index.ts"),
        name: "freighterApi",
        formats: ["umd"],
        fileName: () => "index.min.js",
      },
      rolldownOptions: { output: { exports: "named" } },
    },
  };
});
