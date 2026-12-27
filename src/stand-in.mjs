// The app's own sign-in hook (useAuth, useSession, a store…), answered by a
// stand-in module that says the demo login is signed in. It is a demo
// login's second way in (src/demo/answer.mjs is the first, which leaves the
// app's code alone): for a provider that one doesn't know, and for an app
// whose own guards look before its profile has come. In the garden's own
// picture browser only.
// Specs: docs/specs/2026-12-17-demo-login-design.md and
// docs/specs/2026-12-14-sketch-without-signin-design.md
//
// readStandIn finds the hook from the code, with the type of each thing it
// gives; standInModule writes the module the browser is handed in its
// place. Vite apps only: they serve each source file at its own address,
// which is what the browser swaps
import ts from "typescript";
import { DEMO_ID, DEMO_NAME, FUNCTION, demoFlag, demoPerson, demoSession, demoUser, demoValue, demoWho } from "./demo/account.mjs";
import { readShapes, snake, typeOf } from "./demo/shapes.mjs";
import { isOutside } from "./app-paths.mjs";
import { resolveImport } from "./routes/imports.mjs";

const HOOKS = ["useAuth", "useSession", "useUser", "useCurrentUser", "useAuthContext", "useAuthStore", "useUserContext", "useUserStore", "useAuthUser", "useAuthState"];
// A file that reads who is signed in from a sign-in library
const SIGNIN_SOURCE = /supabase\.auth|\.auth\.getSession|onAuthStateChange|@clerk\/|firebase\/auth|onAuthStateChanged/;
// Or one that asks the app's own server, or keeps it in the browser
const OWN_SOURCE = /\bfetch\s*\(|axios|useQuery|localStorage|sessionStorage|\bapi\b|persist\s*\(/;
const PERSON_KEY = /^(?:user|currentUser|authUser|session|profile|me|account|isAuthenticated|isLoggedIn|isSignedIn)$/;
const VITE = /"vite"\s*:/;

const exportedNames = (source) => {
  const names = new Set();
  const isExported = (node) => ts.getCombinedModifierFlags(node) & ts.ModifierFlags.Export;
  for (const st of source.statements) {
    if ((ts.isFunctionDeclaration(st) || ts.isClassDeclaration(st)) && st.name && isExported(st) && !(ts.getCombinedModifierFlags(st) & ts.ModifierFlags.Default)) names.add(st.name.text);
    else if (ts.isVariableStatement(st) && isExported(st)) for (const d of st.declarationList.declarations) { if (ts.isIdentifier(d.name)) names.add(d.name.text); }
    else if (ts.isExportDeclaration(st) && !st.moduleSpecifier && st.exportClause && ts.isNamedExports(st.exportClause)) for (const el of st.exportClause.elements) names.add(el.name.text);
  }
  return names;
};

// The function a name is declared as in the file: function x() {} or
// const x = () => {} / function () {}
function declaredFunction(source, name) {
  for (const st of source.statements) {
    if (ts.isFunctionDeclaration(st) && st.name?.text === name) return st;
    if (ts.isVariableStatement(st)) for (const d of st.declarationList.declarations) {
      if (ts.isIdentifier(d.name) && d.name.text === name && d.initializer && (ts.isArrowFunction(d.initializer) || ts.isFunctionExpression(d.initializer))) return d.initializer;
    }
  }
  return null;
}
const declaredValue = (scope, name) => {
  let found = null;
  (function visit(node) {
    if (found) return;
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.name.text === name && node.initializer) { found = node.initializer; return; }
    ts.forEachChild(node, visit);
  })(scope);
  return found;
};
const unwrap = (node) => {
  while (node && (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isSatisfiesExpression?.(node) || ts.isNonNullExpression(node) || ts.isTypeAssertionExpression?.(node))) node = node.expression;
  return node;
};
const callee = (node) => (node && ts.isCallExpression(node) ? (ts.isIdentifier(node.expression) ? node.expression.text : ts.isPropertyAccessExpression(node.expression) ? node.expression.name.text : null) : null);

// What a function returns: its expression body, or each return statement
// not inside a nested function
function returned(fn) {
  if (!fn.body) return [];
  if (!ts.isBlock(fn.body)) return [unwrap(fn.body)];
  const out = [];
  (function visit(node) {
    if (node !== fn.body && (ts.isFunctionLike(node))) return;
    if (ts.isReturnStatement(node) && node.expression) out.push(unwrap(node.expression));
    ts.forEachChild(node, visit);
  })(fn.body);
  return out;
}

const isFunction = (node) => !!node && (ts.isArrowFunction(node) || ts.isFunctionExpression(node));

// What a value in the file is, as a type of the app's shapes
// (src/demo/shapes.mjs), or { literal } for one written out there
function typeHere(node, source, shapes, depth = 0) {
  node = unwrap(node);
  if (!node || depth > 5) return { t: "unknown" };
  const again = (n) => typeHere(n, source, shapes, depth + 1);
  if (isFunction(node)) return { t: "function" };
  if (node.kind === ts.SyntaxKind.TrueKeyword || node.kind === ts.SyntaxKind.FalseKeyword) return { t: "boolean", literal: node.kind === ts.SyntaxKind.TrueKeyword };
  if (node.kind === ts.SyntaxKind.NullKeyword) return { t: "unknown", literal: null };
  if (ts.isStringLiteralLike(node)) return { t: "string", literal: node.text };
  if (ts.isNumericLiteral(node)) return { t: "number", literal: Number(node.text) };
  if (ts.isArrayLiteralExpression(node)) return { t: "array" };
  if (ts.isPrefixUnaryExpression(node) && node.operator === ts.SyntaxKind.ExclamationToken) return { t: "boolean" };
  if (ts.isBinaryExpression(node)) {
    if (/^(?:===?|!==?|[<>]=?)$/.test(node.operatorToken.getText(source))) return { t: "boolean" };
    if (/^(?:\?\?|\|\|)$/.test(node.operatorToken.getText(source))) { const left = again(node.left); return left.t === "unknown" ? again(node.right) : left; }
    return again(node.right);
  }
  if (ts.isConditionalExpression(node)) { const yes = again(node.whenTrue); return yes.t === "unknown" ? again(node.whenFalse) : yes; }
  if (ts.isCallExpression(node)) {
    const name = callee(node), first = node.arguments[0];
    if (name === "useCallback") return { t: "function" };
    if (/^(?:useState|useRef|useMemo)$/.test(name ?? "") && node.typeArguments?.[0]) return typeOf(node.typeArguments[0], shapes);
    if (name === "useMemo" && isFunction(unwrap(first))) return again(returned(unwrap(first))[0]);
    if (name === "useState") return isFunction(unwrap(first)) ? { t: "unknown" } : first ? again(first) : { t: "unknown" };
    if (/^(?:Boolean)$/.test(name ?? "")) return { t: "boolean" };
    return { t: "unknown" };
  }
  if (ts.isObjectLiteralExpression(node)) return { t: "object", keys: Object.fromEntries(Object.entries(keysOf(node, source, shapes, depth + 1) ?? {})) };
  if (ts.isIdentifier(node)) return declaredType(node.text, source, shapes, depth + 1);
  return { t: "unknown" };
}
// The type of a name declared anywhere in the file
function declaredType(name, source, shapes, depth) {
  let found = null;
  (function visit(node) {
    if (found) return;
    if (ts.isFunctionDeclaration(node) && node.name?.text === name) { found = { t: "function" }; return; }
    if (ts.isVariableDeclaration(node)) {
      if (ts.isIdentifier(node.name) && node.name.text === name) { found = node.type ? typeOf(node.type, shapes) : typeHere(node.initializer, source, shapes, depth); return; }
      // const [user, setUser] = useState<User | null>(null)
      if (ts.isArrayBindingPattern(node.name)) node.name.elements.forEach((e, i) => {
        if (ts.isBindingElement(e) && ts.isIdentifier(e.name) && e.name.text === name) found = i === 0 ? typeHere(node.initializer, source, shapes, depth) : { t: "function" };
      });
      // const { data: user, isLoading } = useQuery<User>(…)
      if (ts.isObjectBindingPattern(node.name)) for (const e of node.name.elements) {
        if (!ts.isIdentifier(e.name) || e.name.text !== name) continue;
        const from = e.propertyName ? e.propertyName.getText(source) : name, call = unwrap(node.initializer);
        found = from === "data" && call && ts.isCallExpression(call) && call.typeArguments?.[0] ? typeOf(call.typeArguments[0], shapes) : { t: "unknown" };
      }
    }
    ts.forEachChild(node, visit);
  })(source);
  return found ?? { t: "unknown" };
}

// An object literal's keys, each with its type
function keysOf(node, source, shapes, depth = 0) {
  node = unwrap(node);
  if (!node || !ts.isObjectLiteralExpression(node)) return null;
  const keys = {};
  for (const p of node.properties) {
    if (ts.isShorthandPropertyAssignment(p)) keys[p.name.text] = declaredType(p.name.text, source, shapes, depth + 1);
    else if (ts.isPropertyAssignment(p) && (ts.isIdentifier(p.name) || ts.isStringLiteral(p.name))) keys[p.name.text] = typeHere(p.initializer, source, shapes, depth + 1);
    else if (ts.isMethodDeclaration(p) && p.name && ts.isIdentifier(p.name)) keys[p.name.text] = { t: "function" };
  }
  return keys;
}
// Keys from more than one place: the one that says more wins, first first
const merged = (...lists) => {
  const out = {};
  for (const keys of lists) for (const [k, type] of Object.entries(keys ?? {})) if (!(k in out) || (out[k].t === "unknown" && type.t !== "unknown")) out[k] = type;
  return out;
};

// The keys of the object a context holds: those its type names
// (createContext<AuthContextType>), its default's, and what its provider
// passes (value={…}, or a name for a useMemo or an object)
function contextKeys(source, name, shapes) {
  const made = unwrap(declaredValue(source, name));
  if (callee(made) !== "createContext") return null;
  const typed = made.typeArguments?.[0] ? typeOf(made.typeArguments[0], shapes).keys : null;
  const lists = [typed, keysOf(made.arguments[0], source, shapes)];
  (function visit(node) {
    const tag = ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node) ? node.tagName.getText(source) : null;
    if (tag === `${name}.Provider` || tag === name) {
      const attr = node.attributes.properties.find((a) => ts.isJsxAttribute(a) && a.name.getText(source) === "value");
      let value = attr?.initializer && ts.isJsxExpression(attr.initializer) ? unwrap(attr.initializer.expression) : null;
      if (value && ts.isIdentifier(value)) value = unwrap(declaredValue(source, value.text));
      if (callee(value) === "useMemo") { const fn = unwrap(value.arguments[0]); value = isFunction(fn) ? returned(fn)[0] : null; }
      lists.push(keysOf(value, source, shapes));
    }
    ts.forEachChild(node, visit);
  })(source);
  const keys = merged(...lists);
  return Object.keys(keys).length ? keys : null;
}

