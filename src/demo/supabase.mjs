// What Supabase answers an app about the demo login (src/demo/answer.mjs):
// its session, its user, and the rows about that person, shaped by the
// app's own tables. Every other read goes on to the backend as a visitor's;
// nothing that would change data does.
import { FUNCTION, ROLE_KEY, adminLike, columnsOf, demoFlag, demoRow, demoSession, demoUser, demoValue, isDemo, roleAmong, sampleRow, topPlan } from "./account.mjs";
import { thing } from "./reads.mjs";
import { snake, topLevel } from "./shapes.mjs";

const AUTH = /\/auth\/v1\/(.+?)\/?$/, REST = /\/rest\/v1\/(.+?)\/?$/, EDGE = /\/functions\/v1\/(.+?)\/?$/;
export const isSupabase = (url) => /\/(?:auth|rest|functions|storage|realtime)\/v1\//.test(url.pathname);

// A table that holds one record a person: theirs is made up where the app
// asks for it; any other table asked for this person's rows has none
const PERSON = /profile|^users?$|account|member|customer|role|subscri|setting|preference|onboard|employee|student|teacher|staff|patient|doctor|vendor|seller|compan|organi[sz]ation|workspace|tenant|^teams?$|team_member|business|agenc|entitlement|credit|wallet|balance/i;
const PLAIN = new Set(["select", "order", "limit", "offset", "on_conflict", "columns", "or", "and"]);
const eqOf = (value) => /^eq\.(.*)$/s.exec(value)?.[1]?.replace(/^"(.*)"$/, "$1") ?? /^(?:in\.\(|cs\.\{)"?([^,")}]*)/.exec(value)?.[1] ?? /^is\.(true|false)$/.exec(value)?.[1] ?? null;

// select=id,name,role:roles(name),org:organizations!fk(*) read into parts
function readSelect(text) {
  return topLevel(text || "*").map((part) => {
    const m = /^(?:\.\.\.)?(?:([\w$]+):)?([\w$*]+)(![\w$!]+)?(?:\(([\s\S]*)\))?/.exec(part.trim());
    if (!m) return null;
    return { as: m[1] ?? m[2], name: m[2], inner: m[4] === undefined ? null : readSelect(m[4]), spread: part.trim().startsWith("...") };
  }).filter(Boolean);
}
function chosen(row, parts, table, who, shapes, depth = 0) {
  const out = {};
  for (const p of parts) {
    if (p.name === "*") { Object.assign(out, row); continue; }
    if (!p.inner) { out[p.as] = p.name in row ? row[p.name] : demoFilled(p.name, who, shapes); continue; }
    // A record this one points at is one; those that point at it are none
    const relation = shapes.tables.get(table)?.relations?.find((r) => r.table === p.name || r.column === p.name);
    const other = relation?.table ?? p.name, points = !!relation || Object.keys(row).some((c) => snake(c).replace(/_id$/, "") === other.replace(/ies$/, "y").replace(/s$/, "")) || !!shapes.tables.get(table)?.columns[p.name];
    const held = (points || (!shapes.tables.get(table) && !/s$/.test(p.as)) || PERSON.test(other)) && depth < 3 ? chosen(demoRow(other, who, shapes), p.inner, other, who, shapes, depth + 1) : null;
    if (p.spread) Object.assign(out, held ?? {});
    else out[p.as] = points || !shapes.tables.get(table) ? held : held ? [held] : depth < 2 ? samples(other, new URLSearchParams({ limit: 2, ...under(table, row, other, shapes) }), who, shapes, { parts: p.inner, depth: depth + 1 }) : [];
  }
  return out;
}
// The column by which a record under this one points back at it
const under = (table, row, other, shapes) => {
  const back = Object.entries(columnsOf(other, shapes)).find(([name, type]) => type.ref === table || snake(name) === `${thing(table)}_id`)?.[0];
  return back && row.id !== undefined && row.id !== null ? { [back]: `eq.${row.id}` } : {};
};
// A column of a table the code never declares
function demoFilled(name, who, shapes) {
  const key = snake(name);
  const t = /^(?:is|has|can)_|(?:completed|verified|enabled|active|approved)$/.test(key) ? "boolean" : /_count$|^count$|amount|credits|balance|price/.test(key) ? "number" : "string";
  const v = demoValue(name, { t }, who, shapes);
  return v === undefined || v === FUNCTION ? null : v;
}

