// Routers declared in code: React Router and Vue Router route trees (JSX
// <Route> elements and { path, children } objects), React Router v7 /
// Remix route config and flat route files, and TanStack file routes
import ts from "typescript";
import { posix } from "node:path";
import { lineOf, literalText as text } from "./files.mjs";
import { cleanRoutePath, joinPath } from "./paths.mjs";
import { resolveImport } from "./imports.mjs";
import { GENERATED, SOURCE } from "../source-files.mjs";
import { escapeRegExp } from "../util.mjs";

const TEST_FILE = /\.(?:test|spec|stories|e2e|cy)\.[cm]?[jt]sx?$|(?:^|\/)(?:__tests__|__mocks__|e2e|cypress|tests?)\//;
const sources = (files) => files.filter((f) => SOURCE.test(f) && !TEST_FILE.test(f) && !GENERATED.test(f) && !f.endsWith(".d.ts"));

// The module a lazy component loads: lazy(() => import("./page")),
// React.lazy, and an import(...).then(...) inside one
function lazyModule(init) {
  if (!init || !ts.isCallExpression(init)) return null;
  const callee = init.expression;
  const name = ts.isIdentifier(callee) ? callee.text : ts.isPropertyAccessExpression(callee) ? callee.name.text : "";
  if (name !== "lazy" || !init.arguments[0]) return null;
  let found = null;
  (function visit(n) {
    if (!found && ts.isCallExpression(n) && n.expression.kind === ts.SyntaxKind.ImportKeyword && text(n.arguments[0])) found = text(n.arguments[0]);
    else ts.forEachChild(n, visit);
  })(init.arguments[0]);
  return found;
}

// The imported name an expression only hands on, or null: Imported itself,
// or a component wrapped on its way (memo(Imported), guarded(Imported))
function handedOn(node, names) {
  while (node && (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isSatisfiesExpression?.(node) || ts.isNonNullExpression(node))) node = node.expression;
  if (!node) return null;
  if (ts.isIdentifier(node)) return names.has(node.text) ? node.text : null;
  if (!ts.isCallExpression(node) || lazyModule(node)) return null;
  return node.arguments.find((a) => ts.isIdentifier(a) && /^[A-Z]/.test(a.text) && names.has(a.text))?.text ?? null;
}

// Local names a file imports, with the module each comes from, lazy
// components among them (const About = lazy(() => import("./About"))), and
// a const that is an import under another name (const Page = Imported).
// as: the name each has in its module ("default", "*" for a namespace).
// held: the consts that only hand an import on. around: the components
// written here round one lazy component (its Suspense and loading state),
// with the name of the one each shows
function importsOf(source) {
  const names = new Map(), as = new Map(), held = new Set(), lazy = new Set();
  const set = (local, from, name) => { names.set(local, from); as.set(local, name); };
  for (const statement of source.statements) {
    if (ts.isVariableStatement(statement)) {
      for (const d of statement.declarationList.declarations) {
        if (!ts.isIdentifier(d.name)) continue;
        // A wrapped one only under a component's name: const root = render(App) uses App
        const from = lazyModule(d.initializer), plain = d.initializer && !ts.isCallExpression(d.initializer) || /^[A-Z]/.test(d.name.text);
        const of = from || !plain ? null : handedOn(d.initializer, names);
        if (from) { set(d.name.text, from, "default"); lazy.add(d.name.text); }
        else if (of) { set(d.name.text, names.get(of), as.get(of)); held.add(d); }
      }
      continue;
    }
    if (!ts.isImportDeclaration(statement) || !statement.importClause) continue;
    const from = statement.moduleSpecifier.text, clause = statement.importClause;
    if (clause.name) set(clause.name.text, from, "default");
    if (clause.namedBindings && ts.isNamedImports(clause.namedBindings)) for (const el of clause.namedBindings.elements) set(el.name.text, from, (el.propertyName ?? el.name).text);
    if (clause.namedBindings && ts.isNamespaceImport(clause.namedBindings)) set(clause.namedBindings.name.text, from, "*");
  }
  return Object.assign(names, { as, held, around: lazy.size ? aroundLazy(source, lazy) : new Map() });
}
// One with two lazy components in it is a page of its own, and says neither
function aroundLazy(source, lazy) {
  const around = new Map();
  const add = (name, fn) => {
    if (!/^[A-Z]/.test(name)) return;
    const shown = new Set();
    (function visit(n) {
      if ((ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) && lazy.has(n.tagName.getText())) shown.add(n.tagName.getText());
      ts.forEachChild(n, visit);
    })(fn);
    if (shown.size === 1) around.set(name, [...shown][0]);
  };
  for (const statement of source.statements) {
    if (ts.isFunctionDeclaration(statement) && statement.name) add(statement.name.text, statement);
    if (ts.isVariableStatement(statement)) for (const d of statement.declarationList.declarations) if (ts.isIdentifier(d.name) && d.initializer && (ts.isArrowFunction(d.initializer) || ts.isFunctionExpression(d.initializer))) add(d.name.text, d.initializer);
  }
  return around;
}
// The module and the name in it behind a name as the code writes it: Page,
// or Pages.Home of import * as Pages
function importedAs(imports, written) {
  if (imports.has(written)) return { from: imports.get(written), name: imports.as.get(written) };
  const [head, member, more] = written.split(".");
  return member && more === undefined && imports.as.get(head) === "*" ? { from: imports.get(head), name: member } : null;
}

