import type { Locator, Page } from "@playwright/test";
import { test, expect } from "./test-fixtures";
import { loginToTestAccount } from "./helpers/login";
import { goToSettings } from "./helpers/network";

// Light/dark smoke (freighter-private#18): the UI follows the device color
// scheme, including live changes while the popup is open. Asserts both the
// body class the theming hangs on and a resolved token value, so a broken
// stylesheet cascade fails even if the class flips correctly.

const lilac09 = (page: import("@playwright/test").Page) =>
  page.evaluate(() =>
    getComputedStyle(document.body).getPropertyValue("--sds-clr-lilac-09"),
  );

test("follows the system color scheme, including live changes", async ({
  page,
  extensionId,
}) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto(`chrome-extension://${extensionId}/index.html`);

  await expect(page.locator("body")).toHaveClass(/sds-theme-light/);
  await expect(page.locator("body")).not.toHaveClass(/sds-theme-dark/);
  expect((await lilac09(page)).trim()).toBe("#0050ff");

  // Live change while the page stays open — no reload.
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(page.locator("body")).toHaveClass(/sds-theme-dark/);
  await expect(page.locator("body")).not.toHaveClass(/sds-theme-light/);
  expect((await lilac09(page)).trim()).toBe("#1677ff");

  // And back.
  await page.emulateMedia({ colorScheme: "light" });
  await expect(page.locator("body")).toHaveClass(/sds-theme-light/);
});

// The color painted behind an element: its own background, or the nearest
// ancestor's that isn't transparent.
const backdrop = (locator: Locator) =>
  locator.evaluate((el) => {
    for (let node: Element | null = el; node; node = node.parentElement) {
      const { backgroundColor } = getComputedStyle(node);
      if (backgroundColor !== "rgba(0, 0, 0, 0)") {
        return backgroundColor;
      }
    }
    return "";
  });

const computed = (
  locator: Locator,
  property: "color" | "backgroundColor" | "fill" | "fontWeight",
) => locator.evaluate((el, prop) => getComputedStyle(el)[prop], property);

// Varial pages sit on base-00; sheets floating over them stay on gray-01.
const BASE_00 = { light: "rgb(255, 255, 255)", dark: "rgb(0, 0, 0)" };
const GRAY_01 = { light: "rgb(252, 252, 252)", dark: "rgb(22, 22, 22)" };

test("welcome screen follows the color scheme", async ({
  page,
  extensionId,
}) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto(`chrome-extension://${extensionId}/index.html#/`);

  const welcome = page.locator(".Welcome");
  await welcome.waitFor();

  // A rendered Welcome element resolves to the light text color — a
  // component-level check, not just the body token the first test covers.
  const headingColor = await page
    .getByRole("heading", { name: "Welcome to Varial" })
    .evaluate((el) => getComputedStyle(el).color);
  expect(headingColor).toBe("rgb(23, 23, 23)"); // gray-12 light

  // The page color every view shares, behind the content and in the window
  // margins around it.
  const body = page.locator("body");
  expect(await backdrop(welcome)).toBe(BASE_00.light);
  expect(await backdrop(body)).toBe(BASE_00.light);

  await page.emulateMedia({ colorScheme: "dark" });
  await expect(body).toHaveClass(/sds-theme-dark/);
  expect(await backdrop(welcome)).toBe(BASE_00.dark);
  expect(await backdrop(body)).toBe(BASE_00.dark);
});

// The lock screen and its Forgot password sheet resolve their colors in both
// themes. Expected values are the resolved tokens: gray, red and base from
// SDS's .sds-theme-* blocks, lilac from varialPalette.scss.
const lockScreenColors = async (page: Page) => ({
  heading: await computed(
    page.getByRole("heading", { name: "Welcome back" }),
    "color",
  ),
  logo: await computed(
    page.locator(".UnlockAccount__logo path").first(),
    "fill",
  ),
  page: await backdrop(page.getByTestId("unlock-account")),
});

// The Varial header: a bare X and the title, both in gray-12, no badge. The
// shared sheet header draws every sheet's X in the primary text color, as in
// the Varial frames and mobile's BottomSheetHeader.
const sheetColors = async (page: Page) => ({
  surface: await backdrop(page.getByTestId("forgot-password-sheet")),
  closeColor: await computed(
    page.getByTestId("forgot-password-sheet-close"),
    "color",
  ),
  titleColor: await computed(
    page.getByRole("heading", { name: "Forgot your password?" }),
    "color",
  ),
  resetBackground: await computed(
    page.getByTestId("forgot-password-sheet-reset"),
    "backgroundColor",
  ),
});

// The reset reminder is semibold in the body's color, like mobile: the same
// color as the sheet's first paragraph.
const expectReminderStyle = async (page: Page) => {
  const paragraph = page.locator(".ForgotPasswordSheet__body > div").first();
  const reminder = page.locator(".ForgotPasswordSheet__reminder");
  expect({
    color: await computed(reminder, "color"),
    fontWeight: await computed(reminder, "fontWeight"),
  }).toEqual({
    color: await computed(paragraph, "color"),
    fontWeight: "600",
  });
};

