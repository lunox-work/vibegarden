// A GraphQL question, answered for the demo login's account. It says which
// fields it wants, so its answer has just those: the person's where it asks
// who is signed in, a value by each field's name and the app's own types
// (src/demo/account.mjs), and nothing in its lists. One sent as a POST isn't
// passed on, since a POST may save, unless the person's settings say its
// address only reads.
// Spec: docs/specs/2026-12-17-demo-login-design.md
import { DEMO_EMAIL, DEMO_ID, demoId, demoPerson, demoToken, filledBy, plain, rowType, TENANT } from "./account.mjs";
import { personName, thing } from "./reads.mjs";
import { snake } from "./shapes.mjs";

// ---- Reading one ----
const TOKEN = /"""[\s\S]*?"""|"(?:\\.|[^"\\\n])*"|\.\.\.|[A-Za-z_]\w*|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|[{}()[\]:=!|&$@]|#[^\n]*|[\s,\uFEFF]+|[\s\S]/g;
const NAME = /^[A-Za-z_]\w*$/;
// { operations: [{ type, name, fields }], fragments }, or null for text that
// is no GraphQL. A field is { name, as, args, fields }, a fragment's place
// { on, fields } or { spread }
export function readQuery(text) {
  const tokens = (text.match(TOKEN) ?? []).filter((t) => !/^(?:#|[\s,\uFEFF]+$)/.test(t));
  let at = 0;
  const wanted = (t) => { if (tokens[at++] !== t) throw new SyntaxError(t); };
  const name = () => { const t = tokens[at++]; if (!NAME.test(t ?? "")) throw new SyntaxError("a name"); return t; };
  // ( … ), whatever is in it, as text
  const skipped = (open, close) => {
    const from = at;
    for (let depth = 0; at < tokens.length;) { const t = tokens[at++]; if (t === open) depth++; else if (t === close && !--depth) return tokens.slice(from + 1, at - 1).join(" "); }
    throw new SyntaxError(close);
  };
  const directives = () => { while (tokens[at] === "@") { at++; name(); if (tokens[at] === "(") skipped("(", ")"); } };
  const fields = (depth = 0) => {
    const list = [];
    if (depth > 40) throw new SyntaxError("too deep");
    wanted("{");
    while (tokens[at] !== "}") {
      if (tokens[at] === "...") {
        at++;
        if (NAME.test(tokens[at] ?? "") && tokens[at] !== "on") { list.push({ spread: name() }); directives(); continue; }
        const on = tokens[at] === "on" ? (at++, name()) : null;
        directives();
        list.push({ on, fields: fields(depth + 1) });
        continue;
      }
      let as = name(), called = as;
      if (tokens[at] === ":") { at++; called = name(); }
      const args = tokens[at] === "(" ? skipped("(", ")") : "";
      directives();
      list.push({ name: called, as, args, fields: tokens[at] === "{" ? fields(depth + 1) : null });
    }
    at++;
    return list;
  };
  const operations = [], fragments = new Map();
  try {
    while (at < tokens.length) {
      if (tokens[at] === "{") { operations.push({ type: "query", name: null, fields: fields() }); continue; }
      const type = name();
      if (type === "fragment") { const called = name(); wanted("on"); const on = name(); directives(); fragments.set(called, { on, fields: fields() }); continue; }
      if (!["query", "mutation", "subscription"].includes(type)) return null;
      const called = NAME.test(tokens[at] ?? "") ? name() : null;
      if (tokens[at] === "(") skipped("(", ")");
      directives();
      operations.push({ type, name: called, fields: fields() });
    }
  } catch { return null; }
  return operations.length ? { operations, fragments } : null;
}

// What a request asks in GraphQL: { asked: [{ operation, fragments,
// variables } or { unknown }], many }, or null for a request that isn't one.
// unknown: a query named by its hash alone, whose text comes when asked for
export function graphqlIn({ method, url, body }) {
  const sent = method === "GET" ? [{ query: url.searchParams.get("query"), operationName: url.searchParams.get("operationName"), variables: url.searchParams.get("variables"), extensions: url.searchParams.get("extensions") }] : method === "POST" ? [body].flat() : [];
  const asked = [];
  for (const one of sent) {
    if (typeof one?.query === "string") {
      // { … } alone is how a search may be written, too
      if (/^\s*\{/.test(one.query) && !/graphql|gql/i.test(url.href.split("?")[0])) return null;
      const read = readQuery(one.query), operation = read?.operations.find((o) => o.name === one.operationName) ?? read?.operations[0];
      if (!operation) return null;
      asked.push({ operation, fragments: read.fragments, variables: typeof one.variables === "string" ? one.variables : JSON.stringify(one.variables ?? {}) });
    } else if (/"?sha256Hash"?/.test(typeof one?.extensions === "string" ? one.extensions : JSON.stringify(one?.extensions?.persistedQuery ?? null))) asked.push({ unknown: true });
    else return null;
  }
  return asked.length ? { asked, many: method === "POST" && Array.isArray(body) } : null;
}

// ---- Answering it ----
// Where an API says who is signed in, by the usual names besides a person's
const ME = /^(?:get_|fetch_)?(?:me|viewer|whoami|who_am_i|authenticated_(?:item|user)|auth_user|logged_in_user|my_(?:user|profile|account))$/;
const SESSION = /^(?:get_|current_|my_|user_|auth_)*(?:session|auth)$/;
const RENEW = /^(?:refresh|renew)(?:_|$)|_refresh$/;
const TOKEN_FIELD = /(?:^|_)(?:token|jwt)$/;
// Ends as a plural does, and is one thing
const ONE = /(?:stats|statistics|status|settings|analytics|metrics|preferences|details|address|progress|access|business|process|news|bonus|by_pk|by_id)$/;
const LIST = /(?:s|_list|_history|_feed)$|^(?:all|list|search)_/;
const OTHERWISE = /(?:Error|Errors|Failure|Failed|NotFound|Problem|Denied|Unauthori[sz]ed|Unauthenticated|Guest|Anonymous)$/;
const PAGE = { hasNextPage: false, hasPreviousPage: false, startCursor: null, endCursor: null };
const typeName = (name) => { const one = thing(name).replace(/(?:^|_)(\w)/g, (_, c) => c.toUpperCase()); return one || "Query"; };

function answerQuery({ operation, fragments, variables }, who, shapes) {
  const mine = { ...who, mine: true }, person = demoPerson(mine, shapes), token = () => demoToken(who, shapes, { role: who.role });
  // The fields asked for, each fragment's in its place, and the type they
  // are of. One for what went wrong is left out where there is another
  const flat = (fields, seen = new Set()) => {
    const out = [], types = [];
    for (const f of fields) {
      if (f.name) { out.push(f); continue; }
      const held = f.spread ? fragments.get(f.spread) : f;
      if (!held || (f.spread && seen.has(f.spread)) || (held.on && OTHERWISE.test(held.on))) continue;
      const inner = flat(held.fields, f.spread ? new Set([...seen, f.spread]) : seen);
      if (held.on) types.push(held.on);
      out.push(...inner.fields);
      types.push(...inner.types);
    }
    return { fields: out, types };
  };
  // Whether what is asked for is this person's own: by their id or address
  const theirs = (args) => args.includes(DEMO_ID) || args.includes(DEMO_EMAIL) || [...args.matchAll(/\$ (\w+)/g)].some(([, v]) => { try { const said = JSON.stringify(JSON.parse(variables)[v] ?? ""); return said.includes(DEMO_ID) || said.includes(DEMO_EMAIL); } catch { return false; } });
  const leaf = (name, base) => {
    const key = snake(name);
    if (key in base || name in base) return base[name] ?? base[key];
    if (TOKEN_FIELD.test(key)) return token();
    return filledBy(new Map([[name, { t: "unknown" }]]), {}, base === person ? mine : who, shapes)[name] ?? null;
  };
  const thingFor = (name, isPerson) => {
    const key = snake(name).replace(/_(?:collection|connection|by_pk|by_id)$/, "");
    if (isPerson) return person;
    const row = rowType(key, who, shapes) ?? {};
    return TENANT.test(`${thing(key)}s`) || /^(?:company|tenant)$/.test(thing(key)) ? { ...row, id: demoId("organization"), name: "Example", slug: "example", role: who.role } : row;
  };
  const object = (name, asked, base, depth) => {
    const { fields, types } = flat(asked), out = {};
    for (const f of fields) {
      const value = f.name === "__typename" ? types[0] ?? typeName(name) : f.fields ? within(f, base, depth + 1) : leaf(f.name, base);
      // The same thing asked for twice is one, with the fields of both
      out[f.as] = f.fields && out[f.as] && value && !Array.isArray(value) && !Array.isArray(out[f.as]) ? { ...out[f.as], ...value } : value;
    }
    return out;
  };
  // What a field with fields of its own holds. base: the thing it is on
  const within = (f, base, depth) => {
    const key = snake(f.name).replace(/_(?:collection|connection)$/, ""), asked = new Set(flat(f.fields).fields.map((x) => x.name));
    if (depth > 12 || /(?:^|_)errors?$/.test(key)) return /errors$/.test(key) ? [] : null;
    if (key === "page_info") return object(f.name, f.fields, PAGE, depth);
    if (SESSION.test(key)) return object(f.name, f.fields, { isAuthenticated: true, id: demoId("session") }, depth);
    const many = LIST.test(key) && !ONE.test(key), paged = asked.has("edges") || asked.has("nodes");
    const isPerson = ME.test(key) || (personName(thing(key)) && ((!many && !paged) || theirs(f.args)));
    // A team or workspace of theirs, which an app asks for before anything
    // else; and in the forgiving way one of each thing it lists
    const wanted = isPerson || (!who.declared && (TENANT.test(key) || who.rows || (base === person && shapes.reads?.get("$person")?.get(f.name)?.filled)));
    const one = (fields) => object(f.name, fields, thingFor(key, isPerson), depth);
    if (paged) {
      const out = {};
      for (const x of flat(f.fields).fields) {
        if (x.name === "nodes") out[x.as] = wanted ? [one(x.fields ?? [])] : [];
        else if (x.name === "edges") out[x.as] = wanted ? [Object.fromEntries(flat(x.fields ?? []).fields.map((e) => [e.as, e.name === "node" ? one(e.fields ?? []) : e.name === "__typename" ? `${typeName(key)}Edge` : e.name === "cursor" ? "1" : e.fields ? within(e, {}, depth + 1) : leaf(e.name, {})]))] : [];
        else out[x.as] = x.name === "__typename" ? `${typeName(key)}Connection` : x.fields ? within(x, {}, depth + 1) : /count|total/i.test(x.name) ? (wanted ? 1 : 0) : leaf(x.name, {});
      }
      return out;
    }
    return many ? (wanted ? [one(f.fields)] : []) : one(f.fields);
  };
  const { fields } = flat(operation.fields), data = {}, own = new Set();
  for (const f of fields) {
    const key = snake(f.name);
    if (ME.test(key) || SESSION.test(key) || personName(thing(key))) own.add(f.as);
    const value = f.name === "__typename" ? "Query" : f.fields ? within(f, {}, 0) : leaf(f.name, {});
    data[f.as] = data[f.as] && value && typeof value === "object" && !Array.isArray(value) ? { ...data[f.as], ...value } : value;
  }
  return { data: plain(data), own };
}

// The answer to a GraphQL request, as answerFor gives one (answer.mjs), or
// null for a request that isn't one. reads: it came as a GET, or the person's
// settings say this address only reads, so what a visitor is told there is
// kept, but for who is signed in
export function answerGraphql(request, who, shapes, { reads = false } = {}) {
  const read = graphqlIn(request);
  if (!read) return null;
  const { asked, many } = read;
  // One that saves is dropped with whatever was asked beside it. A session
  // asked for anew saves nothing here
  const renews = (o) => o.type === "mutation" && o.fields.every((f) => f.name && RENEW.test(snake(f.name)));
  if (asked.some(({ operation: o }) => o?.type === "mutation" && !renews(o))) return { drop: true };
  // News as it comes: there is none
  if (asked.some(({ operation: o }) => o?.type === "subscription")) return { status: 204, body: null };
  const made = asked.map((one) => (one.unknown ? null : answerQuery(one, who, shapes)));
  const told = (item) => (item ? { data: item.data } : { errors: [{ message: "PersistedQueryNotFound", extensions: { code: "PERSISTED_QUERY_NOT_FOUND" } }] });
  const answer = (list) => ({ status: 200, body: many ? list : list[0] });
  if (!reads || made.includes(null) || asked.some(({ operation: o }) => o.type !== "query")) return answer(made.map(told));
  const empty = (v) => v === null || v === undefined || (Array.isArray(v) && !v.length);
  return {
    forward: true, empty: answer(made.map(told)),
    patch: (status, body) => answer(made.map((item, i) => { const said = status < 400 ? (many ? body?.[i] : body)?.data : null; return { data: Object.fromEntries(Object.entries(item.data).map(([k, v]) => [k, item.own.has(k) || empty(said?.[k]) ? v : said[k]])) }; })),
  };
}
