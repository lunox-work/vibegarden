// What the app's code expects back from each address it asks: the type or
// schema it names beside the address, and what it goes on to read off the
// answer, wherever that answer goes: the name it is given, a state it is
// put into, the function that wraps the call and the hook round that.
//
//   const { data: orders } = useSWR("/work-orders")       orders.workOrders.filter(…)
//   get: (id) => api.get(`/orders/${id}`)                 (await get(1)).total.toFixed(2)
//   tokenSchema.parse(await response.json())              the schema's own fields
//
// lists: address → its type (shapes.mjs); wraps: address → { key: use }, use
// as in reads.mjs. Spec: docs/specs/2026-12-17-demo-login-design.md
import ts from "typescript";
import { ARRAY, OWN, merged, transparent, usage } from "./reads.mjs";
import { namedShape, typeOf, unwrap, zodOne } from "./shapes.mjs";

export const nameOf = (n) => (n && (ts.isIdentifier(n) || ts.isStringLiteralLike(n)) ? n.text : null);
// What a fetch gives beside its answer
const ENVELOPE = /^(?:ok|status|statusText|headers|json|text|blob|data|body|error|errors|message|success|request|config|isSuccess|isFetching|unwrap|loading|reload|refresh)$/;
// A function's name that says nothing of which address it asks
const GENERIC = /^(?:get|post|put|patch|del|delete|list|all|one|load|run|fetch|request|api|call|query|mutate|send|handler|main|init|fetcher|fetch(?:data|json|api|er)|load(?:data)?|getdata|useapi|usefetch|usequery|queryfn|mutationfn|action|loader|app|render|create|update|remove|save|start|refresh|retry|effect|use|index|default)$/i;

