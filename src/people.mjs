// The kinds of people an app's code tells apart, from the values it
// compares a signed-in person with right where it lets them in or sends
// them away:
//
//   if (session.user.persona !== "client") redirect("/");
//   session.status !== "tenant" ? <Navigate to="/" /> : <Outlet />
//   <ProtectedRoute roles={["seller"]}>, requireRole("admin")
//
// A field other than role (persona, userType, kind, status) names a kind of
// person: each of its values is a journey of its own. With none, each role
// compared is one (admin, recruiter), and Member stands for the rest, unless
// the app lists its roles and an ordinary user isn't among them. The
// values a type lists beside those found count too, since the one kind
// nothing checks for is never compared. Roles kept as rows in a database
// can't be read from code.
//
// fields is what the app compares, as a stand-in for that person answers
// it: { persona: "client", role: "admin" } (src/stand-in-wrap.mjs).
// Spec: docs/specs/2026-12-17-lunox-tab-design.md
import { areaOf } from "./journeys.mjs";
import { lineAt } from "./util.mjs";

const COMPARES = /(?:([\w$?!.]+?)\??\.)?\b(role|persona|kind|type|status|userType|user_type|accountType|account_type|audience)\s*[!=]==?\s*["'`]([a-z][\w-]{1,30})["'`]/gi;
// The same said to a guard: a component's prop, or a function's argument
const FIELD = "(roles?|personas?|userTypes?|accountTypes?)", NAMES = `(\\{?\\s*\\[?\\s*["'][a-zA-Z][\\w-]{1,30}["'](?:\\s*,\\s*["'][\\w-]+["'])*)`;
const GUARD_PROP = new RegExp(`<(?:\\w*(?:Guard|Gate|Route|Only|Require|Protect|Private|Restrict|Role|Authori[sz]e|Allow|Access)\\w*)\\b[^<>]{0,160}?\\b(?:allowed|allow|required|require|only)?${FIELD}=${NAMES}`, "gi");
const GUARD_CALL = new RegExp(`\\b(?:require|ensure|assert|enforce|authorize)(?:User|Any|Current)?${FIELD}\\(\\s*(?:[\\w.]+\\s*,\\s*)?${NAMES}`, "gi");
const ONE_OF = /\[(\s*["'][a-zA-Z][\w-]{1,30}["'](?:\s*,\s*["'][\w-]+["'])*)\s*,?\s*\]\.includes\(\s*(?:([\w$?!.]+?)\??\.)?(role|persona|userType|accountType)\b/gi;
const OF_SOMEONE = /\b(?:session|user|me|actor|auth|account|principal|viewer|profile|member|current\w*)\b/i;
const DECIDES = /\bredirect\(|<Navigate\b|\bnavigate\(|\bnotFound\(|\bforbidden\(|\bunauthorized\(|\b40[13]\b|\b(?:Require|Protected)[A-Z]\w*|\w(?:Guard|Gate)\b/g;
const NEAR = 320, MOST = 8;
// States of a session or of a record, parts of a screen and speakers of a
// chat: not kinds of person
const NOT_PEOPLE = new Set(("loading authenticated unauthenticated anonymous idle error pending active inactive disabled enabled invited suspended success failed ready expired ok none guest signed-in signed-out not-authenticated logged-out logged-in admin-loading anon string object undefined function number boolean "
  + "dialog button menu menuitem listbox option tab tabpanel tablist alert tooltip grid row cell img link navigation presentation region assistant system tool developer model "
  + "open closed draft published archived complete completed cancelled canceled approved rejected submitted new paid unpaid text image file video audio").split(" "));
// Who runs an app rather than uses it
const STAFF = /admin|staff|root|moderator|manager|support|operator/i;
// Anyone who signs in; Member stands for these
const BASIC = new Set(["user", "member", "basic", "default", "regular", "standard", "normal"]);
// The same account in a relation to a record: a context, never a person
const RELATIONS = new Set(["owner", "collaborator", "editor", "commenter"]);
const FIELD_ORDER = ["persona", "userType", "accountType", "audience", "kind", "type", "status"];

const camel = (s) => s.replace(/_(\w)/g, (_, c) => c.toUpperCase());
export const slug = (v) => v.replace(/([a-z])([A-Z])/g, "$1-$2").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
// However it is written: signedOut and signed_out as signed-out
const noPerson = (v) => NOT_PEOPLE.has(v.toLowerCase()) || NOT_PEOPLE.has(slug(v));
const said = (v) => { const s = slug(v).replace(/-/g, " "); return s[0].toUpperCase() + s.slice(1); };
const quoted = (text) => [...text.matchAll(/["']([\w-]+)["']/g)].map((x) => x[1]);

// [{ name, values, where }]: each field compared where it decides
export async function readPeople(ctx, sources, prefix = "") {
  const fields = new Map(), unions = [];
  for (const file of sources) {
    const text = await ctx.read(file);
    if (!text || text.length > 600_000) continue;
    for (const m of text.matchAll(/[=:]\s*((?:\|\s*)?["'][\w-]+["'](?:\s*\|\s*["'][\w-]+["']){1,11})\s*[;,}\n]/g)) unions.push(quoted(m[1]));
    for (const m of text.matchAll(/\[\s*(["'][\w-]+["'](?:\s*,\s*["'][\w-]+["']){1,11}\s*,?)\s*\]\s*(?:as\s+const|\))/g)) unions.push(quoted(m[1]));
    const add = (field, value, at) => {
      const name = camel(field);
      if (noPerson(value) || RELATIONS.has(value.toLowerCase())) return;
      const entry = fields.get(name) ?? fields.set(name, { name, values: new Set(), where: [], seen: new Set() }).get(name);
      entry.values.add(value);
      if (!entry.seen.has(file) && entry.where.length < 6) { entry.seen.add(file); entry.where.push({ file: prefix + file, line: lineAt(text, at), kind: "role-code" }); }
    };
    const one = (field) => field.replace(/s$/i, "").replace(/^[A-Z]/, (c) => c.toLowerCase()).replace(/type$/, "Type");
    for (const pattern of [GUARD_PROP, GUARD_CALL]) for (const m of text.matchAll(pattern)) for (const value of quoted(m[2])) add(one(m[1]), value, m.index);
    const decides = [...text.matchAll(DECIDES)].map((m) => m.index);
    if (!decides.length) continue;
    const near = (m) => decides.some((at) => Math.abs(at - m.index) < NEAR);
    for (const m of text.matchAll(ONE_OF)) if ((!m[2] || OF_SOMEONE.test(m[2])) && near(m)) for (const value of quoted(m[1])) add(one(m[3]), value, m.index);
    for (const m of text.matchAll(COMPARES)) {
      const name = camel(m[2]), whose = m[1] ?? "";
      // A bare role says whose it is; kind, type or status only of someone,
      // and a message's or an organisation's role is no person's
      if (whose ? !OF_SOMEONE.test(whose) : !/^(?:role|persona|userType|accountType)$/i.test(name)) continue;
      if (near(m)) add(name, m[3], m.index);
    }
  }
  return [...fields.values()].map(({ name, values, where }) => {
    const found = [...values], wider = unions.filter((u) => found.every((v) => u.includes(v)) && u.length <= MOST).sort((a, b) => a.length - b.length)[0] ?? [];
    return { name, values: found, listed: wider.length > 0, all: [...new Set([...found, ...wider.filter((v) => !noPerson(v))])], where };
  });
}

// The accounts those make: [{ name, user, fields, evidence }], and what
// Member and an area's account (/admin) answer as. Null for no person found
export function journeysOf(people) {
  const role = people.find((f) => f.name === "role"), kind = FIELD_ORDER.map((name) => people.find((f) => f.name === name)).find(Boolean) ?? null;
  const basic = role?.all.find((v) => BASIC.has(v.toLowerCase())) ?? null;
  // The role that opens the most, for a kind of person with roles inside it
  const strongest = role ? ["superadmin", "super_admin", "admin", "administrator"].map((n) => role.all.find((v) => v.toLowerCase() === n)).find(Boolean) ?? role.values[0] : null;
  const account = (value, fields, where) => ({ name: slug(value), user: said(value), fields, evidence: where.slice(0, 4) });
  const taken = new Set(["guest", "owner", "collaborator", ""]);
  const fresh = (a) => !taken.has(a.name) && taken.add(a.name);
  if (kind) {
    const admins = (v) => Number(STAFF.test(v)), accounts = [...kind.all].sort((a, b) => admins(a) - admins(b)).map((v) => account(v, { [kind.name]: v, ...(strongest ? { role: strongest } : {}) }, kind.where)).filter(fresh).slice(0, MOST);
    return { accounts, kinds: true, member: accounts[0]?.fields ?? {}, area: (name) => ({ ...(accounts[0]?.fields ?? {}), role: role?.all.find((v) => slug(v) === name || areaOf(`/${slug(v)}`) === name) ?? name }) };
  }
  // Listed, with at least two that only use the app and no plain user: the
  // roles are the kinds of person
  const kinds = !!role?.listed && !basic && role.all.filter((v) => !STAFF.test(v)).length > 1;
  const accounts = [...(kinds ? role.all : role?.values ?? [])].sort((a, b) => (kinds ? Number(STAFF.test(a)) - Number(STAFF.test(b)) : 0)).filter((v) => !BASIC.has(v.toLowerCase())).map((v) => account(v, { role: v }, role.where)).filter(fresh).slice(0, MOST);
  return { accounts, kinds, ordinary: basic ? role.where : null, member: kinds ? accounts[0].fields : role ? { role: basic ?? "user" } : {}, area: (name) => ({ role: role?.all.find((v) => slug(v) === name || areaOf(`/${slug(v)}`) === name) ?? name }) };
}

// Whom one file lets in, where it sends everyone else away:
// [{ field, values, line }], a field each. Only what reads one way: a value
// someone must have (persona !== "client" beside a redirect), a guard's own
// list (requireRole("admin"), roles={["seller"]}), a list someone must be
// in (!["a", "b"].includes(user.role)). A comparison with === may let that
// person in or send them away, so it says nothing here.
// Spec: docs/specs/2026-12-18-one-node-per-page-design.md
const DIFFERS = /(?:([\w$?!.]+?)\??\.)?\b(role|persona|userType|user_type|accountType|account_type|audience)\s*!==?\s*["'`]([a-z][\w-]{1,30})["'`]/gi;
export function letsIn(text) {
  if (!text || text.length > 600_000) return [];
  const by = new Map();
  const one = (field) => camel(field).replace(/s$/i, "").replace(/^[A-Z]/, (c) => c.toLowerCase()).replace(/type$/, "Type");
  const add = (field, value, at) => {
    if (noPerson(value) || RELATIONS.has(value.toLowerCase())) return;
    const name = one(field), entry = by.get(name) ?? by.set(name, { field: name, values: [], line: lineAt(text, at) }).get(name);
    if (!entry.values.includes(value)) entry.values.push(value);
  };
  for (const pattern of [GUARD_PROP, GUARD_CALL]) for (const m of text.matchAll(pattern)) for (const value of quoted(m[2])) add(m[1], value, m.index);
  const decides = [...text.matchAll(DECIDES)].map((m) => m.index);
  const near = (m) => decides.some((at) => Math.abs(at - m.index) < NEAR);
  for (const m of text.matchAll(ONE_OF)) if (/!\s*\(?\s*$/.test(text.slice(Math.max(0, m.index - 3), m.index)) && (!m[2] || OF_SOMEONE.test(m[2])) && near(m)) for (const value of quoted(m[1])) add(m[3], value, m.index);
  for (const m of text.matchAll(DIFFERS)) {
    const whose = m[1] ?? "";
    if (whose && !OF_SOMEONE.test(whose)) continue;
    if (near(m)) add(m[2], m[3], m.index);
  }
  return [...by.values()];
}

// Whom each page's own code lets in: path -> { file, line, field, values }.
// Read in the page's file, a file beside it of the same page (+page.server.ts)
// and the layouts round it (+layout.server.ts, layout.tsx, _layout), nearest
// first: the first that says whom it lets in decides
const LAYOUT = /^(?:\+layout[\w.]*|layout|_layout)\.[cm]?[jt]sx?$/, BESIDE = /^(?:\+page[\w.]*|page)\.[cm]?[jt]sx?$/;
export async function guardsOf(ctx, routes, prefix = "") {
  const guards = new Map(), lets = new Map();
  const dirs = new Map();
  for (const file of ctx.files) { const at = file.lastIndexOf("/"), dir = at < 0 ? "" : file.slice(0, at); (dirs.get(dir) ?? dirs.set(dir, []).get(dir)).push(file.slice(at + 1)); }
  const read = async (file) => {
    if (!lets.has(file)) lets.set(file, letsIn(await ctx.read(file)));
    return lets.get(file);
  };
  for (const route of routes) {
    const own = (route.files ?? []).map((f) => (prefix && f.startsWith(prefix) ? f.slice(prefix.length) : f)).filter((f) => ctx.has(f));
    if (!own.length) continue;
    const dir = own[0].includes("/") ? own[0].slice(0, own[0].lastIndexOf("/")) : "";
    const files = [...own, ...(dirs.get(dir) ?? []).filter((n) => BESIDE.test(n)).map((n) => (dir ? `${dir}/${n}` : n))];
    // Layouts up to the folder the routes are in, not above it
    for (let d = dir; d; d = d.includes("/") ? d.slice(0, d.lastIndexOf("/")) : "") {
      files.push(...(dirs.get(d) ?? []).filter((n) => LAYOUT.test(n)).map((n) => `${d}/${n}`));
      if (/(?:^|\/)(?:routes|app|pages)$/.test(d)) break;
    }
    for (const file of [...new Set(files)]) {
      const found = (await read(file))[0];
      if (found) { guards.set(route.path, { file: prefix + file, ...found }); break; }
    }
  }
  return guards;
}
