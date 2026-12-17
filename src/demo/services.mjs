// What the hosted backends besides Supabase and Firebase answer an app about
// the demo login (src/demo/answer.mjs): PocketBase, Appwrite, Better Auth's
// organisations, and Convex over its socket. As everywhere, a question about
// the person is answered from the app's own shapes and anything else is
// empty; nothing is sent on with the made-up account.
import { DEMO_EMAIL, DEMO_ID, DEMO_NAME, FUNCTION, bossLike, demoId, demoPerson, demoRow, demoToken, filledIn, isDemo, rowType } from "./account.mjs";
import { thing } from "./reads.mjs";
import { snake } from "./shapes.mjs";

const PAST = "2026-01-01T00:00:00.000Z", FUTURE = "2099-01-01T00:00:00.000Z";
const plain = (value) => JSON.parse(JSON.stringify(value, (_, v) => (v === FUNCTION ? undefined : v)) ?? "null");
const ok = (body) => ({ status: 200, body: plain(body) });
const PEOPLE = /^(?:users?|profiles?|accounts?|members?|customers?|user_profiles?)$/i;
// A record of a collection that is this person's, or is theirs by what it
// points at
export function recordOf(name, who, shapes) {
  const row = demoRow(name, who, shapes);
  return PEOPLE.test(name) ? { ...demoPerson(who, shapes), ...Object.fromEntries(Object.entries(row).filter(([k, v]) => v !== null && k !== "id")) } : row;
}

// ---- PocketBase ----
const POCKET = /\/api\/collections\/([\w-]+)\/(records|auth-refresh|auth-methods)(?:\/([\w-]+))?\/?$/;
export function answerPocketBase({ method, url }, who, shapes) {
  const m = POCKET.exec(url.pathname);
  if (!m) return null;
  const [, name, what, id] = m, read = method === "GET" || method === "HEAD";
  const record = (of, depth = 0) => {
    const held = { ...recordOf(of, who, shapes), collectionId: of, collectionName: of, created: PAST.replace("T", " "), updated: PAST.replace("T", " "), verified: true };
    const expand = {};
    for (const path of depth ? [] : (url.searchParams.get("expand") ?? "").split(",").filter(Boolean)) { const rel = path.split(".")[0]; expand[rel] = { ...record(related(of, rel, shapes), depth + 1), ...(path.includes(".") ? { expand: { [path.split(".")[1]]: record(path.split(".")[1], depth + 1) } } : {}) }; }
    // What is read off the record's expand, filled in where the request asks for it
    return Object.keys(expand).length ? { ...held, expand } : held;
  };
  if (what === "auth-refresh") return ok({ token: demoToken(who, shapes), record: { ...record(name), id: DEMO_ID } });
  if (what !== "records") return read ? { forward: true } : { drop: true };
  if (!read) return { drop: true };
  if (id) return isDemo(id) ? ok({ ...record(name), id }) : { forward: true, empty: ok({ ...record(name), id }) };
  const page = (items) => ({ page: 1, perPage: Number(url.searchParams.get("perPage") ?? 30), totalItems: items.length, totalPages: items.length ? 1 : 0, items });
  // One asked for by who it belongs to; a list of theirs is empty
  const mine = isDemo(url.searchParams.get("filter") ?? ""), one = url.searchParams.get("perPage") === "1";
  return mine ? ok(page(one || PEOPLE.test(name) ? [record(name)] : [])) : { forward: true, empty: ok(page(one ? [record(name)] : [])) };
}
// user: the users collection, team: teams
const related = (of, rel) => (PEOPLE.test(rel) || /^(?:user|owner|author|created_by|creator)$/i.test(rel) ? "users" : rel);

