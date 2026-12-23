/**
 * Rewrites Jest test files for Vitest. Safe to run again on migrated files, so
 * branches opened before the switch can run it after rebasing:
 *
 *   node scripts/codemods/jest-to-vitest.mjs [file ...]
 *
 * With no arguments it covers every tracked or new test file. Anything it
 * cannot rewrite safely is printed as "manual".
 */
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import ts from "typescript";

/** Vitest awaits all of these callbacks, including describe. */
const TEST_CALLBACKS = new Set([
  "describe",
  "it",
  "test",
  "beforeEach",
  "afterEach",
  "beforeAll",
  "afterAll",
]);
/**
 * Packages our code uses through their default export only. Jest let a mock's
 * plain return value stand in for it; Vitest wants a `default` key.
 */
const DEFAULT_EXPORT_PACKAGES = new Set([
  "webextension-polyfill",
  "stellar-hd-wallet",
  "@ledgerhq/hw-app-str",
  "@ledgerhq/hw-transport-webhid",
]);
const MOCK_CALLS = new Set(["mock", "doMock"]);
const RENAMED = {
  requireActual: "importActual",
  // A plain import returns whatever vi.mock registered for the module.
  requireMock: null,
  isolateModulesAsync: null,
};
const TYPES = {
  Mock: "Mock",
  SpyInstance: "MockInstance",
  MockedFunction: "MockedFunction",
  Mocked: "Mocked",
  MockedClass: "MockedClass",
};

const isFunction = (node) =>
  ts.isArrowFunction(node) ||
  ts.isFunctionExpression(node) ||
  ts.isFunctionDeclaration(node) ||
  ts.isMethodDeclaration(node);

const isJestMember = (node, names) =>
  ts.isPropertyAccessExpression(node) &&
  ts.isIdentifier(node.expression) &&
  (node.expression.text === "jest" || node.expression.text === "vi") &&
  (!names || names.has(node.name.text));

/** The name a callback is passed to: it, it.each(...), describe, jest.mock. */
const calleeName = (call) => {
  let callee = call.expression;
  while (ts.isCallExpression(callee) || ts.isTaggedTemplateExpression(callee)) {
    callee = ts.isCallExpression(callee) ? callee.expression : callee.tag;
  }
  if (isJestMember(callee, MOCK_CALLS)) {
    return "mock-factory";
  }
  while (ts.isPropertyAccessExpression(callee)) {
    callee = callee.expression;
  }
  return ts.isIdentifier(callee) ? callee.text : "";
};

