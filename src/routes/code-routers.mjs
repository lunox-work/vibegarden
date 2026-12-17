// Routers declared in code: React Router and Vue Router route trees (JSX
// <Route> elements and { path, children } objects), React Router v7 /
// Remix route config and flat route files, and TanStack file routes
import ts from "typescript";
import { posix } from "node:path";
import { lineOf, literalText as text } from "./files.mjs";
import { cleanRoutePath, joinPath } from "./paths.mjs";
import { resolveImport } from "./imports.mjs";
import { GENERATED, SOURCE } from "../source-files.mjs";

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

// Local names a file imports, with the module each comes from, lazy
// components among them (const About = lazy(() => import("./About")))
function importsOf(source) {
  const names = new Map();
  for (const statement of source.statements) {
    if (ts.isVariableStatement(statement)) {
      for (const d of statement.declarationList.declarations) {
        const from = ts.isIdentifier(d.name) ? lazyModule(d.initializer) : null;
        if (from) names.set(d.name.text, from);
      }
      continue;
    }
    if (!ts.isImportDeclaration(statement) || !statement.importClause) continue;
    const from = statement.moduleSpecifier.text, clause = statement.importClause;
    if (clause.name) names.set(clause.name.text, from);
    if (clause.namedBindings && ts.isNamedImports(clause.namedBindings)) for (const el of clause.namedBindings.elements) names.set(el.name.text, from);
  }
  return names;
}

// The page component a route renders, as a file: the innermost imported
// tag in element={...} (a wrapper like <ProtectedRoute> is skipped), a
// Component/component identifier, or a lazy import("./page")
function componentOf(node, file, imports, has, aliases) {
  let found = null;
  const resolve = (spec) => (spec ? resolveImport(file, spec, has, aliases) : null);
  function visit(n) {
    if (ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) {
      const hit = resolve(imports.get(n.tagName.getText()));
      if (hit) found = hit;
    } else if (ts.isIdentifier(n) && !found) {
      found = resolve(imports.get(n.text));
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
          for (const p of d.initializer.properties) if ((ts.isPropertyAssignment(p) || ts.isShorthandPropertyAssignment(p)) && (ts.isIdentifier(p.name) || ts.isStringLiteral(p.name))) routes.push({ path: joinPath(p.name.text), file, line: lineOf(source, p), kind: "router-code", component: componentOf(ts.isPropertyAssignment(p) ? p.initializer : p.name, file, imports, has, aliases) });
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
      if (mine.routes.length || mine.mounts.length) local.set(file, mine);
    }

    // The files one file's code names. rendered: as a tag outside every
    // route, so shown wherever the file is. outside: anywhere but as the
    // component of a route ending in /*
    const uses = new Map();
    async function usesOf(file) {
      if (uses.has(file)) return uses.get(file);
      const found = { rendered: new Set(), outside: new Set() };
      uses.set(file, found);
      const source = PARSED.test(file) ? await parse(file) : null;
      if (!source) return found;
      const imports = importsOf(source);
      const fileOf = (spec) => (spec ? resolveImport(file, spec, has, aliases) : null);
      const note = (hit, where, tag) => { if (!hit || hit === file) return; if (where !== "splat") found.outside.add(hit); if (tag && !where) found.rendered.add(hit); };
      // where: null outside every route, else the kind of route whose component this is
      (function walk(node, where) {
        if (ts.isImportDeclaration(node)) return;
        if (ts.isExportDeclaration(node)) return void (node.moduleSpecifier && note(fileOf(text(node.moduleSpecifier)), where));
        if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && lazyModule(node.initializer)) return;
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
        if (el) note(fileOf(imports.get(el.tagName.getText())), where, true);
        else if (ts.isIdentifier(node)) note(fileOf(imports.get(node.text)), where);
        else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) note(fileOf(text(node.arguments[0])), where);
        ts.forEachChild(node, (child) => walk(child, where));
      })(source, null);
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
    const reached = new Set();
    for (const [file, mine] of local) for (const mount of mine.mounts) {
      const reach = await reachOf(mount.component);
      for (const hit of reach) reached.add(hit);
      mount.targets = [...reach].filter((hit) => hit !== file && local.has(hit));
    }
    // Whether a file's routes are at the root too: no mount reaches it, or
    // something at the root names it outside a route ending in /*
    const atRoot = new Map();
    async function rootToo(file, trail = []) {
      if (!reached.has(file)) return true;
      if (atRoot.has(file)) return atRoot.get(file);
      if (trail.includes(file)) return false;
      const stem = posix.basename(file).replace(/\.[^.]+$/, ""), name = stem === "index" ? posix.basename(posix.dirname(file)) : stem;
      let yes = false;
      for (const other of all) {
        if (other === file || !(await read(other))?.includes(name) || !(await usesOf(other)).outside.has(file)) continue;
        if (await rootToo(other, [...trail, file])) { yes = true; break; }
      }
      // A no found part-way round a loop of files is not the last word
      if (yes || !trail.length) atRoot.set(file, yes);
      return yes;
    }
    const emitted = new Set();
    function emit(file, base, around, chain) {
      const key = `${file}\0${base}`;
      if (emitted.has(key) || chain.length > MOUNT_DEPTH) return;
      emitted.add(key);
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
    for (const file of local.keys()) if (await rootToo(file)) emit(file, "/", [], []);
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
export async function fileRoutesIn(file, source) {
  const routes = [];
  (function visit(node) {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && FILE_ROUTE.test(node.expression.text) && text(node.arguments[0]) != null) {
      routes.push({ path: fileRoutePath(text(node.arguments[0])), file, line: lineOf(source, node.arguments[0]), kind: "file-route", component: node.expression.text === "getRouteApi" ? null : file });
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
    return routes;
  },
};
