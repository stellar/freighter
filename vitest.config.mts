import path from "node:path";
import { defineConfig } from "vitest/config";

import { sourceAliases } from "./extension/build-config/shared.mts";

const root = import.meta.dirname;
const exclude = [
  "**/node_modules/**",
  "**/build/**",
  "**/.claude/**",
  "extension/e2e-tests/**",
];

export default defineConfig({
  test: {
    projects: [
      {
        resolve: {
          alias: [
            // `main` imports stylesheets the package does not publish.
            {
              find: /^@stellar\/design-system$/,
              replacement: path.resolve(
                root,
                "node_modules/@stellar/design-system/build/index.esm.js",
              ),
            },
            {
              find: /^.+\.(jpe?g|png|gif|webp|svg|woff2?|ttf|eot)(\?react)?$/,
              replacement: path.resolve(root, "config/vitest/fileMock.ts"),
            },
            // Last: only the first matching alias applies.
            ...sourceAliases,
          ],
        },
        test: {
          name: "jsdom",
          globals: true,
          environment: "jsdom",
          environmentOptions: { jsdom: { url: "http://localhost" } },
          setupFiles: ["config/vitest/setup.tsx"],
          // Vitest 5 defaults to true, which wipes calls made while a module
          // loads. Tests here clear their own mocks.
          clearMocks: false,
          include: [
            "{extension,@shared,@stellar,config}/**/*.test.{js,jsx,ts,tsx}",
          ],
          exclude,
        },
      },
      {
        // The published SDK has to load and exit cleanly outside a browser.
        test: {
          name: "node",
          globals: true,
          environment: "node",
          include: ["testNodeCompat.js"],
          exclude,
        },
      },
    ],
  },
});