// An address in the code, its parameters as ":x" and its query left off:
// `/locations/${id}/overview?week=${week}` is /locations/:x/overview
//
// A procedure by its name is one too: trpc.shows.stats.useQuery() is
// "trpc:shows.stats", and Convex's useQuery(api.tools.mine) "convex:tools:mine"
export function addressOf(node) {
  if (ts.isPropertyAccessExpression(node)) {
    const names = [];
    let at = node;
    while (ts.isPropertyAccessExpression(at)) { names.unshift(at.name.text); at = at.expression; }
    if (!ts.isIdentifier(at) || names.length < 2) return null;
    if (/^(?:api|internal)$/.test(at.text) && ts.isCallExpression(node.parent) && node.parent.arguments.includes(node)) return `convex:${names.slice(0, -1).join("/")}:${names.at(-1)}`;
    if (/^(?:trpc|api|client|trpcClient)$/i.test(at.text) && names.length > 2 && /^(?:use(?:Suspense|Infinite)?Query|query|fetch|queryOptions)$/.test(names.at(-1)) && ts.isCallExpression(node.parent) && node.parent.expression === node) return `trpc:${names.slice(0, -1).join(".")}`;
    return null;
  }
  const text = ts.isStringLiteralLike(node) ? node.text : ts.isTemplateExpression(node) ? node.head.text + node.templateSpans.map((s) => `:x${s.literal.text}`).join("") : null;
  // `/api${path}` is the start of every address
  if (ts.isTemplateExpression(node) && node.templateSpans.length === 1 && !node.templateSpans[0].literal.text && !/\/$/.test(node.head.text) && !/[?=&]$/.test(node.head.text)) return null;
  const path = text?.split(/[?#]/)[0].replace(/^:x(?=\/)/, "");
  return (path && /^\/[\w/:.-]+$/.test(path) && !/^\/\/|\.\w+$/.test(path) && (ts.isTemplateExpression(node) ? path.replace(/(?<=\w):x$/, "") : path)) || null;
}

const isFunction = (n) => ts.isFunctionDeclaration(n) || ts.isMethodDeclaration(n) || ts.isArrowFunction(n) || ts.isFunctionExpression(n);
// The name a function goes by where it stands
function functionName(fn) {
  if (fn.name) return nameOf(fn.name);
  let p = fn.parent;
  while (p && (ts.isCallExpression(p) || ts.isParenthesizedExpression(p) || ts.isAsExpression(p))) p = p.parent;
  return p && (ts.isVariableDeclaration(p) || ts.isPropertyAssignment(p)) ? nameOf(p.name) : null;
}

// Two reads of one key, with what each reads further in
function joined(a, b) {
  const one = merged(a, b), keys = { ...a?.keys };
  for (const [k, use] of Object.entries(b.keys ?? {})) keys[k] = joined(keys[k], use);
  return Object.keys(keys).length && one.t === "object" ? { ...one, keys } : one;
}

// found: { lists, wraps }. sources: parsed files
export function readAddresses(sources, shapes, found) {
  // Functions that ask one address, by name; null for a name two share
  const asking = new Map();
  const asks = (name, at) => { if (name && !GENERIC.test(name) && name.length > 3) asking.set(name, asking.has(name) && asking.get(name) !== at ? null : at); };
  // "/staff/me#staff": the part of the answer a transformResponse hands on
  const learn = (to, got) => {
    const [at, under] = to.split("#");
    if (under) { got = { keys: new Map([[under, got.list ? { t: "array" } : got.keys.size ? { t: "object", keys: Object.fromEntries(got.keys) } : { t: "unknown" }]]), seen: got.seen }; }
    if (got.type && (!found.lists.has(at) || (found.lists.get(at).t !== "object" && got.type.t === "object"))) found.lists.set(at, got.type);
    const keys = { ...found.wraps.get(at) };
    for (const [k, use] of got.keys) keys[k] = joined(keys[k], use);
    if (Object.keys(keys).length) found.wraps.set(at, keys);
    else if (got.list && !found.lists.has(at)) found.lists.set(at, { t: "array", of: { t: "unknown" } });
  };

  // The schema of this name: the file's own before another's
  function schemaOf(id) {
    let own = null;
    for (const st of id.getSourceFile().statements) if (ts.isVariableStatement(st)) for (const d of st.declarationList.declarations) if (nameOf(d.name) === id.text) own = unwrap(d.initializer);
    const type = own && ts.isCallExpression(own) && /^z(?:od)?\b/.test(own.getText()) ? zodOne(own, shapes) : shapes.zod.has(id.text) || shapes.zodOnes.has(id.text) ? namedShape(id.text, shapes) : null;
    return type?.keys || type?.t === "array" ? type : null;
  }
  // Everything read off the value called `name` within scope
  function readName(name, scope, got, depth = 0) {
    if (depth > 3 || got.seen.has(`${name} ${scope.pos}`)) return;
    got.seen.add(`${name} ${scope.pos}`);
    (function walk(n) {
      if (ts.isIdentifier(n) && n.text === name && !(ts.isPropertyAccessExpression(n.parent) && n.parent.name === n) && !((ts.isPropertyAssignment(n.parent) || ts.isVariableDeclaration(n.parent) || ts.isBindingElement(n.parent) || ts.isParameter(n.parent)) && n.parent.name === n)) readValue(n, scope, got, depth);
      ts.forEachChild(n, walk);
    })(scope);
  }
  // Everything read off the value an expression stands for
  function readValue(node, scope, got, depth = 0) {
    let at = node, up = node.parent;
    const through = () => up && (ts.isParenthesizedExpression(up) || ts.isNonNullExpression(up) || ts.isAsExpression(up) || ts.isAwaitExpression(up) || (ts.isPropertyAccessExpression(up) && up.expression === at && (transparent(up) || /^(?:data|body|payload|result)$/.test(up.name.text))) || (ts.isBinaryExpression(up) && up.left === at && [ts.SyntaxKind.QuestionQuestionToken, ts.SyntaxKind.BarBarToken].includes(up.operatorToken.kind))
      // response.json(), and the call itself of a wrapped one
      || (ts.isPropertyAccessExpression(up) && up.expression === at && /^(?:json|then|unwrap)$/.test(up.name.text)) || (ts.isCallExpression(up) && up.expression === at));
    while (through()) { at = up; up = up.parent; }
    if (!up) return;
    if (ts.isPropertyAccessExpression(up) && up.expression === at) {
      const key = up.name.text;
      if (ARRAY.has(key) || key === "length") got.list = true;
      else if (!OWN.has(key) && !ENVELOPE.test(key)) {
        const use = usage(up);
        if (!use) return;
        // What is read off that in turn: data.totals.greenKg.toFixed(1)
        const inner = { keys: new Map(), seen: got.seen };
        if (use.t === "object" && depth < 6) readValue(up, scope, inner, depth + 1);
        got.keys.set(key, joined(got.keys.get(key), { ...use, ...(inner.keys.size ? { keys: Object.fromEntries(inner.keys) } : {}) }));
      }
      return;
    }
    if (ts.isSpreadElement(up) && ts.isArrayLiteralExpression(up.parent)) { got.list = true; return; }
    if (ts.isVariableDeclaration(up) && up.initializer === at) return bind(up.name, scopeOf(up), got, depth);
    if (ts.isBinaryExpression(up) && up.right === at && up.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
      const left = unwrap(up.left);
      if (ts.isIdentifier(left)) return readName(left.text, scopeOf(scopeOf(up)), got, depth + 1);
      if (ts.isPropertyAccessExpression(left) && transparent(left) && ts.isIdentifier(left.expression)) return readName(left.expression.text, up.getSourceFile(), got, depth + 1);
      return;
    }
    if (ts.isCallExpression(up) && up.arguments.includes(at)) {
      const fn = up.expression, called = ts.isPropertyAccessExpression(fn) ? fn.name.text : nameOf(fn), on = ts.isPropertyAccessExpression(fn) ? nameOf(unwrap(fn.expression)) : null;
      // schema.parse(answer)
      if (on && /^(?:safeParse|parse|parseAsync|safeParseAsync)$/.test(called) && on !== "JSON") { got.type ??= schemaOf(unwrap(fn.expression)); return; }
      if (on === "JSON") return readValue(up, scope, got, depth);
      const state = /^set([A-Z]\w*)$/.exec(called ?? "")?.[1];
      if (state) readName(state[0].toLowerCase() + state.slice(1), up.getSourceFile(), got, depth + 1);
    }
  }
  // { data: orders }, { items, total }, orders
  function bind(name, scope, got, depth) {
    if (ts.isIdentifier(name)) return readName(name.text, scope, got, depth + 1);
    if (ts.isArrayBindingPattern(name)) return;
    for (const e of name.elements) {
      const key = nameOf(e.propertyName ?? e.name);
      if (!key || e.dotDotDotToken) continue;
      if (/^(?:data|body|payload|result)$/.test(key)) bind(e.name, scope, got, depth);
      else if (!ENVELOPE.test(key) && !OWN.has(key)) {
        const inner = { keys: new Map(), seen: new Set() };
        if (ts.isIdentifier(e.name)) readName(e.name.text, scope, inner, depth + 1);
        const empty = e.initializer ? unwrap(e.initializer) : null;
        got.keys.set(key, joined(got.keys.get(key), inner.list || (empty && ts.isArrayLiteralExpression(empty)) ? { t: "array" } : inner.keys.size ? { t: "object", keys: Object.fromEntries(inner.keys) } : { t: "unknown" }));
      }
    }
  }
  // (response) => response.staff
  function picked(fn, got) {
    let body = unwrap(fn.body);
    while (body && ts.isCallExpression(body) && ts.isPropertyAccessExpression(body.expression)) body = unwrap(body.expression.expression);
    if (body && ts.isPropertyAccessExpression(body) && ts.isIdentifier(unwrap(body.expression)) && unwrap(body.expression).text === nameOf(fn.parameters[0].name)) got.under = body.name.text;
  }
  const scopeOf = (node) => { let p = node.parent; while (p && !ts.isSourceFile(p) && !(isFunction(p) && ts.isBlock(p.body ?? p))) p = p.parent; return p ?? node.getSourceFile(); };

  // One place an address, or a function that asks one, stands: from the call
  // it is in, out to whatever takes the answer
  function follow(node, at) {
    // The call itself, for trpc.shows.stats.useQuery()
    if (at.startsWith("trpc:") && ts.isPropertyAccessExpression(node)) node = node.parent.arguments[0] ?? node;
    const got = { keys: new Map(), seen: new Set(), list: false, type: null };
    // <Resource url="/resident">{(resident) => …}</Resource>
    if (ts.isJsxAttribute(node.parent) || (ts.isJsxExpression(node.parent) && ts.isJsxAttribute(node.parent.parent))) {
      let el = node.parent; while (el && !ts.isJsxOpeningElement(el) && !ts.isJsxSelfClosingElement(el)) el = el.parent;
      if (!el || !ts.isJsxElement(el.parent) || !/^(?:url|src|path|endpoint|resource|query|from|of|href)$/.test(nameOf((ts.isJsxAttribute(node.parent) ? node.parent : node.parent.parent).name) ?? "")) return;
      for (const c of el.parent.children) { const fn = ts.isJsxExpression(c) ? unwrap(c.expression) : null; if (fn && ts.isArrowFunction(fn) && fn.parameters[0]) bind(fn.parameters[0].name, fn, got, 0); }
      return learn(at, got);
    }
    let up = node.parent, from = node, call = null;
    for (let i = 0; up && i < 12; from = up, up = up.parent, i++) {
      if (ts.isSourceFile(up) || ts.isBlock(up) || ts.isVariableStatement(up) || ts.isJsxElement(up) || ts.isClassDeclaration(up)) break;
      if (ts.isCallExpression(up)) {
        call = up;
        // request("/session", sessionSchema), get<Session>("/session")
        for (const a of up.arguments.flatMap((a) => [a, ...(ts.isObjectLiteralExpression(a) ? a.properties.filter(ts.isPropertyAssignment).map((p) => p.initializer) : [])])) if (ts.isIdentifier(a) && !got.type) { const type = schemaOf(a); if (type) got.type = type; } else if (ts.isCallExpression(a) && /^z\b/.test(a.getText()) && !got.type) got.type = zodOne(a, shapes);
        if (up.typeArguments?.[0] && !got.type) { const type = typeOf(up.typeArguments[0], shapes); if (type.t !== "unknown") got.type = type; }
        // .then((res) => res.json()).then((data) => …), and .then(setOrders)
        if (ts.isPropertyAccessExpression(up.expression) && up.expression.name.text === "then" && up.expression.expression !== node) { const fn = unwrap(up.arguments[0]); if (fn && isFunction(fn) && fn.parameters[0]) bind(fn.parameters[0].name, fn, got, 0); else if (fn && ts.isIdentifier(fn)) { const state = /^set([A-Z]\w*)$/.exec(fn.text)?.[1]; if (state) readName(state[0].toLowerCase() + state.slice(1), up.getSourceFile(), got, 1); } }
        readValue(up, up, got, 0);
      }
      // transformResponse: (response) => …, select: (data) => …
      if (ts.isObjectLiteralExpression(up)) for (const p of up.properties) if ((ts.isPropertyAssignment(p) || ts.isMethodDeclaration(p)) && /^(?:transformResponse|select)$/.test(nameOf(p.name) ?? "")) { const fn = ts.isMethodDeclaration(p) ? p : unwrap(p.initializer); if (fn && isFunction(fn) && fn.parameters[0]) { bind(fn.parameters[0].name, fn, got, 0); picked(fn, got); } }
      // getMe: builder.query({ … }), called as useGetMeQuery()
      if (ts.isPropertyAssignment(up) && call && ts.isPropertyAccessExpression(call.expression) && /^(?:query|infiniteQuery)$/.test(call.expression.name.text)) { const name = nameOf(up.name); if (name) asks(`use${name[0].toUpperCase()}${name.slice(1)}Query`, got.under ? `${at}#${got.under}` : at); break; }
      if (isFunction(up)) {
        const name = functionName(up);
        // { query: () => "/staff/me", … }: the object it is in says more
        if (name && /^(?:query|queryFn|fn|url|fetcher)$/.test(name) && ts.isPropertyAssignment(up.parent)) continue;
        // The function hands the answer back: who calls it has it
        if (name) { asks(name, at); break; }
        if (ts.isBlock(up.body)) break;
      }
    }
    // Named function round a block: async function loadOrders() { const res = await fetch(…); return res.json(); }
    if (call) for (let p = call.parent; p && !ts.isSourceFile(p); p = p.parent) if (isFunction(p)) { const name = functionName(p); if (name && /return/.test(p.getText())) asks(name, at); if (name) break; }
    learn(at, got);
  }

  const skip = (n) => ts.isImportDeclaration(n) || ts.isInterfaceDeclaration(n) || ts.isTypeAliasDeclaration(n);
  for (const source of sources) (function visit(n) { if (skip(n)) return; const at = addressOf(n); if (at) follow(n, at); ts.forEachChild(n, visit); })(source);
  // Who calls those functions, and who calls the ones that call them
  const done = new Set();
  for (let round = 0; round < 3; round++) {
    const now = new Map([...asking].filter(([name, at]) => at && !done.has(name)));
    if (!now.size) break;
    for (const name of now.keys()) done.add(name);
    for (const source of sources) (function visit(n) {
      if (skip(n)) return;
      if (ts.isIdentifier(n) && now.has(n.text)) {
        const p = n.parent, own = (ts.isPropertyAccessExpression(p) && p.name === n) ? p : n, named = (ts.isFunctionDeclaration(p) || ts.isVariableDeclaration(p) || ts.isPropertyAssignment(p) || ts.isMethodDeclaration(p) || ts.isBindingElement(p) || ts.isShorthandPropertyAssignment(p) || ts.isExportSpecifier(p)) && p.name === n;
        if (!named) follow(own, now.get(n.text));
      }
      ts.forEachChild(n, visit);
    })(source);
  }
}