test("lock screen and Forgot password sheet follow the color scheme", async ({
  page,
  extensionId,
  context,
}) => {
  test.slow();
  await page.emulateMedia({ colorScheme: "light" });
  await loginToTestAccount({ page, extensionId, context });
  expect(await backdrop(page.getByTestId("account-view"))).toBe(BASE_00.light);
  await goToSettings(page);
  await page.getByText("Log Out").click();
  await expect(page.getByText("Welcome back")).toBeVisible();

  await expect(page.locator("body")).toHaveClass(/sds-theme-light/);
  expect(await lockScreenColors(page)).toEqual({
    heading: "rgb(23, 23, 23)", // gray-12 light
    logo: "rgb(0, 80, 255)", // lilac-09 light
    page: BASE_00.light,
  });

  // Only open and close the sheet; nothing here presses Reset wallet.
  await page.getByTestId("forgot-password-button").click();
  await expect(page.getByTestId("forgot-password-sheet")).toBeVisible();
  expect(await sheetColors(page)).toEqual({
    surface: GRAY_01.light,
    closeColor: "rgb(23, 23, 23)", // gray-12 light
    titleColor: "rgb(23, 23, 23)", // gray-12 light
    resetBackground: "rgb(229, 72, 77)", // red-09, the destructive button
  });
  await expectReminderStyle(page);

  // Live change with the sheet still open — no reload.
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(page.locator("body")).toHaveClass(/sds-theme-dark/);
  expect(await sheetColors(page)).toEqual({
    surface: GRAY_01.dark,
    closeColor: "rgb(237, 237, 237)", // gray-12 dark
    titleColor: "rgb(237, 237, 237)", // gray-12 dark
    resetBackground: "rgb(229, 72, 77)", // red-09 is the same in both themes
  });
  await expectReminderStyle(page);

  await page.getByTestId("forgot-password-sheet-close").click();
  await expect(page.getByTestId("forgot-password-sheet")).toBeHidden();
  expect(await lockScreenColors(page)).toEqual({
    heading: "rgb(237, 237, 237)", // gray-12 dark
    logo: "rgb(22, 119, 255)", // lilac-09 dark
    page: BASE_00.dark,
  });
});

// Preferences theme picker (freighter-private#38).
test("theme picker pins light/dark, syncs open pages, and returns to system", async ({
  page,
  extensionId,
  context,
}) => {
  test.slow();
  const body = page.locator("body");
  await page.emulateMedia({ colorScheme: "light" });
  await loginToTestAccount({ page, extensionId, context });
  await goToSettings(page);
  await page.getByRole("link", { name: "Preferences" }).click();
  await expect(page.getByTestId("themeOption-system")).toBeChecked();

  // Pin dark while the device is light; a device change must not override it.
  await page.evaluate(() => {
    const w = window as unknown as { viewTransitions: number };
    w.viewTransitions = 0;
    const start = document.startViewTransition.bind(document);
    document.startViewTransition = (update) => {
      w.viewTransitions += 1;
      return start(update);
    };
  });
  await page.getByText("Dark", { exact: true }).click();
  await expect(body).toHaveClass(/sds-theme-dark/);
  await expect(page.getByRole("status")).toHaveText("Theme preference updated");
  expect(
    await page.evaluate(
      () => (window as unknown as { viewTransitions: number }).viewTransitions,
    ),
  ).toBe(1);
  await page.emulateMedia({ colorScheme: "light" });
  await expect(body).toHaveClass(/sds-theme-dark/);

  // Another extension page opened after the change starts in the pinned theme.
  const second = await context.newPage();
  await second.emulateMedia({ colorScheme: "light" });
  await second.goto(`chrome-extension://${extensionId}/index.html`);
  await expect(second.locator("body")).toHaveClass(/sds-theme-dark/);

  // A change in one open page reaches the other without a reload.
  await page.getByText("Light", { exact: true }).click();
  await expect(second.locator("body")).toHaveClass(/sds-theme-light/);

  // Back to system: follows the device again, including live changes.
  await page.getByText("Auto(System)", { exact: true }).click();
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(body).toHaveClass(/sds-theme-dark/);
  await page.emulateMedia({ colorScheme: "light" });
  await expect(body).toHaveClass(/sds-theme-light/);
  await second.close();
});

test("restores a pinned theme from chrome.storage on reload", async ({
  page,
  extensionId,
  context,
}) => {
  await page.emulateMedia({ colorScheme: "light" });
  await loginToTestAccount({ page, extensionId, context });
  await goToSettings(page);
  await page.getByRole("link", { name: "Preferences" }).click();
  await page.getByText("Dark", { exact: true }).click();
  await expect(page.locator("body")).toHaveClass(/sds-theme-dark/);

  await page.reload();
  await expect(page.locator("body")).toHaveClass(/sds-theme-dark/);
});