// A few made-up rows for a list that would be empty (who.samples: the ways
// that have them, waysOf in open.mjs), so a page of cards or a table is
// drawn with some, and leads to one's own page. They keep to what the list
// was asked for. None of a table that says who someone is or shuts them out
// (roles, permissions, bans): one row there would open or close pages this
// person has no say in; none of one the code never declares; and none past
// the first page, or a list that loads more would never end
export const WHO = /role|permission|admin|privilege|access|grant|polic(?:y|ies)|invit|(?:^|_)(?:bans?|banned|blocked|user_blocks?|block_?lists?|black_?lists?|suspen\w*|restrict\w*|deleted|revoked)(?:_|$)/, SAMPLES = 3;
const passes = { neq: (a, b) => String(a) !== b, gt: (a, b) => a > b, gte: (a, b) => a >= b, lt: (a, b) => a < b, lte: (a, b) => a <= b };
function samples(table, params, who, shapes, { parts = null, depth = 0 } = {}) {
  const columns = columnsOf(table, shapes), key = snake(table);
  if (!who.samples || !Object.keys(columns).length || WHO.test(key) || Number(params.get("offset")) > 0) return [];
  const given = {}, tests = [];
  let each = null;
  for (const [name, value] of params) {
    if (PLAIN.has(name) || !columns[name]) continue;
    const [, op, text] = /^(\w+)\.(.*)$/s.exec(value) ?? [];
    if (op === "in") each = [name, text.replace(/^\(|\)$/g, "").split(",").map((v) => v.replace(/^"|"$/g, "")).filter(Boolean)];
    else if (passes[op]) tests.push((row) => row[name] === null || passes[op](row[name], typeof row[name] === "number" ? Number(text) : text));
    else if (op === "is" && text === "null") given[name] = null;
    else if (eqOf(value) !== null) given[name] = eqOf(value);
  }
  const limit = params.get("limit") === null ? SAMPLES : Number(params.get("limit"));
  const rows = Array.from({ length: each ? Math.min(SAMPLES, each[1].length) : SAMPLES }, (_, n) => sampleRow(table, n, who, shapes, { ...given, ...(each ? { [each[0]]: each[1][n] } : {}) }));
  return rows.filter((row) => tests.every((pass) => pass(row))).slice(0, limit).map((row) => chosen(row, parts ?? readSelect(params.get("select")), table, who, shapes, depth));
}

// One record asked for by itself: the sample a list showed under that id,
// so a card and the page it leads to say the same
function oneOf(table, who, shapes, given) {
  if (!who.samples || PERSON.test(table) || !Object.keys(columnsOf(table, shapes)).length) return demoRow(table, who, shapes, given);
  const all = Array.from({ length: SAMPLES }, (_, n) => sampleRow(table, n, who, shapes, given)), own = Array.from({ length: SAMPLES }, (_, n) => sampleRow(table, n, who, shapes).id);
  return all[Math.max(0, own.findIndex((id) => String(id) === String(given.id)))];
}

// A table that keeps one kind of person each (nutris and pacientes, asked in
// turn for this person's id to learn which they are) has no row for someone
// of another kind: one there would open that kind's pages as this one's. By
// its name, only where this journey has such a table of its own, and an
// admins' for whoever doesn't run things
const KIND_OF = /_(?:users?|profiles?|accounts?)$/, ADMINS = /^(?:super_?)?admin(?:istrator)?$/;
const kindOf = (table) => { const t = snake(table).replace(KIND_OF, ""); return /ies$/.test(t) ? t.replace(/ies$/, "y") : t.replace(/s$/, ""); };
function someoneElses(table, who, shapes) {
  const kind = kindOf(table), names = (j) => snake(j).replaceAll("-", "_").replace(/s$/, "") === kind;
  if (ADMINS.test(kind)) return !who.admin;
  if (names(who.journey) || !who.journeys?.some((j) => j !== "guest" && names(j))) return false;
  return [...shapes.tables.keys()].some((t) => kindOf(t) === snake(who.journey).replaceAll("-", "_").replace(/s$/, ""));
}

