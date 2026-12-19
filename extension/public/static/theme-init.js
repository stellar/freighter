/* global window, document */
// Applies the extension's theme before the first paint. Loaded synchronously
// from <head> in index.html, before the body is parsed and before the app's
// bundle: an external file, because the extension's CSP forbids inline
// scripts.
//
// Reads the copy of the saved theme preference that the app keeps in
// localStorage (popup/helpers/systemTheme.ts; chrome.storage, the source of
// truth, can only be read asynchronously) and sets the html element's
// data-theme, which index.html's inline style paints the page from. The body
// doesn't exist yet; the app sets its theme class when it starts, and keeps
// both in sync from then on. No copy yet means the app's default, "system".
// On any failure there's no attribute, which paints light, and the app
// applies the theme once it starts, as before.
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
    document.documentElement.setAttribute("data-theme", scheme);
  } catch {
    // No attribute: the page starts light and the app applies the theme.
  }
})();