test("theme radios follow a change made in another open page", async ({
  page,
  extensionId,
  context,
}) => {
  test.slow();
  await page.emulateMedia({ colorScheme: "light" });
  await loginToTestAccount({ page, extensionId, context });
  await goToSettings(page);
  await page.getByRole("link", { name: "Preferences" }).click();

  const second = await context.newPage();
  await second.emulateMedia({ colorScheme: "light" });
  await second.goto(`chrome-extension://${extensionId}/index.html`);
  await goToSettings(second);
  await second.getByRole("link", { name: "Preferences" }).click();
  await expect(second.getByTestId("themeOption-system")).toBeChecked();

  await page.getByText("Dark", { exact: true }).click();
  await expect(second.getByTestId("themeOption-dark")).toBeChecked();

  // This page opened on Auto(System); switching back to it must still work.
  await second.getByText("Auto(System)", { exact: true }).click();
  await expect(second.locator("body")).toHaveClass(/sds-theme-light/);
  await expect(page.getByTestId("themeOption-system")).toBeChecked();
  await second.close();
});

// The first paint, before the app's scripts run: public/static/theme-init.js
// sets html's data-theme from the preference the app mirrors to localStorage,
// before the body is parsed, and index.html paints html in that theme's page
// colour, so opening the popup doesn't flash the other theme. The body has no
// theme class until the app sets one, so it stays transparent over html, also
// once the app's stylesheets have loaded. The app's scripts (and, in one
// variant, its stylesheets) are blocked on the reload, so only index.html,
// theme-init.js and the stylesheets can be setting what's checked.
const FIRST_PAINT_CASES = [
  { preference: "dark", system: "light", theme: "dark" },
  { preference: "light", system: "dark", theme: "light" },
  { preference: "system", system: "dark", theme: "dark" },
  { preference: "system", system: "light", theme: "light" },
] as const;

for (const { preference, system, theme } of FIRST_PAINT_CASES) {
  for (const { blocks, pattern } of [
    { blocks: "scripts and stylesheets", pattern: /\.min\.(js|css)$/ },
    { blocks: "scripts", pattern: /\.min\.js$/ },
  ]) {
    test(`paints the ${theme} theme before the app runs (${preference} preference, ${system} system, ${blocks} blocked)`, async ({
      page,
      extensionId,
    }) => {
      await page.emulateMedia({ colorScheme: system });
      await page.goto(`chrome-extension://${extensionId}/index.html#/`);
      await page.locator(".Welcome").waitFor();

      // Saved as the background saves it; the open page mirrors it.
      await page.evaluate(
        (value) => chrome.storage.local.set({ themePreference: value }),
        preference,
      );
      await expect
        .poll(() =>
          page.evaluate(() => localStorage.getItem("themePreference")),
        )
        .toBe(preference);

      const blocked: string[] = [];
      await page.route(pattern, (route) => {
        blocked.push(route.request().url());
        return route.abort();
      });
      await page.reload();

      expect(blocked.some((url) => url.endsWith("/index.min.js"))).toBe(true);
      expect(blocked.some((url) => url.endsWith("/index.min.css"))).toBe(
        blocks !== "scripts",
      );
      await expect(page.locator("#root")).toBeEmpty();
      const html = page.locator("html");
      await expect(html).toHaveAttribute("data-theme", theme);
      expect(await computed(html, "backgroundColor")).toBe(BASE_00[theme]);
      const body = page.locator("body");
      await expect(body).not.toHaveClass(/sds-theme-/);
      expect(await computed(body, "backgroundColor")).toBe("rgba(0, 0, 0, 0)");
    });
  }
}

// Once the app runs, html's data-theme follows the body class, so the html
// background never shows the other theme around or behind the body.
test("keeps html's theme in step with the body's", async ({
  page,
  extensionId,
}) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto(`chrome-extension://${extensionId}/index.html#/`);
  await page.locator(".Welcome").waitFor();
  const html = page.locator("html");
  const body = page.locator("body");
  await expect(body).toHaveClass(/sds-theme-light/);
  await expect(html).toHaveAttribute("data-theme", "light");

  await page.emulateMedia({ colorScheme: "dark" });
  await expect(body).toHaveClass(/sds-theme-dark/);
  await expect(html).toHaveAttribute("data-theme", "dark");
  expect(await computed(html, "backgroundColor")).toBe(BASE_00.dark);

  // Saved from another page.
  await page.evaluate(() =>
    chrome.storage.local.set({ themePreference: "light" }),
  );
  await expect(body).toHaveClass(/sds-theme-light/);
  await expect(html).toHaveAttribute("data-theme", "light");
  expect(await computed(html, "backgroundColor")).toBe(BASE_00.light);
});
