// What the app's code says about itself in the head of its pages: the tags
// of its index.html (or SvelteKit's src/app.html), the metadata a Next.js
// app exports from its root layout, and the head a TanStack app gives its
// root route. Read for the app's name
// (src/app-name.mjs) and its icon (src/icon.mjs), from the code only: what a
// value is worked out to be while the app runs is never guessed
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import ts from "typescript";

const PAGES = ["index.html", "src/app.html", "public/index.html"];
const LAYOUTS = ["app", "src/app"].flatMap((dir) => ["tsx", "jsx", "ts", "js"].map((ext) => `${dir}/layout.${ext}`));
const ROOT_ROUTES = ["src/routes", "app/routes", "src/app/routes"].flatMap((dir) => ["tsx", "jsx", "ts", "js"].map((ext) => `${dir}/__root.${ext}`));
const textOf = (root, file) => readFile(join(root, file), "utf8").catch(() => null);

// The app's own pages, without what is commented out: [{ page, html }]
export async function readPages(root) {
  const pages = [];
  for (const page of PAGES) {
    const html = await textOf(root, page);
    if (html != null) pages.push({ page, html: uncommented(html) });
  }
  return pages;
}
export const uncommented = (html) => String(html).replace(/<!--[\s\S]*?-->/g, "");

// Each <name …> tag of a page as a function that gives an attribute, or null
export function tagsOf(html, name) {
  return [...html.matchAll(new RegExp(`<${name}\\b(?:"[^"]*"|'[^']*'|[^'">])*>`, "gi"))].map(([tag]) => (attr) =>
    tag.match(new RegExp(`(?:^|[\\s"'])${attr}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i"))?.slice(1).find((v) => v != null) ?? null);
}

// A value written out in the code: text, lists and objects, through the
// consts of the same file. Anything else is undefined
const MAX_DEPTH = 20;
function valueOf(node, consts, depth = 0) {
  if (!node || depth > MAX_DEPTH) return undefined;
  const read = (n) => valueOf(n, consts, depth + 1);
  if (ts.isStringLiteralLike(node)) return node.text;
  if (ts.isAsExpression(node) || ts.isSatisfiesExpression(node) || ts.isParenthesizedExpression(node)) return read(node.expression);
  if (ts.isTemplateExpression(node)) {
    let text = node.head.text;
    for (const span of node.templateSpans) {
      const value = read(span.expression);
      if (typeof value !== "string") return undefined;
      text += value + span.literal.text;
    }
    return text;
  }
  if (ts.isArrayLiteralExpression(node)) return node.elements.map(read);
  if (ts.isObjectLiteralExpression(node)) {
    const out = Object.create(null);
    for (const p of node.properties) {
      if (ts.isShorthandPropertyAssignment(p)) out[p.name.text] = read(p.name);
      else if (ts.isPropertyAssignment(p) && (ts.isIdentifier(p.name) || ts.isStringLiteralLike(p.name))) out[p.name.text] = read(p.initializer);
    }
    return out;
  }
  if (ts.isIdentifier(node)) return consts.has(node.text) ? read(consts.get(node.text)) : undefined;
  if (ts.isPropertyAccessExpression(node)) {
    const on = read(node.expression);
    return on && typeof on === "object" && !Array.isArray(on) ? on[node.name.text] : undefined;
  }
  return undefined;
}

// A file, and the consts at its top
function parsed(file, text) {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, /x$/.test(file) ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const consts = new Map();
  for (const s of source.statements) {
    if (!ts.isVariableStatement(s) || !(s.declarationList.flags & ts.NodeFlags.Const)) continue;
    for (const d of s.declarationList.declarations) if (ts.isIdentifier(d.name) && d.initializer) consts.set(d.name.text, d.initializer);
  }
  return { source, consts };
}

// What a TanStack app's root route gives as its `head`, as far as it is
// written out there: { meta: [{ title }, { name, content }], links }, null
// without one. createRootRoute({ head: () => ({ … }) }), and
// createRootRouteWithContext<…>()({ … })
export async function rootRouteHead(root) {
  for (const file of ROOT_ROUTES) {
    const text = await textOf(root, file);
    if (text == null) continue;
    const { source, consts } = parsed(file, text);
    let head = null;
    const look = (node) => {
      if (head) return;
      if (ts.isCallExpression(node) && ts.isObjectLiteralExpression(node.arguments[0] ?? node) && /^createRootRoute(?:WithContext)?\b/.test(node.expression.getText(source))) {
        const own = node.arguments[0].properties.find((p) => p.name?.getText(source) === "head");
        const made = own && ts.isPropertyAssignment(own) ? own.initializer : own;
        const body = made && (ts.isArrowFunction(made) || ts.isFunctionExpression(made) || ts.isMethodDeclaration(made)) ? made.body : null;
        head = body && ts.isBlock(body) ? body.statements.find(ts.isReturnStatement)?.expression : body;
      }
      ts.forEachChild(node, look);
    };
    look(source);
    const value = valueOf(head, consts), list = (v) => (Array.isArray(v) ? v.filter((x) => x && typeof x === "object" && !Array.isArray(x)) : []);
    return value && typeof value === "object" && !Array.isArray(value) ? { meta: list(value.meta), links: list(value.links) } : null;
  }
  return null;
}

// What a Next.js app's root layout exports as `metadata`, as far as it is
// written out there; null without one
export async function nextMetadata(root) {
  for (const file of LAYOUTS) {
    const text = await textOf(root, file);
    if (text == null) continue;
    const { consts } = parsed(file, text);
    const value = valueOf(consts.get("metadata"), consts);
    return value && typeof value === "object" && !Array.isArray(value) ? value : null;
  }
  return null;
}
