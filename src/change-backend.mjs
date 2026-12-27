// What a change did to the code behind an app that no rule and no migration
// says: an API route, a server action, the check before pages open, an edge
// function, a scheduled job, the environment an app needs. A line for each,
// which part it is and its code in both versions, read from the code and
// never seen by a browser. Only what behaves otherwise counts: both versions
// are compared with types, comments and formatting taken out.
// Pure: the texts come from src/change-code.mjs, which also names the parts
// code is behind and the pages each line is on.
// Spec: docs/specs/2026-12-23-backend-changes-design.md
import ts from "typescript";
import { addressOf } from "./behind.mjs";
import { accessLines } from "./change-access.mjs";
import { controlsInMarkup, sameControl } from "./change-controls.mjs";
import { factsIn, factsSaid } from "./change-facts.mjs";
import { definedLines, DOCUMENTS } from "./change-schema.mjs";
import { hidden, hiddenSettings } from "./change-secrets.mjs";
import { DRIZZLE, keysIn, linkIn, unitsIn } from "./code-reach.mjs";
import { COMPONENT, scriptAt } from "./last-change.mjs";
import { draws, hasJsx, parseCode } from "./parse-code.mjs";
import { isSource } from "./source-files.mjs";
import { cronWords } from "./sql-words.mjs";
import { isObj, squash } from "./util.mjs";

const JSX = /\.[jt]sx$/;
// Server code in another language, tools and tests aside
const OTHER = /\.(?:py|go|rb|php|rs|java|kt|cs|exs?)$/, ASIDE = /(?:^|\/)(?:tests?|__tests__|scripts?|tools?|bin|docs?|examples?|bots?|notebooks?|node_modules)\/|(?:^|\/)(?:test_[^/]*|[^/]*_test)\.\w+$|(?:^|\/)\./;
const GUARD = /^(?:src\/)?(?:middleware|proxy)\.[cm]?[jt]s$/;
const CONFIG = /^(?:next\.config\.[cm]?[jt]s|nuxt\.config\.[cm]?[jt]s|vercel\.json|netlify\.toml|wrangler\.(?:toml|jsonc?)|firebase\.json|supabase\/config\.toml)$/;
const ACCESS = /(?:^|\/)(?:firestore|storage|database)\.rules(?:\.json)?$/;
export const ENV = /(?:^|\/)\.env(?:\.[\w.-]+)?$/, EXAMPLE = /(?:example|sample|template|dist)$/;
export const guardFile = (file) => GUARD.test(file);
// Whether a file may have a line here, by its name
export const mayBeBehind = (file) => ENV.test(file) || CONFIG.test(file) || ACCESS.test(file) || file.endsWith(".prisma") || isSource(file) || COMPONENT.test(file) || (OTHER.test(file) && !ASIDE.test(file));

// "createProject" → "create project"
export const wordsOf = (name) => name.replace(/([a-z\d])([A-Z])/g, "$1 $2").replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2").replace(/[_-]+/g, " ").trim().toLowerCase();
// A function of the app's host, by its folder or file: Supabase's, Netlify's
export const functionOf = (file) => { const m = /^supabase\/functions\/([^/]+)\/|^netlify\/(?:edge-)?functions\/([^/.]+)/.exec(file); return m && !(m[1] ?? m[2]).startsWith("_") ? m[1] ?? m[2] : null; };

