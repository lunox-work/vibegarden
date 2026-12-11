// The repository's own tests: which files hold tests, which runner each
// belongs to, and every test in them with its describe path. Nothing is
// run. A file's runner comes from what it imports, not from config:
// @playwright/test (directly or through a local fixtures module) is
// Playwright, .cy files and cy. calls are Cypress, the rest is a unit
// runner (Vitest or Jest)
import ts from "typescript";
import { lineOf } from "../routes/files.mjs";
import { resolveImport } from "../routes/imports.mjs";

export const TEST_FILE = /\.(?:test|spec|cy|e2e)\.[cm]?[jt]sx?$/;
const PLAYWRIGHT = /^(?:@playwright\/test|playwright\/test)$/;

const text = (node) => (node && (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) ? node.text : null);

// test, it, test.only, it.skip, test.describe.serial, describe.each ...
function callName(call) {
  const parts = [];
  let e = call.expression;
  while (ts.isPropertyAccessExpression(e)) { parts.unshift(e.name.text); e = e.expression; }
  if (ts.isCallExpression(e) && ts.isPropertyAccessExpression(e.expression) && e.expression.name.text === "each") return { base: null };
  if (!ts.isIdentifier(e)) return { base: null };
  return { base: e.text, mods: parts };
}
const DESCRIBE = new Set(["describe", "context", "suite"]);
const TEST = new Set(["test", "it", "specify"]);
const SKIP_MODS = new Set(["skip", "fixme", "todo", "xit", "xtest"]);
// What may follow test. or it. on a test call; hooks (test.beforeEach),
// test.use, test.step and test.extend are not tests
const TEST_MODS = new Set(["only", "skip", "fixme", "todo", "fail", "slow", "concurrent", "sequential"]);
const RUNTIME_MODS = new Set(["skip", "fixme", "fail", "slow"]);

function moduleSpecifiers(source) {
  return source.statements.filter(ts.isImportDeclaration).map((s) => s.moduleSpecifier.text);
}

export function runnerOf(file, source, viaFixtures) {
  if (/\.cy\.[cm]?[jt]sx?$/.test(file) || /\bcy\.\w+\(/.test(source.text)) return "cypress";
  const specs = moduleSpecifiers(source);
  if (specs.some((s) => PLAYWRIGHT.test(s)) || viaFixtures) return "playwright";
  return "unit";
}

// Every test in a file, in source order: { title, path: [describe titles],
// line, skipped, hook-free node for placement }. Tests built in a loop or
// with a computed title are problems, not tests
export function testsIn(file, source) {
  const tests = [], problems = [];
  function visit(node, describes, skipped, inLoop) {
    if (ts.isCallExpression(node)) {
      // it.each([...])("title", fn) repeats its test once per row
      if (ts.isCallExpression(node.expression) && ts.isPropertyAccessExpression(node.expression.expression) && node.expression.expression.name.text === "each") {
        problems.push({ file, line: lineOf(source, node), reason: "is built in a loop" });
        return;
      }
      const { base, mods = [] } = callName(node);
      const isDescribe = base && (DESCRIBE.has(base) || (TEST.has(base) && mods[0] === "describe"));
      const isTest = base && !isDescribe && (TEST.has(base) || base === "xit" || base === "xtest") && mods.every((m) => TEST_MODS.has(m));
      if (isDescribe || isTest) {
        if (inLoop) { problems.push({ file, line: lineOf(source, node), reason: "is built in a loop" }); return; }
        const title = text(node.arguments[0]);
        const skip = skipped || mods.some((m) => SKIP_MODS.has(m)) || base === "xit" || base === "xtest";
        if (title == null) {
          // test.skip(), test.slow() or test.fixme(condition, reason) inside a
          // test or describe acts when it runs; it is not a test
          const runtime = !node.arguments.length || (mods.some((m) => RUNTIME_MODS.has(m)) && !ts.isFunctionLike(node.arguments[1] ?? node.arguments[0]));
          if (!runtime) problems.push({ file, line: lineOf(source, node), reason: "has a title worked out when it runs" });
          return;
        }
        if (isDescribe) {
          const body = node.arguments.find((a) => ts.isArrowFunction(a) || ts.isFunctionExpression(a));
          if (body) visit(body.body, [...describes, { title, node: body }], skip, false);
          return;
        }
        const body = node.arguments.find((a) => ts.isArrowFunction(a) || ts.isFunctionExpression(a)) ?? null;
        tests.push({ title, path: describes.map((d) => d.title), line: lineOf(source, node), skipped: skip || mods.includes("todo"), body, describes: describes.map((d) => d.node) });
        return;
      }
      // test.each / it.each and .forEach / .map callbacks repeat their tests
      const loopy = ts.isPropertyAccessExpression(node.expression) && ["each", "forEach", "map", "flatMap"].includes(node.expression.name.text);
      ts.forEachChild(node, (child) => visit(child, describes, skipped, inLoop || loopy));
      return;
    }
    const loop = ts.isForStatement(node) || ts.isForOfStatement(node) || ts.isForInStatement(node) || ts.isWhileStatement(node) || ts.isDoStatement(node);
    ts.forEachChild(node, (child) => visit(child, describes, skipped, inLoop || loop));
  }
  visit(source, [], false, false);
  return { tests, problems };
}

// Test files under the app, each with its runner and tests. The app's
// files are already walked and cached (scan.ctx)
export async function discoverTests(ctx, { aliases = ctx.aliases ?? [] } = {}) {
  const files = ctx.files.filter((f) => TEST_FILE.test(f) && !f.endsWith(".d.ts"));
  // A local module that imports @playwright/test (a fixtures file) makes
  // the files importing it Playwright tests
  const playwrightModules = new Set();
  const found = [], problems = [];
  for (const file of files) {
    const source = await ctx.parse(file);
    if (!source) { problems.push({ file, line: 1, reason: "couldn't be read" }); continue; }
    if (source.parseDiagnostics?.length) { problems.push({ file, line: 1, reason: "couldn't be read" }); continue; }
    let viaFixtures = false;
    for (const spec of moduleSpecifiers(source)) {
      if (PLAYWRIGHT.test(spec) || !(spec.startsWith(".") || aliases.some((a) => spec.startsWith(a.prefix)))) continue;
      const target = resolveImport(file, spec, ctx.has, aliases);
      if (!target) continue;
      if (!playwrightModules.has(target)) {
        const t = await ctx.parse(target);
        if (t && moduleSpecifiers(t).some((s) => PLAYWRIGHT.test(s))) playwrightModules.add(target);
      }
      if (playwrightModules.has(target)) viaFixtures = true;
    }
    const runner = runnerOf(file, source, viaFixtures);
    const { tests, problems: own } = testsIn(file, source);
    problems.push(...own);
    if (tests.length) found.push({ file, runner, source, tests });
  }
  return { files: found, problems };
}