// The page component a route renders, as a file: the innermost imported
// tag in element={...} (a wrapper like <ProtectedRoute> is skipped), a
// Component/component identifier, or a lazy import("./page"). As the file
// the import names and the name in it, to be followed to the file that
// holds the component (routerCode's follow)
function componentOf(node, file, imports, has, aliases) {
  let found = null;
  const resolve = (spec, name = "default") => { const hit = spec ? resolveImport(file, spec, has, aliases) : null; return hit ? { file: hit, name } : null; };
  const named = (written) => { const of = importedAs(imports, imports.around.get(written) ?? written); return of ? resolve(of.from, of.name) : null; };
  function visit(n) {
    if (ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) {
      const hit = named(n.tagName.getText());
      if (hit) found = hit;
    } else if (ts.isIdentifier(n) && !found) {
      found = named(n.text);
    } else if (ts.isCallExpression(n) && n.expression.kind === ts.SyntaxKind.ImportKeyword && text(n.arguments[0])) {
      found = resolve(text(n.arguments[0])) ?? found;
    }
    ts.forEachChild(n, visit);
  }
  if (node) visit(node);
  return found;
}

// Where a route only sends the browser on, or null for one that shows a
// page: <Navigate to="/new" replace /> (or <Redirect>) as its whole element,
// a wrapper's only child among them, redirect: "/new", or a loader or
// beforeEnter that does nothing but redirect. One that decides first
// (user ? <Home /> : <Navigate to="/login" />) shows a page
export function redirectTo(node) {
  while (node && (ts.isParenthesizedExpression(node) || ts.isJsxExpression(node) || ts.isAsExpression(node))) node = node.expression;
  if (!node) return null;
  if (ts.isJsxElement(node) || ts.isJsxFragment(node)) {
    if (ts.isJsxElement(node) && isNavigate(node.openingElement)) return navigateTo(node.openingElement);
    const inside = node.children.filter((c) => !(ts.isJsxText(c) && !c.text.trim()) && !(ts.isJsxExpression(c) && !c.expression));
    return inside.length === 1 ? redirectTo(inside[0]) : null;
  }
  return ts.isJsxSelfClosingElement(node) && isNavigate(node) ? navigateTo(node) : null;
}
const isNavigate = (el) => /^(?:Navigate|Redirect)$/.test(el.tagName.getText());
function navigateTo(el) {
  const a = el.attributes.properties.find((x) => ts.isJsxAttribute(x) && /^(?:to|href)$/.test(x.name.getText()));
  const value = a?.initializer && ts.isJsxExpression(a.initializer) ? a.initializer.expression : a?.initializer;
  return text(value) ?? "";
}
// A function whose only work is a redirect: () => redirect("/new"),
// function Page() { redirect("/new") }, () => <Navigate to="/new" />
export function redirectOnly(fn) {
  if (!fn || !(ts.isArrowFunction(fn) || ts.isFunctionExpression(fn) || ts.isFunctionDeclaration(fn) || ts.isMethodDeclaration(fn)) || !fn.body) return null;
  let does = fn.body;
  if (ts.isBlock(does)) {
    if (does.statements.length !== 1) return null;
    const [only] = does.statements;
    does = ts.isReturnStatement(only) || ts.isExpressionStatement(only) || ts.isThrowStatement(only) ? only.expression : null;
  }
  if (!does) return null;
  if (ts.isCallExpression(does) && /^(?:redirect|permanentRedirect)$/.test(does.expression.getText())) {
    const [a] = does.arguments, to = a && ts.isObjectLiteralExpression(a) ? a.properties.find((p) => ts.isPropertyAssignment(p) && p.name.getText() === "to")?.initializer : a;
    return text(to) ?? "";
  }
  return redirectTo(does);
}

