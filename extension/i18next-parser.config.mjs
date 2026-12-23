/** Extracts t() keys into src/popup/locales. Run `yarn translations:extract`. */
export default {
  input: [
    "src/**/*.{ts,tsx}",
    "!src/**/*.test.{ts,tsx}",
    "!src/**/__tests__/**",
  ],
  output: "src/popup/locales/$LOCALE/$NAMESPACE.json",
  locales: ["en", "pt"],
  defaultNamespace: "translation",
  // A new key starts out as its own text; "" would render a blank label.
  defaultValue: (_locale, _namespace, key) => key,
  createOldCatalogs: false,
  keepRemoved: true,
  sort: true,
  // Keys are plain sentences, so "." and ": " are not separators.
  keySeparator: false,
  namespaceSeparator: false,
};
