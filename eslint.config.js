import js from "@eslint/js";
import ts from "@typescript-eslint/eslint-plugin";
import tsParser from "@typescript-eslint/parser";
import react from "eslint-plugin-react";
import reactHooks from "eslint-plugin-react-hooks";
import jsxA11y from "eslint-plugin-jsx-a11y";
import importPlugin from "eslint-plugin-import";
import eslintPluginPrettierRecommended from "eslint-plugin-prettier/recommended";
import globals from "globals";
import assetIdentity from "./config/eslint-plugin-asset-identity/index.mjs";

export default [
  js.configs.recommended,
  {
    ignores: [
      "node_modules/",
      "/test-results/",
      "/playwright-report/",
      "/build/",
      "/config/",
      "**/.github/**/*",
      "**/__tests__/**/*",
      "**/build/**/*",
      "**/e2e-tests/**/*",
      "**/.docusaurus/**/*",
      "**/testNodeCompat.js",
      "**/prettier.config.js",
    ],
  },
  {
    files: ["**/*.ts", "**/*.tsx"],
    languageOptions: {
      ecmaVersion: "latest",
      sourceType: "module",
      parser: tsParser,
      parserOptions: {
        ecmaFeatures: { jsx: true },
      },
      globals: {
        ...globals.browser,
        ...globals.node,
        RequestInit: "readonly",
        PointerEventInit: "readonly",
        chrome: "readonly",
        __PACKAGE_VERSION__: "readonly",
      },
    },
    plugins: {
      "@typescript-eslint": ts,
      react,
      "react-hooks": reactHooks,
      "jsx-a11y": jsxA11y,
      import: importPlugin,
      eslintPluginPrettierRecommended,
      "asset-identity": assetIdentity,
    },
    settings: {
      react: { version: "detect" },
      "import/resolver": {
        typescript: {
          project: ["./tsconfig.json", "./extension/tsconfig.json"],
        },
      },
    },
    rules: {
      // TypeScript Rules
      "no-unused-vars": "off",
      "@typescript-eslint/no-unused-vars": "off",
      "@typescript-eslint/explicit-module-boundary-types": "off",

      "no-prototype-builtins": "off",
      "no-unused-disable": "off",
      "jsx-a11y/no-autofocus": "off",

      // React Rules
      "react/prop-types": "off",
      "react/react-in-jsx-scope": "off",

      // Hooks Rules
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "warn",

      // Import Rules
      "import/no-unresolved": "warn",

      semi: ["error", "always"],
      "no-unsafe-optional-chaining": "off",

      // Newly added to eslint's `recommended` set in ESLint 10. Kept off here to
      // preserve the pre-upgrade lint baseline; adopting them (and fixing the
      // ~42 existing violations) is tracked as a separate follow-up.
      "no-useless-assignment": "off",
      "preserve-caught-error": "off",

      "asset-identity/no-asset-code-comparison": "error",
    },
  },
  {
    files: [
      "**/*.test.{ts,tsx}",
      "**/__testHelpers__/**/*.{ts,tsx}",
      "**/test-helpers.ts",
    ],
    languageOptions: { globals: globals.vitest },
  },
  {
    files: ["@shared/helpers/assetIdentity.ts"],
    rules: {
      "asset-identity/no-asset-code-comparison": "off",
    },
  },
];
