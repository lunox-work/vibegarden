// A sketch of a signed-in user's page, taken without a sign-in: the app's
// own sign-in hook (useAuth, useSession…) is answered by a stand-in module
// that says someone is signed in, in the garden's own picture browser only.
// The page is drawn by the app's real components, with none of the
// person's data, and stays pending: a sketch is a guess, never evidence.
// Spec: docs/specs/2026-12-14-sketch-without-signin-design.md
//
// readStandIn finds the hook from the code; standInModule writes the module
// the browser is handed in its place. Vite apps only: they serve each source
// file at its own address, which is what the browser swaps
import ts from "typescript";

const HOOKS = ["useAuth", "useSession", "useUser", "useCurrentUser"];
// A file that reads who is signed in from a sign-in library
const SIGNIN_SOURCE = /supabase\.auth|\.auth\.getSession|onAuthStateChange|@clerk\/|firebase\/auth|onAuthStateChanged/;
const VITE = /"vite"\s*:/;

// The stand-in's user and session: the shape Supabase gives, which most
// apps built in an app builder read; nothing in it is anyone's
export const STAND_IN_USER = { id: "00000000-0000-4000-8000-000000000000", email: "someone@example.test", aud: "authenticated", role: "authenticated", app_metadata: {}, user_metadata: { full_name: "Someone", name: "Someone" }, created_at: "2026-01-01T00:00:00Z" };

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

// An object literal's keys, with the value of each that is a literal
// (true, false, null, a string or a number) or a function
function objectKeys(node) {
  node = unwrap(node);
  if (!node || !ts.isObjectLiteralExpression(node)) return null;
  const keys = {};
  for (const p of node.properties) {
    if (ts.isShorthandPropertyAssignment(p)) keys[p.name.text] = { kind: "other" };
    else if (ts.isPropertyAssignment(p) && (ts.isIdentifier(p.name) || ts.isStringLiteral(p.name))) keys[p.name.text] = valueKind(p.initializer);
    else if (ts.isMethodDeclaration(p) && p.name && ts.isIdentifier(p.name)) keys[p.name.text] = { kind: "function" };
  }
  return keys;
}
function valueKind(node) {
  node = unwrap(node);
  if (!node) return { kind: "other" };
  if (node.kind === ts.SyntaxKind.TrueKeyword) return { kind: "literal", value: true };
  if (node.kind === ts.SyntaxKind.FalseKeyword) return { kind: "literal", value: false };
  if (node.kind === ts.SyntaxKind.NullKeyword) return { kind: "literal", value: null };
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return { kind: "literal", value: node.text };
  if (ts.isNumericLiteral(node)) return { kind: "literal", value: Number(node.text) };
  if (ts.isArrayLiteralExpression(node) && !node.elements.length) return { kind: "literal", value: [] };
  if (ts.isArrowFunction(node) || ts.isFunctionExpression(node)) return { kind: "function" };
  return { kind: "other" };
}

// The keys of the object a context holds: its createContext default and
// the value its provider passes (value={...}, or a name for a useMemo or an
// object), the default's literal values kept
function contextKeys(source, name) {
  const keys = {};
  const made = unwrap(declaredValue(source, name));
  if (callee(made) === "createContext") Object.assign(keys, objectKeys(made.arguments[0]) ?? {});
  (function visit(node) {
    const tag = ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node) ? node.tagName.getText(source) : null;
    if (tag === `${name}.Provider` || tag === name) {
      const attr = node.attributes.properties.find((a) => ts.isJsxAttribute(a) && a.name.getText(source) === "value");
      let value = attr?.initializer && ts.isJsxExpression(attr.initializer) ? unwrap(attr.initializer.expression) : null;
      if (value && ts.isIdentifier(value)) value = unwrap(declaredValue(source, value.text));
      if (callee(value) === "useMemo") { const fn = value.arguments[0]; value = fn && (ts.isArrowFunction(fn) || ts.isFunctionExpression(fn)) ? returned(fn)[0] : null; }
      for (const [k, v] of Object.entries(objectKeys(value) ?? {})) if (!(k in keys)) keys[k] = v;
    }
    ts.forEachChild(node, visit);
  })(source);
  return Object.keys(keys).length ? keys : null;
}

// What the hook returns: { kind: "object", keys } for a context's object or
// an object it builds, { kind: "direct" } for a session or user it keeps
// in state, else null
export function hookShape(source, name) {
  const fn = declaredFunction(source, name);
  if (!fn) return null;
  for (let r of returned(fn)) {
    if (r && ts.isIdentifier(r)) {
      const init = unwrap(declaredValue(fn, r.text));
      if (callee(init) === "useContext") r = init;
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
        continue;
      }
    }
    if (callee(r) === "useContext" && r.arguments[0] && ts.isIdentifier(unwrap(r.arguments[0]))) {
      const keys = contextKeys(source, unwrap(r.arguments[0]).text);
      if (keys) return { kind: "object", keys };
    }
    const keys = objectKeys(r);
    if (keys && Object.keys(keys).length) return { kind: "object", keys };
  }
  return null;
}