// ---- Appwrite ----
export const isAppwrite = (url, headers) => !!headers["x-appwrite-project"] || /(?:^|\.)(?:cloud\.)?appwrite\.(?:io|global|run)$/.test(url.hostname);
// Its collections go by ids; an app that keeps them in settings names each
// there (VITE_APPWRITE_MEMBERS_COLLECTION_ID)
export function appwriteName(id, env = {}) {
  const key = Object.entries(env).find(([, v]) => v === id)?.[0];
  const said = key && snake(key).replace(/^(?:vite|next_public|react_app|public|expo_public|nuxt_public)_/, "").replace(/appwrite_?/, "").replace(/_?(?:collections?|tables?|id)(?=_|$)/g, "").replace(/^_|_$/g, "");
  return said || id;
}
export function answerAppwrite({ method, url }, who, shapes, env) {
  const path = url.pathname.replace(/^.*?\/v1\//, "/"), read = method === "GET" || method === "HEAD", labels = who.admin ? [...new Set([who.role.replace(/\W/g, ""), "admin", ...[...(shapes.bosses ?? [])].filter(bossLike)])] : [];
  const meta = (id, of) => ({ $id: id, $createdAt: PAST.replace("Z", "+00:00"), $updatedAt: PAST.replace("Z", "+00:00"), $permissions: [], ...(of ? { $collectionId: of, $databaseId: "demo", $sequence: 1 } : {}) });
  if (/^\/account\/?$/.test(path) && read) return ok({ ...meta(DEMO_ID), name: DEMO_NAME, email: DEMO_EMAIL, phone: "", emailVerification: true, phoneVerification: false, status: true, labels, prefs: filledIn("prefs", {}, who, shapes), registration: PAST, passwordUpdate: PAST, accessedAt: PAST, mfa: false, targets: [] });
  if (/^\/account\/prefs/.test(path) && read) return ok(filledIn("prefs", {}, who, shapes));
  if (/^\/account\/sessions\/\w+/.test(path) && read) return ok({ ...meta("demo"), userId: DEMO_ID, expire: FUTURE, provider: "email", current: true });
  if (/^\/account\/sessions\/?$/.test(path) && read) return ok({ total: 1, sessions: [{ ...meta("demo"), userId: DEMO_ID, expire: FUTURE, provider: "email", current: true }] });
  if (/^\/account\/jwts?/.test(path)) return ok({ jwt: demoToken(who, shapes) });
  if (/^\/teams\/?$/.test(path) && read) return ok({ total: 1, teams: [{ ...meta(demoId("team")), name: "Example", total: 1, prefs: {} }] });
  const at = /\/(?:collections|tables)\/([\w.-]+)\/(documents|rows)(?:\/([\w.-]+))?\/?$/.exec(path);
  if (!at) return read ? { forward: true } : { drop: true };
  if (!read) return { drop: true };
  const name = appwriteName(at[1], env), record = (id) => { const { id: own, ...row } = recordOf(name, who, shapes); return { ...row, ...meta(id ?? own ?? demoId(name), at[1]) }; };
  if (at[3]) return isDemo(at[3]) ? ok(record(at[3])) : { forward: true, empty: ok(record(at[3])) };
  const asked = decodeURIComponent(url.search), mine = isDemo(asked), one = /"method":"limit","values":\[1\]/.test(asked);
  const list = (rows) => ok({ total: rows.length, [at[2]]: rows });
  return mine ? list(one || /member|profile|user|account|customer|staff|employee/i.test(name) ? [record()] : []) : { forward: true, empty: list([]) };
}

// ---- Better Auth's organisations ----
export function answerOrganization(path, who) {
  // Its admin's list of users
  if (/\/api\/auth\/admin\/list-users\/?$/.test(path)) return ok({ users: [], total: 0, limit: 100, offset: 0 });
  const what = /\/organization\/([\w-]+)\/?$/.exec(path)?.[1];
  if (!what) return null;
  const at = { createdAt: PAST, metadata: null, logo: null }, member = { id: demoId("member"), organizationId: demoId("organization"), userId: DEMO_ID, role: who.admin ? "owner" : "member", createdAt: PAST, user: { id: DEMO_ID, name: DEMO_NAME, email: DEMO_EMAIL, image: null } };
  const one = { id: demoId("organization"), name: "Example", slug: "example", ...at };
  if (what === "list") return ok([one]);
  if (/^get-(?:full-)?organization$/.test(what) || what === "set-active") return ok({ ...one, members: [member], invitations: [], teams: [] });
  if (what === "get-active-member") return ok(member);
  if (what === "has-permission") return ok({ success: who.admin, error: null });
  return /^list-/.test(what) ? ok(what === "list-members" ? { members: [member], total: 1 } : []) : null;
}

// ---- Convex ----
// A function's answer by its name, "neighbours:current": a person's own
// record, a list, or what its code reads off it
export function convexAnswer(path, args, who, shapes, known) {
  const [file, fn = "default"] = path.split(":"), name = file.split("/").at(-1), key = snake(fn);
  // The person under a name of its own beside others: { user, neighbour, overdue }
  if (known && !Array.isArray(known) && Object.values(known).some((v) => v && typeof v === "object" && !Array.isArray(v))) return known;
  if (/(?:^|_)(?:current_?user|viewer|logged_in_user|me|who_?am_?i|get_user|user)$/.test(key) || (PEOPLE.test(name) && /^(?:current|get|me|my|mine|viewer)/.test(key))) return plain({ ...demoPerson(who, shapes), ...convexMeta("user", DEMO_ID) });
  if (/^(?:is|has|can)_/.test(key)) return /admin|role|permission/.test(key) ? who.admin : true;
  if (/(?:^|_)role$/.test(key)) return who.role;
  if (/^(?:current|my|mine|get|get_my|active|own|by_id|get_by_id|one|find)(?:_(?!all|list)\w*[^s])?$/.test(key) && !(key === "mine" && !/(?:ss|us)$/.test(name) && !/profile|member|setting|subscription/.test(name))) return plain({ ...recordOf(name, who, shapes), ...convexMeta(name, demoId(name)) });
  if (/stat|summary|overview|dashboard|count|usage|total|progress/.test(key)) return /count|total$/.test(key) ? 0 : plain(filledIn(fn, rowType(fn, who, shapes) ?? {}, who, shapes));
  if (known !== undefined) return known;
  if (args?.[0]?.paginationOpts) return { page: [], isDone: true, continueCursor: "" };
  return [];
}
const convexMeta = (name, id) => ({ _id: id, _creationTime: Date.parse(PAST) });
// The sync protocol's server side: each message in, the messages to answer
export function createConvex(who, shapes, known = () => undefined) {
  let querySet = 0, identity = 0, ts = 1n;
  const stamp = (n) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(n); return b.toString("base64"); };
  let at = { querySet: 0, identity: 0, ts: stamp(0n) };
  const moved = (modifications) => { const startVersion = at; at = { querySet, identity, ts: stamp(ts++) }; return { type: "Transition", startVersion, endVersion: at, modifications }; };
  return (message) => {
    if (message.type === "Authenticate") { identity = (message.baseVersion ?? identity) + 1; return [moved([])]; }
    if (message.type === "ModifyQuerySet") {
      querySet = message.newVersion;
      return [moved((message.modifications ?? []).map((m) => (m.type === "Add" ? { type: "QueryUpdated", queryId: m.queryId, value: convexAnswer(m.udfPath ?? "", m.args, who, shapes, known(m.udfPath ?? "")), logLines: [], journal: null } : { type: "QueryRemoved", queryId: m.queryId })))];
    }
    // A save isn't made: it fails, as one the server refuses would
    if (message.type === "Mutation" || message.type === "Action") return [{ type: `${message.type}Response`, requestId: message.requestId, success: false, result: "Not saved: this is a demo login", ts: null, logLines: [] }];
    return [];
  };
}