// The rows a read is answered with: an array, or null to ask the backend
function rowsFor(table, params, who, shapes, { single = false } = {}) {
  const given = {};
  let mine = false;
  for (const [key, value] of params) {
    if (PLAIN.has(key)) { if ((key === "or" || key === "and") && isDemo(value)) mine = true; continue; }
    const v = eqOf(value);
    if (v !== null) given[key.split(".").at(-1)] = v;
    if (isDemo(value)) mine = true;
  }
  if (mine && someoneElses(table, who, shapes)) return [];
  const own = mine || (PERSON.test(table) && Object.keys(given).some((k) => ROLE_KEY.test(snake(k))) && /role/i.test(table));
  if (!own) return null;
  // Asked for someone with a role or a flag this person hasn't: no such row
  for (const [key, value] of Object.entries(given)) {
    const k = snake(key);
    if (ROLE_KEY.test(k) || (/role/i.test(table) && /^(?:name|slug)$/.test(k))) { if (!hasRole(value, who)) return []; }
    else if (/^(?:is_)?admin$/.test(k) && (value === "true") !== who.admin) return [];
  }
  const columns = columnsOf(table, shapes);
  const oneEach = Object.entries(given).some(([k, v]) => isDemo(v) && columns[k]?.unique);
  if (!single && !PERSON.test(table) && !oneEach && !isDemo(given.id)) return samples(table, params, who, shapes);
  const row = oneOf(table, who, shapes, given), parts = readSelect(params.get("select"));
  return [chosen(row, parts, table, who, shapes)];
}
const hasRole = (value, who) => {
  const bare = (v) => String(v).toLowerCase().replace(/[\s_-]/g, "");
  return bare(value) === bare(who.role) || (who.admin ? adminLike(String(value)) : roleAmong([String(value)], "member", who.journeys) === value && !who.known);
};

// A database function's answer, or undefined for one nothing is known of
function rpcAnswer(name, args, who, shapes) {
  const key = snake(name), returns = shapes.functions.get(name) ?? { t: "unknown" };
  const asked = Object.entries(args ?? {}).filter(([, v]) => typeof v === "string" && !isDemo(v)).map(([k, v]) => [snake(k), v]);
  if (/role|admin|permission/.test(key) && (returns.t === "boolean" || (returns.t === "unknown" && /^(?:is|has|check|can|user_has)_/.test(key)))) {
    const role = asked.find(([k]) => /role/.test(k)) ?? asked[0];
    return role ? hasRole(role[1], who) : /admin/.test(key) ? who.admin : true;
  }
  if (/role|user_type/.test(key) && (returns.t === "string" || returns.t === "unknown") && /^(?:get|current|my|user)_/.test(key)) return who.role;
  if (returns.t === "boolean" || (returns.t === "unknown" && /^(?:is|has|can)_/.test(key))) return demoFlag(key, who);
  if (returns.t === "unknown") return undefined;
  if (isDemo(JSON.stringify(args ?? {})) && returns.t === "array" && returns.of?.t === "object" && PERSON.test(key)) return [demoValue(name, returns.of, who, shapes)];
  const v = demoValue(name, returns, who, shapes);
  return v === undefined ? null : v;
}

