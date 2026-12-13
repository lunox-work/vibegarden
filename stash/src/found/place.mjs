// Puts each of the repository's tests on a page and a journey, or says why
// it has none.
// - An e2e test (Playwright, Cypress) goes on the page of the first address
//   it opens: page.goto or cy.visit in the test, else in the nearest
//   beforeEach. Literals, constants in the file and template literals
//   (`/projects/${id}`) count; a concrete path finds its pattern page.
// - A unit or component test goes on the page that uses what it tests: the
//   modules the test imports, then back through the files that import those,
//   to the nearest page component. It is placed only when exactly one page
//   is nearest; a shared part (a Button every page uses) stays unplaced.
// - A test that loads a saved sign-in (storageState, cy.session) is on the
//   member journey; every other test is the visitor's.
import ts from "typescript";
import { posix } from "node:path";
import { resolveImport } from "../routes/imports.mjs";
import { routeMatcher } from "../routes/paths.mjs";
import { SOURCE } from "../source-files.mjs";

const HOOKS = new Set(["beforeEach", "beforeAll"]);

// Top-level string constants, for goto(SIGN_IN) and `${BASE}/x`
function constants(source) {
  const values = new Map();
  for (const statement of source.statements) {
    if (!ts.isVariableStatement(statement)) continue;
    for (const d of statement.declarationList.declarations) {
      if (ts.isIdentifier(d.name) && d.initializer) {
        const value = addressText(d.initializer, values);
        if (value != null) values.set(d.name.text, value);
      }
    }
  }
  return values;
}

// An address argument as text, with every computed part as ":param"
function addressText(node, consts) {
  if (!node) return null;
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
  if (ts.isIdentifier(node)) return consts.get(node.text) ?? null;
  if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node)) return addressText(node.expression, consts);
  if (ts.isTemplateExpression(node)) {
    let out = node.head.text;
    for (const span of node.templateSpans) out += (addressText(span.expression, consts) ?? ":param") + span.literal.text;
    return out;
  }
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
    const left = addressText(node.left, consts);
    return left == null ? null : left + (addressText(node.right, consts) ?? ":param");
  }
  return null;
}