// Addresses an app keeps by name in one place: const ROUTES = { home: "/" },
// const LOGIN_PATH = "/login". Name as it is written where it is used
// (ROUTES.app.home) → address; a name two files give is neither's
const NAMES = /(?:const|enum)\s+\w*(?:path|route|url|link|page)\w*\s*(?::[^=]+)?[={]/i;
async function pathNames({ files, read, parse }) {
  const names = new Map(), twice = new Set();
  const add = (name, path) => { if (names.has(name) && names.get(name) !== path) twice.add(name); names.set(name, path); };
  for (const file of sources(files)) {
    const content = await read(file);
    if (!content || !NAMES.test(content)) continue;
    const hold = (name, node) => {
      while (node && (ts.isAsExpression(node) || ts.isSatisfiesExpression?.(node) || ts.isParenthesizedExpression(node))) node = node.expression;
      if (node && ts.isCallExpression(node) && /^Object\.freeze$/.test(node.expression.getText())) node = node.arguments[0];
      if (!node) return;
      const at = text(node);
      if (at != null) { if (/^(?:\/|\*$)/.test(at)) add(name, at); } else if (ts.isObjectLiteralExpression(node)) for (const p of node.properties) if (ts.isPropertyAssignment(p) && (ts.isIdentifier(p.name) || ts.isStringLiteral(p.name))) hold(`${name}.${p.name.text}`, p.initializer);
    };
    for (const st of (await parse(file)).statements) {
      if (ts.isVariableStatement(st)) for (const d of st.declarationList.declarations) if (ts.isIdentifier(d.name)) hold(d.name.text, d.initializer);
      if (ts.isEnumDeclaration(st)) for (const m of st.members) hold(`${st.name.text}.${m.name.getText()}`, m.initializer);
    }
  }
  for (const name of twice) names.delete(name);
  return names;
}

const PREFILTER = /<Route\b|createBrowserRouter|createHashRouter|createMemoryRouter|useRoutes|createRouter|RouteObject|RouteRecordRaw|\broutes\s*[:=]/;
const PARSED = /\.[cm]?[jt]sx?$/;
const isRouteTag = (el) => /(?:^|\.)Route$/.test(el.tagName.getText());
// A route that hands the rest of the address to the component it renders
// (React Router's descendant routes): path="settings/*", path="*"
const isSplat = (path) => path === "*" || path.endsWith("/*");
// How far a mounted component is followed through what it renders, and how
// deep one mount may sit inside another
const REACH_DEPTH = 3, REACH_FILES = 150, MOUNT_DEPTH = 6;
// How many files a component may be handed through before the one that holds it
const FOLLOW_DEPTH = 5;
// Whether a file may hand on another's export, told without parsing it, so
// that a component's own file (export default Page; with Page declared
// above) is not parsed to learn that it is one: export … from, or a name
// in an export that the file imports or holds as a const of another name
const FROM_ELSEWHERE = /export\s*\*|export\s*(?:type\s*)?\{[^}]*\}\s*from\b/;
const EXPORTED = /export\s+default\s+([\w$.]+)\s*(?:;|$|\(([^;{]*))|export\s*\{([^}]*)\}|export\s+(?:const|let|var)\s+[\w$]+\s*=\s*([\w$.]+)\s*(?:;|$|\(([^;{]*))|export\s+(?:const|let|var)\s+([\w$]+)\s*=\s*(?:React\.)?lazy\b/gm;
function mayHandOn(content) {
  if (FROM_ELSEWHERE.test(content)) return true;
  const words = new Set();
  for (const m of content.matchAll(EXPORTED)) for (const part of m.slice(1)) for (const word of part?.match(/[A-Za-z_$][\w$]*/g) ?? []) words.add(word);
  for (const word of words) {
    if (word === "as" || word === "default") continue;
    const w = word.replace(/\$/g, "\\$");
    if (new RegExp(`import\\s[^;'"]*(?<![\\w$])${w}(?![\\w$])[^;'"]*from|(?:const|let|var)\\s+${w}\\s*=\\s*(?:[\\w$.]+\\s*(?:\\(|;|$))`, "m").test(content)) return true;
  }
  return false;
}
const isExported = (st) => !!st.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword);
const SHOWS = ["element", "Component", "component"];
const prop = (obj, name) => obj.properties.find((p) => (ts.isPropertyAssignment(p) || ts.isShorthandPropertyAssignment(p) || ts.isMethodDeclaration(p)) && p.name?.getText() === name);
// A layout with no path of its own: { Component: Shell, children: [ … ] }
const isLayout = (el) => ts.isObjectLiteralExpression(el) && !!prop(el, "children") && ["element", "Component", "component", "loader", "errorElement", "ErrorBoundary", "lazy"].some((k) => prop(el, k));
const isRouteObject = (el) => isLayout(el) || ts.isObjectLiteralExpression(el) && (prop(el, "path") || prop(el, "index")) && ["element", "Component", "component", "children", "lazy", "name", "redirect", "loader"].some((k) => prop(el, k));
const attr = (el, name) => el.attributes.properties.find((a) => ts.isJsxAttribute(a) && a.name.getText() === name);

export const routerCode = {
  name: "router-code",
  async read({ files, read, parse, has, aliases }) {
    const routes = [], named = await pathNames({ files, read, parse }), all = sources(files);
    const textOf = (node) => text(node) ?? named.get(node ? node.getText().replace(/\s/g, "") : "") ?? null;
    const attrText = (a) => (!a?.initializer ? null : text(a.initializer) ?? (ts.isJsxExpression(a.initializer) ? textOf(a.initializer.expression) : null));
    // Whether a file exports a name, itself or through export * from
    async function exportsName(file, name, trail = []) {
      if (!PARSED.test(file) || trail.includes(file) || trail.length > FOLLOW_DEPTH) return false;
      const source = await parse(file);
      if (!source) return false;
      for (const st of source.statements) {
        if (ts.isExportDeclaration(st)) {
          if (st.exportClause) { if (ts.isNamedExports(st.exportClause) && st.exportClause.elements.some((el) => el.name.text === name)) return true; continue; }
          const from = st.moduleSpecifier ? resolveImport(file, text(st.moduleSpecifier) ?? "", has, aliases) : null;
          if (from && await exportsName(from, name, [...trail, file])) return true;
        } else if (!isExported(st)) continue;
        else if (ts.isVariableStatement(st)) { if (st.declarationList.declarations.some((d) => ts.isIdentifier(d.name) && d.name.text === name)) return true; }
        else if (st.name?.text === name) return true;
      }
      return false;
    }
    // Where a file's export comes from when the file only hands it on, one
    // file on, or null when it is the file's own:
    //   import Page from "@/components/Page"; export default Page;
    //   export { default } from "./Page";  export * from "./pages";
    //   const Page = Imported; export { Page };  export default memo(Imported);
    const may = new Map();
    async function handsOn(file, name) {
      if (!may.has(file)) { const content = await read(file); may.set(file, !!content && mayHandOn(content)); }
      if (!may.get(file)) return null;
      const source = await parse(file), imports = importsOf(source), stars = [];
      const own = (written) => { const of = importedAs(imports, written), hit = of ? resolveImport(file, of.from, has, aliases) : null; return hit ? { file: hit, name: of.name } : null; };
      for (const st of source.statements) {
        if (ts.isExportAssignment(st)) {
          if (name !== "default" || st.isExportEquals) continue;
          const of = handedOn(st.expression, imports);
          return of ? own(of) : null;
        }
        if (ts.isExportDeclaration(st)) {
          const from = st.moduleSpecifier ? resolveImport(file, text(st.moduleSpecifier) ?? "", has, aliases) : null;
          if (!st.exportClause) { if (from) stars.push(from); continue; }
          const el = ts.isNamedExports(st.exportClause) ? st.exportClause.elements.find((e) => e.name.text === name) : null;
          if (!el) continue;
          const inner = (el.propertyName ?? el.name).text;
          return st.moduleSpecifier ? (from ? { file: from, name: inner } : null) : own(inner);
        }
        if (!isExported(st)) continue;
        // export const Page = Imported, or a lazy one, leads on; its own does not
        if (ts.isVariableStatement(st) ? st.declarationList.declarations.some((d) => ts.isIdentifier(d.name) && d.name.text === name) : st.name?.text === name) return ts.isVariableStatement(st) ? own(name) : null;
      }
      // export * hands on every name but default
      if (name !== "default") for (const star of stars) if (await exportsName(star, name)) return { file: star, name };
      return null;
    }
    // The file that holds what an import names, through the files that only
    // hand it on. One that cannot be followed further is where it stops
    // through: the files on the way, which whoever imports it names as well
    const followed = new Map(), through = new Map();
    async function follow(file, name = "default", trail = []) {
      if (!file || name === "*" || !PARSED.test(file)) return file;
      const key = `${file}\0${name}`;
      if (followed.has(key)) return followed.get(key);
      let to = file, by = [];
      if (trail.length < FOLLOW_DEPTH && !trail.includes(key)) {
        const next = await handsOn(file, name);
        if (next) { to = await follow(next.file, next.name, [...trail, key]); if (to !== file) by = [file, ...viaOf(next)]; }
      }
      followed.set(key, to);
      through.set(key, by);
      return to;
    }
    const viaOf = (component) => through.get(`${component.file}\0${component.name}`) ?? [];
    const settle = async (component) => (component ? follow(component.file, component.name) : null);
    const settleAll = async (components) => { const out = []; for (const c of components) out.push(await settle(c)); return out; };

    // Each file's routes as it declares them, from "/", and the components
    // it mounts under a path ending in /*
    const local = new Map();
    for (const file of all) {
      const content = await read(file);
      // Base44 lists its pages in pages.config.js, each at its own name:
      // export const PAGES = { "Dashboard": Dashboard, … }
      if (content && /(?:^|\/)pages\.config\.[cm]?[jt]sx?$/.test(file)) {
        const source = await parse(file), imports = importsOf(source);
        for (const st of source.statements) if (ts.isVariableStatement(st)) for (const d of st.declarationList.declarations) if (ts.isIdentifier(d.name) && /^pages$/i.test(d.name.text) && d.initializer && ts.isObjectLiteralExpression(d.initializer)) {
          for (const p of d.initializer.properties) if ((ts.isPropertyAssignment(p) || ts.isShorthandPropertyAssignment(p)) && (ts.isIdentifier(p.name) || ts.isStringLiteral(p.name))) routes.push({ path: joinPath(p.name.text), file, line: lineOf(source, p), kind: "router-code", component: await settle(componentOf(ts.isPropertyAssignment(p) ? p.initializer : p.name, file, imports, has, aliases)) });
        }
        continue;
      }
      if (!content || !PREFILTER.test(content)) continue;
      const source = await parse(file), imports = importsOf(source), mine = { routes: [], mounts: [] };
      // layouts: the components of the routes it sits inside, which show
      // round it on the page (a header, a sidebar)
      const add = (path, node, component, layouts = [], redirect = null, mount = null) => {
        const clean = cleanRoutePath(path);
        if (clean != null) mine.routes.push({ path: clean, line: lineOf(source, node), component, layouts, redirect, mount });
      };
      // written: the path as the route spells it; own: where that is
      const mountOf = (written, own, component, layouts, redirect) => {
        if (written == null || !isSplat(written) || !component || redirect !== null) return null;
        const mount = { base: own.replace(/\/?\*$/, "") || "/", component, layouts, targets: [] };
        mine.mounts.push(mount);
        return mount;
      };
      const childPath = (base, path) => (path.startsWith("/") ? path : joinPath(base, path));
      function jsxRoute(el, children, base, layouts) {
        const path = attrText(attr(el, "path")), index = !!attr(el, "index");
        const own = path != null ? childPath(base, path) : base;
        const component = componentOf(attr(el, "element") ?? attr(el, "Component") ?? attr(el, "component"), file, imports, has, aliases);
        const element = attr(el, "element")?.initializer, shown = attr(el, "Component") ?? attr(el, "component");
        // Wouter's <Route path="/old"><Redirect to="/new" /></Route>
        const held = !element && !shown ? children.filter((c) => !(ts.isJsxText(c) && !c.text.trim())) : [];
        const redirect = redirectTo(element) ?? (held.length === 1 ? redirectTo(held[0]) : null) ?? (!element && !shown ? redirectOnly(attr(el, "loader")?.initializer?.expression) : null);
        const mount = mountOf(path, own, component, layouts, redirect);
        if (path != null || index) add(own, el, component, layouts, redirect, mount);
        // A route with children is their layout, with a path or without
        const inside = component && children.length ? [...layouts, component] : layouts;
        for (const child of children) visit(child, own, inside);
      }
      function objectRoutes(array, base, layouts = []) {
        for (const el of array.elements) {
          if (!isRouteObject(el)) continue;
          const pathProp = prop(el, "path"), path = pathProp && ts.isPropertyAssignment(pathProp) ? textOf(pathProp.initializer) : null;
          const index = !!prop(el, "index");
          const own = path != null ? childPath(base, path) : base;
          const target = ["element", "Component", "component", "lazy"].map((k) => prop(el, k)).find(Boolean);
          const component = componentOf(target, file, imports, has, aliases);
          const value = (name) => { const p = prop(el, name); return p && ts.isPropertyAssignment(p) ? p.initializer : p && ts.isMethodDeclaration(p) ? p : null; };
          const children = prop(el, "children");
          const redirect = redirectTo(value("element")) ?? (value("redirect") && !target ? text(value("redirect")) ?? "" : null) ?? (!target ? redirectOnly(value("loader")) ?? redirectOnly(value("beforeEnter")) : null);
          const mount = mountOf(path, own, component, layouts, redirect);
          if (path != null || index) add(own, el, component, layouts, redirect, mount);
          if (children && ts.isPropertyAssignment(children) && ts.isArrayLiteralExpression(children.initializer)) objectRoutes(children.initializer, own, component ? [...layouts, component] : layouts);
        }
      }
      function visit(node, base, layouts = []) {
        if (ts.isJsxElement(node) && isRouteTag(node.openingElement)) return jsxRoute(node.openingElement, node.children, base, layouts);
        if (ts.isJsxSelfClosingElement(node) && isRouteTag(node)) return jsxRoute(node, [], base, layouts);
        if (ts.isArrayLiteralExpression(node) && node.elements.some(isRouteObject)) return objectRoutes(node, base, layouts);
        ts.forEachChild(node, (child) => visit(child, base, layouts));
      }
      visit(source, "/");
      // Each component as the file that holds it, not one that hands it on
      for (const r of mine.routes) { r.component = await settle(r.component); r.layouts = await settleAll(r.layouts); }
      for (const m of mine.mounts) { const as = m.component; m.component = await settle(as); m.via = viaOf(as); m.layouts = await settleAll(m.layouts); m.file = file; }
      if (mine.routes.length || mine.mounts.length) local.set(file, mine);
    }

    // The files one file's code names, each as the file that holds what is
    // named. rendered: as a tag outside every route, so shown wherever the
    // file is. outside: anywhere but as the component of a route ending in
    // /*. A file that only hands the component on counts with it. passes: the
    // files whose exports it only hands on, which is no use of them:
    // whoever imports them through it uses them
    const uses = new Map();
    async function usesOf(file) {
      if (uses.has(file)) return uses.get(file);
      const found = { rendered: new Set(), outside: new Set(), passes: new Set() };
      uses.set(file, found);
      const source = PARSED.test(file) ? await parse(file) : null;
      if (!source) return found;
      const imports = importsOf(source), named = [];
      const fileOf = (spec, name = "default") => { const hit = spec ? resolveImport(file, spec, has, aliases) : null; return hit ? { file: hit, name } : null; };
      const fileAs = (written) => { const of = importedAs(imports, written); return of ? fileOf(of.from, of.name) : null; };
      const note = (hit, where, tag) => { if (hit) named.push([hit, where, tag]); };
      const pass = (hit) => { if (hit && hit.file !== file) found.passes.add(hit.file); };
      // where: null outside every route, else the kind of route whose component this is
      (function walk(node, where) {
        if (ts.isImportDeclaration(node)) return;
        if (ts.isExportDeclaration(node)) {
          if (node.moduleSpecifier) pass(fileOf(text(node.moduleSpecifier)));
          else if (node.exportClause && ts.isNamedExports(node.exportClause)) for (const el of node.exportClause.elements) pass(fileAs((el.propertyName ?? el.name).text));
          return;
        }
        if (ts.isExportAssignment(node) && handedOn(node.expression, imports)) return void pass(fileAs(handedOn(node.expression, imports)));
        if (ts.isVariableDeclaration(node) && imports.held.has(node)) return void pass(fileAs(node.name.text));
        if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && lazyModule(node.initializer)) return;
        // Pages.Home of import * as Pages
        if (ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression) && imports.as.get(node.expression.text) === "*") return void note(fileAs(`${node.expression.text}.${node.name.text}`), where);
        if (ts.isPropertyAccessExpression(node)) return walk(node.expression, where);
        if (ts.isPropertyAssignment(node)) return walk(node.initializer, where);
        if (ts.isJsxAttribute(node)) return void (node.initializer && walk(node.initializer, where));
        const el = ts.isJsxElement(node) ? node.openingElement : ts.isJsxSelfClosingElement(node) ? node : null;
        if (el && isRouteTag(el)) {
          const path = attrText(attr(el, "path")), kind = path != null && isSplat(path) ? "splat" : "route";
          for (const a of el.attributes.properties) if (ts.isJsxAttribute(a) && a.initializer) walk(a.initializer, SHOWS.includes(a.name.getText()) ? kind : where);
          if (ts.isJsxElement(node)) for (const child of node.children) walk(child, where);
          return;
        }
        if (ts.isObjectLiteralExpression(node) && isRouteObject(node)) {
          const at = prop(node, "path"), path = at && ts.isPropertyAssignment(at) ? textOf(at.initializer) : null, kind = path != null && isSplat(path) ? "splat" : "route";
          for (const p of node.properties) {
            const inside = [...SHOWS, "lazy"].includes(p.name?.getText()) ? kind : where;
            if (ts.isShorthandPropertyAssignment(p)) walk(p.name, inside);
            else ts.forEachChild(p, (child) => { if (child !== p.name) walk(child, inside); });
          }
          return;
        }
        if (el) note(fileAs(el.tagName.getText()), where, true);
        else if (ts.isIdentifier(node)) note(fileAs(node.text), where);
        else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) note(fileOf(text(node.arguments[0])), where);
        ts.forEachChild(node, (child) => walk(child, where));
      })(source, null);
      for (const [of, where, tag] of named) {
        const hit = await follow(of.file, of.name);
        for (const each of [hit, ...viaOf(of)]) {
          if (!each || each === file) continue;
          if (where !== "splat") found.outside.add(each);
          if (tag && !where) found.rendered.add(each);
        }
      }
      return found;
    }
    // A mounted component and what it renders, a few files deep: where its
    // own <Routes> may be declared
    async function reachOf(component) {
      const seen = new Set([component]);
      let level = [component];
      for (let depth = 0; depth < REACH_DEPTH && level.length; depth++) {
        const next = [];
        for (const file of level) for (const hit of (await usesOf(file)).rendered) if (!seen.has(hit) && seen.size < REACH_FILES) { seen.add(hit); next.push(hit); }
        level = next;
      }
      return seen;
    }
    const reached = new Set(), mounts = [];
    for (const [file, mine] of local) for (const mount of mine.mounts) {
      mount.reach = await reachOf(mount.component);
      for (const hit of mount.via) mount.reach.add(hit);
      for (const hit of mount.reach) reached.add(hit);
      mount.targets = [...mount.reach].filter((hit) => hit !== file && local.has(hit));
      mounts.push(mount);
    }
    // What a file is called where it is imported: its own name, and those
    // of the files that hand its exports on
    const nameOf = (file) => { const stem = posix.basename(file).replace(/\.[^.]+$/, ""); return stem === "index" ? posix.basename(posix.dirname(file)) : stem; };
    // An import of a file ends in its name: "./pages/Home", "@/pages/Home.tsx", "./pages" for pages/index
    const importing = new Map();
    const importsFile = (content, name) => {
      if (!importing.has(name)) importing.set(name, new RegExp(`(?:^|[/"'\`])${escapeRegExp(name)}(?:/index)?(?:\\.[cm]?[jt]sx?)?["'\`]`, "m"));
      return importing.get(name).test(content);
    };
    const calledAs = new Map();
    async function namesOf(file) {
      if (calledAs.has(file)) return calledAs.get(file);
      const names = new Set([nameOf(file)]), seen = new Set([file]);
      calledAs.set(file, names);
      let level = [file];
      for (let depth = 0; depth < FOLLOW_DEPTH && level.length; depth++) {
        const next = [];
        for (const at of level) for (const other of all) {
          if (seen.has(other) || !importsFile((await read(other)) ?? "", nameOf(at)) || !(await usesOf(other)).passes.has(at)) continue;
          seen.add(other); names.add(nameOf(other)); next.push(other);
        }
        level = next;
      }
      return names;
    }
    // The files that name a file anywhere but as the component of a route ending in /*
    const users = new Map();
    async function usersOf(file) {
      if (users.has(file)) return users.get(file);
      const names = [...(await namesOf(file))], found = [];
      users.set(file, found);
      for (const other of all) {
        const content = other === file ? null : await read(other);
        if (content && names.some((name) => importsFile(content, name)) && (await usesOf(other)).outside.has(file)) found.push(other);
      }
      return found;
    }
    // Whether a file's routes are at the root: nothing names it and no mount
    // reaches it (the app's own router, or a file nothing leads to), or
    // something at the root names it outside a route ending in /*
    const atRoot = new Map();
    async function rootToo(file, trail = []) {
      if (atRoot.has(file)) return atRoot.get(file);
      if (trail.includes(file)) return false;
      const by = await usersOf(file);
      let yes = !by.length && !reached.has(file);
      for (const other of by) if (await rootToo(other, [...trail, file])) { yes = true; break; }
      // A no found part-way round a loop of files is not the last word
      if (yes || !trail.length) atRoot.set(file, yes);
      return yes;
    }
    // Without a path ending in /* anywhere, every file's routes are the app's own
    const roots = [];
    for (const file of local.keys()) if (!mounts.length || await rootToo(file)) roots.push(file);
    // A file with routes that no mount reaches by what it renders, and that
    // only files inside mounts name (a mounted component picking its routes
    // from a list): its routes belong under those mounts, the nearest ones,
    // not at the root
    for (const file of local.keys()) {
      if (roots.includes(file) || reached.has(file)) continue;
      const seen = new Set([file]), inside = new Set();
      let level = [file];
      for (let depth = 0; depth < MOUNT_DEPTH && level.length && !inside.size; depth++) {
        const next = [];
        for (const at of level) for (const user of await usersOf(at)) {
          if (seen.has(user)) continue;
          seen.add(user);
          if (reached.has(user)) inside.add(user); else next.push(user);
        }
        level = next;
      }
      const near = mounts.filter((m) => m.file !== file && [...inside].some((hit) => m.reach.has(hit)));
      for (const mount of near) if (!near.some((other) => other !== mount && mount.reach.has(other.file)) && !mount.targets.includes(file)) mount.targets.push(file);
    }
    const emitted = new Set(), placed = new Set();
    function emit(file, base, around, chain) {
      const key = `${file}\0${base}`;
      if (emitted.has(key) || chain.length > MOUNT_DEPTH) return;
      emitted.add(key);
      placed.add(file);
      const mine = local.get(file);
      for (const r of mine.routes) {
        // The mounted component's own routes stand for a path ending in /*
        if (r.mount?.targets.length) continue;
        const layouts = [...around, ...r.layouts];
        routes.push({ path: joinPath(base, r.path), file, line: r.line, kind: "router-code", component: r.component, ...(layouts.length ? { layouts } : {}), ...(r.redirect !== null ? { redirect: r.redirect } : {}) });
      }
      for (const mount of mine.mounts) for (const target of mount.targets) {
        if (!chain.includes(target)) emit(target, joinPath(base, mount.base), [...around, ...mount.layouts, ...(mount.component !== target ? [mount.component] : [])], [...chain, file]);
      }
    }
    for (const file of roots) emit(file, "/", [], []);
    // Where these show could not be worked out (files that name only each
    // other): their routes are kept as written, never dropped
    for (const file of local.keys()) if (!placed.has(file)) emit(file, "/", [], []);
    return routes;
  },
};