const migrate = (file) => {
  const text = readFileSync(file, "utf8");
  const isTs = /\.tsx?$/.test(file);
  const source = ts.createSourceFile(
    file,
    text,
    ts.ScriptTarget.Latest,
    true,
    /x$/.test(file) || !isTs ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const edits = [];
  const manual = [];
  const asyncFunctions = new Set();
  const vitestTypes = new Set();
  /** isolateModules callbacks whose body moves into the calling function. */
  const unwrapped = new Set();

  const namespaces = new Set(
    source.statements
      .filter(ts.isImportDeclaration)
      .map((statement) => statement.importClause?.namedBindings)
      .filter((bindings) => bindings && ts.isNamespaceImport(bindings))
      .map((bindings) => bindings.name.text),
  );

  const replace = (node, value) =>
    edits.push({ start: node.getStart(source), end: node.getEnd(), value });
  const insert = (position, value) =>
    edits.push({ start: position, end: position, value });
  const report = (node, reason) => {
    const { line } = source.getLineAndCharacterOfPosition(node.getStart());
    manual.push(`${file}:${line + 1} ${reason}`);
  };

  /** Makes `await` legal at `node`, or returns false when callers would break. */
  const allowAwait = (node) => {
    let current = node.parent;
    while (current && (!isFunction(current) || unwrapped.has(current))) {
      current = current.parent;
    }
    if (!current) {
      return true;
    }
    if (current.modifiers?.some((m) => m.kind === ts.SyntaxKind.AsyncKeyword)) {
      return true;
    }
    const call = current.parent;
    const name =
      call && ts.isCallExpression(call) && call.arguments.includes(current)
        ? calleeName(call)
        : "";
    if (name !== "mock-factory" && !TEST_CALLBACKS.has(name)) {
      return false;
    }
    if (!asyncFunctions.has(current)) {
      asyncFunctions.add(current);
      insert(current.getStart(source), "async ");
    }
    return true;
  };

  const awaited = (call, importer, reason) => {
    if (!allowAwait(call)) {
      report(call, reason);
      return;
    }
    const [specifier] = call.arguments;
    const typeArgument =
      importer !== "import" && isTs && ts.isStringLiteral(specifier)
        ? (call.typeArguments?.[0].getText(source) ??
          `typeof import(${specifier.getText(source)})`)
        : "";
    const generic = typeArgument ? `<${typeArgument}>` : "";
    // Only the callee and its brackets change, so nested edits stay valid.
    edits.push({
      start: call.getStart(source),
      end: specifier.getStart(source),
      value: `(await ${importer}${generic}(`,
    });
    insert(call.getEnd(), ")");
  };

  /** jest.mock factories: the module object must list `default` explicitly. */
  const checkFactory = (call) => {
    const factory = call.arguments[1];
    if (!factory || !isFunction(factory)) {
      return;
    }
    let returned = factory.body;
    if (ts.isBlock(returned)) {
      returned = returned.statements.findLast(ts.isReturnStatement)?.expression;
    }
    while (returned && ts.isParenthesizedExpression(returned)) {
      returned = returned.expression;
    }
    if (!returned) {
      return;
    }
    const isModuleFunction =
      isFunction(returned) ||
      (ts.isCallExpression(returned) &&
        isJestMember(returned.expression, new Set(["fn"])));
    const [specifier] = call.arguments;
    const lacksDefault =
      ts.isStringLiteral(specifier) &&
      DEFAULT_EXPORT_PACKAGES.has(specifier.text) &&
      !(
        ts.isObjectLiteralExpression(returned) &&
        returned.properties.some((p) => p.name?.getText(source) === "default")
      );
    if (isModuleFunction || lacksDefault) {
      const wrap = returned === factory.body;
      insert(returned.getStart(source), wrap ? "({ default: " : "{ default: ");
      insert(returned.getEnd(), wrap ? " })" : " }");
    }
  };

  /**
   * Vitest runs a function returned from beforeEach as cleanup, and mock
   * methods return the mock: `beforeEach(() => mock.mockReset())` would call it.
   */
  const checkHook = (call) => {
    const [hook] = call.arguments;
    if (
      /^before(Each|All)$/.test(calleeName(call)) &&
      hook &&
      ts.isArrowFunction(hook) &&
      ts.isCallExpression(hook.body) &&
      ts.isPropertyAccessExpression(hook.body.expression) &&
      hook.body.expression.name.text.startsWith("mock")
    ) {
      insert(hook.body.getStart(source), "{ ");
      insert(hook.body.getEnd(), "; }");
    }
  };

  /** Vitest has no %p in it.each titles. */
  const checkEachTitle = (call) => {
    const [title] = call.arguments;
    if (
      ts.isCallExpression(call.expression) &&
      ts.isPropertyAccessExpression(call.expression.expression) &&
      call.expression.expression.name.text === "each" &&
      title &&
      ts.isStringLiteralLike(title) &&
      title.getText(source).includes("%p")
    ) {
      replace(title, title.getText(source).replaceAll("%p", "%s"));
    }
  };

  const visit = (node) => {
    if (ts.isCallExpression(node)) {
      checkHook(node);
      checkEachTitle(node);
      if (isJestMember(node.expression)) {
        const method = node.expression.name.text;
        if (MOCK_CALLS.has(method)) {
          checkFactory(node);
        }
        if (node.expression.expression.text === "jest") {
          if (method === "requireActual") {
            awaited(node, "vi.importActual", "requireActual in a sync helper");
            node.arguments.forEach(visit);
            return;
          }
          if (method === "requireMock") {
            awaited(node, "import", "requireMock in a sync helper");
            return;
          }
          if (method === "setTimeout") {
            replace(
              node,
              `vi.setConfig({ testTimeout: ${node.arguments[0].getText(source)} })`,
            );
            return;
          }
          // isolateModules(() => { body }) becomes a reset plus the bare block.
          if (
            method === "isolateModules" &&
            ts.isBlock(node.arguments[0].body)
          ) {
            const { body } = node.arguments[0];
            unwrapped.add(node.arguments[0]);
            edits.push({
              start: node.getStart(source),
              end: body.getStart(source),
              value: "vi.resetModules();\n",
            });
            edits.push({ start: body.getEnd(), end: node.getEnd(), value: "" });
            visit(body);
            return;
          }
          if (method in RENAMED) {
            report(node, `jest.${method}`);
          }
        }
      } else if (
        ts.isIdentifier(node.expression) &&
        node.expression.text === "require" &&
        node.arguments.length === 1
      ) {
        awaited(node, "import", "require() in a sync helper");
        return;
      }
    }

    // `namespace.method = jest.fn()`: ES module exports are read-only.
    if (
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
      ts.isPropertyAccessExpression(node.left) &&
      ts.isIdentifier(node.left.expression) &&
      namespaces.has(node.left.expression.text)
    ) {
      let root = node.right;
      while (
        !(ts.isCallExpression(root) && isJestMember(root.expression)) &&
        (ts.isCallExpression(root) || ts.isPropertyAccessExpression(root))
      ) {
        root = root.expression;
      }
      if (
        ts.isCallExpression(root) &&
        isJestMember(root.expression, new Set(["fn"]))
      ) {
        const target = node.left.expression.text;
        const implementation = root.arguments[0];
        const isBare = root === node.right && !implementation;
        edits.push({
          start: node.getStart(source),
          end: implementation ? implementation.getStart(source) : root.getEnd(),
          value:
            `vi.spyOn(${target}, "${node.left.name.text}")` +
            (implementation ? ".mockImplementation(" : "") +
            (isBare ? ".mockImplementation(() => undefined)" : ""),
        });
        if (implementation) {
          visit(implementation);
        }
        for (let link = node.right; link !== root; link = link.expression) {
          if (ts.isCallExpression(link)) {
            link.arguments.forEach(visit);
          }
        }
        return;
      }
      report(node, "assignment to a module export");
    }

    // `jest.Mock` in a type position.
    if (
      ts.isQualifiedName(node) &&
      ts.isIdentifier(node.left) &&
      node.left.text === "jest"
    ) {
      const name = TYPES[node.right.text];
      if (name) {
        vitestTypes.add(name);
        replace(node, name);
      } else {
        report(node, `jest.${node.right.text} type`);
      }
      return;
    }

    if (
      ts.isIdentifier(node) &&
      node.text === "jest" &&
      ts.isPropertyAccessExpression(node.parent) &&
      node.parent.expression === node
    ) {
      replace(node, "vi");
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(source);

  hoistMockVariables({ source, insert });

  if (vitestTypes.size > 0) {
    const names = [...vitestTypes].sort().join(", ");
    insert(
      source.statements[0].getStart(source),
      `import type { ${names} } from "vitest";\n`,
    );
  }

  if (edits.length > 0) {
    // Apply from the end. At one position, later inserts land outside.
    const ordered = edits
      .map((edit, index) => ({ ...edit, index }))
      .sort((a, b) => b.start - a.start || b.end - a.end || a.index - b.index);
    let output = text;
    for (const { start, end, value } of ordered) {
      output = output.slice(0, start) + value + output.slice(end);
    }
    writeFileSync(file, output);
  }
  return { changed: edits.length > 0, manual };
};

/**
 * vi.mock factories run before the file's own statements, so constants they
 * read have to be created in vi.hoisted. babel-plugin-jest-hoist did this for
 * `mock*` constants with side-effect-free values.
 */
const hoistMockVariables = ({ source, insert }) => {
  const constants = new Map();
  for (const statement of source.statements) {
    if (ts.isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) {
        if (ts.isIdentifier(declaration.name) && declaration.initializer) {
          constants.set(declaration.name.text, declaration.initializer);
        }
      }
    }
  }

  const identifiersIn = (node, found = new Set()) => {
    if (
      ts.isIdentifier(node) &&
      !(
        ts.isPropertyAccessExpression(node.parent) && node.parent.name === node
      ) &&
      !(ts.isPropertyAssignment(node.parent) && node.parent.name === node)
    ) {
      found.add(node.text);
    }
    ts.forEachChild(node, (child) => void identifiersIn(child, found));
    return found;
  };

  const isHoisted = (node) =>
    ts.isCallExpression(node) &&
    isJestMember(node.expression, new Set(["hoisted"]));
  const isPure = (node) => {
    if (
      ts.isStringLiteral(node) ||
      ts.isNumericLiteral(node) ||
      ts.isNoSubstitutionTemplateLiteral(node) ||
      [
        ts.SyntaxKind.TrueKeyword,
        ts.SyntaxKind.FalseKeyword,
        ts.SyntaxKind.NullKeyword,
      ].includes(node.kind)
    ) {
      return true;
    }
    if (ts.isAsExpression(node) || ts.isParenthesizedExpression(node)) {
      return isPure(node.expression);
    }
    if (ts.isObjectLiteralExpression(node)) {
      return node.properties.every(
        (p) => ts.isPropertyAssignment(p) && isPure(p.initializer),
      );
    }
    if (ts.isArrayLiteralExpression(node)) {
      return node.elements.every(isPure);
    }
    // jest.fn(), jest.fn(() => 1), jest.fn().mockResolvedValue({})
    if (ts.isCallExpression(node)) {
      const callee = node.expression;
      return (
        (isJestMember(callee, new Set(["fn"])) ||
          (ts.isPropertyAccessExpression(callee) &&
            callee.name.text.startsWith("mock") &&
            isPure(callee.expression))) &&
        node.arguments.every((argument) =>
          isFunction(argument)
            ? [...identifiersIn(argument.body)].every((n) => !constants.has(n))
            : isPure(argument),
        )
      );
    }
    return false;
  };

  const used = new Set();
  for (const statement of source.statements) {
    if (
      ts.isExpressionStatement(statement) &&
      ts.isCallExpression(statement.expression) &&
      isJestMember(statement.expression.expression, new Set(["mock"])) &&
      statement.expression.arguments[1]
    ) {
      identifiersIn(statement.expression.arguments[1], used);
    }
  }

  for (const name of used) {
    const initializer = constants.get(name);
    if (initializer && !isHoisted(initializer) && isPure(initializer)) {
      const isObject = ts.isObjectLiteralExpression(initializer);
      insert(
        initializer.getStart(source),
        isObject ? "vi.hoisted(() => (" : "vi.hoisted(() => ",
      );
      insert(initializer.getEnd(), isObject ? "))" : ")");
    }
  }
};

const defaultFiles = () =>
  execFileSync(
    "git",
    ["ls-files", "--cached", "--others", "--exclude-standard"],
    { encoding: "utf8" },
  )
    .split("\n")
    .filter(
      (file) =>
        /^(extension\/src|@shared|@stellar\/freighter-api\/src|config\/eslint)/.test(
          file,
        ) &&
        /\.(test\.[jt]sx?|[jt]sx?)$/.test(file) &&
        /\.test\.|__tests__|__testHelpers__|test-helpers/.test(file),
    );

const files = process.argv.length > 2 ? process.argv.slice(2) : defaultFiles();
const results = files.map(migrate);
const manual = results.flatMap((result) => result.manual);
console.log(
  `${results.filter((r) => r.changed).length} of ${files.length} files changed`,
);
if (manual.length > 0) {
  console.log(`manual (${manual.length}):\n${manual.join("\n")}`);
}
