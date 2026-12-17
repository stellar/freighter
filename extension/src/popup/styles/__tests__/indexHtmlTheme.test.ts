import * as fs from "fs";
import * as path from "path";

/**
 * The popup's first paint, before the app's bundle runs: index.html's inline
 * page background per theme and public/static/theme-init.js, which picks the
 * theme from the preference the app mirrors to localStorage.
 */

const EXTENSION_ROOT = path.join(__dirname, "..", "..", "..", "..");
const INDEX_HTML = fs.readFileSync(
  path.join(EXTENSION_ROOT, "public", "index.html"),
  "utf8",
);
const THEME_INIT = fs.readFileSync(
  path.join(EXTENSION_ROOT, "public", "static", "theme-init.js"),
  "utf8",
);
const SDS_CSS = fs.readFileSync(
  path.join(
    EXTENSION_ROOT,
    "..",
    "node_modules",
    "@stellar",
    "design-system",
    "build",
    "styles.min.css",
  ),
  "utf8",
);
const GLOBAL_SCSS = fs.readFileSync(
  path.join(EXTENSION_ROOT, "src", "popup", "styles", "global.scss"),
  "utf8",
);

const THEMES = ["light", "dark"] as const;

// SDS's value for --sds-clr-base-00 in a theme.
const sdsBase00 = (theme: (typeof THEMES)[number]) => {
  const values = [
    ...SDS_CSS.matchAll(
      new RegExp(
        `\\.sds-theme-${theme}\\s*\\{[^}]*--sds-clr-base-00:([^;}]+)`,
        "g",
      ),
    ),
  ].map((m) => m[1].trim().toLowerCase());
  return [...new Set(values)];
};

describe("index.html first paint", () => {
  it("paints the body with the colour the app's page background resolves to, per theme", () => {
    // global.scss paints the themed body with base-00.
    expect(GLOBAL_SCSS).toMatch(
      /&\.sds-theme-light,\s*&\.sds-theme-dark\s*\{\s*background-color:\s*var\(--sds-clr-base-00\);/,
    );
    THEMES.forEach((theme) => {
      const sdsValues = sdsBase00(theme);
      expect(sdsValues).toHaveLength(1);

      const rule = INDEX_HTML.match(
        new RegExp(`body\\.sds-theme-${theme}\\s*\\{([^}]*)\\}`),
      );
      expect(rule).not.toBeNull();
      expect(rule![1]).toMatch(
        new RegExp(`background-color:\\s*${sdsValues[0]};`, "i"),
      );
      expect(rule![1]).toMatch(new RegExp(`color-scheme:\\s*${theme};`));
    });
  });

  it("loads theme-init.js synchronously as the body's first element", () => {
    const doc = new DOMParser().parseFromString(INDEX_HTML, "text/html");
    const first = doc.body.firstElementChild as HTMLScriptElement;

    expect(first.tagName).toBe("SCRIPT");
    expect(first.getAttribute("src")).toBe("theme-init.js");
    expect(first.hasAttribute("defer")).toBe(false);
    expect(first.hasAttribute("async")).toBe(false);
    expect(doc.body.className).toBe("sds-theme-light");
  });
});

describe("theme-init.js", () => {
  const runThemeInit = () => {
    // eslint-disable-next-line no-new-func, @typescript-eslint/no-implied-eval
    new Function(THEME_INIT)();
  };
  const mockSystemDark = (prefersDark: boolean) => {
    window.matchMedia = jest.fn().mockImplementation((query: string) => ({
      matches: query === "(prefers-color-scheme: dark)" && prefersDark,
    }));
  };
  const bodyClasses = () => [...document.body.classList].sort();

  beforeEach(() => {
    document.body.className = "sds-theme-light other";
  });

  afterEach(() => {
    localStorage.clear();
    document.body.className = "";
  });

  it("reads the key the app mirrors the preference under", () => {
    expect(THEME_INIT).toContain('getItem("themePreference")');
  });

  it("applies pinned dark on a light system", () => {
    localStorage.setItem("themePreference", "dark");
    mockSystemDark(false);
    runThemeInit();
    expect(bodyClasses()).toEqual(["other", "sds-theme-dark"]);
  });

  it("applies pinned light on a dark system", () => {
    localStorage.setItem("themePreference", "light");
    mockSystemDark(true);
    runThemeInit();
    expect(bodyClasses()).toEqual(["other", "sds-theme-light"]);
  });

  it("resolves system through prefers-color-scheme", () => {
    localStorage.setItem("themePreference", "system");
    mockSystemDark(true);
    runThemeInit();
    expect(bodyClasses()).toEqual(["other", "sds-theme-dark"]);
  });

  it("treats no mirrored preference as the default, system", () => {
    mockSystemDark(true);
    runThemeInit();
    expect(bodyClasses()).toEqual(["other", "sds-theme-dark"]);
  });

  it("keeps the shipped class for an unknown value", () => {
    localStorage.setItem("themePreference", "sepia");
    mockSystemDark(true);
    runThemeInit();
    expect(bodyClasses()).toEqual(["other", "sds-theme-light"]);
  });

  it("keeps the shipped class when localStorage can't be read", () => {
    (localStorage.getItem as jest.Mock).mockImplementationOnce(() => {
      throw new Error("denied");
    });
    mockSystemDark(true);

    expect(runThemeInit).not.toThrow();
    expect(bodyClasses()).toEqual(["other", "sds-theme-light"]);
  });
});