// React Router v7 framework mode and Remix: app/routes.ts when there is
// one, else flat route files in app/routes
const ROUTE_FILE = /\.(?:[cm]?[jt]sx?|mdx?)$/;
function flatSegments(name) {
  const segments = [];
  for (const raw of name.split(/\.(?![^[]*\])/)) {
    if (raw === "_index" || raw === "index" || raw === "route") continue;
    if (raw.startsWith("_")) continue;
    let s = raw.replace(/_$/, "").replace(/^\((.*)\)$/, "$1").replace(/\[([^\]]*)\]/g, "$1");
    if (s === "$") s = ":splat*";
    else if (s.startsWith("$")) s = `:${s.slice(1)}`;
    if (s) segments.push(s);
  }
  return segments;
}
async function flatRoutes({ files, read }, dir) {
  const routes = [];
  for (const file of files) {
    if (!file.startsWith(`${dir}/routes/`)) continue;
    const rest = file.slice(dir.length + 8), parts = rest.split("/");
    let name;
    if (parts.length === 1 && ROUTE_FILE.test(rest)) name = rest.replace(ROUTE_FILE, "");
    else if (parts.length === 2 && /^route\.[cm]?[jt]sx?$/.test(parts[1])) name = parts[0];
    else continue;
    // A route module without a default export is a resource route, not a page
    if (!/export\s+default\b|export\s*\{[^}]*\bdefault\b/.test((await read(file)) ?? "")) continue;
    routes.push({ path: joinPath(...flatSegments(name)), file, line: 1, kind: "flat-route", component: file });
  }
  return routes;
}
export const reactRouterFramework = {
  name: "react-router-framework",
  async read(ctx) {
    const dir = "app", config = ["app/routes.ts", "app/routes.js", "app/routes.mts"].find(ctx.has);
    if (!config) return flatRoutes(ctx, dir);
    const source = await ctx.parse(config), routes = [];
    let flat = false;
    const callee = (call) => call.expression.getText().replace(/^.*\./, "");
    const fileOf = (arg) => { const target = text(arg), file = target ? posix.join(dir, target) : null; return file && ctx.has(file) ? file : null; };
    function walk(node, base, layouts = []) {
      if (ts.isArrayLiteralExpression(node)) return node.elements.forEach((el) => walk(ts.isSpreadElement(el) ? el.expression : el, base, layouts));
      if (ts.isAwaitExpression(node) || ts.isParenthesizedExpression(node)) return walk(node.expression, base, layouts);
      if (!ts.isCallExpression(node)) return;
      const name = callee(node), [a, b, c] = node.arguments;
      const page = (path, fileArg) => {
        routes.push({ path: joinPath(path), file: config, line: lineOf(source, node), kind: "route-config", component: fileOf(fileArg), ...(layouts.length ? { layouts } : {}) });
      };
      const around = (fileArg) => (fileOf(fileArg) ? [...layouts, fileOf(fileArg)] : layouts);
      if (name === "flatRoutes") flat = true;
      else if (name === "route" && text(a) != null) { const own = joinPath(base, text(a)); page(own, b); if (c) walk(c, own, around(b)); }
      else if (name === "index") page(base, a);
      else if (name === "layout" && b) walk(b, base, around(a));
      else if (name === "prefix" && text(a) != null && b) walk(b, joinPath(base, text(a)), layouts);
    }
    for (const statement of source.statements) if (ts.isExportAssignment(statement)) walk(statement.expression.kind === ts.SyntaxKind.SatisfiesExpression ? statement.expression.expression : statement.expression, "/");
    return flat ? [...routes, ...(await flatRoutes(ctx, dir))] : routes;
  },
};