// A request to Supabase: { status, body, headers } to answer it with,
// { forward: true, empty } to ask the backend as a visitor, with what to
// answer should it give nothing, or { drop: true }
// The plan the app's own code names, and the product it knows it by
const subscription = (shapes) => {
  const plans = ["subscription_tier", "tier", "plan", "plan_id"].map((k) => shapes?.fields?.get(k)?.values ?? [...(shapes?.compared?.get(k) ?? [])]).find((v) => v.length), plan = plans ? topPlan(plans) : "Pro";
  return { subscribed: true, subscription_tier: plan, tier: plan, plan, subscription_end: "2099-01-01T00:00:00.000Z", product_id: shapes?.products?.at(-1) ?? null, status: "active" };
};
export function answerSupabase({ method, url, headers, body }, who, shapes) {
  const auth = AUTH.exec(url.pathname)?.[1], rest = REST.exec(url.pathname)?.[1], edge = EDGE.exec(url.pathname)?.[1];
  const read = method === "GET" || method === "HEAD";
  if (auth) {
    if (auth === "user") return { status: 200, body: demoUser(who, shapes) };
    if (auth === "token") return { status: 200, body: demoSession(who, shapes) };
    if (auth === "factors") return { status: 200, body: [] };
    if (/jwks\.json$/.test(auth)) return { status: 200, body: { keys: [] } };
    return read ? { forward: true } : { status: auth === "logout" ? 204 : 200, body: auth === "logout" ? null : {} };
  }
  if (edge) {
    if (/subscription|entitlement|billing-status/.test(edge) && !/create|cancel|update|portal/.test(edge)) return { status: 200, body: subscription(shapes) };
    if (/(?:^|-)(?:is|has|check|verify)-?(?:admin|role)/.test(edge)) return { status: 200, body: { isAdmin: who.admin, is_admin: who.admin, role: who.role, allowed: who.admin } };
    return read ? { forward: true } : { drop: true };
  }
  if (!rest) return read ? { forward: true } : { drop: true };
  const single = /vnd\.pgrst\.object/.test(headers.accept ?? ""), name = decodeURIComponent(rest);
  const count = /count=/.test(headers.prefer ?? "");
  const rows = (list, status = 200) => (single && !list.length ? { status: 406, body: { code: "PGRST116", details: "The result contains 0 rows", hint: null, message: "JSON object requested, multiple (or no) rows returned" } }
    : { status, body: method === "HEAD" ? null : single ? list[0] : list, headers: { "content-range": list.length ? `0-${list.length - 1}/${count ? list.length : "*"}` : `*/${count ? 0 : "*"}` } });
  // samples: what it holds is a sample's, for the page to say so
  const said = (answer, made) => (who.samples && made ? { ...answer, samples: true } : answer);
  if (name.startsWith("rpc/")) {
    const fn = name.slice(4), args = read ? Object.fromEntries(url.searchParams) : body ?? {}, value = rpcAnswer(fn, args, who, shapes);
    // One that only reads, by its name, and asks nothing of this person
    if (/^(?:get|list|search|fetch|count|find|match)_/.test(snake(fn)) && !isDemo(JSON.stringify(args)) && !/role|admin/.test(fn)) return { forward: true, empty: { status: 200, body: value ?? null } };
    return { status: 200, body: value ?? null };
  }
  if (read) {
    const own = rowsFor(name, url.searchParams, who, shapes, { single });
    if (own) return said(rows(own), own.length && !PERSON.test(name));
    // One record asked for that a visitor can't see: made up, so the page
    // that shows it can be seen
    const list = single ? null : samples(name, url.searchParams, who, shapes);
    const made = single ? rows([chosen(oneOf(name, who, shapes, Object.fromEntries([...url.searchParams].filter(([k, v]) => !PLAIN.has(k) && eqOf(v) !== null).map(([k, v]) => [k, eqOf(v)]))), readSelect(url.searchParams.get("select")), name, who, shapes)]) : rows(list);
    return { forward: true, empty: said(made, single || list.length) };
  }
  // A save: never sent; answered as if it had been, so the app goes on
  if (!/return=representation/.test(headers.prefer ?? "")) return { status: method === "POST" ? 201 : 204, body: null };
  const sent = Array.isArray(body) ? body : [body ?? {}];
  return rows(method === "DELETE" ? [] : sent.map((b) => ({ ...demoRow(name, who, shapes), ...b })), method === "POST" ? 201 : 200);
}

// The session where Supabase's browser client for server-drawn apps keeps
// it: cookies, in parts of 3180 characters
export function sessionCookies(ref, who, shapes) {
  const text = `base64-${Buffer.from(JSON.stringify(demoSession(who, shapes))).toString("base64url")}`, name = `sb-${ref}-auth-token`;
  if (text.length <= 3180) return [{ name, value: text }];
  return Array.from({ length: Math.ceil(text.length / 3180) }, (_, i) => ({ name: `${name}.${i}`, value: text.slice(i * 3180, (i + 1) * 3180) }));
}
