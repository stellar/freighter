import { readFile, readdir, stat } from "node:fs/promises";
import path from "node:path";
import { parseAst } from "vite";

const REQUIRED_FILES = [
  "index.html",
  "manifest.json",
  "background.min.js",
  "contentScript.min.js",
  "images",
  "beta_images",
];
const CLASSIC_SCRIPTS = ["background.min.js", "contentScript.min.js"];

// Firefox's add-on store rejects larger files.
const MAX_FILE_SIZE = 4 * 1024 * 1024;

// Assembled so the literal host never lands in a shipped file.
const BLOCKED_HOSTS = [["cdn", "amplitude", "com"].join(".")];

const BUILD_CONSTANTS = new Set([
  "DEV_SERVER",
  "DEV_SERVER_URL",
  "DEV_EXTENSION",
  "EXPERIMENTAL",
  "APP_VERSION",
  "BUILD_TYPE",
  "SENTRY_KEY",
  "AMPLITUDE_KEY",
  "AMPLITUDE_EXPERIMENT_DEPLOYMENT_KEY",
]);

const MODULE_SYNTAX = new Set([
  "ImportDeclaration",
  "ImportExpression",
  "ExportAllDeclaration",
  "ExportDefaultDeclaration",
  "ExportNamedDeclaration",
]);

/** Collects module syntax and references to constants that were not replaced. */
const inspectScript = (code) => {
  const moduleSyntax = new Set();
  const constants = new Set();
  const stack = [parseAst(code)];

  while (stack.length > 0) {
    const node = stack.pop();
    if (MODULE_SYNTAX.has(node.type)) {
      moduleSyntax.add(node.type);
    }
    if (node.type === "Identifier" && BUILD_CONSTANTS.has(node.name)) {
      constants.add(node.name);
    }
    for (const [key, value] of Object.entries(node)) {
      // `a.NAME` and `{ NAME: 1 }` name a property, not the constant.
      const isPropertyName =
        (key === "property" || key === "key") && !node.computed;
      if (isPropertyName || value === null || typeof value !== "object") {
        continue;
      }
      stack.push(...[value].flat().filter((child) => child?.type));
    }
  }

  return { moduleSyntax: [...moduleSyntax], constants: [...constants] };
};

/** Throws when the output would break in the browser or be rejected in review. */
export const verifyBuild = async ({ buildPath, isProduction }) => {
  const problems = [];
  const files = (await readdir(buildPath, { recursive: true })).sort();

  for (const required of REQUIRED_FILES) {
    if (!files.includes(required)) {
      problems.push(`${required} is missing`);
    }
  }

  for (const file of files.filter((name) =>
    /\.(js|css|html|map)$/.test(name),
  )) {
    const filePath = path.join(buildPath, file);
    const text = await readFile(filePath, "utf8");

    for (const host of BLOCKED_HOSTS.filter((value) => text.includes(value))) {
      problems.push(`${file} references ${host} (remotely hosted code)`);
    }

    if (!file.endsWith(".js")) {
      continue;
    }
    const { moduleSyntax, constants } = inspectScript(text);
    if (CLASSIC_SCRIPTS.includes(file) && moduleSyntax.length > 0) {
      problems.push(`${file} must be a classic script: ${moduleSyntax}`);
    }
    if (constants.length > 0) {
      problems.push(`${file} has unreplaced constants: ${constants}`);
    }
    // Only production builds are minified and submitted to the stores.
    const { size } = await stat(filePath);
    if (isProduction && size > MAX_FILE_SIZE) {
      problems.push(`${file} is ${size} bytes, over the 4 MiB limit`);
    }
  }

  if (problems.length > 0) {
    throw new Error(
      `Build verification failed:\n${problems.map((p) => `  - ${p}`).join("\n")}`,
    );
  }
};
