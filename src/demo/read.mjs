// What a demo login needs to know of an app, read from its code once the
// garden means to use one: its shapes (src/demo/shapes.mjs), the keys it
// keeps a sign-in under in the browser, the projects its sign-in libraries
// talk to, and its sign-in hook (src/stand-in.mjs).
// Spec: docs/specs/2026-12-17-demo-login-design.md
import ts from "typescript";
import { journeysOf, readPeople } from "../people.mjs";
import { readStandIn } from "../stand-in.mjs";
import { DEMO_EMAIL, DEMO_ID, FUNCTION, demoFlag, demoKeys, demoPerson, demoToken, filledIn } from "./account.mjs";
import { addressOf, nameOf, readAddresses } from "./addresses.mjs";
import { readShapes, snake, typeOf, unwrap } from "./shapes.mjs";

// The settings an app gives its own pages: never a key meant for a server
const PUBLIC = /^\s*(?:export\s+)?((?:VITE|NEXT_PUBLIC|REACT_APP|PUBLIC|EXPO_PUBLIC|GATSBY|NUXT_PUBLIC)_\w+)\s*=\s*["']?([^"'\r\n#]*)/gm;

// What a key an app keeps in the browser is for, by its name and by whether
// its value is read as JSON; null for one that has nothing to do with a
// sign-in (a theme, a cart)
export function keyKind(key, parsed = false) {
  const k = snake(key.replace(/[.:@/-]+/g, "_"));
  if (/csrf|xsrf|fcm|push|device|theme|cart|locale|lang|redirect|return_to|verifier|nonce|state$|invite|reset/.test(k) && !/auth_state/.test(k)) return null;
  if (/(?:onboard|welcome|intro|tour|setup|profile)\w*_(?:complet\w*|done|seen|finished|shown)$/.test(k)) return "true";
  if (/(?:^|_)(?:is_?)?(?:auth(?:enticated|ed)|logged_?in|signed_?in|loggedin)$/.test(k)) return "true";
  if (/(?:token|jwt|bearer|access_key)$/.test(k)) return /refresh/.test(k) ? "refresh" : "token";
  if (/(?:^|_)(?:role|user_type|account_type)$/.test(k)) return "role";
  if (/(?:^|_)(?:user_?id|uid)$/.test(k)) return "id";
  if (/(?:^|_)email$/.test(k) && /user|auth|login/.test(k)) return "email";
  // Everyone who has signed up, kept beside the one signed in
  if (parsed && /(?:^|_)(?:users|accounts|members|registered_users|customers|employees|people)(?:_(?:db|list))?$/.test(k)) return "people";
  if (/(?:^|_)(?:user|me|profile|account|member|auth|session|current_?user|logged_?in_?user|auth_?user|user_?(?:data|info|details|profile|state)|auth_?(?:data|state|info|session))$/.test(k)) return /session$/.test(k) && !parsed ? "token" : "person";
  return null;
}

function readKeys(source, shapes, found) {
  const text = source.text;
  const resolve = (node) => {
    node = unwrap(node);
    if (!node) return null;
    if (ts.isStringLiteralLike(node)) return node.text;
    if (ts.isIdentifier(node)) return shapes.constants.get(node.text) ?? null;
    if (ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression)) {
      const held = shapes.values.get(node.expression.text);
      const p = held && ts.isObjectLiteralExpression(held) ? held.properties.find((q) => ts.isPropertyAssignment(q) && nameOf(q.name) === node.name.text) : null;
      return p ? resolve(p.initializer) : null;
    }
    return null;
  };
  // Read as JSON at once, or through the name it is given first
  const parsedAs = (call) => {
    for (let p = call.parent, i = 0; p && i < 5; p = p.parent, i++) {
      if (ts.isCallExpression(p) && /JSON\.parse$/.test(p.expression.getText(source))) return true;
      if (ts.isVariableDeclaration(p) && ts.isIdentifier(p.name)) return new RegExp(`JSON\\.parse\\(\\s*${p.name.text.replace(/\$/g, "\\$")}\\b`).test(text);
    }
    return false;
  };
  (function visit(node) {
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
      const on = node.expression.expression.getText(source).replace(/^(?:window|globalThis)\./, ""), fn = node.expression.name.text, key = resolve(node.arguments[0]);
      const store = /^localStorage$/.test(on) && fn === "getItem" ? "local" : /^sessionStorage$/.test(on) && fn === "getItem" ? "session" : /^(?:Cookies?|cookies?|cookieStore|(?:req|request)\.cookies|\(await cookies\(\)\)|cookies\(\))$/.test(on) && fn === "get" ? "cookies" : null;
      // KEYS[name]: any of those it holds
      const at = unwrap(node.arguments[0]), held = at && ts.isElementAccessExpression(at) && ts.isIdentifier(at.expression) ? shapes.values.get(at.expression.text) : null;
      const keys = key ? [key] : held && ts.isObjectLiteralExpression(held) ? held.properties.filter(ts.isPropertyAssignment).map((p) => resolve(p.initializer)).filter(Boolean) : [];
      if (store) for (const k of keys) { const parsed = parsedAs(node), kind = keyKind(k, parsed); if (kind) found[store].set(k, { kind }); else if (parsed && store === "local" && !/theme|cart|draft|filter|cache|state$|locale|lang/i.test(k)) found.local.set(k, { kind: "record", name: snake(k.replace(/[.:@/-]+/g, "_")).split("_").at(-1) }); }
    }
    // A store kept in the browser: persist((set) => ({ user: null }), { name: "auth-storage" })
    if (ts.isCallExpression(node) && /(?:^|\.)persist$/.test(node.expression.getText(source)) && node.arguments[1] && ts.isObjectLiteralExpression(unwrap(node.arguments[1]))) {
      const opt = (name) => unwrap(node.arguments[1]).properties.find((p) => ts.isPropertyAssignment(p) && nameOf(p.name) === name)?.initializer;
      const key = resolve(opt("name")), version = unwrap(opt("version")), fn = unwrap(node.arguments[0]);
      let body = fn && (ts.isArrowFunction(fn) || ts.isFunctionExpression(fn)) ? unwrap(fn.body) : null;
      if (body && ts.isBlock(body)) body = unwrap(body.statements.find(ts.isReturnStatement)?.expression);
      const names = body && ts.isObjectLiteralExpression(body) ? body.properties.filter((p) => p.name && !(ts.isPropertyAssignment(p) && (ts.isArrowFunction(p.initializer) || ts.isFunctionExpression(p.initializer))) && !ts.isMethodDeclaration(p)).map((p) => nameOf(p.name)).filter(Boolean) : [];
      // The state's own type, when the store names one
      let typed = null;
      for (let p = node.parent; p && !typed; p = p.parent) if (ts.isCallExpression(p)) { const a = p.typeArguments?.[0] ?? (ts.isCallExpression(p.expression) ? p.expression.typeArguments?.[0] : null); if (a) typed = typeOf(a, shapes).keys ?? null; }
      if (key && names.some((n) => keyKind(n) || /^is_?admin$/i.test(n))) found.local.set(key, { kind: "store", names, typed, version: version && ts.isNumericLiteral(version) ? Number(version.text) : 0 });
    }
    // createClient(url, key, { auth: { storageKey: "…" } })
    if (ts.isPropertyAssignment(node) && nameOf(node.name) === "storageKey" && resolve(node.initializer)) found.sessionKeys.add(resolve(node.initializer));
    // useQuery<Project[]>({ queryKey: ["/api/projects"] })
    if (ts.isCallExpression(node) && node.typeArguments?.[0]) {
      const type = typeOf(node.typeArguments[0], shapes);
      if (type.t !== "unknown") (function look(n, depth) { if (depth > 6) return; if (ts.isIdentifier(n) && depth > 0 && n.parent && !ts.isPropertyAccessExpression(n.parent) && shapes.values.get(n.text) && ts.isArrayLiteralExpression(shapes.values.get(n.text))) { look(shapes.values.get(n.text), depth + 1); return; } const at = addressOf(n); if (at && (!found.lists.has(at) || (found.lists.get(at).t !== "object" && type.t === "object"))) found.lists.set(at, type); ts.forEachChild(n, (c) => look(c, depth + 1)); })(node, 0);
    }
    ts.forEachChild(node, visit);
  })(source);
}