// TanStack Router file routes: the id passed to createFileRoute (or
// getRouteApi) names folders, not only the address: "(group)" and "_layout"
// segments add no path, "posts_" opts out of nesting, "$id" is a parameter,
// and so is "{$id}" with fixed text beside it in its segment
const FILE_ROUTE = /^(?:create(?:Lazy)?FileRoute|getRouteApi)$/;
function fileRoutePath(id) {
  const parts = id.split("/").filter((p) => p && !/^\(.*\)$/.test(p) && !p.startsWith("_") && p !== "index")
    .map((p) => (p === "$" ? ":splat*" : p.replace(/_$/, "").replace(/^\$/, ":").replace(/\{\$(\w+)\}/g, ":$1")));
  return joinPath(...parts);
}
// No page: a route with server handlers and nothing to render that serves a
// file (/sitemap.xml, /llms.txt) or an endpoint (/api/…, /mcp), and the
// builder's own routes in "__" folders, such as Lovable's
// /__mockup/preview/$ and /__component/preview/$. A server route anywhere
// else may answer with a page's HTML (a static site served from "/"), so it
// stays
const builderOwn = (id) => id.split("/").some((p) => p.startsWith("__") && p !== "__root");
const ENDPOINT = new Set(["api", "mcp", "rpc", "trpc", "webhook", "webhooks"]);
const endpointPath = (id) => {
  const parts = id.split("/").filter(Boolean);
  return ENDPOINT.has(parts[0]) || /\.[a-z0-9]+$/i.test(parts.at(-1) ?? "");
};
function serverOnly(call) {
  const outer = call.parent;
  const options = ts.isCallExpression(outer) && outer.expression === call ? outer.arguments[0] : null;
  if (!options || !ts.isObjectLiteralExpression(options)) return false;
  const names = options.properties.map((p) => p.name?.getText?.()).filter(Boolean);
  return names.includes("server") && !names.includes("component");
}
export async function fileRoutesIn(file, source) {
  const routes = [];
  (function visit(node) {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && FILE_ROUTE.test(node.expression.text) && text(node.arguments[0]) != null) {
      if (builderOwn(text(node.arguments[0])) || (serverOnly(node) && endpointPath(text(node.arguments[0])))) return;
      routes.push({ id: text(node.arguments[0]), path: fileRoutePath(text(node.arguments[0])), file, line: lineOf(source, node.arguments[0]), kind: "file-route", component: node.expression.text === "getRouteApi" ? null : file });
      return;
    }
    ts.forEachChild(node, visit);
  })(source);
  return routes;
}
export const tanstack = {
  name: "tanstack",
  async read({ files, read, parse }) {
    const routes = [];
    for (const file of sources(files)) {
      const content = await read(file);
      if (content && /create(?:Lazy)?FileRoute|getRouteApi/.test(content)) routes.push(...(await fileRoutesIn(file, await parse(file))));
    }
    // A route shows inside each one whose id its own goes on from, outermost
    // first: "/_authenticated/tasks/" in "/_authenticated", whose address is
    // another page's. "/posts_/$id" goes on from no "/posts"
    const byId = new Map();
    for (const { id, component } of routes) if (component) byId.set(id, [...byId.get(id) ?? [], component]);
    return routes.map(({ id, ...route }) => ({ ...route, layouts: route.component ? [...id.slice(1).matchAll(/\//g)].flatMap(({ index }) => byId.get(id.slice(0, index + 1)) ?? []).filter((file) => file !== route.component) : [] }));
  },
};