// A store made with create((set) => ({ user: null, … })): Zustand, with
// whatever is wrapped round it (persist, devtools)
function storeKeys(source, name, shapes) {
  let call = unwrap(declaredValue(source, name));
  if (!call || !ts.isCallExpression(call)) return null;
  const typeArgument = call.typeArguments?.[0] ?? (ts.isCallExpression(call.expression) ? call.expression.typeArguments?.[0] : null);
  const made = callee(call) ?? (ts.isCallExpression(call.expression) ? callee(call.expression) : null);
  if (!/^(?:create|createStore|createWithEqualityFn)$/.test(made ?? "")) return null;
  let first = unwrap(call.arguments[0]);
  for (let i = 0; i < 4 && first && ts.isCallExpression(first); i++) first = unwrap(first.arguments[0]);
  return merged(typeArgument ? typeOf(typeArgument, shapes).keys : null, isFunction(first) ? keysOf(returned(first)[0], source, shapes) : null);
}

// What the hook gives: { kind: "object", keys } for a context's object or
// one it builds, "store" for a store's, "direct" for a session or user it
// keeps in state, else null. contextOf(name) finds a context the file
// imports: { source, name }
async function hookShape(source, name, shapes, contextOf = async () => null) {
  const store = storeKeys(source, name, shapes);
  if (store && Object.keys(store).length) return { kind: "store", keys: store };
  const fn = declaredFunction(source, name);
  if (!fn) return null;
  for (let r of returned(fn)) {
    if (r && ts.isIdentifier(r)) {
      const init = unwrap(declaredValue(fn, r.text));
      if (/^use(?:Context)?$/.test(callee(init) ?? "")) r = init;
      else {
        // const [session, setSession] = useState(…): returned as it is
        let state = false;
        (function visit(node) {
          if (ts.isVariableDeclaration(node) && ts.isArrayBindingPattern(node.name) && callee(unwrap(node.initializer)) === "useState") {
            const first = node.name.elements[0];
            if (first && ts.isBindingElement(first) && ts.isIdentifier(first.name) && first.name.text === r.text) state = true;
          }
          ts.forEachChild(node, visit);
        })(fn);
        if (state) return { kind: "direct" };
        const held = init && ts.isObjectLiteralExpression(init) ? keysOf(init, source, shapes) : null;
        if (held && Object.keys(held).length) return { kind: "object", keys: held };
        continue;
      }
    }
    if (/^use(?:Context)?$/.test(callee(r) ?? "") && r.arguments[0] && ts.isIdentifier(unwrap(r.arguments[0]))) {
      const context = unwrap(r.arguments[0]).text, elsewhere = declaredValue(source, context) ? null : await contextOf(context);
      const keys = elsewhere ? contextKeys(elsewhere.source, elsewhere.name, shapes) : contextKeys(source, context, shapes);
      if (keys) return { kind: "object", keys, ...(elsewhere ? { from: elsewhere.file } : {}) };
    }
    const keys = merged(fn.type ? typeOf(fn.type, shapes).keys : null, keysOf(r, source, shapes));
    if (Object.keys(keys).length) return { kind: "object", keys };
  }
  return null;
}