// What the app's own code shows in a page's place to one who may not open it,
// in its own words and language: a text returned where a check of the
// person's role fails ("if (!isAdmin) return <p>…</p>"). Not where what is
// missing is the thing itself ("if (!owner)", a role still being read), nor
// a wait, nor a single word
const CHECKS_ROLE = /[Aa]dmin|ADMIN|\b[Rr]oles?\b|Roles?\b|[Pp]ermission|[Mm]oderator|[Ss]uper_?[Uu]ser|\bis(?:Owner|Manager|Staff)\b|[Aa]llowed\b|[Aa]uthori[sz]ed\b|\bcan[A-Z]\w*/;
const ABSENT = /^!\s*[\w.?]*\b(?:roles?|owner|permissions?|data|user|session)$/i;
const NO_REFUSAL = /\bnot found\b|\bloading\b|(?:…|\.\.\.)$/i;
export function readRefusals(sources) {
  const said = new Set();
  const words = (node) => {
    const parts = [];
    (function visit(n) { if (ts.isJsxText(n)) parts.push(n.text); else if (ts.isStringLiteralLike(n) && ts.isJsxExpression(n.parent)) parts.push(n.text); ts.forEachChild(n, visit); })(node);
    return parts.join(" ").replace(/\s+/g, " ").trim();
  };
  const returned = (n) => (ts.isBlock(n) ? n.statements.find(ts.isReturnStatement) : ts.isReturnStatement(n) ? n : null)?.expression ?? null;
  const visit = (n) => {
    if (ts.isIfStatement(n)) {
      const check = n.expression.getText(), shown = check.includes("!") && CHECKS_ROLE.test(check) && !ABSENT.test(check.trim()) ? unwrap(returned(n.thenStatement)) : null;
      const text = shown && (ts.isJsxElement(shown) || ts.isJsxFragment(shown)) ? words(shown) : "";
      if (text.length >= 8 && text.length <= 200 && /\p{L}\S*\s+\p{L}/u.test(text) && !NO_REFUSAL.test(text)) said.add(text);
    }
    ts.forEachChild(n, visit);
  };
  for (const source of sources) if (source?.statements) visit(source);
  return [...said].sort();
}