// The path part of an address: a full URL keeps its path, a relative one
// starts at the root, query and hash go
export function pathOf(address) {
  if (address == null) return null;
  let path = address;
  if (/^https?:\/\//.test(path)) { try { path = new URL(path.replace(/:param/g, "x")).pathname; } catch { return null; } }
  path = path.split(/[?#]/)[0].replace(/^\.\//, "");
  if (!path.startsWith("/")) path = `/${path}`;
  return path.replace(/\/+$/, "") || "/";
}

// The first page.goto(...) or cy.visit(...) in a function, in source order
function firstVisit(fn, consts) {
  let found;
  (function visit(node) {
    if (found !== undefined) return;
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
      const name = node.expression.name.text, target = node.expression.expression.getText();
      if (name === "goto" || (name === "visit" && /(?:^|\.)cy$/.test(target))) { found = addressText(node.arguments[0], consts); return; }
    }
    ts.forEachChild(node, visit);
  })(fn);
  return found;
}

// beforeEach hooks directly inside a describe body, or at the top of the file
function hookVisits(container, consts) {
  const statements = ts.isSourceFile(container) ? container.statements : ts.isBlock(container) ? container.statements : [];
  for (const statement of statements) {
    const call = ts.isExpressionStatement(statement) ? statement.expression : null;
    if (!call || !ts.isCallExpression(call)) continue;
    const name = ts.isPropertyAccessExpression(call.expression) ? call.expression.name.text : ts.isIdentifier(call.expression) ? call.expression.text : null;
    if (!HOOKS.has(name)) continue;
    const fn = call.arguments.find((a) => ts.isArrowFunction(a) || ts.isFunctionExpression(a));
    const address = fn ? firstVisit(fn, consts) : undefined;
    if (address !== undefined) return address;
  }
  return undefined;
}

function routeFinder(routes) {
  const patterns = routes.filter((r) => r.path.includes(":")).sort((a, b) => Number(a.path.includes("*")) - Number(b.path.includes("*"))).map((r) => [r.path, routeMatcher(r.path)]);
  return (path) => routes.find((r) => r.path === path)?.path ?? patterns.find(([, re]) => re.test(path))?.[0] ?? null;
}

// Playwright projects that load a saved sign-in, as file matchers. A
// project with no testMatch or testDir covers every test
async function signedInMatchers(ctx) {
  const config = ["playwright.config.ts", "playwright.config.js", "playwright.config.mjs", "playwright.config.cjs"].find(ctx.has);
  if (!config) return [];
  const source = await ctx.parse(config), matchers = [];
  (function visit(node) {
    if (ts.isObjectLiteralExpression(node)) {
      const prop = (o, name) => o.properties.find((p) => ts.isPropertyAssignment(p) && p.name.getText() === name)?.initializer;
      const use = prop(node, "use");
      if (use && ts.isObjectLiteralExpression(use) && prop(use, "storageState")) {
        const match = prop(node, "testMatch"), dir = prop(node, "testDir");
        if (match && match.kind === ts.SyntaxKind.RegularExpressionLiteral) {
          const raw = match.getText(), body = raw.slice(1, raw.lastIndexOf("/"));
          try { const re = new RegExp(body, raw.slice(raw.lastIndexOf("/") + 1)); matchers.push((f) => re.test(f)); } catch { /* not a JS regex */ }
        } else if (dir && (ts.isStringLiteral(dir) || ts.isNoSubstitutionTemplateLiteral(dir))) {
          const base = posix.normalize(posix.join(posix.dirname(config), dir.text)).replace(/^\.\//, "");
          matchers.push((f) => f.startsWith(`${base}/`));
        } else if (!match) matchers.push(() => true);
      }
    }
    ts.forEachChild(node, visit);
  })(source);
  return matchers;
}

// The app's import graph, read with the TypeScript pre-processor (no full
// parse): file → files it imports, and file → files that import it
async function importGraph(ctx) {
  const out = new Map(), into = new Map();
  for (const file of ctx.files) {
    if (!SOURCE.test(file) || file.endsWith(".d.ts")) continue;
    const content = await ctx.read(file);
    if (!content) continue;
    const targets = [];
    for (const { fileName } of ts.preProcessFile(content, true, true).importedFiles) {
      const target = resolveImport(file, fileName, ctx.has, ctx.aliases ?? []);
      if (target && !targets.includes(target)) targets.push(target);
    }
    out.set(file, targets);
    for (const t of targets) into.set(t, [...(into.get(t) ?? []), file]);
  }
  return { out, into };
}

// The pages nearest a test file through its subjects' importers
function nearestPages(file, graph, pageFiles, isTest) {
  const subjects = (graph.out.get(file) ?? []).filter((f) => !isTest(f));
  let frontier = subjects, seen = new Set([file, ...subjects]);
  for (let depth = 0; frontier.length && depth < 12; depth++) {
    const pages = new Set(frontier.flatMap((f) => pageFiles.get(f) ?? []));
    if (pages.size) return [...pages];
    const next = [];
    for (const f of frontier) for (const importer of graph.into.get(f) ?? []) {
      if (seen.has(importer) || isTest(importer)) continue;
      seen.add(importer);
      next.push(importer);
    }
    frontier = next;
  }
  return [];
}

// discovered: discoverTests' files; routes: scan.routes (repository paths);
// prefix: the app folder, "" or "apps/web/"
export async function placeTests(ctx, discovered, routes, prefix = "") {
  const findRoute = routeFinder(routes);
  const pageFiles = new Map();
  for (const r of routes) for (const f of r.files ?? []) {
    const own = f.startsWith(prefix) ? f.slice(prefix.length) : f;
    pageFiles.set(own, [...(pageFiles.get(own) ?? []), r.path]);
  }
  const testFiles = new Set(discovered.map((d) => d.file));
  const isTest = (f) => testFiles.has(f) || /\.(?:test|spec|cy|e2e)\.[cm]?[jt]sx?$/.test(f);
  const signedIn = await signedInMatchers(ctx);
  let graph = null;
  const placed = [], unplaced = [];
  for (const { file, runner, source, tests } of discovered) {
    const consts = constants(source);
    const e2e = runner !== "unit";
    const member = e2e && (/\bstorageState\b/.test(source.text) || /\bcy\.(?:session|login)\(/.test(source.text) || signedIn.some((m) => m(file)));
    let componentPage = null, componentReason = null;
    if (!e2e) {
      graph ??= await importGraph(ctx);
      const pages = [...new Set(nearestPages(file, graph, pageFiles, isTest))];
      if (pages.length === 1) componentPage = pages[0];
      else componentReason = pages.length ? `reaches ${pages.length} pages` : "reaches no page";
    }
    for (const t of tests) {
      const entry = { file: prefix + file, runner, title: t.title, path: t.path, line: t.line, skipped: t.skipped, role: member ? "member" : "guest" };
      if (!e2e) {
        if (componentPage) placed.push({ ...entry, page: componentPage });
        else unplaced.push({ ...entry, reason: componentReason });
        continue;
      }
      let address = t.body ? firstVisit(t.body, consts) : undefined;
      for (const d of [...t.describes].reverse()) { if (address !== undefined) break; address = hookVisits(d.body, consts); }
      if (address === undefined) address = hookVisits(source, consts);
      const path = pathOf(address);
      const page = path ? findRoute(path) : null;
      if (page) placed.push({ ...entry, page, opens: path });
      else unplaced.push({ ...entry, reason: address === undefined ? "doesn't open a page" : path ? `opens ${path}, which isn't a page we found` : "opens an address worked out when it runs" });
    }
  }
  return { placed, unplaced };
}