// The values a role is compared with in the app (role === "admin"), or
// listed in a type for one (type Role = "admin" | "user")
export function roleValuesIn(texts) {
  const values = new Set();
  for (const text of texts) {
    for (const m of text.matchAll(/\brole\s*[!=]==?\s*["'`]([\w-]+)["'`]/g)) values.add(m[1]);
    for (const m of text.matchAll(/["'`]([\w-]+)["'`]\s*[!=]==?\s*(?:[\w$.?]+\.)?role\b/g)) values.add(m[1]);
    for (const m of text.matchAll(/\b(?:type\s+\w*Role\w*\s*=|role\??\s*:)\s*((?:\s*\|?\s*(?:["'][\w-]+["']|null|undefined))+)/g)) for (const v of m[1].matchAll(/["']([\w-]+)["']/g)) values.add(v[1]);
  }
  values.delete("authenticated");
  values.delete("anon");
  return [...values].sort();
}

// The app's sign-in hook, or null: { file, url, hook, exports, shape,
// roleValues }. ctx is the scan's (src/routes/files.mjs), its files
// relative to the app's folder, which is the Vite root. say(why) hears why
// there is none
export async function readStandIn(ctx, sources, say = () => {}) {
  const pkg = await ctx.read("package.json");
  if (!pkg || !VITE.test(pkg)) { say("only a Vite app's hook can be swapped in the browser"); return null; }
  const candidates = [], near = [];
  for (const file of sources) {
    if (!/\.[cm]?[jt]sx?$/.test(file) || /(?:^|\/)(?:test|tests|__tests__|e2e|__mocks__)\//.test(file) || /\.(?:test|spec)\./.test(file)) continue;
    const text = await ctx.read(file);
    if (!text || !HOOKS.some((h) => text.includes(h))) continue;
    if (!SIGNIN_SOURCE.test(text)) {
      const hook = HOOKS.find((h) => new RegExp(`export\\s+(?:async\\s+)?(?:function|const)\\s+${h}\\b`).test(text));
      if (hook) near.push(`${hook} in ${file} reads no sign-in library Vibegarden knows (Supabase, Clerk, Firebase)`);
      continue;
    }
    const source = await ctx.parse(file);
    if (!source) continue;
    const exports = exportedNames(source);
    for (const hook of HOOKS) {
      if (!exports.has(hook)) continue;
      const shape = hookShape(source, hook);
      if (shape) { candidates.push({ file, hook, exports: [...exports].sort(), shape }); break; }
      near.unshift(`what ${hook} in ${file} returns couldn't be read`);
    }
  }
  if (!candidates.length) { say(near[0] ?? `no ${HOOKS.slice(0, -1).join(", ")} or ${HOOKS.at(-1)} was found that reads Supabase, Clerk or Firebase`); return null; }
  // The one the app calls most, then the first by path
  const texts = [];
  for (const file of sources) { const t = await ctx.read(file); if (t) texts.push(t); }
  const uses = (c) => texts.reduce((n, t) => n + (t.split(`${c.hook}(`).length - 1), 0);
  const counted = candidates.map((c) => [c, uses(c)]).sort((a, b) => b[1] - a[1] || (a[0].file < b[0].file ? -1 : 1));
  const best = counted[0][0];
  return { ...best, url: `/${best.file}`, roleValues: roleValuesIn(texts) };
}

// The role a journey is given: its own name when the app compares a role
// with it (admin); for any other, the one value no journey is named for
// (user), else "user"; null when the app compares a role with nothing
export function roleFor(journey, roleValues = [], journeys = []) {
  if (!roleValues.length) return null;
  if (roleValues.includes(journey)) return journey;
  const others = roleValues.filter((v) => !journeys.includes(v));
  return others.length === 1 ? others[0] : others.includes("user") ? "user" : others[0] ?? "user";
}

const LOADING = /^(?:loading|isLoading|pending|isPending|initializing|isInitializing|authLoading)$/;
const SIGNED_IN = /^(?:isSignedIn|signedIn|isAuthenticated|authenticated|isLoggedIn|loggedIn|isAuthed)$/;

// The module the browser is handed for the hook's file: the real module's
// exports, with the hook and each provider overridden. It imports nothing
// but the real file, so it needs no address from Vite's dependency cache.
// journeys: every journey's name, for the role (roleFor); fields: what the
// app compares, when the code said (src/people.mjs)
export function standInModule(standIn, journey, journeys = [], fields = {}) {
  const role = fields.role ?? roleFor(journey, standIn.roleValues, journeys), { role: _, ...more } = fields;
  const lines = [];
  if (standIn.shape.kind === "direct") lines.push(`const value = ${standIn.hook === "useSession" ? "session" : "user"};`);
  else {
    const entries = Object.entries(standIn.shape.keys).map(([key, v]) => {
      let value;
      if (/^(?:user|currentUser|authUser)$/.test(key)) value = "user";
      else if (key === "session") value = "session";
      else if (LOADING.test(key)) value = "false";
      else if (SIGNED_IN.test(key)) value = "true";
      else if (key in more) value = JSON.stringify(more[key]);
      else if (key === "role" || key === "userRole") value = JSON.stringify(role);
      else if (key === "isAdmin") value = String(role === "admin");
      else if (v.kind === "literal") value = JSON.stringify(v.value);
      else if (v.kind === "function") value = "async () => {}";
      else value = "undefined";
      return `  ${JSON.stringify(key)}: ${value},`;
    });
    lines.push("const value = {", ...entries, "};");
  }
  const providers = standIn.exports.filter((name) => /Provider$/.test(name) && name !== standIn.hook);
  return [
    `// Vibegarden: a stand-in for ${standIn.file}, in the garden's own browser only`,
    `export * from ${JSON.stringify(`${standIn.url}?vibegarden-real`)};`,
    `const user = ${JSON.stringify(Object.keys(fields).length ? { ...STAND_IN_USER, ...more, app_metadata: { ...fields }, user_metadata: { ...STAND_IN_USER.user_metadata, ...fields } } : STAND_IN_USER)};`,
    `const session = { user, access_token: "", token_type: "bearer", expires_at: 4102444800 };`,
    ...lines,
    `export function ${standIn.hook}() { return value; }`,
    ...providers.map((name) => `export function ${name}({ children }) { return children; }`),
    "",
  ].join("\n");
}
