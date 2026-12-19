import * as fs from "fs";
import * as path from "path";

/**
 * The popup's first paint, before the app's bundle runs: index.html's inline
 * page background per theme, keyed to the html element's data-theme, and
 * public/static/theme-init.js, which sets it from the preference the app
 * mirrors to localStorage.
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
  const inlineStyles = () => {
    const doc = new DOMParser().parseFromString(INDEX_HTML, "text/html");
    return [...doc.head.querySelectorAll("style")]
      .map((el) => el.textContent ?? "")
      .join("\n");
  };
  // The declarations of the rule whose selector list is exactly `selector`.
  const ruleFor = (css: string, selector: string) => {
    // Selectors stop at the previous rule or at-rule (`;`), e.g. an @import.
    const rules = [...css.matchAll(/([^{};]+)\{([^}]*)\}/g)];
    const rule = rules.find(([, selectors]) =>
      selectors
        .split(",")
        .map((part) => part.trim())
        .includes(selector),
    );
    return rule?.[2];
  };

  it("paints the page with the colour the app's page background resolves to, per theme", () => {
    // global.scss paints the themed body with base-00.
    expect(GLOBAL_SCSS).toMatch(
      /&\.sds-theme-light,\s*&\.sds-theme-dark\s*\{\s*background-color:\s*var\(--sds-clr-base-00\);/,
    );
    const css = inlineStyles();
    THEMES.forEach((theme) => {
      const sdsValues = sdsBase00(theme);
      expect(sdsValues).toHaveLength(1);

      const rule = ruleFor(css, `html[data-theme="${theme}"]`);
      expect(rule).toBeDefined();
      expect(rule).toMatch(
        new RegExp(`background-color:\\s*${sdsValues[0]};`, "i"),
      );
      expect(rule).toMatch(new RegExp(`color-scheme:\\s*${theme};`));
    });
  });

  it("paints light when theme-init.js set no theme", () => {
    const rule = ruleFor(inlineStyles(), "html");
    expect(rule).toBeDefined();
    expect(rule).toMatch(
      new RegExp(`background-color:\\s*${sdsBase00("light")[0]};`, "i"),
    );
    expect(rule).toMatch(/color-scheme:\s*light;/);
  });

  it("leaves the body unthemed until the app sets its class", () => {
    const doc = new DOMParser().parseFromString(INDEX_HTML, "text/html");
    // A shipped class would let global.scss paint the body in that theme
    // over the html background once the stylesheets load.
    expect(doc.body.className).toBe("");
    expect(inlineStyles()).not.toMatch(/\bbody\b/);
  });

  it("loads theme-init.js synchronously in the head, ahead of any stylesheet", () => {
    const doc = new DOMParser().parseFromString(INDEX_HTML, "text/html");
    const scripts = [...doc.querySelectorAll("script")];

    expect(scripts).toHaveLength(1);
    const [script] = scripts;
    expect(script.getAttribute("src")).toBe("theme-init.js");
    expect(script.parentElement).toBe(doc.head);
    expect(script.hasAttribute("defer")).toBe(false);
    expect(script.hasAttribute("async")).toBe(false);
    expect(script.hasAttribute("type")).toBe(false);
    // A pending stylesheet (the font @imports) would hold the script back.
    const first = doc.head.querySelector("script, style, link");
    expect(first).toBe(script);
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
  const htmlTheme = () => document.documentElement.getAttribute("data-theme");

  afterEach(() => {
    localStorage.clear();
    document.documentElement.removeAttribute("data-theme");
  });

  it("reads the key the app mirrors the preference under", () => {
    expect(THEME_INIT).toContain('getItem("themePreference")');
  });

  it("applies pinned dark on a light system", () => {
    localStorage.setItem("themePreference", "dark");
    mockSystemDark(false);
    runThemeInit();
    expect(htmlTheme()).toBe("dark");
  });

  it("applies pinned light on a dark system", () => {
    localStorage.setItem("themePreference", "light");
    mockSystemDark(true);
    runThemeInit();
    expect(htmlTheme()).toBe("light");
  });

  it("resolves system through prefers-color-scheme", () => {
    localStorage.setItem("themePreference", "system");
    mockSystemDark(true);
    runThemeInit();
    expect(htmlTheme()).toBe("dark");
  });

  it("treats no mirrored preference as the default, system", () => {
    mockSystemDark(true);
    runThemeInit();
    expect(htmlTheme()).toBe("dark");
  });

  it("sets no theme for an unknown value", () => {
    localStorage.setItem("themePreference", "sepia");
    mockSystemDark(true);
    runThemeInit();
    expect(htmlTheme()).toBeNull();
  });

  it("sets no theme when localStorage can't be read", () => {
    (localStorage.getItem as jest.Mock).mockImplementationOnce(() => {
      throw new Error("denied");
    });
    mockSystemDark(true);

    expect(runThemeInit).not.toThrow();
    expect(htmlTheme()).toBeNull();
  });
});