// sources: the app's own files (scan.mjs). Returns what answerDemo reads
export async function readDemo(ctx, sources) {
  const pkg = await ctx.read("package.json").then(JSON.parse).catch(() => ({})) ?? {};
  const deps = { ...pkg.dependencies, ...pkg.devDependencies }, has = (re) => Object.keys(deps).some((d) => re.test(d));
  const shapes = await readShapes(ctx, sources);
  // Who each journey is by what the code compares (src/people.mjs): the
  // garden gives its own, read with the routes
  const told = journeysOf(await readPeople(ctx, sources));
  shapes.people = new Map([...told.accounts.map((a) => [a.name, a.fields]), ["member", told.member]]);
  const found = { local: new Map(), session: new Map(), cookies: new Map(), sessionKeys: new Set(), lists: new Map(), wraps: new Map() };
  const env = {}, asking = [];
  // Whether the app's API puts every answer under data: res.data.data with
  // axios, (await res.json()).data without
  // The plans' products, in the order the code lists them
  shapes.products = [];
  let code = "", enveloped = false;
  for (const file of (ctx.files ?? []).filter((f) => /^\.env(?:\.(?:local|development|development\.local))?$/.test(f)).sort()) for (const m of ((await ctx.read(file)) ?? "").matchAll(PUBLIC)) env[m[1]] = m[2].trim();
  // A component's script was parsed with its template's reads (shapes.mjs)
  for (const source of shapes.components) { asking.push(source); readKeys(source, shapes, found); if (/supabase|auth0/i.test(source.text)) code += source.text; }
  for (const file of sources) {
    const text = await ctx.read(file);
    if (!text) continue;
    if (/\.data\??\.data\b/.test(text) || (!has(/^axios$/) && /\bfetch\(/.test(text) && /\b(?:json|body|payload|result)\??\.data\b|\.json\(\)\)\.data\b|\{\s*data\s*\}\s*=\s*await\s+\w+\.json\(\)/.test(text))) enveloped = true;
    for (const [id] of text.matchAll(/\bprod_\w{6,}/g)) if (!shapes.products.includes(id)) shapes.products.push(id);
    const source = await ctx.parse(file);
    if (source) { asking.push(source); if (/Storage|[Cc]ookie|persist|storageKey|\w<\w[^>]*>+\(/.test(text)) readKeys(source, shapes, found); }
    if (/supabase|auth0/i.test(text)) code += text;
  }
  readAddresses(asking, shapes, found);
  const urls = [...Object.entries(env).filter(([k]) => /SUPABASE.*URL/.test(k)).map(([, v]) => v), ...[...code.matchAll(/https:\/\/([a-z0-9]{20})\.supabase\.co/g)].map((m) => m[0])];
  const supabaseRefs = [...new Set(urls.map((u) => { try { return new URL(u).hostname.split(".")[0]; } catch { return null; } }).filter(Boolean))].sort();
  const uses = { supabase: has(/^@supabase\//), firebase: has(/^(?:@firebase\/|firebase$)/), clerk: has(/^@clerk\//), auth0: has(/^@auth0\//), appwrite: has(/^appwrite$/), convex: has(/^convex$/), pocketbase: has(/^pocketbase$/) };
  const clientId = Object.entries(env).find(([k]) => /AUTH0.*CLIENT_?ID/.test(k))?.[1] ?? /clientId\s*[=:]\s*\{?["']([\w-]{20,})["']/.exec(code)?.[1] ?? null;
  if (has(/^@base44\//)) found.local.set("base44_access_token", { kind: "token" });
  if (has(/^pocketbase$/)) found.local.set("pocketbase_auth", { kind: "pocketbase" });
  const standIn = await readStandIn(ctx, sources, shapes).catch(() => null);

  const person = (who) => demoPerson(who, shapes);
  function valueFor(entry, who) {
    const token = demoToken(who, shapes, { role: who.role });
    if (entry.kind === "record") return record(entry, who);
    if (entry.kind === "token") return token;
    if (entry.kind === "refresh") return "vibegarden-demo";
    if (entry.kind === "true") return "true";
    if (entry.kind === "role") return who.role;
    if (entry.kind === "id") return DEMO_ID;
    if (entry.kind === "email") return DEMO_EMAIL;
    if (entry.kind === "pocketbase") return JSON.stringify({ token, record: person(who), model: person(who) });
    if (entry.kind === "store") {
      const typed = entry.typed ? demoKeys(entry.typed, who, shapes) : {}, state = {};
      for (const name of entry.names) {
        const kind = keyKind(name);
        if (kind === "person") state[name] = { ...person(who), ...(typed[name] && typeof typed[name] === "object" ? typed[name] : {}) };
        else if (kind === "store" || typed[name] === FUNCTION) continue;
        else if (kind) state[name] = kind === "true" ? true : valueFor({ kind }, who);
        else if (/^(?:is|has|can)[A-Z_]/.test(name)) state[name] = demoFlag(name, who);
      }
      return JSON.stringify({ state, version: entry.version });
    }
    if (entry.kind === "people") return JSON.stringify([{ ...person(who), password: "vibegarden-demo" }]);
    return JSON.stringify({ ...person(who), token, user: person(who), isAuthenticated: true, loggedIn: true, expiresAt: 4070908800000 });
  }
  // A record of the app's own kept in the browser (its shop, its settings):
  // only in the last way tried, what the code reads off one
  const record = (entry, who) => (who.fuller && !shapes.lists.has(entry.name) && shapes.named.get(entry.name)?.size ? JSON.stringify(filledIn(entry.name, {}, who, shapes)) : null);
  const values = (map, who) => Object.fromEntries([...map].filter(([, e]) => e.kind !== "record" || record(e, who)).sort(([a], [b]) => (a < b ? -1 : 1)).map(([key, entry]) => [key, valueFor(entry, who)]));
  return {
    shapes, standIn, uses, supabaseRefs, refusals: readRefusals(asking), sessionKeys: [...found.sessionKeys].sort(), lists: found.lists, wraps: found.wraps, enveloped, env, superjson: has(/^superjson$/),
    auth0: uses.auth0 ? { clientId, nonce: null } : null,
    seedsFor: (who) => ({ local: values(found.local, who), session: values(found.session, who), cookies: values(found.cookies, who) }),
  };
}