// ---- What a script does, apart from how it is written ----
// Its syntax in one line, types, comments, brackets and layout left out. taken:
// nodes that are units of their own, said by where they stand alone. values:
// gets the values written out in it, by their place in the line's pieces
const SETS = ts.NodeFlags.Const | ts.NodeFlags.Let;
function shapeOf(node, taken = null) { return piecesOf(node, taken).join(""); }
// The names a piece of code gives by itself, by their order: one called
// something else is the same. One the file has at its top is no local
function localsOf(node, once = null) {
  const names = new Map(), add = (name) => { if (!name) return; if (ts.isIdentifier(name)) { if (!names.has(name.text)) names.set(name.text, `$${names.size} `); } else if (name.elements) for (const e of name.elements) add(e.name); };
  (function walk(n) {
    if (ts.isParameter(n) || (ts.isVariableDeclaration(n) && !(ts.isVariableDeclarationList(n.parent) && n.parent.parent?.parent && ts.isSourceFile(n.parent.parent.parent))) && !(ts.isIdentifier(n.name) && once?.get(n.name.text) === n)) add(n.name);
    ts.forEachChild(n, walk);
  })(node);
  return names;
}
const isLog = (n) => ts.isExpressionStatement(n) && ts.isCallExpression(n.expression) && ts.isPropertyAccessExpression(n.expression.expression) && ts.isIdentifier(n.expression.expression.expression) && n.expression.expression.expression.text === "console";
const isLoop = (n) => ts.isForStatement(n) || ts.isForOfStatement(n) || ts.isForInStatement(n) || ts.isWhileStatement(n);
const isMade = (n) => !!n && (ts.isArrowFunction(n) || ts.isFunctionExpression(n));
// const hashed = await hash(password), used in one place alone: read where it
// is used, for one written out there is the same. name → what it is given
function onceIn(node) {
  const made = new Map(), uses = new Map(), twice = new Set();
  (function walk(n) {
    if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer && ts.isVariableDeclarationList(n.parent) && n.parent.flags & ts.NodeFlags.Const && n.parent.declarations.length === 1 && ts.isVariableStatement(n.parent.parent) && !ts.isSourceFile(n.parent.parent.parent) && !isMade(n.initializer)) { if (made.has(n.name.text)) twice.add(n.name.text); made.set(n.name.text, n); }
    else if (ts.isParameter(n) || ts.isBindingElement(n)) { if (ts.isIdentifier(n.name)) twice.add(n.name.text); }
    if (isLog(n)) return;
    if (ts.isIdentifier(n) && !(ts.isPropertyAccessExpression(n.parent) && n.parent.name === n) && !(ts.isVariableDeclaration(n.parent) && n.parent.name === n) && !(ts.isPropertyAssignment(n.parent) && n.parent.name === n)) uses.set(n.text, (uses.get(n.text) ?? 0) + 1);
    ts.forEachChild(n, walk);
  })(node);
  return new Map([...made].filter(([name]) => uses.get(name) === 1 && !twice.has(name)));
}
// fixed: the file's own constants, each by the value it has: 20 and
// PAGE_SIZE are one, wherever the 20 is written
function piecesOf(node, taken = null, values = null, fixed = null) {
  const out = [], once = new Map([...onceIn(node)].filter(([, at]) => !taken?.has(at) && !taken?.has(at.parent.parent))), locals = localsOf(node, once);
  const named = (n) => { const up = n.parent; return !(ts.isPropertyAccessExpression(up) && up.name === n) && !((ts.isPropertyAssignment(up) || ts.isMethodDeclaration(up) || ts.isPropertyDeclaration(up) || ts.isJsxAttribute(up)) && up.name === n) && !(ts.isBindingElement(up) && up.propertyName === n); };
  // export async function GET() {} and export const GET = async () => {}
  const made = (name, holder, fn) => {
    out.push(`made(${(holder.modifiers ?? []).filter((m) => [ts.SyntaxKind.ExportKeyword, ts.SyntaxKind.DefaultKeyword].includes(m.kind)).map((m) => m.kind).join()} ${name} `);
    body(fn);
    out.push(")");
  };
  const body = (fn) => {
    out.push(`fn${fn.modifiers?.some((m) => m.kind === ts.SyntaxKind.AsyncKeyword) ? "a" : ""}${fn.asteriskToken ? "*" : ""}(`);
    for (const p of fn.parameters) walk(p);
    out.push("{");
    if (ts.isBlock(fn.body)) for (const s of fn.body.statements) walk(s); else { out.push(`${ts.SyntaxKind.ReturnStatement}(`); walk(fn.body); out.push(")"); }
    out.push("})");
  };
  function walk(n) {
    if (taken?.has(n)) { if (!(ts.isMethodDeclaration(n) && ts.isClassDeclaration(n.parent))) out.push("#"); return; }
    // What is only written to the log
    if (isLog(n)) return;
    // void start(): said not to be waited for, and not waited for before
    if (ts.isExpressionStatement(n) && ts.isVoidExpression(n.expression)) { out.push(`${n.kind}(`); walk(n.expression.expression); out.push(")"); return; }
    if (ts.isBlock(n) && (ts.isIfStatement(n.parent) || isLoop(n.parent))) { const all = n.statements.filter((s) => !isLog(s)); if (all.length === 1) { walk(all[0]); return; } }
    if (ts.isFunctionDeclaration(n) && n.name && n.body) { made(locals.get(n.name.text)?.trim() ?? n.name.text, n, n); return; }
    if (ts.isVariableStatement(n) && n.declarationList.declarations.length === 1 && ts.isIdentifier(n.declarationList.declarations[0].name) && isMade(n.declarationList.declarations[0].initializer) && !taken?.has(n.declarationList.declarations[0].initializer)) { const { name, initializer } = n.declarationList.declarations[0]; made(locals.get(name.text)?.trim() ?? name.text, n, initializer); return; }
    if (isMade(n)) { body(n); return; }
    // A route of a chain is told by itself, and the chain without it
    const rest = linkIn(n, taken);
    if (rest) { walk(rest); return; }
    if (ts.isShorthandPropertyAssignment(n) && once.has(n.name.text)) { out.push(`${ts.SyntaxKind.PropertyAssignment}(`, `${n.name.text} `); walk(once.get(n.name.text).initializer); out.push(")"); return; }
    if (ts.isShorthandPropertyAssignment(n)) { out.push(`${ts.SyntaxKind.PropertyAssignment}(`, `${n.name.text} `, locals.get(n.name.text) ?? `${n.name.text} `, ")"); return; }
    if (ts.isBindingElement(n) && !n.propertyName && !n.dotDotDotToken && ts.isObjectBindingPattern(n.parent) && ts.isIdentifier(n.name)) { out.push(`${n.kind}(`, `${n.name.text} `, locals.get(n.name.text) ?? `${n.name.text} `); if (n.initializer) walk(n.initializer); out.push(")"); return; }
    // Its own line is left out, and it stands where it is used
    if (ts.isVariableStatement(n) && n.declarationList.declarations.length === 1 && ts.isIdentifier(n.declarationList.declarations[0].name) && once.get(n.declarationList.declarations[0].name.text) === n.declarationList.declarations[0]) return;
    if (ts.isIdentifier(n) && named(n)) {
      const from = once.get(n.text);
      if (from && n.parent !== from) { walk(from.initializer); return; }
      if (locals.has(n.text)) { out.push(locals.get(n.text)); return; }
      const held = fixed?.get(n.text);
      if (held && n.parent !== held.parent) { walk(held); return; }
    }
    if (ts.isTypeNode(n) && !ts.isExpressionWithTypeArguments(n)) return;
    if (ts.isTypeParameterDeclaration(n) || ts.isInterfaceDeclaration(n) || ts.isTypeAliasDeclaration(n)) return;
    if (ts.isParenthesizedExpression(n) || ts.isAsExpression(n) || ts.isNonNullExpression(n) || ts.isSatisfiesExpression(n)) { walk(n.expression); return; }
    if (ts.isIdentifier(n) || ts.isPrivateIdentifier(n)) { out.push(`${n.text} `); return; }
    if (ts.isJsxText(n)) { const said = squash(n.text); if (said) out.push(`${JSON.stringify(said)} `); return; }
    if (ts.isNumericLiteral(n) || ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) values?.set(out.length, n);
    if (ts.isLiteralExpression(n) || ts.isTemplateHead(n) || ts.isTemplateMiddle(n) || ts.isTemplateTail(n)) { out.push(`${n.kind === ts.SyntaxKind.NoSubstitutionTemplateLiteral ? ts.SyntaxKind.StringLiteral : n.kind}${JSON.stringify(n.text)} `); return; }
    if (n.kind === ts.SyntaxKind.ReadonlyKeyword || n.kind === ts.SyntaxKind.PrivateKeyword || n.kind === ts.SyntaxKind.PublicKeyword || n.kind === ts.SyntaxKind.ProtectedKeyword) return;
    if (n.kind === ts.SyntaxKind.TrueKeyword || n.kind === ts.SyntaxKind.FalseKeyword) values?.set(out.length, n);
    out.push(`${n.kind}${ts.isVariableDeclarationList(n) ? `.${n.flags & SETS}` : n.operator ? `.${n.operator}` : ""}(`);
    ts.forEachChild(n, walk);
    out.push(")");
  }
  walk(node);
  return out;
}
// const PAGE_SIZE = 20, for this file alone: name → the 20
function fixedIn(source) {
  const all = new Map();
  for (const s of source.statements) if (ts.isVariableStatement(s) && !s.modifiers?.length && s.declarationList.flags & ts.NodeFlags.Const && s.declarationList.declarations.length === 1) {
    const { name, initializer: of } = s.declarationList.declarations[0];
    if (ts.isIdentifier(name) && of && (ts.isNumericLiteral(of) || ts.isStringLiteral(of) || ts.isNoSubstitutionTemplateLiteral(of)) && source.text.split(new RegExp(`(?<![\\w$.])${name.text.replace(/\$/g, "\\$")}(?![\\w$])`)).length > 2) all.set(name.text, of);
  }
  return all;
}
// One name in a line's piece, as the other version has it
// Next's two names for one thing: what was kept is read again
const calledNow = (piece, called) => { if (piece === "updateTag ") return "revalidateTag "; if (!called?.size) return piece; const name = /^(?:made\(\S* )?([\w$]+) $/.exec(piece)?.[1]; return name && called.has(name) ? piece.replace(`${name} `, `${called.get(name)} `) : piece; };
// Functions and constants called something else now, whose code is what it
// was: old name → new. files: { file, before, after } of a whole change
export function calledOtherwise(files) {
  const [was, now] = ["before", "after"].map((side) => { const out = new Map(); for (const { file, [side]: text } of files) if (text && isSource(file)) try { for (const [name, of] of partsOf(file, text).units) if (/^[A-Za-z_$][\w$]*$/.test(name)) (out.get(name) ?? out.set(name, []).get(name)).push(of.pieces); } catch { /* one that can't be parsed */ } return out; });
  const out = new Map(), taken = new Set(), body = (name, pieces) => pieces.map((piece) => (piece === `${name} ` || (piece.startsWith("made(") && piece.endsWith(` ${name} `)) ? piece.replace(`${name} `, "@ ") : piece)).join("");
  const fresh = new Map([...now].filter(([name, of]) => !was.has(name) && of.length === 1).map(([name, [pieces]]) => [body(name, pieces), name]));
  for (const [name, of] of was) if (!now.has(name) && of.length === 1 && of[0].length > 12) { const to = fresh.get(body(name, of[0])); if (to && !taken.has(to)) { out.set(name, to); taken.add(to); } }
  return out;
}
// How somebody signs in, written for a library: every page and route that
// asks who is there brings it in, and none of them is what changed in it
export const setsUpSignIn = (text) => /\b(?:betterAuth|NextAuth|createAuth|Lucia)\s*(?:<[^>]*>)?\(|:\s*(?:NextAuthOptions|AuthOptions|NextAuthConfig|AuthConfig|BetterAuthOptions)\b|satisfies\s+(?:NextAuthConfig|NextAuthOptions|AuthConfig|BetterAuthOptions)\b|\bproviders\s*:\s*\[\s*(?:\w*Provider|Credentials|Google|GitHub|Facebook|Discord|Email|Resend)\b/i.test(text);
// A script's units (code-reach.mjs) by name: name → { said: its tokens, from,
// to: its place in the text }. "(imports)" and "(loaded)": what it imports, and what runs as it is loaded
function partsOf(file, text, called = null) {
  const out = new Map(), source = parseCode(text, JSX.test(file) || hasJsx(file));
  // pieces, values: what it is said in, for the one value that is another
  const fixed = fixedIn(source);
  const add = (name, node, skip = null, route = false) => {
    const values = new Map(), pieces = piecesOf(node, skip, values, fixed).map((piece) => calledNow(piece, called)), said = pieces.join(""), old = out.get(name);
    if (old) { old.said += ` ${said}`; for (const [at, of] of values) old.values.set(old.pieces.length + at, of); old.pieces.push(...pieces); }
    else out.set(name, { said, pieces, values, from: (route && ts.isCallExpression(node) ? node.expression.name : node).getStart(source), to: node.getEnd(), facts: () => factsIn(node, skip) });
  };
  // const mailer = require("nodemailer"), brought in the older way
  const required = (node) => ts.isVariableStatement(node) && node.declarationList.declarations.every((d) => d.initializer && /^require\(\s*["'][^"']+["']\s*\)$/.test(d.initializer.getText(source)));
  for (const unit of unitsIn(source)) {
    if (required(unit.node)) continue;
    // router.get("/", …) by itself is its route, and nothing else that runs
    if (unit.side && ts.isExpressionStatement(unit.node) && unit.skip.has(unit.node.expression)) continue;
    // Told where it is used
    if (unit.names.length === 1 && fixed.has(unit.names[0])) continue;
    const as = unit.names.map((name) => called?.get(name) ?? name);
    add(as[0] ?? "(loaded)", unit.node, unit.skip, unit.route);
    for (const name of as.slice(1)) out.set(name, out.get(as[0]));
  }
  // In any order, and by the file's name: where it is kept is no news
  const brings = source.statements.filter((one) => (ts.isImportDeclaration(one) && !one.importClause?.isTypeOnly) || (ts.isExportDeclaration(one) && !one.isTypeOnly));
  for (const one of brings) add("(imports)", one);
  if (brings.length) { const of = out.get("(imports)"); of.said = brings.map((one) => { const from = one.moduleSpecifier?.text ?? "", names = one.importClause ? [one.importClause.name?.text ?? "", ...(one.importClause.namedBindings?.elements ?? []).filter((e) => !e.isTypeOnly).map((e) => squash(e.getText(source))).map((name) => called?.get(name) ?? name).sort()].join() || shapeOf(one.importClause) : squash(one.exportClause?.getText(source) ?? "*"); return `${names} ${/^(?:[.~]|@\/|#)/.test(from) ? from.split("/").at(-1).replace(/\.\w+$/, "") : from}`; }).sort().join("\n"); }
  // "use server": the whole file's functions, or those that say so inside
  const says = (body) => body?.statements?.some((s, i) => i < 3 && ts.isExpressionStatement(s) && ts.isStringLiteral(s.expression) && s.expression.text === "use server");
  const actions = new Map();
  (function walk(node) {
    if (ts.isFunctionLike(node) && node.body && ts.isBlock(node.body) && says(node.body)) {
      const named = node.name ?? (ts.isVariableDeclaration(node.parent) || ts.isPropertyAssignment(node.parent) ? node.parent.name : null);
      if (named) actions.set(named.getText(source), { said: shapeOf(node), from: node.getStart(source), to: node.getEnd() });
    }
    ts.forEachChild(node, walk);
  })(source);
  const shown = new Set(source.statements.flatMap((s) => (s.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword) ? (ts.isVariableStatement(s) ? s.declarationList.declarations.map((d) => d.name.getText(source)) : s.name ? [s.name.text] : []) : [])));
  return { units: out, serves: says(source) || convexServes(file, source), actions, shown, facts: factsIn(source) };
}

// ---- One value written otherwise ----
const CAPS = /^(?:limit|take)$/, TITLES = ["name", "title", "label", "id", "key", "slug"];
const keyIn = (p) => (p.name && (ts.isIdentifier(p.name) || ts.isStringLiteral(p.name)) ? p.name.text : null);
// What a value is called where it is written: { called: "cents", of: "Team" }
function calledOf(node) {
  while ((ts.isPrefixUnaryExpression(node.parent) && node.parent.operator === ts.SyntaxKind.MinusToken) || ts.isAsExpression(node.parent) || ts.isParenthesizedExpression(node.parent)) node = node.parent;
  const up = node.parent;
  if (ts.isVariableDeclaration(up) && ts.isIdentifier(up.name)) return { called: wordsOf(up.name.text) };
  if (ts.isCallExpression(up) && ts.isPropertyAccessExpression(up.expression) && up.arguments[0] === node && CAPS.test(up.expression.name.text)) return { called: up.expression.name.text };
  // openai("gpt-4o"), Ratelimit.slidingWindow(10, "1 h"), revalidatePath("/")
  if ((ts.isCallExpression(up) || ts.isNewExpression(up)) && up.arguments?.includes(node)) { const by = ts.isPropertyAccessExpression(up.expression) ? up.expression.name.text : ts.isIdentifier(up.expression) ? up.expression.text : null; return by && !/^(?:URL|push|get|set|has|log|error|warn|info|eq|neq|json|text|require|fetch|test|match|split|join|replace|includes|startsWith|endsWith|parseInt|Number|String|Error)$/.test(by) && !/Error$/.test(by) ? { called: wordsOf(by) } : null; }
  if (!ts.isPropertyAssignment(up) || up.initializer !== node || !keyIn(up)) return null;
  const beside = up.parent.properties.filter((p) => p !== up && ts.isPropertyAssignment(p) && ts.isStringLiteral(p.initializer)), title = TITLES.map((t) => beside.find((p) => keyIn(p) === t)).find(Boolean);
  return { called: wordsOf(keyIn(up)), ...(title && title.initializer.text.length <= 40 ? { of: title.initializer.text } : {}) };
}
// { called, of?, before, after } where all that differs in some units is one
// value written out under a name, or null. Never one that reads as a key
function oneValue(names, a, b) {
  const all = [], seen = new Set();
  for (const name of names) {
    const x = a?.get(name), y = b?.get(name);
    // export const maxDuration = 60, which only one side sets
    if ((!x || !y) && ROUTE_SET.test(name) && (x ?? y).values.size === 1) { const [of] = (x ?? y).values.values(); all.push(x ? [of, null] : [null, of]); continue; }
    if (!x || !y) return null;
    if (x.pieces.length !== y.pieces.length) { const of = y.pieces.length > x.pieces.length ? optionIn(y, x) : optionIn(x, y); if (!of || all.length >= MOST_VALUES) return null; all.push(y.pieces.length > x.pieces.length ? [null, of] : [of, null]); continue; }
    // One statement of many names is one unit
    if (seen.has(x)) continue;
    seen.add(x);
    for (const [i, piece] of x.pieces.entries()) if (piece !== y.pieces[i]) {
      if (all.length >= MOST_VALUES || !x.values.has(i) || !y.values.has(i)) return null;
      const pair = [x.values.get(i), y.values.get(i)];
      // One constant in many places is one
      if (!all.some((one) => one[0] === pair[0] && one[1] === pair[1])) all.push(pair);
    }
  }
  const said = all.map(sayValue);
  return said.length && said.every(Boolean) ? { ...said[0], ...(said.length > 1 ? { rest: said.slice(1) } : {}) } : null;
}
const MOST_VALUES = 4, ROUTE_SET = /^(?:maxDuration|revalidate|dynamic|runtime|preferredRegion|fetchCache)$/;
// { temperature: 0.2 }: the one setting written out that more has and less
// hasn't, all else the same; else null
function optionIn(more, less) {
  const n = more.pieces.length - less.pieces.length;
  let same = 0;
  while (same < less.pieces.length && more.pieces[same] === less.pieces[same]) same++;
  for (let from = same; from >= Math.max(0, same - n); from--) {
    if (!more.pieces[from].startsWith(`${ts.SyntaxKind.PropertyAssignment}(`)) continue;
    if (more.pieces.slice(from + n).join("") !== less.pieces.slice(from).join("") || more.pieces.slice(0, from).join("") !== less.pieces.slice(0, from).join("")) continue;
    const its = [...more.values].filter(([at]) => at >= from && at < from + n);
    if (its.length === 1) return its[0][1];
  }
  return null;
}
// Every setting a config writes, in one text; but: without its pictures'
function settingsOf(text, but = false) {
  const source = parseCode(text, false), out = [];
  (function walk(node) {
    if (ts.isPropertyAssignment(node) || ts.isMethodDeclaration(node) || ts.isShorthandPropertyAssignment(node)) {
      if (/^(?:newDevOverlay|devIndicators|allowedDevOrigins|compilerOptions|transpile|transpilePackages|optimizeDeps|css|postcss|webpack|turbopack|devtools)$/.test(keyIn(node) ?? "") || (but && keyIn(node) === "images")) return;
      if (!(node.initializer && ts.isObjectLiteralExpression(node.initializer))) { out.push(`${keyIn(node) ?? node.name.getText()}: ${shapeOf(node)}`); return; }
      // One that holds nothing else says nothing: vue: { compilerOptions: … }
      const at = out.length;
      ts.forEachChild(node, walk);
      if (out.length > at || !node.initializer.properties.length) out.push(`${keyIn(node)}: {`);
      return;
    }
    ts.forEachChild(node, walk);
  })(source);
  return out.sort().join("\n");
}
// The settings of a config written as code: a value that is another, or an
// option that came or went, all else the same
function settingIn(file, before, after) {
  const [a, b] = [before, after].map((text) => partsOf(file, text).units), names = [...new Set([...a.keys(), ...b.keys()])].filter((name) => name !== "(imports)" && a.get(name)?.said !== b.get(name)?.said);
  return names.length ? oneValue(names, a, b) : null;
}
function sayValue(found) {
  const sides = found.map((node) => (node ? calledOf(node) : undefined)), was = sides[0] ?? sides[1], now = sides[1] ?? sides[0];
  // A status is said by what it answers (change-facts.mjs)
  if (!was || was.called !== now?.called || was.of !== now.of || /^status(?: code)?$/.test(was.called)) return null;
  if (sides.includes(null)) return null;
  const words = found.filter(Boolean), clean = (v) => { const at = `${keyIn(words[0].parent) ?? was.called.replace(/ /g, "_")}: "${v}"`; return hidden(at) === at; };
  // A prompt, too long to show in a line
  if (words.length === 2 && words.every((node) => ts.isStringLiteralLike(node) && node.text.trim().split(/\s+/).length > 3) && words.some((node) => node.text.length > 60 || /\n/.test(node.text)) && words.every((node) => clean(node.text.replace(/\s+/g, " ")))) return { ...was, before: null, after: null, reworded: true };
  const said = found.map((node) => (!node ? "none" : ts.isLiteralExpression(node) ? `${ts.isPrefixUnaryExpression(node.parent) && node.parent.operator === ts.SyntaxKind.MinusToken ? "-" : ""}${node.text}` : node.kind === ts.SyntaxKind.TrueKeyword ? "yes" : "no"));
  if (said.some((v) => !v.trim() || v.length > 60 || /\n/.test(v)) || !said.every(clean)) return null;
  return { ...was, before: said[0], after: said[1] };
}
// convex/tasks.ts: export const add = mutation({ … }), which the app calls by name
const CONVEX = /^(?:internal)?(?:Query|Mutation|Action|query|mutation|action)$/;
const convexServes = (file, source) => /(?:^|\/)convex\/(?!_generated\/)[^.]*\.[jt]s$/.test(file) && source.statements.some((s) => ts.isVariableStatement(s) && s.declarationList.declarations.some((d) => d.initializer && ts.isCallExpression(d.initializer) && ts.isIdentifier(d.initializer.expression) && CONVEX.test(d.initializer.expression.text)));
const scriptShape = (file, text) => shapeOf(parseCode(text, hasJsx(file)));
// Each call that reads or saves data in a script, whole: supabase
// .from("projects").select("*").eq("archived", false)
function dataCalls(file, text) {
  const out = new Map();
  if (!keysIn(text).size) return out;
  const source = parseCode(text, JSX.test(file) || hasJsx(file));
  (function walk(node) {
    if (ts.isCallExpression(node)) {
      const own = source.text.slice(node.getStart(source), node.getEnd()), keys = keysIn(own);
      // The outermost call of a chain, and no wrapper round one
      let root = node;
      while (ts.isCallExpression(root) || ts.isPropertyAccessExpression(root)) root = root.expression;
      if (keys.size && ts.isIdentifier(root)) { for (const key of keys) out.set(`${key} ${shapeOf(node)}`, { key, from: node.getStart(source), to: node.getEnd() }); return; }
    }
    ts.forEachChild(node, walk);
  })(source);
  return out;
}

// ---- The lines that differ, and the code shown ----
const linesOf = (text) => (text === null || text === undefined || text === "" ? [] : text.replace(/\r\n/g, "\n").replace(/\n$/, "").split("\n"));
// Runs of lines that differ: [{ a: [from, to], b: [from, to] }], counted from 0
export function hunksOf(before, after) {
  const a = linesOf(before), b = linesOf(after);
  let top = 0, end = 0;
  while (top < a.length && top < b.length && a[top] === b[top]) top++;
  while (end < a.length - top && end < b.length - top && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
  const m = a.length - top - end, n = b.length - top - end;
  if (!m && !n) return [];
  // Too much to line up: one run
  if (!m || !n || m * n > 4_000_000) return [{ a: [top, top + m], b: [top, top + n] }];
  const wide = n + 1, longest = new Uint32Array((m + 1) * wide);
  for (let i = m - 1; i >= 0; i--) for (let j = n - 1; j >= 0; j--) longest[i * wide + j] = a[top + i] === b[top + j] ? longest[(i + 1) * wide + j + 1] + 1 : Math.max(longest[(i + 1) * wide + j], longest[i * wide + j + 1]);
  const out = [];
  let i = 0, j = 0;
  while (i < m || j < n) {
    if (i < m && j < n && a[top + i] === b[top + j]) { i++; j++; continue; }
    const from = [i, j];
    while ((i < m || j < n) && !(i < m && j < n && a[top + i] === b[top + j])) if (j >= n || (i < m && longest[(i + 1) * wide + j] >= longest[i * wide + j + 1])) i++; else j++;
    out.push({ a: [top + from[0], top + i], b: [top + from[1], top + j] });
  }
  return out;
}
const SHOWN = 12, ROUND = 2;
// A run of lines with a little of what is round it, as rules carry code:
// { file, line, text, mark }
export function snippet(file, text, [from, to]) {
  const lines = linesOf(text), first = Math.max(0, from - ROUND), last = Math.min(lines.length, Math.min(to + ROUND, first + SHOWN));
  if (!lines.length) return null;
  const kept = lines.slice(first, last), indents = kept.filter((l) => l.trim()).map((l) => /^\s*/.exec(l)[0].length), indent = indents.length ? Math.min(...indents) : 0;
  const cut = kept.map((l) => l.slice(Math.min(indent, /^\s*/.exec(l)[0].length)).slice(0, 400).trimEnd()), upTo = (n) => cut.slice(0, n).reduce((sum, l) => sum + l.length + 1, 0);
  const start = upTo(from - first), end = Math.min(cut.join("\n").length, Math.max(start, upTo(Math.min(to, last) - first) - 1));
  return { file, line: first + 1, text: cut.join("\n"), mark: to > from ? [start, end] : [0, 0] };
}
// The code round some place of a file that changed: the edit that is in it, or
// nearest after its start. at: where in the newer text, or null
export function codeAt(file, before, after, at) {
  const hunks = hunksOf(before, after).filter((h) => [...linesOf(before).slice(...h.a), ...linesOf(after).slice(...h.b)].some((l) => !NOTHING.test(l) && !IMPORTS.test(l)));
  if (!hunks.length) return null;
  const line = at ? after.slice(0, at[0]).split("\n").length - 1 : 0, hunk = hunks.find((h) => h.b[0] <= line && h.b[1] > line) ?? hunks[0], [x, y] = [before === null ? null : snippet(file, hidden(before), hunk.a), after === null ? null : snippet(file, hidden(after), hunk.b)];
  return { ...(x ? { before: x } : {}), ...(y ? { after: y } : {}) };
}
const NOTHING = /^\s*(?:(?:\/\/|\*|\/\*|#).*|[{}()[\];,]*)$/, IMPORTS = /^\s*(?:import\b|from\b|.*\bfrom\s+["'][^"']+["'];?\s*$)/;

// ---- Files that are no script ----
// A value in quotes may go on over many lines, and a private key's own lines read as names
export const envNames = (text) => new Map([...(text ?? "").replace(/-----BEGIN [\s\S]*?(?:-----END [^\n]*|$)/g, (key) => key.replace(/\n/g, "")).matchAll(/^[ \t]*(?:export[ \t]+)?([A-Za-z_]\w*)[ \t]*=[ \t]*("(?:\\[\s\S]|[^"\\])*"|'[^']*'|`[^`]*`|[^\n]*)/gm)].map((m) => [m[1], m[2].trim()]));
const json = (text) => { try { return JSON.parse(text.replace(/^\s*\/\/.*$/gm, "")); } catch { return null; } };
// Every value of a settings file by its place, those it hands the app aside
const leavesOf = (of, at = "", out = new Map()) => { for (const [key, value] of Object.entries(of)) { if (/^(?:env|vars|secrets)$/.test(key)) out.set(`${at}${key} `, JSON.stringify(value)); else if (value && typeof value === "object") leavesOf(value, `${at}${key} `, out); else out.set(`${at}${key}`, value); } return out; };
// "App settings, “max duration”: none → 60", where one value is all that differs
function oneSetting(before, after) {
  const [was, now] = [before, after].map((text) => { const all = text && json(text); return isObj(all) ? leavesOf(all) : null; });
  if (!was || !now) return null;
  const other = [...new Set([...was.keys(), ...now.keys()])].filter((at) => was.get(at) !== now.get(at)), name = other[0]?.split(" ").at(-1);
  if (other.length !== 1 || !name) return null;
  const [a, b] = [was, now].map((of) => (of.has(other[0]) ? String(of.get(other[0])) : "none"));
  return [a, b].every((v) => v.length <= 60 && hidden(`${name}: "${v}"`) === `${name}: "${v}"`) ? { called: wordsOf(name), before: a, after: b } : null;
}
// Which of Supabase's functions ask for a sign-in before they run
const askedIn = (text) => { const out = new Map(); let name = null; for (const l of (text ?? "").split(/\r?\n/)) { const head = /^\s*\[(?:functions\.["']?([\w-]+)["']?)?/.exec(l); if (head) name = head[1] ?? null; const of = name && /^\s*verify_jwt\s*=\s*(true|false)/.exec(l); if (of) out.set(name, of[1] === "true"); } return out; };
const cronsOf = (text) => { const all = text && json(text)?.crons; return new Map((Array.isArray(all) ? all : []).filter((c) => isObj(c) && typeof c.path === "string" && typeof c.schedule === "string").map((c) => [c.path, cronWords(c.schedule)])); };
const redirectsIn = (text) => new Map([...(text ?? "").matchAll(/\bsource\s*:\s*["'`]([^"'`]+)["'`]\s*,\s*destination\s*:\s*["'`]([^"'`$]+)["'`]/g)].map((m) => [m[1], m[2]]));
const listed = (names) => (names.length > 3 ? `${names.slice(0, 3).join(", ")} and ${names.length - 3} more` : names.join(", ").replace(/, ([^,]*)$/, " and $1"));

// The pages a proxy or middleware runs before: its matcher's patterns,
// "all" with none, or null where they aren't written out
export function matcherOf(text) {
  if (text === null || text === undefined) return null;
  const source = parseCode(text, false);
  const held = source.statements.filter(ts.isVariableStatement).flatMap((s) => [...s.declarationList.declarations]).find((d) => d.name.getText(source) === "config")?.initializer;
  if (!held) return "all";
  const object = ts.isAsExpression(held) || ts.isSatisfiesExpression(held) ? held.expression : held;
  const given = ts.isObjectLiteralExpression(object) ? object.properties.find((p) => p.name?.getText(source) === "matcher") : null;
  if (!given) return ts.isObjectLiteralExpression(object) ? "all" : null;
  const written = (n) => (n && (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) ? n.text : null);
  const one = (n) => (ts.isObjectLiteralExpression(n) ? written(n.properties.find((p) => p.name?.getText(source) === "source")?.initializer) : written(n));
  const node = given.initializer, all = !node ? [null] : ts.isArrayLiteralExpression(node) ? node.elements.map(one) : [one(node)];
  return all.every((p) => p !== null) ? all : null;
}
// Whether a page's address is one a matcher names, as path-to-regexp reads it
export function matched(matcher, path) {
  if (matcher === "all") return true;
  if (!Array.isArray(matcher)) return false;
  const address = path.split("/").map((part) => part.replace(/:\w+\*?/g, "x")).join("/") || "/";
  return matcher.some((pattern) => {
    let out = "", rest = pattern;
    while (rest) {
      const named = /^\/:\w+(\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\))?([*+?])?/.exec(rest);
      if (named) { const of = named[1] ? `(?:${named[1].slice(1, -1)})` : "[^/]+"; out += { "*": `(?:/${of}(?:/${of})*)?`, "+": `/${of}(?:/${of})*`, "?": `(?:/${of})?` }[named[2]] ?? `/${of}`; rest = rest.slice(named[0].length); continue; }
      const group = /^\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\)/.exec(rest);
      if (group) { out += `(?:${group[0].slice(1, -1)})`; rest = rest.slice(group[0].length); continue; }
      out += rest[0].replace(/[.+?^${}()|[\]\\]/g, "\\$&");
      rest = rest.slice(1);
    }
    try { return new RegExp(`^${out}/?$`).test(address); } catch { return false; }
  });
}

// ---- The lines ----
// files: [{ file, before, after }], a side null where that version has no
// such file. rules: those already said of the change, with their code.
// migrated: it has migrations, which say what its table definitions do.
// Returns [{ kind: "backend", file, name, before, after, plain, code, about,
// label, state, value?, gains?, losses?, places?, in?, matcher?, to?, on? }].
// about: what it is of, for src/change-code.mjs to label ("server", "data")
// and place; in: the units of the file that changed; value: the one value
// that is another; gains, losses: what the code can newly do, or no longer
// (change-facts.mjs), for change-code.mjs to check against what it calls;
// means: those in words, the end of its name; places: how many more places
// of the file changed
export function named(line) {
  const { label, state, value } = line;
  if (!label) return line;
  if (value) return { ...line, name: `${label}, ${value.of ? `${value.of} ` : ""}“${value.called}”${value.reworded ? ": reworded" : ""}`, before: value.before, after: value.after, plain: true };
  const means = factsSaid(line);
  return { ...line, name: `${label}: ${state}${means ? `, ${means}` : ""}`, means, plain: !!means };
}
const WHOLE = / (?:sign-in|role checked|leads to|lets in)$/;
// The facts a rule of the same file says already, in better words: the
// answer to someone not signed in, where its sign-in line says who is asked
export function toldBy(rules, file) {
  const its = rules.filter((rule) => rule.file === file && WHOLE.test(rule.name));
  const about = (re) => its.some((rule) => re.test(rule.name)), to = new Set(its.filter((rule) => rule.name.endsWith(" leads to")).flatMap((rule) => [rule.before, rule.after]));
  const asks = about(/ sign-in$/), who = about(/ (?:lets in|role checked)$/);
  const sends = new Set(its.concat(rules.filter((rule) => rule.file === file && rule.name.endsWith(" asks"))).filter((rule) => rule.name.endsWith(" asks")).flatMap((rule) => [rule.before, rule.after]));
  const ordered = rules.some((rule) => rule.file === file && / sorted by$/.test(rule.name));
  return (fact) => (ordered && fact.startsWith("sort ")) || (/^(?:does|call) send to \//.test(fact) && sends.has(fact.slice(fact.indexOf("/")))) || (fact.startsWith("env ") && rules.some((rule) => /^App settings? /.test(rule.name) && rule.name.includes(fact.slice(4)))) || (asks && /^(?:answer 401$|stop .*(?:unauth|sign(?:ed)?.?in|log(?:ged)?.?in)|send \/(?:[\w-]+\/)*(?:log-?in|sign-?in|auth)\b)/i.test(fact)) || (who && /^(?:answer 40[13]$|stop .*(?:forbidden|unauth|not allowed|permission|admin|owner))/i.test(fact)) || (fact.startsWith("send ") && to.has(fact.slice(5))) || (fact.startsWith("link ") && [...to].some((at) => at && (at === fact.slice(5) || at.startsWith(`${fact.slice(5)}?`) || at.includes(`//${fact.slice(5)}`))));
}
// What stops somebody may be said in words only one version writes out:
// throw new Error(t("full")) where it was "Full"
// and "Unauthorized", an answer of 401
const plainly = (text) => text.toLowerCase().replace(/[^\p{L}\d ]/gu, "").trim();
// What had to be there is handed to a check of its own now: validatePassword(password)
function handedOn(fact, before, after) {
  if (!fact.startsWith("need ")) return false;
  const asks = (text) => new Set([...(text ?? "").matchAll(/\b\w*(?:valid|check|assert|ensure|require|parse|verify)\w*\(([^()]*)\)/gi)].filter((m) => m[1].split(/[^\w$]+/).some((name) => wordsOf(name) === fact.slice(5))).map((m) => m[0])), had = asks(before);
  return [...asks(after)].some((call) => !had.has(call));
}
const setsOf = (query) => query.split("|").filter((part) => part.startsWith("set ")).sort().join("|");
export const sureOf = (fact, without, having) => {
  if (fact.startsWith("unsaid ")) return false;
  if (without.has(`unsaid ${fact}`)) return false;
  // A field under another name now: one that can't be named came as it went
  if (fact.startsWith("fill ") && [...without].some((f) => f.startsWith("unsaid fill ") && !having.has(f))) return false;
  // As many buttons without words went as came with some: the same, with a label
  if (fact.startsWith("press ")) { const only = (kind, mine, other) => [...mine].filter((f) => f.startsWith(kind) && !other.has(f)).length, unnamed = only("unsaid press ", without, having); if (unnamed && unnamed >= only("press ", having, without)) return false; }
  if (/^(?:press|fill|cut) /.test(fact)) return !sameControl(fact, without);
  // It adds the same with more in it as it did: no further one
  if (/^query (?:add|save)\|/.test(fact)) { const head = fact.split("|").slice(0, 2).join("|"), sets = (f) => f.split("|").filter((p) => p.startsWith("set ")).map((p) => p.split("\t")[0]), mine = sets(fact); if (mine.length && [...without].some((f) => having.has(f) && f.split("|").slice(0, 2).join("|") === head && sets(f).length > mine.length && mine.every((p) => sets(f).includes(p)))) return false; }
  if (fact.startsWith("query read|") && without.has(`unsaid more ${fact.split("|")[1]}`)) return false;
  // reads and asks further now, before it does it or not at all
  const asked = fact.startsWith("query ") ? fact.split("|").slice(0, 2).join("|") : null;
  if (asked && without.has(`unsaid ${asked}`)) return false;
  if (/^query (?:delete|change)\|/.test(fact) && [...without].some((f) => f.split("|").slice(0, 2).join("|") === asked && setsOf(f) === setsOf(fact)) && [...without].some((f) => f.startsWith("query read|") && f.split("|")[1] === fact.split("|")[1]) !== [...having].some((f) => f.startsWith("query read|") && f.split("|")[1] === fact.split("|")[1])) return false;
  if (/^(?:takes|model|pick) /.test(fact) && without.has(`unsaid ${fact.slice(0, fact.indexOf(" "))}`)) return false;
  // Put in order by the database before, or where it can't be read by what
  if (fact.startsWith("sort ")) return !without.has("unsaid sort") && ![...without].some((f) => f.startsWith("query ") && f.split("|").some((part) => part.startsWith("order ") && part.includes(fact.slice(5))));
  // Another value than the same call sent, and never one more
  if (fact.startsWith("gives ")) { const head = fact.slice(0, fact.indexOf("\t") + 1), its = (all) => [...all].filter((f) => f.startsWith(head)).length; return its(without) === 1 && its(having) === 1; }
  // The first check there is of what is given: one more field of a schema is
  // its rule's to say
  if (fact.startsWith("checks ")) return ![...without].some((f) => f.startsWith("checks ") || f === "unsaid checks");
  // Narrowed or searched here, or by what is asked for it now
  if (/^(?:filter|search) /.test(fact) && [...without].some((f) => /^(?:fill|paged) |^press [^\t]*(?:search|filter)/i.test(f) && !having.has(f))) return false;
  // Asked for with GET before and sent now, or the other way about: how it
  // asks is another, what it asks isn't
  if (fact.startsWith("call send to ")) { const asks = `unsaid asks ${fact.slice(13)}`; return !(without.has(asks) && !having.has(asks)); }
  if (!fact.startsWith("stop ")) return true;
  const words = plainly(fact.slice(5));
  if (without.has("unsaid stop") && !having.has("unsaid stop")) return false;
  if (/^(?:unauthori[sz]ed|unauthenticated)$/.test(words) ? without.has("answer 401") : words === "forbidden" && without.has("answer 403")) return false;
  return ![...without].some((f) => f.startsWith("stop ") && plainly(f.slice(5)) === words);
};
// What a guard's own list or test names: the pages it lets anyone open, or
// holds back. "open /pricing", "guard /settings", "look /x" where it isn't told
function pathsNamed(text) {
  const out = new Set();
  if (text === null || text === undefined) return out;
  const source = parseCode(text, false);
  const kindOf = (name) => (/public|open|guest|unprotected|allowed|anon/i.test(name) ? "open" : /protect|private|secure|guard|authed|admin|require/i.test(name) ? "guard" : "look");
  (function walk(node, name) {
    if (ts.isVariableDeclaration(node)) { if (node.name.getText(source) === "config") return; name = node.name.getText(source); }
    if (ts.isStringLiteralLike(node) && /^\/(?!\/)/.test(node.text)) {
      const up = node.parent, list = ts.isArrayLiteralExpression(up), call = ts.isCallExpression(up) && /(?:startsWith|createRouteMatcher|includes)$/.test(up.expression.getText(source)), equal = ts.isBinaryExpression(up) && /^[!=]==?$/.test(up.operatorToken.getText(source));
      // const protectedRoutes = "/dashboard"
      const alone = ts.isVariableDeclaration(up) && kindOf(name ?? "") !== "look" && /route|path|page/i.test(name);
      if (list || call || equal || alone) out.add(`${kindOf(name ?? "")} ${node.text.replace(/\(\.\*\)$|\/?:\w+\*$/, "") || "/"}`);
    }
    ts.forEachChild(node, (child) => walk(child, name));
  })(source, null);
  return out;
}
const HOW = /limit|throttl|cached?$|^logg|^tim(?:ed|ing)|^trac/;
// Which kind of person each of tRPC's procedures asks for, and each address
// a server puts a check before: name → what is asked
const ASKS_IN = /^(?:require|ensure|verify|check|is|with)\w*(?:Auth|User|Session|SignedIn|LoggedIn|Token|Jwt)\w*$|^(?:auth|authenticate|authenticated|authMiddleware|bearerAuth|basicAuth|jwt|protect)$/i;
// update: protectedProcedure.input(…).mutation(…): what it is made of, or null
function baseOf(node) {
  if (!ts.isPropertyAssignment(node) || !keyIn(node) || !ts.isCallExpression(node.initializer)) return null;
  let root = node.initializer;
  while (ts.isCallExpression(root) || ts.isPropertyAccessExpression(root)) root = root.expression;
  return ts.isIdentifier(root) ? /^(\w+)Procedure$/.exec(root.text)?.[1].toLowerCase() ?? null : null;
}
// Whether it asks who is there in its own code, or hands on what would tell:
// a publicProcedure may still turn away all but admins. Code written
// elsewhere can't be told
const WHO = /\b(?:session|currentUser|viewer|auth)\b|\b(?:get|require|assert|ensure|check|verify)\w*(?:User|Session|Auth|Admin|Role|Permission|Access)\w*\(|\bctx\.user\b/;
function asksWho(node) {
  let body = null;
  (function walk(n) { if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression) && /^(?:query|mutation|subscription)$/.test(n.expression.name.text)) { const [fn] = n.arguments; body = fn && ts.isFunctionLike(fn) ? fn.body : false; return; } ts.forEachChild(n, walk); })(node.initializer);
  if (!body) return true;
  const facts = factsIn(body);
  return facts.has("answer 401") || facts.has("answer 403") || WHO.test(body.getText()) || /[(,{]\s*ctx\s*[,)}](?!\s*(?:=|\)\s*=>))/.test(body.getText());
}
// today → byDate, with the code it had: the one of those that went that a new
// one is most like, where most of both is the same and it saves the same: one
// that deleted and now marks as revoked is another
function formerly(now, gone) {
  const saves = (node) => [...new Set([...[...factsIn(node.initializer)].filter((f) => /^(?:add|change|save|delete|call|send) /.test(f)), ...[...node.initializer.getText().matchAll(/\.(query|mutation|subscription|\w*(?:delete|remove|update|insert|create|upsert|save)\w*)\(/gi)].map((m) => m[1])])].sort().join("\n"), does = saves(now.node);
  const pieces = (node) => piecesOf(node.initializer).join("").split(/(?<=[^\w$])|(?=[^\w$])/).filter((p) => p.trim()), mine = pieces(now.node);
  let best = null, share = 0.75;
  for (const was of gone) {
    if (was.base !== now.base || saves(was.node) !== does) continue;
    const left = new Map(), its = pieces(was.node);
    for (const p of its) left.set(p, (left.get(p) ?? 0) + 1);
    let same = 0;
    for (const p of mine) if (left.get(p)) { left.set(p, left.get(p) - 1); same++; }
    const of = same / Math.max(its.length, mine.length, 1);
    if (Math.min(its.length, mine.length) >= 20 && of > share) { share = of; best = was; }
  }
  return best;
}
// What of a unit is one procedure's: its own code where the unit holds it,
// nothing where it holds only others, else the whole unit
export function procedureIn(node, name) {
  let any = false, own = null;
  (function walk(n) { if (baseOf(n)) { any = true; if (keyIn(n) === name) own ??= n; return; } ts.forEachChild(n, walk); })(node);
  return any ? own : node;
}
function askedOf(text) {
  const procedures = new Map(), before = new Map();
  if (text === null || text === undefined || !/Procedure\b|\.use\(/.test(text)) return { procedures, before };
  const source = parseCode(text, false), at = (node) => [node.getStart(source), node.getEnd()];
  (function walk(node) {
    const base = baseOf(node);
    if (base) { procedures.set(keyIn(node), { base, at: at(node), node, twice: procedures.has(keyIn(node)) }); return; }
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === "use" && ts.isIdentifier(node.expression.expression)) {
      const [first] = node.arguments, path = first && ts.isStringLiteralLike(first) ? first.text : "", checks = node.arguments.some((arg) => { const one = ts.isCallExpression(arg) ? arg.expression : arg; return ts.isIdentifier(one) && ASKS_IN.test(one.text); });
      if (checks) before.set(path, { at: at(node) });
    }
    ts.forEachChild(node, walk);
  })(source);
  return { procedures, before };
}
// deep: a part's line is wanted before anything is known of it, for what it
// calls in other files is still to be read
// elsewhere: what the change's other files say, before and after, unplaced.
// asked: settings the code read before
export const unplaced = (text) => text.replace(/\bexport\s+(?:default\s+)?/g, "").replace(/\s+/g, "");
export function backendLines({ files, rules = [], migrated = false, called = null, deep = false, elsewhere = null, asked = null }) {
  const out = [];
  // Lines a rule has said already, on each side
  const said = { before: new Map(), after: new Map() };
  // One that came or went says there is a limit, not what happens at it
  for (const rule of rules) if ((rule.code?.before && rule.code.after) || (rule.code && WHOLE.test(rule.name))) for (const side of ["before", "after"]) {
    const at = rule.code?.[side];
    if (!at?.mark) continue;
    const lines = said[side].get(at.file) ?? said[side].set(at.file, new Set()).get(at.file), nth = (pos) => at.line - 1 + at.text.slice(0, pos).split("\n").length - 1;
    for (let i = nth(at.mark[0]); i <= nth(at.mark[1]); i++) lines.add(i);
  }
  for (const { file, before, after } of files) {
    if (before === after || (before === null && after === null)) continue;
    const state = before === null ? "new" : after === null ? "removed" : "changed", line = (about, name, { value = null, ...more } = {}) => { const { rest = [], ...one } = value ?? {}; for (const of of value ? [one, ...rest] : [null]) out.push(named({ kind: "backend", file, name, before: null, after: null, plain: false, about, ...more, value: of })); };
    // What is shown of it, with no key in it (change-secrets.mjs)
    const kept = new Map(), shown = (text) => kept.get(text) ?? kept.set(text, (CONFIG.test(file) ? hiddenSettings : hidden)(text)).get(text);
    const hunks = hunksOf(before, after), sided = before === null || after === null;
    // Of a file that came or went every line is new, so none is marked
    const shownAt = (text, run) => { const at = text === null ? null : snippet(file, text, run); return at && sided ? { ...at, mark: [0, 0] } : at; };
    const code = (hunk) => { const of = { before: shownAt(shown(before), hunk.a), after: shownAt(shown(after), hunk.b) }; return { code: { ...(of.before ? { before: of.before } : {}), ...(of.after ? { after: of.after } : {}) } }; };

    // Tables written in code: what each edit does, else that they changed
    const defined = () => {
      const { lines, other } = definedLines(file, before, after), covers = (hunk, at) => ["a", "b"].some((side) => at[side] >= hunk[side][0] && at[side] < hunk[side][1]);
      for (const { at, ...of } of lines) line("schema", of.name, { ...of, plain: true, ...code(hunks.find((h) => covers(h, at)) ?? hunks[0]) });
      if (other || !lines.length) { const hunk = hunks.find((h) => !lines.some((l) => covers(h, l.at))); if (hunk && (other || state !== "changed")) line("schema", `Table definitions: ${state}`, code(hunk)); }
    };
    if (ENV.test(file)) {
      // Names alone: a value may be a secret
      const a = envNames(before), b = envNames(after), more = [...b.keys()].filter((n) => !a.has(n) && !asked?.has(n)), less = [...a.keys()].filter((n) => !b.has(n)), other = EXAMPLE.test(file) ? [] : [...b.keys()].filter((n) => a.has(n) && a.get(n) !== b.get(n));
      for (const [names, one, many, verb] of [[more, "New setting", "New settings", ""], [less, "Setting", "Settings", " removed"], [other, "Setting", "Settings", " changed"]]) if (names.length) line("env", `${names.length > 1 ? many : one} ${listed(names)}${verb}`, { plain: true });
      continue;
    }
    if (file.endsWith(".prisma") || ACCESS.test(file) || OTHER.test(file)) {
      if (file.endsWith(".prisma")) { if (!migrated) defined(); continue; }
      const plain = (text) => linesOf(text).filter((l) => !/^\s*(?:#|\/\/)/.test(l)).join(" ");
      const hunk = hunks.find((h) => [...linesOf(before).slice(...h.a), ...linesOf(after).slice(...h.b)].some((l) => l.trim() && !/^\s*(?:#|\/\/)/.test(l)));
      if (!hunk || squash(plain(before)) === squash(plain(after))) continue;
      const about = ACCESS.test(file) ? "access" : "other";
      const told = about === "access" && file.endsWith(".rules") ? accessLines(before, after) : null;
      if (told?.length) {
        const row = (text, at) => text.slice(0, at).split("\n").length - 1;
        for (const { a, b, table, ...of } of told) { const at = (text, of) => (text === null || !of ? null : [row(text, of[0]), row(text, of[1]) + 1]); line("access", of.name, { ...of, plain: true, ...(table ? { on: `table:${table.toLowerCase()}` } : {}), ...code({ a: at(before, a) ?? hunk.a, b: at(after, b) ?? hunk.b }) }); }
        continue;
      }
      line(about, `${about === "access" ? "Access rules" : "Server code"}: ${state}`, code(hunk));
      continue;
    }
    if (CONFIG.test(file)) {
      let told = false;
      if (file === "vercel.json") {
        const a = cronsOf(before), b = cronsOf(after);
        for (const path of new Set([...a.keys(), ...b.keys()])) if (a.get(path) !== b.get(path)) {
          told = true;
          line("job", `Scheduled job ${path}`, { before: a.get(path) ?? null, after: b.get(path) ?? null, plain: true, ...code(hunks.find((h) => [...linesOf(before).slice(...h.a), ...linesOf(after).slice(...h.b)].some((l) => /schedule|path/.test(l))) ?? hunks[0]) });
        }
        // { "source": "/(.*)", "destination": "/index.html" }
        const [had, has] = [before, after].map((text) => { const all = text && json(text)?.rewrites; return new Map((Array.isArray(all) ? all : []).filter((r) => typeof r?.source === "string" && typeof r.destination === "string").map((r) => [r.source, r.destination])); });
        for (const from of new Set([...had.keys(), ...has.keys()])) if (had.get(from) !== has.get(from)) {
          told = true;
          const all = /^\/(?:\(\.\*\)|:\w+\*|\(\(?\?!)/.test(from), to = (map) => { const at = map.get(from); return at === undefined ? "not found" : /^\/(?:index\.html)?$/.test(at) && all ? "the app opens" : at.replace(/^https?:\/\//, "").replace(/\/\$1$|\/:\w+\*$/, ""); };
          line("redirect", all ? "An address with no file of its own" : `${from.replace(/\/(?:\(\.\*\)|:\w+\*)$/, "/…")} is answered by`, { before: to(had), after: to(has), plain: true, ...code(hunks[0]) });
        }
        const others = (text) => { const all = text ? json(text) : null; return isObj(all) ? JSON.stringify(Object.fromEntries(Object.entries(all).filter(([key]) => !/^(?:crons|rewrites|\$schema)$/.test(key)))) : text ?? "{}"; };
        if (told && others(before) === others(after)) continue;
        if (told) { line("config", null, { label: "App settings", state, value: oneSetting(others(before), others(after)), ...code(hunks[0]) }); continue; }
      }
      if (/^next\.config/.test(file)) {
        const a = redirectsIn(before), b = redirectsIn(after);
        for (const from of new Set([...a.keys(), ...b.keys()])) if (a.get(from) !== b.get(from)) {
          const hunk = hunks.find((h) => [...linesOf(before).slice(...h.a), ...linesOf(after).slice(...h.b)].some((l) => l.includes(from) || l.includes(b.get(from) ?? a.get(from))));
          line("redirect", `${from} leads to`, { before: a.get(from) ?? "no redirect", after: b.get(from) ?? "no redirect", plain: true, to: b.get(from) ?? a.get(from), ...code(hunk ?? hunks[0]) });
          told = true;
        }
      }
      const redirectless = (text) => scriptShape(file, (text ?? "").replace(/\{[^{}]*\bsource\s*:[^{}]*\bdestination\b[^{}]*\},?/g, "").replace(/(?:async\s+)?\bredirects\s*(?:\(\s*\)\s*\{\s*return|:\s*async\s*\(\s*\)\s*=>)\s*\[\s*\];?\s*\}?,?/, ""));
      if (told && (state !== "changed" || redirectless(before) === redirectless(after))) continue;
      if (isSource(file) && before !== null && after !== null && scriptShape(file, before) === scriptShape(file, after)) continue;
      if (state === "new" && /^(?:next|nuxt)\.config/.test(file)) continue;
      const [was, now] = file.endsWith(".toml") ? [askedIn(before), askedIn(after)] : [new Map(), new Map()], asks = [...now].filter(([name, on]) => (was.get(name) ?? true) !== on);
      if (asks.length) { for (const [name, on] of asks) line("config", null, { label: `Function ${name}`, state, value: { called: "sign-in asked first", before: on ? "no" : "yes", after: on ? "yes" : "no" }, ...code(hunks[0]) }); continue; }
      if (state === "changed" && isSource(file)) {
        // Whose pictures may be shown
        const [had, has] = [before, after].map((text) => new Set([...text.matchAll(/\bhostname\s*:\s*["'`]([^"'`]+)["'`]/g)].map((m) => m[1]).concat([...text.matchAll(/\bdomains\s*:\s*\[([^\]]*)\]/g)].flatMap((m) => [...m[1].matchAll(/["'`]([^"'`]+)["'`]/g)].map((one) => one[1]))))), said = (all) => (all.size ? [...all].sort().join(", ") : "none"), [x, y] = [before, after].map(settingsOf);
        if (said(had) === said(has) && had.size && settingsOf(before, true) === settingsOf(after, true)) continue;
        if (/\bimages\b/.test(after) && said(had) !== said(has) && [said(had), said(has)].every((v) => v.length <= 90)) { line("config", null, { label: "Pictures", state, value: { called: "may load from", before: said(had), after: said(has) }, ...code(hunks.find((h) => linesOf(after).slice(...h.b).some((l) => /hostname|domains/.test(l))) ?? hunks[0]) }); if (settingsOf(before, true) === settingsOf(after, true)) continue; }
        // require("./env.validator"): a file of the app's own, run for its own sake
        const [ran, runs] = [before, after].map((text) => [...text.matchAll(/^\s*(?:import\s+|(?:await\s+)?\w+(?:\.import)?\()["'`](?:\.|@\/|~)[^"'`]*?([^"'`/]+)["'`]/gm)].map((m) => m[1].replace(/\.[cm]?[jt]s$/, "")).sort().join(", "));
        if (ran !== runs) line("config", null, { label: "App settings", state, value: { called: "runs first", before: ran || "none", after: runs || "none" }, ...code(hunks[0]) });
        // How it is put together, and what only shows while it is built
        if (x === y) continue;
        // async headers() { … }: what every answer carries
        const heads = [before, after].map((text) => new Set([...factsIn(parseCode(text, hasJsx(file)))].filter((f) => f.startsWith("header "))));
        const [more, less] = [[...heads[1]].filter((f) => !heads[0].has(f)), [...heads[0]].filter((f) => !heads[1].has(f))];
        if (more.length || less.length) { line("config", null, { label: "App settings", state, gains: more, losses: less, ...code(hunks.find((h) => linesOf(after).slice(...h.b).concat(linesOf(before).slice(...h.a)).some((l) => /\bheaders?\b|\bkey\s*:/.test(l))) ?? hunks[0]) }); continue; }
      }
      line("config", null, { label: "App settings", state, value: file.endsWith(".json") ? oneSetting(before, after) : state === "changed" && isSource(file) ? settingIn(file, before, after) : null, ...code(hunks.find((h) => [...linesOf(before).slice(...h.a), ...linesOf(after).slice(...h.b)].some((l) => !NOTHING.test(l) && !IMPORTS.test(l))) ?? hunks[0]) });
      continue;
    }
    if (!isSource(file) && !COMPONENT.test(file)) continue;

    const a = before === null ? null : partsOf(file, scriptAt(file, before), called), b = after === null ? null : partsOf(file, scriptAt(file, after)), jsx = draws(file, before, after) && !addressOf(file) && !functionOf(file) && !(b ?? a).serves;
    const differ = (x, y) => [...new Set([...x?.keys() ?? [], ...y?.keys() ?? []])].filter((name) => x?.get(name)?.said !== y?.get(name)?.said);
    // The run of lines to show: the first in what changed, that no rule has said
    const lineOf = (text, pos) => text.slice(0, pos).split("\n").length - 1;
    const within = (hunk, places) => places.some(({ side, from, to }) => { const [x, y] = hunk[side], text = side === "a" ? before : after; return y > x && x <= lineOf(text, to) && y > lineOf(text, from); });
    const unsaid = (hunk) => [["a", before, "before"], ["b", after, "after"]].some(([side, text, name]) => linesOf(text).slice(...hunk[side]).some((l, i) => !NOTHING.test(l) && !IMPORTS.test(l) && !said[name].get(file)?.has(hunk[side][0] + i)));
    const placesOf = (names, x, y) => names.flatMap((name) => [["a", x?.get(name)], ["b", y?.get(name)]].filter(([, at]) => at).map(([side, at]) => ({ side, ...at })));
    const show = (names, x = a?.units, y = b?.units) => {
      const places = placesOf(names, x, y), mine = hunks.filter((h) => within(h, places)).filter(unsaid);
      // Of a file that came or went, from its first line of code on
      const from = sided && mine.length ? Math.min(...places.map(({ from: at }) => lineOf(before ?? after, at))) : 0;
      return mine.length ? { ...mine[0], ...(from > ROUND ? { [before === null ? "b" : "a"]: [from, mine[0][before === null ? "b" : "a"][1]] } : {}), more: sided ? 0 : mine.length - 1 } : null;
    };
    // A Vue or Svelte file's markup is in none of its script's units: the run
    // of lines that has the button, field or link itself
    const markupAt = (gains, losses) => {
      if (!COMPONENT.test(file) || before === null || after === null) return null;
      const has = (facts, text, range) => { const lines = linesOf(text).slice(...range).join("\n"); return facts.some((f) => /^(?:press|fill|link) /.test(f) && f.slice(f.indexOf(" ") + 1).split("\t").some((of) => of && lines.includes(of))); };
      const at = hunks.filter((h) => has(gains, after, h.b) || has(losses, before, h.a)).find(unsaid);
      return at ? { ...at, more: 0 } : null;
    };
    // What the code in some units means, in place of only that it changed
    const aside = toldBy(rules, file);
    const meaning = (names, had, has) => ({
      ...(state === "changed" ? { value: oneValue(names, a?.units, b?.units) } : {}),
      gains: [...has].filter((f) => !had.has(f) && !aside(f) && sureOf(f, had, has)), losses: [...had].filter((f) => !has.has(f) && !aside(f) && sureOf(f, has, had) && !handedOn(f, before, after)),
    });
    const NONE = new Set(), one = (units, name) => units?.get(name)?.facts() ?? NONE;

    const stateOf = (name, x, y) => (!x?.has(name) ? "new" : !y?.has(name) ? "removed" : "changed");
    // Functions that say "use server" inside another file
    if (!(b ?? a).serves) for (const name of differ(a?.actions, b?.actions)) {
      const hunk = show([name], a?.actions, b?.actions);
      if (hunk) line("action", null, { label: `Action ${wordsOf(name)}`, state: stateOf(name, a?.actions, b?.actions), ...code(hunk), places: hunk.more, in: [name] });
    }
    // A component's own code is what a page shows, and is compared as pages
    // are: of it only the calls for data are said
    if (jsx) {
      if (after === null) continue;
      // What somebody can newly do on it, or no longer, whichever file asks
      const can = (of, text) => new Set([...of ?? [], ...(COMPONENT.test(file) && text ? controlsInMarkup(text) : [])].filter((f) => before !== null ? !/^(?:need|send|hear) /.test(f) : /^(?:does|call|keep|add|change|save|delete|press|fill) |^link [^/]/.test(f))), [had, has] = [can(a?.facts, before), can(b.facts, after)], gains = [...has].filter((f) => !had.has(f) && sureOf(f, had, has)), losses = [...had].filter((f) => !has.has(f) && sureOf(f, has, had));
      if (before === null) {
        if (gains.length && (!PAGE.test(file) || gains.some((f) => /^(?:does|call|add|change|save|delete) /.test(f)))) { const at = show([...b.units.keys()].filter((name) => name !== "(imports)")); if (at) line("part", null, { label: partSaid(file, b, gains), state, gains, losses, in: [...b.units.keys()].filter((name) => name !== "(imports)"), ...code(at) }); }
        continue;
      }
      // What Remix and Next run on the server for it: its form's, and what it loads
      const served = before === null ? [] : differ(a.units, b.units).filter((name) => /^(?:action|loader|getServerSideProps|getStaticProps)$/.test(name) && a.units.has(name) && b.units.has(name) && a.shown.has(name));
      for (const name of served) { const at = show([name]), means = meaning([name], one(a.units, name), one(b.units, name)); if (at) line("server", null, { label: name === "action" ? "Form action" : "What the page loads", state, ...code(at), places: at.more, in: [name], unit: name, ...means }); }
      const x = dataCalls(file, scriptAt(file, before)), y = dataCalls(file, scriptAt(file, after)), keys = new Set([...differ(new Map([...x].map(([k]) => [k, { said: 1 }])), new Map([...y].map(([k]) => [k, { said: 1 }])))].map((k) => (y.get(k) ?? x.get(k)).key));
      if (!keys.size) {
        const units = differ(a.units, b.units).filter((name) => name !== "(imports)"), at = gains.length || losses.length ? markupAt(gains, losses) ?? show(units) : null;
        // The run of lines that does it, not the first that differs
        const other = at || !deep ? null : units.length ? show(units) : null;
        if (at || other) line("part", null, { label: partSaid(file, b, gains), state, gains, losses, in: units, ...code(at ?? other) });
        continue;
      }
      const places = [...x].filter(([k]) => !y.has(k)).map(([, at]) => ({ side: "a", ...at })).concat([...y].filter(([k]) => !x.has(k)).map(([, at]) => ({ side: "b", ...at }))), hunk = hunks.find((h) => within(h, places) && unsaid(h));
      const names = [...new Set(placesIn(a.units, places.filter((p) => p.side === "a")).concat(placesIn(b.units, places.filter((p) => p.side === "b"))))];
      if (hunk) line("data", null, { state, keys: [...keys].sort(), in: names, gains, losses, ...code(hunk) });
      continue;
    }
    let names = differ(a?.units, b?.units), all = names.length;
    // Moved to another file, or from one, as it was
    if (elsewhere && state === "changed") names = names.filter((name) => {
      const [x, y] = [a.units.get(name), b.units.get(name)], one = x ?? y, text = unplaced((x ? before : after).slice(one.from, one.to));
      return !!x === !!y || name.startsWith("(") || text.length < 40 || !elsewhere[x ? 1 : 0].includes(text) || elsewhere[x ? 0 : 1].includes(text);
    });
    const others = names.filter((name) => name !== "(imports)");
    // Only what it imports: said where nothing else of it changed, and then
    // only where a name it uses comes from another package now
    const importsAlone = !others.length && names.length > 0;
    if (importsAlone && names.length < all) continue;
    if (importsAlone && a && b && !bringsOther(before, after, called)) continue;
    if (!importsAlone) names = others;
    if (!names.length) continue;
    const hunk = importsAlone ? hunks[0] : show(names);
    // One place, that a rule says all of what can be told of it
    const toldAll = (at, facts) => at && !at.more && ["before", "after"].some((side, i) => { const [from, to] = at[i ? "b" : "a"], lines = said[side].get(file); return lines && Array.from({ length: to - from }, (_, n) => from + n).some((n) => lines.has(n)); }) && !facts.gains.length && !facts.losses.length && !facts.value && rules.some((rule) => rule.file === file && WHOLE.test(rule.name));
    // Every line of it is a rule's already, or a comment's
    if (!hunk) continue;
    const more = { ...code(hunk), places: hunk.more ?? 0, in: importsAlone ? [...(b ?? a).units.keys()].filter((name) => name !== "(imports)") : names, state, ...(importsAlone ? {} : meaning(names, a?.facts ?? NONE, b?.facts ?? NONE)) };
    if (GUARD.test(file)) {
      const [x, y] = [pathsNamed(before), pathsNamed(after)], place = (of) => of.slice(of.indexOf(" ") + 1), kept = (of, other) => [...of].filter((f) => !other.has(f) && (!f.startsWith("look ") || ![...other].some((o) => place(o) === place(f))));
      // A new one that asks people in: whom it lets by without
      if (state === "new" && /\b(?:protect\(|authMiddleware\(|redirectToSignIn)/.test(after)) more.gains = [...more.gains ?? [], ...[...y].filter((f) => f.startsWith("open "))];
      if (state === "changed") { more.gains = [...more.gains ?? [], ...kept(y, x)]; more.losses = [...more.losses ?? [], ...kept(x, y)]; }
      if (more.gains) more.gains = more.gains.filter((f) => !(f.startsWith("look ") && more.gains.includes(`send ${f.slice(5)}`)));
      const ASKS = /\bprotect\(|redirectToSignIn|\bauthMiddleware\(|\bwithAuth\(|\bgetToken\(|\bget(?:Server)?Session\(|\bgetUser\(|\bgetClaims\(|\buserId\b|\bredirect\(/, lets = (more.gains ?? []).filter((f) => f.startsWith("open "));
      if (lets.length && ASKS.test(after ?? "") && !ASKS.test(before ?? "")) more.gains = [...more.gains.filter((f) => !f.startsWith("open ")), ...lets.map((f) => `apart ${f.slice(5)}`)];
      // authMiddleware({}) asks everywhere, told or not
      if (/\bauthMiddleware\(/.test(after ?? "") && !/publicRoutes|ignoredRoutes/.test(after) && !ASKS.test(before ?? "")) more.gains = [...more.gains ?? [], "apart "];
      line("guard", null, { ...more, label: "Check before pages open", matcher: matcherOf(after), was: matcherOf(before), only: names.every((name) => /^config(?:\.|$)/.test(name)) });
      continue;
    }
    // Who each procedure, and each address a check stands before, is for
    if (state === "changed") {
      let fresh = 0;
      const its = new Set(), already = out.length, [x, y] = [askedOf(before), askedOf(after)], role = (base) => (["public", "protected", "private", "authed", "auth", "authenticated"].includes(base) ? "none" : wordsOf(base)), own = (from, to) => { const h = hunks.find((one) => within(one, [{ side: "a", from: from[0], to: from[1] }, { side: "b", from: to[0], to: to[1] }])); if (h) for (const [side, name] of [["a", "before"], ["b", "after"]]) { const lines = said[name].get(file) ?? said[name].set(file, new Set()).get(file); for (let i = h[side][0]; i < h[side][1]; i++) lines.add(i); } return h ?? hunks[0]; };
      const went = new Set([...x.procedures].filter(([name]) => !y.procedures.has(name)).map(([, one]) => one));
      for (const [name, now] of y.procedures) {
        const old = x.procedures.has(name) ? null : formerly(now, went), was = x.procedures.get(name) ?? old;
        if (old) went.delete(old);
        // One it hadn't: who may call it
        if (!was && x.procedures.size && !(called && [...called].some(([, to]) => to === name))) { const h = own(now.at, now.at), of = wordsOf(name).replace(/^./, (c) => c.toUpperCase()); fresh++; const who = HOW.test(now.base) ? "callable by the app’s pages" : now.base === "public" ? (asksWho(now.node) ? null : "anyone can call it") : role(now.base) !== "none" ? `only for ${role(now.base)}` : "asks people to sign in first"; line("server", `${of}: new${who ? `, ${who}` : ""}`, { plain: true, in: [], ...code(h) }); continue; }
        if (was && was.base === now.base && !was.twice && !now.twice && shapeOf(was.node) !== shapeOf(now.node)) {
          // What one of them does, by its name: another's check is none of it
          const [had, has] = [was, now].map((of) => factsIn(of.node)), gains = [...has].filter((f) => !had.has(f) && !aside(f) && sureOf(f, had, has)), losses = [...had].filter((f) => !has.has(f) && !aside(f) && sureOf(f, has, had) && !handedOn(f, before, after));
          if (gains.length || losses.length) { const h = own(was.at, now.at); fresh++; for (const f of gains) its.add(f); for (const f of losses) its.add(f); line("server", null, { label: wordsOf(name).replace(/^./, (c) => c.toUpperCase()), state, gains, losses, procedure: name, in: names, ...code(h) }); }
        }
        if (!was || was.base === now.base) continue;
        const h = own(was.at, now.at), title = wordsOf(name).replace(/^./, (c) => c.toUpperCase());
        // rateLimitedProcedure, loggedProcedure: what it is made of says
        // nothing of who may call it
        if (HOW.test(was.base) || HOW.test(now.base)) { const [had, has] = [was, now].map((of) => /limit|throttl/.test(of.base)); if (had !== has) line("server", `${title}: ${has ? "now limited in how often it can be asked" : "no longer limited in how often it can be asked"}`, { plain: true, in: names, ...code(h) }); continue; }
        if ((was.base === "public") !== (now.base === "public")) line("server", `${title} sign-in`, { before: was.base === "public" ? "not needed" : "needed", after: now.base === "public" ? "not needed" : "needed", plain: true, in: names, ...code(h) });
        if (role(was.base) !== role(now.base)) line("server", `${title} role checked`, { before: role(was.base), after: role(now.base), plain: true, in: names, ...code(h) });
      }
      for (const path of new Set([...x.before.keys(), ...y.before.keys()])) if (x.before.has(path) !== y.before.has(path)) {
        const one = x.before.get(path) ?? y.before.get(path), h = own(one.at, one.at);
        line("server", `${path ? `Everything under ${path.replace(/\/?\*+$/, "") || "/"}` : "Every address"} sign-in`, { before: x.before.has(path) ? "needed" : "not needed", after: y.before.has(path) ? "needed" : "not needed", plain: true, in: names, ...code(h) });
      }
      for (const side of ["gains", "losses"]) if (more[side]) more[side] = more[side].filter((f) => !its.has(f));
      if (fresh && !more.gains?.length && !more.losses?.length && !more.value) continue;
      if (out.length > already && !show(names)) continue;
    }
    // Nuxt's server/api, by what it is written with: balance.get.ts is its GET
    const nuxt = /\b\w*[eE]ventHandler\s*(?:<[^>]*>)?\(/.test(after ?? before), verb = nuxt ? /\.(get|post|put|patch|delete)\.[cm]?[jt]s$/.exec(file)?.[1].toUpperCase() : null, address = addressOf(file, nuxt) && `${addressOf(file, nuxt)}${verb ? `, ${verb}` : ""}`, its = functionOf(file);
    // One method's check is no other's: DELETE of a route that also has GET
    const METHOD = /^(?:GET|POST|PUT|PATCH|DELETE)$/, methods = address && a && b ? [...b.units.keys()].filter((name) => METHOD.test(name) && a.units.has(name)) : [];
    if (methods.length > 1 && names.length < methods.length && names.every((name) => methods.includes(name))) {
      for (const name of names) { const own = show([name]); if (own) line("api", null, { label: `${address}, ${name}`, ...code(own), places: own.more, in: [name], unit: name, ...meaning([name], one(a.units, name), one(b.units, name)), state }); }
      continue;
    }
    if ((address || its) && !importsAlone && toldAll(hunk, more)) continue;
    if (address || its) { line(address ? "api" : "function", null, { ...more, label: address ?? `Function ${its}` }); continue; }
    // One line for each of some units: an action, a server's route
    const each = (about, of, labelOf) => { for (const name of of) { const own = show([name]), means = own && meaning([name], one(a?.units, name), one(b?.units, name)); if (own && !toldAll(own, means)) line(about, null, { label: labelOf(name), ...code(own), places: own.more, in: [name], unit: name, ...means, state: stateOf(name, a?.units, b?.units) }); } };
    if ((b ?? a).serves) {
      // What it gives that is no function is none: a schema, a list
      const isCode = (name) => [[a, before], [b, after]].some(([side, text]) => { const at = side?.units.get(name); return at && /\bfunction\b|=>|\w\(/.test(text.slice(at.from, at.to)) && !/^(?:export\s+)?const\s+\w+\s*(?::[^=]+)?=\s*(?:z|yup|Yup|v|t)\.\w+\(/.test(text.slice(at.from, at.to)); });
      const actions = others.filter((name) => ((b ?? a).shown.has(name) || a?.shown.has(name)) && isCode(name));
      each("action", actions.filter((name) => !(draws(file, before, after) && /^[A-Z][a-z]/.test(name))), (name) => (name === "default" ? "Form action" : `Action ${wordsOf(name)}${/(?:^|\/)convex\//.test(file) ? ` (${wordsOf(file.split("/").at(-1).replace(/\.\w+$/, ""))})` : ""}`));
      if (!actions.length) line("server", null, more);
      continue;
    }
    const routes = others.filter((name) => /^(?:get|post|put|patch|delete|all|head|options) \//.test(name));
    each("api", routes, (name) => name.slice(name.indexOf(" ") + 1));
    if (routes.length && routes.length === others.length) continue;
    // Drizzle's tables, where no migration of the change says what they do
    // Mongoose's and Convex's, with what else their file does told after
    if (DOCUMENTS.test(after ?? before) && before !== null) {
      const { lines, rest } = definedLines(file, before, after);
      for (const { at, ...of } of lines) line("schema", of.name, { ...of, plain: true, ...code(hunks.find((h) => ["a", "b"].some((side) => at[side] >= h[side][0] && at[side] < h[side][1])) ?? hunks[0]) });
      if (lines.length && !rest) continue;
    }
    if (DRIZZLE.test(after ?? before)) { if (!migrated) defined(); continue; }
    const text = (side, units) => names.map((name) => { const at = units?.get(name); return at ? side.slice(at.from, at.to) : ""; }).join("\n"), touched = `${text(before ?? "", a?.units)}\n${text(after ?? "", b?.units)}`;
    if (toldAll(hunk, more)) continue;
    if (!importsAlone && names.some((name) => [a, b].some((side, i) => { const at = side?.units.get(name); return at && setsUpSignIn((i ? after : before).slice(at.from, at.to)); }))) { line("server", null, { ...more, label: "How people sign in" }); continue; }
    // server: it says itself that it only runs there
    const calls = state === "changed" ? [dataCalls(file, before), dataCalls(file, after)] : null, own = calls && new Set([...calls[0]].filter(([k]) => !calls[1].has(k)).concat([...calls[1]].filter(([k]) => !calls[0].has(k))).map(([, { key }]) => key));
    const about = calls && [...calls[0].keys()].length + [...calls[1].keys()].length > 0 && !own.size && !more.value;
    // SvelteKit's own names: an action of a form, and what a page loads
    const kit = /(?:^|\/)\+(?:page|layout)(?:\.server)?\.[jt]s$/.test(file) ? names.map((name) => (name.startsWith("actions.") ? (name === "actions.default" ? "Form action" : `Action ${wordsOf(name.slice(8))}`) : name === "load" ? "What the page loads" : null)) : [];
    if (kit.length && kit.every(Boolean) && kit.length === names.length) { for (const [i, name] of names.entries()) { const at = show([name]); if (at) line("server", null, { label: kit[i], ...code(at), places: at.more, in: [name], ...meaning([name], one(a?.units, name), one(b?.units, name)), state: stateOf(name, a?.units, b?.units) }); } continue; }
    line("server", null, { ...more, ...(about ? { aside: true } : {}), keys: about ? [] : [...keysIn(touched)].sort(), ...(/["']server-only["']/.test(after ?? before) || /\.server\.[jt]s$|^(?:src\/)?server\//.test(file) ? { sure: true } : {}) });
  }
  return out;
}
// Whether a name both versions import is another package's now, one used
// already is only now brought in, or what is loaded for its own sake is
// another: an import that nothing used says nothing
function bringsOther(before, after, called) {
  const read = (text, as) => { const names = new Map(), alone = new Set(), source = ts.createSourceFile("a.tsx", text.replace(/^(?:const|let|var)\s+(\w+|\{[^}]*\})\s*=\s*require\(\s*(["'][^"']+["'])\s*\)/gm, "import $1 from $2"), ts.ScriptTarget.Latest, false, ts.ScriptKind.TSX); for (const one of source.statements) if (ts.isImportDeclaration(one) && !one.importClause?.isTypeOnly) { const from = one.moduleSpecifier.text, own = /^(?:[.~]|@\/|#|\$)/.test(from); if (!one.importClause) { if (!/\.(?:css|scss)$/.test(from)) alone.add(own ? from.split("/").at(-1) : from); continue; } if (own) continue; const { name, namedBindings: many } = one.importClause; for (const e of [name, ...(many?.elements?.map((x) => x.name) ?? [many?.name])]) if (e) names.set(as?.get(e.text) ?? e.text, from); } const text2 = source.statements.filter((s) => !ts.isImportDeclaration(s)).map((s) => s.getText(source)).join("\n"), all = new Set(source.statements.filter(ts.isImportDeclaration).flatMap((s) => [s.importClause?.name?.text, ...(s.importClause?.namedBindings?.elements?.map((e) => e.name.text) ?? [s.importClause?.namedBindings?.name?.text])]).filter(Boolean).map((n) => as?.get(n) ?? n)); return { names, alone, all, uses: (n) => new RegExp(`(?<![\\w$.])${n.replace(/\$/g, "\\$")}(?![\\w$])`).test(text2) }; };
  const [x, y] = [read(before, called), read(after)];
  return [...y.all].some((name) => !x.all.has(name) && x.uses(name)) || [...x.names].some(([name, from]) => y.names.has(name) && y.names.get(name) !== from) || [...x.alone, ...y.alone].some((from) => x.alone.has(from) !== y.alone.has(from));
}
// A page's or part's own name: "feedback modal" → "Feedback modal"
const PAGE = /(?:^|\/)(?:page|layout|template|\+page|\+layout|_app|_document|__root|root|app|App|main)\.(?:[jt]sx|vue|svelte|astro)$|(?:^|\/)pages\/.*\.(?:vue|astro)$/;
function partSaid(file, of, does = []) {
  // The part that does what is said of it, before the first of the file
  const its = [...of.units].filter(([name, at]) => /^[A-Z][a-z]/.test(name) && at.facts && does.some((f) => at.facts().has(f))).map(([name]) => name);
  const named = its.find((name) => of.shown.has(name)) ?? its[0] ?? [...of.shown].find((name) => /^[A-Z][a-z]/.test(name)) ?? [...of.units.keys()].find((name) => /^[A-Z][a-z]/.test(name)), words = wordsOf(named && !/^(?:Page|Layout|Index|Default|Home|Route)$/.test(named) ? named : file.split("/").slice(/\/\+?(?:index|page|layout)\.\w+$/.test(file) ? -2 : -1)[0].replace(/\.\w+$/, "").replace(/[[\]()$.]+/g, " "));
  return words.replace(/^./, (c) => c.toUpperCase());
}
const placesIn = (units, places) => [...units].filter(([, at]) => places.some((p) => p.from >= at.from && p.to <= at.to)).map(([name]) => name);
