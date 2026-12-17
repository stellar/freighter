/* global window, document */
// Applies the extension's theme before the first paint. Loaded as the first
// child of <body> in index.html, before the app's bundle: an external file,
// because the extension's CSP forbids inline scripts.
//
// Reads the copy of the saved theme preference that the app keeps in
// localStorage (popup/helpers/systemTheme.ts; chrome.storage, the source of
// truth, can only be read asynchronously) and sets the body's theme class the
// way the app would. No copy yet means the app's default, "system". On any
// failure the body keeps the class index.html ships, and the app applies the
// theme once it starts, as before.
(function applyThemeBeforePaint() {
  try {
    // Same key as THEME_PREFERENCE_ID.
    var preference = window.localStorage.getItem("themePreference") || "system";
    var scheme;
    if (preference === "light" || preference === "dark") {
      scheme = preference;
    } else if (preference === "system") {
      scheme =
        window.matchMedia &&
        window.matchMedia("(prefers-color-scheme: dark)").matches
          ? "dark"
          : "light";
    } else {
      return;
    }
    document.body.classList.remove("sds-theme-dark", "sds-theme-light");
    document.body.classList.add("sds-theme-" + scheme);
  } catch {
    // Leave the default class; the app applies the theme when it starts.
  }
})();