// What the file exports as its default, by name, or null
function defaultName(source) {
  for (const st of source.statements) {
    if (ts.isExportAssignment(st) && !st.isExportEquals) return ts.isIdentifier(unwrap(st.expression)) ? unwrap(st.expression).text : "default";
    if ((ts.isFunctionDeclaration(st) || ts.isClassDeclaration(st)) && ts.getCombinedModifierFlags(st) & ts.ModifierFlags.Default) return st.name?.text ?? "default";
  }
  return null;
}
const contextsIn = (source) => source.statements.flatMap((st) => (ts.isVariableStatement(st) ? [...st.declarationList.declarations] : [])).filter((d) => ts.isIdentifier(d.name) && callee(unwrap(d.initializer)) === "createContext").map((d) => d.name.text);

// The app's sign-in hook, or null: { file, url, hook, exports, isDefault,
// byDefault, contexts, shape, shapes }. ctx is the scan's
// (src/routes/files.mjs), its files relative to the app's folder, which is
// the Vite root. shapes: the app's (readShapes), read here when not given
export async function readStandIn(ctx, sources, shapes = null) {
  const pkg = await ctx.read("package.json");
  if (!pkg || !VITE.test(pkg)) return null;
  const found = [];
  for (const file of sources) {
    if (!/\.[cm]?[jt]sx?$/.test(file) || /(?:^|\/)(?:test|tests|__tests__|e2e|__mocks__)\//.test(file) || /\.(?:test|spec)\./.test(file)) continue;
    const text = await ctx.read(file);
    if (text && HOOKS.some((h) => text.includes(h))) found.push([file, text]);
  }
  const candidates = [];
  for (const [file, text] of found) {
    const source = await ctx.parse(file);
    if (!source) continue;
    const exports = exportedNames(source), byDefault = defaultName(source);
    const hook = HOOKS.find((h) => exports.has(h) || byDefault === h);
    if (!hook) continue;
    shapes ??= await readShapes(ctx, sources);
    let from = null;
    const shape = await hookShape(source, hook, shapes, async (name) => {
      for (const st of source.statements) {
        if (!ts.isImportDeclaration(st) || !st.importClause?.namedBindings || !ts.isNamedImports(st.importClause.namedBindings)) continue;
        const el = st.importClause.namedBindings.elements.find((e) => e.name.text === name);
        const at = el && resolveImport(file, st.moduleSpecifier.text, (f) => (ctx.has ? !isOutside(f) && ctx.has(f) : sources.includes(f)), ctx.aliases ?? []);
        if (at) return { file: (from = at), source: await ctx.parse(at), name: (el.propertyName ?? el.name).text };
      }
      return null;
    });
    if (!shape) continue;
    // Only a hook that has to do with signing in: it reads a sign-in
    // library, or gives a person it fetched or kept
    const all = text + (from ? (await ctx.read(from)) ?? "" : "");
    if (!SIGNIN_SOURCE.test(all) && !(shape.keys && Object.keys(shape.keys).some((k) => PERSON_KEY.test(k)) && OWN_SOURCE.test(all))) continue;
    candidates.push({ file, hook, exports: [...exports].sort(), isDefault: byDefault === hook && !exports.has(hook), byDefault, contexts: contextsIn(source).filter((c) => exports.has(c)), shape });
  }
  if (!candidates.length) return null;
  // The one the app calls most, then the first by path
  const texts = [];
  for (const file of sources) { const t = await ctx.read(file); if (t) texts.push(t); }
  const uses = (c) => texts.reduce((n, t) => n + (t.split(`${c.hook}(`).length - 1), 0);
  const [best] = candidates.map((c) => [c, uses(c)]).sort((a, b) => b[1] - a[1] || (a[0].file < b[0].file ? -1 : 1))[0];
  return { ...best, url: `/${best.file}`, shapes };
}

// ---- What the hook is answered with ----
const LOADING = /^(?:loading|isLoading|pending|isPending|initializing|isInitializing|authLoading|isFetching)$/;
const VERB = /^(?:sign|log|set|update|fetch|refresh|refetch|reset|check|get|clear|handle|register|send|verify|resend|create|delete|remove|add|load|on[A-Z])/;
const PERSON = /^(?:user|currentUser|authUser|me|account)$/, RECORD = /^(?:profile|userProfile|userData|userDetails|userInfo|member|customer)$/;

// The person, with what every library's own user has besides: a Supabase
// app reads user_metadata, a Firebase one uid and displayName
function standInUser(who, shapes) {
  return { ...demoPerson(who, shapes), ...demoUser(who, shapes), uid: DEMO_ID, displayName: DEMO_NAME, photoURL: null, emailVerified: true, name: DEMO_NAME, getIdToken: FUNCTION };
}
function standInValues(standIn, who) {
  const { shapes } = standIn, person = () => demoPerson(who, shapes);
  const out = {};
  for (const [key, type] of Object.entries(standIn.shape.keys)) {
    if (type.t === "function") out[key] = FUNCTION;
    else if (LOADING.test(key)) out[key] = false;
    // The app's own idea of a user, over the library's: both are read
    else if (PERSON.test(key)) out[key] = type.t === "object" ? { ...person(), ...demoValue(key, type, who, shapes) } : standInUser(who, shapes);
    else if (key === "session") out[key] = { ...demoSession(who, shapes), user: standInUser(who, shapes) };
    else if (RECORD.test(key)) out[key] = { ...person(), ...(type.t === "object" ? demoValue(key, type, who, shapes) : {}) };
    else if (type.t === "boolean") out[key] = demoFlag(key, who);
    else if (type.t === "unknown") {
      const name = snake(key);
      if (/^(?:is|has|can)_/.test(name)) out[key] = demoFlag(key, who);
      else if (/(?:^|_)(?:role|type)$/.test(name)) out[key] = demoValue(key, { t: "string" }, who, shapes);
      else if (/token$/.test(name)) out[key] = demoSession(who, shapes).access_token;
      else if (VERB.test(key)) out[key] = FUNCTION;
      else if ("literal" in type) out[key] = type.literal;
      else if (/^(?:roles|permissions)$/.test(name)) out[key] = demoValue(key, { t: "array" }, who, shapes);
      else out[key] = undefined;
    } else out[key] = "literal" in type && !/role|type|token/i.test(key) ? type.literal : demoValue(key, type, who, shapes);
  }
  return out;
}
// A value as the text of a module: a function in it does nothing
function written(value) {
  if (value === FUNCTION) return "nothing";
  if (value === undefined) return "undefined";
  if (Array.isArray(value)) return `[${value.map(written).join(", ")}]`;
  if (value && typeof value === "object") return `{ ${Object.entries(value).map(([k, v]) => `${JSON.stringify(k)}: ${written(v)}`).join(", ")} }`;
  return JSON.stringify(value);
}

// React's address in the real file as Vite serves it, for a provider that
// gives the app's own context its value; null when it has none
export const reactIn = (text) => /from\s*"([^"]*\/deps\/react\.js[^"]*)"/.exec(text ?? "")?.[1] ?? null;

// The module the browser is handed for the hook's file: the real module's
// exports, with the hook and each provider overridden. journeys: every
// journey's name, for the role; fuller: the last way tried (demoWho);
// react: React's address (reactIn), for contexts the app reads by itself
export function standInModule(standIn, journey, journeys = [], { fuller = false, react = null } = {}) {
  const who = demoWho(journey, journeys, standIn.shapes, { fuller }), real = `${standIn.url}?vibegarden-real`;
  const lines = [
    `// Vibegarden: a stand-in for ${standIn.file}, in the garden's own browser only`,
    ...(react ? [`import * as React_ from ${JSON.stringify(react)};`, `import * as real from ${JSON.stringify(real)};`] : []),
    `export * from ${JSON.stringify(real)};`,
    "const nothing = async () => {};",
  ];
  if (standIn.shape.kind === "direct") lines.push(`const value = ${written(standIn.hook === "useSession" ? { ...demoSession(who, standIn.shapes), user: standInUser(who, standIn.shapes) } : standInUser(who, standIn.shapes))};`);
  else lines.push("const value = {", ...Object.entries(standInValues(standIn, who)).map(([k, v]) => `  ${JSON.stringify(k)}: ${written(v)},`), "};");
  const { hook } = standIn;
  if (standIn.shape.kind === "store") lines.push(`function ${hook}_(pick) { return pick ? pick(value) : value; }`, `Object.assign(${hook}_, { getState: () => value, setState() {}, subscribe: () => () => {}, persist: { hasHydrated: () => true, onFinishHydration: () => () => {}, rehydrate: nothing } });`);
  else lines.push(`function ${hook}_() { return value; }`);
  if (!standIn.isDefault) lines.push(`export { ${hook}_ as ${hook} };`);
  // A provider passes its children on, its context given the same value
  const context = react ? standIn.contexts[0] : null;
  lines.push(context ? `const React = React_.default ?? React_;\nfunction provider({ children }) { return React.createElement(real.${context}.Provider ?? real.${context}, { value }, children); }` : "function provider({ children }) { return children; }");
  for (const name of standIn.exports) if (/Provider$/.test(name) && name !== hook) lines.push(`export { provider as ${name} };`);
  if (standIn.byDefault) lines.push(standIn.byDefault === hook ? `export { ${hook}_ as default };` : /Provider$/.test(standIn.byDefault) ? "export { provider as default };" : `export { default } from ${JSON.stringify(real)};`);
  return lines.join("\n") + "\n";
}
