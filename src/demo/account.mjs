// The demo login's account: one made-up person, the same every time, with a
// value for any field an app may ask of them. Nothing here is random, reads
// a clock or asks a model: demoValue goes by a field's name, its type and
// the values the app's own code allows (src/demo/shapes.mjs), so the same
// code always gives the same person, and each rule below can be tested.
// Spec: docs/specs/2026-12-17-demo-login-design.md
import { createHash } from "node:crypto";
import { thing } from "./reads.mjs";
import { camel, namedShape, snake } from "./shapes.mjs";

const ID = "00000000-0000-4000-8000-";
export const DEMO_ID = `${ID}000000000000`;
export const DEMO_EMAIL = "someone@example.test";
export const DEMO_NAME = "Someone";
const PAST = "2026-01-01T00:00:00.000Z", FUTURE = "2099-01-01T00:00:00.000Z";
const PAST_S = Date.parse(PAST) / 1000, FUTURE_S = Date.parse(FUTURE) / 1000;
// Another record's id, always the same for the same name; every one of them
// is known for a demo's (isDemo), so the records it leads to are made up too
export const demoId = (name) => ID + createHash("sha256").update(name).digest("hex").slice(0, 12);
export const isDemo = (text) => { const s = String(text ?? ""); return s.includes(ID) || s.includes(DEMO_EMAIL); };

// ---- Who they are ----
export const ROLE_KEY = /^(?:\w+_)?roles?$|^(?:user|account|member|person|profile)_?(?:role|type|kind)$|^(?:role|access)_?(?:name|level|type|slug)$|^type_of_user$/;
const ADMINS = ["admin", "administrator", "super_admin", "superadmin", "super-admin", "superuser", "owner", "root"];
const MEMBERS = ["user", "member", "customer", "client", "student", "patient", "employee", "subscriber", "viewer", "basic", "free", "regular", "standard", "learner", "participant", "guest"];
// Those who run things, though no admin by name: what a Member is not when
// the app names anyone else, and who its admin is when it names no admin
const BOSSES = ["manager", "supervisor", "director", "coordinator", "organizer", "organiser", "captain", "head", "principal", "president", "chief", "moderator", "steward", "committee", "staff", "host", "lead", "leader", "instructor", "teacher", "coach", "trainer", "tutor", "editor", "operator", "dispatcher", "agent", "recruiter", "doctor", "practitioner", "provider", "seller", "vendor", "landlord", "officer", "treasurer", "curator", "producer"];
const bare = (v) => v.toLowerCase().replace(/[\s_-]/g, "");
const same = (a, b) => bare(a) === bare(b);
export const adminLike = (v) => ADMINS.some((a) => same(a, v)) || /admin/i.test(v);
export const bossLike = (v) => adminLike(v) || v.toLowerCase().split(/[\s_-]+/).some((w) => BOSSES.includes(w));
const NOT_ROLES = new Set(["authenticated", "anon", "service_role", "assistant", "system", "tool", "function", "model", "button", "dialog", "menu", "menuitem", "tab", "option", "presentation", "alert", "status", "img", "link", "listbox", "checkbox", "radio", "switch", "combobox", "textbox", "undefined"]);

// The value of a role field for a journey, out of those the app allows:
// Admin's is the one named for it, else one that means it; a Member's the
// one a new record starts with (starts), else the first usual name for one,
// never one another journey is named for, an admin's, or, where there is any
// other, one of those who run things. null when the app allows none that fits
export function roleAmong(values, journey, journeys = [], starts = []) {
  const real = values.filter((v) => !NOT_ROLES.has(v.toLowerCase()));
  // A chat's roles are no account's: "user" beside "assistant"
  if (!real.length || (values.some((v) => /^(?:assistant|system)$/i.test(v)) && !real.some(adminLike))) return null;
  const named = real.find((v) => same(v, journey));
  if (named) return named;
  if (journey === "admin") return ADMINS.map((a) => real.find((v) => same(v, a))).find(Boolean) ?? real.find(adminLike) ?? BOSSES.map((b) => real.find((v) => v.toLowerCase().split(/[\s_-]+/).includes(b))).find(Boolean) ?? null;
  const others = real.filter((v) => !adminLike(v) && !journeys.some((j) => j !== journey && same(v, j))), plain = others.filter((v) => !bossLike(v));
  return starts.find((v) => others.includes(v) && (!bossLike(v) || !plain.length)) ?? MEMBERS.map((m) => others.find((v) => same(v, m))).find(Boolean) ?? [...plain].sort()[0] ?? null;
}
// Every value the app's code compares a role with or its schema allows one,
// for a role field that declares none of its own
const ROLE_WORD = /(?:^|_)(?:position|kind|standing|rank|level|title|access|tier|capacity|job|type|membership|badge|label)s?(?:_|$)/;
// A field that says what a person may do: by its name, or by a name that may
// mean it together with a value that names someone who runs things
function isRole(name, shapes, values = null) {
  const key = snake(name);
  return ROLE_KEY.test(key) || (ROLE_WORD.test(key) && [...(values ?? []), ...(shapes?.compared?.get(key) ?? []), ...(shapes?.starts?.get(key) ?? [])].some(bossLike));
}
export function roleValues(shapes) {
  const values = new Set();
  for (const [key, set] of shapes.compared) if (isRole(key, shapes)) for (const v of set) values.add(v);
  for (const [key, list] of shapes.starts ?? []) if (isRole(key, shapes)) for (const v of list) values.add(v);
  for (const [name, list] of shapes.enums) if (/role|user_?type|account_?type/.test(name)) for (const v of list) values.add(v);
  for (const [key, type] of shapes.fields ?? []) if (type.values?.length && isRole(key, shapes, type.values)) for (const v of type.values) values.add(v);
  // roles.includes("manager"), by whatever name the list goes
  for (const v of shapes.bosses ?? []) if (bossLike(v) && !/[:.]/.test(v)) values.add(v);
  // Chat roles come in through the same word; an account's never sit with them alone
  for (const v of [...values]) if (NOT_ROLES.has(v.toLowerCase())) values.delete(v);
  return [...values].sort();
}

// The journey for whoever runs things in this app, by what its code says:
// "admin" where a role, a flag or a permission means one, else the name of
// the role that does (coordinator); null in an app that tells none apart
export function bossOf(shapes) {
  const values = roleValues(shapes);
  if (values.some(adminLike)) return "admin";
  const boss = BOSSES.map((b) => values.find((v) => v.toLowerCase().split(/[\s_-]+/).includes(b))).find(Boolean);
  if (boss) return boss.toLowerCase().replace(/[\s_]+/g, "-");
  // No usual name for one: the role the code asks about that an ordinary
  // person hasn't (dietitian)
  const mine = demoWho("member", ["guest", "member"], shapes).role, other = boss ? null : values.find((v) => !same(v, mine) && !MEMBERS.some((m) => same(m, v)));
  if (other && !values.some(bossLike)) return other.toLowerCase().replace(/[\s_]+/g, "-");
  const flags = [...(shapes.reads?.get("$person")?.keys() ?? []), ...(shapes.fields?.keys() ?? [])].map(snake);
  return shapes.granted?.size || flags.some((k) => ADMIN_FLAG.test(k) && FLAG.test(k)) ? "admin" : null;
}

// who: { journey, role, admin, fuller, fields }. role is what a role field
// says when it declares no values of its own; fuller turns on the flags no
// rule below knows (the last way tried); fields, what the code compares this
// kind of person by besides a role ({ persona: "client" }, src/people.mjs)
export function demoWho(journey, journeys, shapes, { fuller = false } = {}) {
  const values = roleValues(shapes), starts = [...(shapes.starts ?? [])].filter(([k]) => isRole(k, shapes)).flatMap(([, v]) => v), role = roleAmong(values, journey, journeys, starts);
  // Whoever runs things: Admin, or a journey named for a role that does
  const { role: within = null, ...fields } = shapes.people?.get(journey) ?? {}, kind = Object.keys(fields).length > 0;
  const admin = journey === "admin" || (kind && !!within && adminLike(within)) || (!["member", "guest"].includes(journey) && (bossLike(journey) || (!values.some(bossLike) && values.some((v) => same(v, journey)) && !MEMBERS.some((m) => same(m, journey)))));
  return { journey, journeys, role: (kind && within) || role || (admin ? journey : "member"), known: values.length > 0, admin, fuller, fields };
}
const roleFor = (name, values, who, shapes) => (Object.keys(who.fields ?? {}).length ? values.find((v) => same(v, who.role)) : null) ?? roleAmong(values, who.journey, who.journeys, shapes?.starts?.get(snake(name)) ?? []) ?? (who.admin ? values.find(bossLike) ?? null : null);

// ---- A flag ----
// Keeps a person out, or sends them off to do something first
const SHUT = /(?:^|_)(?:banned?|block(?:ed|s)?|suspend(?:ed)?|disabled|deleted|archived|locked|deactivated|inactive|expired|revoked|rejected|cancell?ed|pending|anonymous|guest|demo|test|hidden|private|error|failed|loading|fetching|initiali[sz]ing|boot(?:ing|strapping)|hydrating|restoring|resolving|checking|waiting|starting|syncing|processing|busy|refreshing|submitting|empty)(?:_|$)|(?:^|_)(?:must|needs?|requires?|should|force|first|new)(?:_|$)|_required$|^cancel_at|not_/;
// Whose it is to have: an admin's alone
const ADMIN_FLAG = /(?:^|_)(?:admin|superuser|super_user|staff|moderator|owner|manager|root|editor|internal)(?:_|$)/;
const MEMBER_FLAG = /^is_?(?:user|member|customer|student|client)$/;
// Lets a person in, or says a step before the app is behind them
const OPEN = /(?:^|_)(?:complet(?:e|ed)|done|finish(?:ed)?|onboard(?:ed|ing)?|verif(?:ied|y)|confirmed|approved|accepted|active|activated|enabled|allowed|authenticated|authed|signed_in|logged_in|subscribed|subscription|paid|premium|pro|plus|member|access|valid|ready|initiali[sz]ed|loaded|hydrated|success|agreed|agreement|consent|terms|setup|configured|connected|has_[a-z_]+|can_(?:access|view|read))(?:_|$)/;
export function demoFlag(name, who) {
  const key = snake(name);
  if (who.journeys?.some((j) => key === `is_${j}`)) return key === `is_${who.journey}`;
  if (MEMBER_FLAG.test(key)) return !who.admin;
  if (SHUT.test(key)) return false;
  if (ADMIN_FLAG.test(key)) return who.admin;
  return OPEN.test(key) || !!who.fuller;
}

// ---- One of the values a field allows ----
// The one that means "in good standing", then the one that isn't the least,
// then the first; never one that keeps a person out
const GOOD = ["active", "approved", "completed", "complete", "verified", "confirmed", "accepted", "paid", "enabled", "published", "open", "ready", "success", "pro", "premium", "plus", "business", "enterprise", "unlimited", "trialing"];
// The plan with the most in it: by what its name usually means, then the
// last the app lists, since plans are listed from the least up
const PLAN = /(?:^|_)(?:plan|tier)(?:_(?:id|name|type|key|level))?$/;
const PLANS = [/^(?:free|none|trial|demo)/i, /^(?:starter|basic|hobby|lite|solo|personal)/i, /^(?:standard|plus|growth|team|pro|premium)/i, /^(?:business|scale|agency|enterprise|unlimited|ultimate|lifetime)/i];
export function topPlan(values) {
  const rank = (v) => PLANS.findIndex((re) => re.test(v)), known = values.filter((v) => rank(v) >= 0);
  if (known.length < values.length) return values.filter((v) => rank(v) !== 0 && !SHUT.test(snake(v))).at(-1) ?? values.at(-1);
  return values.reduce((top, v) => (rank(v) >= rank(top) ? v : top), values[0]);
}
function demoChoice(name, values, who, shapes = null) {
  const key = snake(name);
  if (PLAN.test(key) && values.length) return topPlan(values);
  if (isRole(name, shapes, values)) return roleFor(name, values, who, shapes) ?? roleAmong(values, "member", []) ?? values[0];
  return GOOD.map((g) => values.find((v) => same(v, g))).find(Boolean) ?? values.find((v) => !SHUT.test(snake(v)) && !/^(?:free|none|draft|trial|basic)$/i.test(v)) ?? values[0];
}

// ---- Any field ----
const END = /(?:^|_)(?:expir\w*|ends?|until|renews?|due|valid_to|period_end|next)(?:_|$)/;
const NEVER = /(?:^|_)(?:deleted|banned|blocked|suspended|cancell?ed|archived|revoked|locked|deactivated|rejected|disabled|failed)(?:_|$)/;
const TEXT = [
  [/email/, () => DEMO_EMAIL], [/phone|mobile|whatsapp/, () => "+15555550100"],
  [/(?:avatar|image|photo|picture|logo|banner|cover|thumbnail)/, () => null],
  [/(?:^|_)(?:url|website|link|href)$/, () => null],
  [/^(?:first|given)_?name$/, () => DEMO_NAME], [/^(?:last|family|sur)_?name$/, () => "Example"],
  [/^(?:user_?name|handle|slug|nick_?name)$/, () => "someone"], [/company|organi[sz]ation_name|business_name|workspace_name|team_name/, () => "Example"],
  [/name$/, () => DEMO_NAME], [/currency/, () => "USD"], [/country/, () => "US"], [/(?:time_?zone|^tz)$/, () => "UTC"], [/locale|language|^lang$/, () => "en"],
  [/theme/, () => "light"], [/colou?r/, () => "#888888"], [/(?:birth|^dob)/, () => "2000-01-01"], [/gender/, () => "other"],
  [/^class$|grade/, () => "12"], [/year/, () => "2026"], [/(?:^|_)status$/, () => "active"], [/plan|tier/, () => "pro"],
  [/(?:error|message|reason|note|warning)$/, () => null],
];
const UI_STATE = /^(?:(?:un)?authenticated|anonymous|guest|signed-?_?(?:in|out)|logged-?_?(?:in|out)|idle|(?:re)?loading|checking|fetching|saving|submitting|initiali[sz]ing|resolved|rejected|fulfilled|succeeded|success|error|failed)$/i;
export function demoText(name, who, shapes, type = {}) {
  // A status is also what an app calls how far it has got ("loading",
  // "authenticated"): none of those is a thing's own
  const key = snake(name), asked = shapes?.compared?.get(key), compared = asked && /status$|state$/.test(key) ? new Set([...asked].filter((v) => !UI_STATE.test(v))) : asked;
  if (type.values?.length && !type.open) return demoChoice(name, type.values, who, shapes);
  // Values the code compares with, of a role it may not name: an ordinary
  // person's is none of those that run things
  if (isRole(name, shapes, type.values)) { const asked = [...new Set([...(type.values ?? []), ...(compared ?? []), ...(shapes?.starts?.get(key) ?? [])])].sort(); return roleFor(name, asked, who, shapes) ?? who.role; }
  if (/^(?:user_?id|uid|sub|auth_?id|auth_user_id|profile_id|owner_id|created_by|clerk_id|firebase_uid)$/.test(key)) return DEMO_ID;
  if (/(?:^|_)id$/.test(key)) return demoId(key.replace(/_?id$/, ""));
  if (NEVER.test(key)) return null;
  if (/_at$|_on$|_date$|^date$|timestamp/.test(key)) return END.test(key) ? FUTURE : PAST;
  // Compared only with what keeps a person out: none of those
  if (compared?.size && [...compared].every((v) => SHUT.test(snake(v)) || /^(?:free|none)$/i.test(v)) && /status|state$|standing/.test(key)) return "active";
  if (compared?.size && !TEXT.slice(0, 9).some(([re]) => re.test(key))) return demoChoice(name, [...compared].sort(), who, shapes);
  const known = TEXT.find(([re]) => re.test(key));
  return known ? known[1]() : "Example";
}
function demoNumber(name) {
  const key = snake(name);
  if (/(?:^|_)(?:exp|expires_at|expires)$/.test(key)) return FUTURE_S;
  if (/(?:^|_)(?:iat|created|updated|auth_time)(?:_at)?$/.test(key)) return PAST_S;
  if (/credit|balance|quota|limit|remaining|allowance|tokens?$|seats/.test(key)) return 100;
  if (/(?:^|_)age$/.test(key)) return 30;
  if (/year$/.test(key)) return 2026;
  return /(?:^|_)(?:id|level|step|version|page)$/.test(key) ? 1 : 0;
}
// ---- What the code reads, whatever it declares ----
// A field the code reads and no type describes, by how it is read (src/demo/
// reads.mjs) and by its name. One only asked whether it is there is, unless
// its name says it keeps a person out
const FLAG = /^(?:is|has|can|did|should|needs?|must|allow|show)_|(?:ed|able|done|active|complete|ready|valid|setup)$/;
const COUNTED = /(?:^|_)(?:count|total|amount|cents|price|cost|credits?|balance|score|points?|streak|hours|minutes|days|size|quantity|qty|number|num|rate|percent|percentage|limit|used|usage|progress|budget|revenue|sum|avg|average|max|min|age|rating|weight|height|lat|lng|latitude|longitude|goal|target|seats|order|index|position_x|xp|level)$/;
const MANY = /(?:ies|[^sui]s|list|history|items|ids)$/;
function readValue(name, use, who, shapes, depth) {
  const key = snake(name), boss = () => who.admin, known = shapes.fields?.get(key);
  // Declared somewhere, for a field of this name
  if (known && (known.t === use.t || use.t === "unknown" || known.values?.length)) return demoValue(name, known, who, shapes, depth);
  if (use.t === "object") return /error|warning/.test(key) ? null : depth > 4 ? null : filledIn(name, {}, who, shapes, depth + 1);
  if (use.t === "array" || (use.t === "list" && (MANY.test(key) || (use.filled && !/name|title|bio|text|description|message|phone|email|address|notes?$/.test(key))))) return manyOf(name, use, who, shapes, depth);
  if (use.t === "boolean") return demoFlag(name, who);
  if (use.t === "number" && !/currency|locale|language|time_?zone/.test(key)) return demoNumber(name);
  if (use.t === "date") return demoValue(name, { t: "date" }, who, shapes, depth);
  if (use.t === "string") return demoText(name, who, shapes, { values: use.values, open: true });
  // Nothing said but the name
  if (ADMIN_FLAG.test(key) && FLAG.test(key)) return boss();
  if (SHUT.test(key) && !/_(?:at|on|by|id|name|status|reason)$/.test(key)) return false;
  if (FLAG.test(key) && !/_(?:at|on|by|id)$|feed$|speed$|need$/.test(key)) return demoFlag(name, who) || !SHUT.test(key);
  if (shapes.reads?.get(thing(name))?.size && !COUNTED.test(key) && !isRole(name, shapes) && !/(?:^|_)(?:id|name|status)$/.test(key) && !shapes.compared?.has(key)) return depth > 4 ? null : filledIn(name, {}, who, shapes, depth + 1);
  return COUNTED.test(key) ? demoNumber(name) : demoText(name, who, shapes);
}
// A list on the person: one entry where the code turns away a person with
// none, what it asks for where that is this person's to have
function manyOf(name, use, who, shapes, depth) {
  const key = snake(name);
  if (/(?:^|_)(?:permission|scope|abilit|capabilit|privilege|grant)/.test(key)) return who.admin ? [...new Set([...(shapes.granted ?? []), ...(use.asked ?? [])])].sort() : [];
  if (ROLE_KEY.test(key)) return [who.role];
  // labels.includes("committee"): what whoever runs things is known by
  const known = (use.asked ?? []).filter(bossLike);
  if (known.length && who.admin) return known;
  if (!use.filled || !who.mine) return [];
  const one = shapes.reads?.get(thing(name));
  return [one?.size && depth <= 4 ? filledIn(name, {}, who, shapes, depth + 1) : use.asked?.[0] ?? "Example"];
}
// value with every field the code reads off a thing of this name that it
// hasn't; a field it has stays as it is
export function filledIn(name, value, who, shapes, depth = 0) {
  if (who.declared || !value || typeof value !== "object" || Array.isArray(value)) return value;
  return filledBy(shapes.reads?.get(name === "$person" ? name : thing(name)), value, who, shapes, depth);
}
export function filledBy(reads, value, who, shapes, depth = 0) {
  if (!reads) return value;
  const out = { ...value };
  for (const key of [...reads.keys()].sort()) {
    const use = reads.get(key), held = out[key];
    if (held === FUNCTION) continue;
    if (held === undefined) { const v = readValue(key, use, who, shapes, depth); if (v !== undefined) out[key] = v; }
    else if (use.t === "object" && held && typeof held === "object" && !Array.isArray(held) && !Object.keys(held).length && depth <= 4) out[key] = filledIn(key, held, who, shapes, depth + 1);
    else if (use.filled && who.mine && Array.isArray(held) && !held.length) out[key] = manyOf(key, use, who, shapes, depth);
  }
  return out;
}

export const TENANT = /^(?:organi[sz]ations?|orgs|workspaces|teams|companies|tenants|memberships|households|shops|stores|clubs|clinics)$/;
// A field's value, or undefined for one that can't be made up ("unknown" and
// not a person): the app then sees what it sees of a field left out
export function demoValue(name, type, who, shapes, depth = 0) {
  const key = snake(name), told = who.fields?.[name] ?? who.fields?.[camel(name)];
  // What makes them the kind of person they are, where this is theirs
  if (told !== undefined && (type.values?.length ? type.values.includes(told) : who.mine && !who.table && ["string", "unknown"].includes(type.t))) return told;
  if (type.t === "user") return { ...demoUser(who, shapes), ...demoKeys(type.keys ?? {}, who, shapes, depth + 1) };
  if (type.t === "session") return { ...demoSession(who, shapes), ...demoKeys(type.keys ?? {}, who, shapes, depth + 1) };
  if (type.t === "boolean") return demoFlag(name, who);
  if (type.t === "number") return Math.max(demoNumber(name), type.min ?? -Infinity);
  if (type.t === "date") return NEVER.test(key) ? null : END.test(key) ? FUTURE : PAST;
  if (type.t === "string") return demoText(name, who, shapes, type);
  // A list the code turns away a person without, on them or on the record of
  // theirs it is in (their preferences)
  const readOff = (on) => shapes?.reads?.get(on)?.get(name) ?? shapes?.reads?.get(on)?.get(camel(name));
  const use = type.t === "array" && who.mine && !who.declared ? [readOff("$person"), who.table && readOff(thing(who.table))].find((u) => u?.filled) : null;
  if (type.t === "array" && ((use?.filled && depth < 2) || type.min > 0)) { const of = type.of ?? { t: "unknown" }, one = of.t === "object" ? demoKeys(of.keys ?? {}, who, shapes, depth + 1) : demoValue(name.replace(/s$/, ""), of, who, shapes, depth + 1); return [one === undefined || one === FUNCTION ? "Example" : one]; }
  const some = type.t === "array" && type.of?.t === "object" && depth < 4;
  // A team or workspace of theirs, which an app asks for before anything
  // else; and in the forgiving way one of each thing it lists
  if (some && !who.declared && (TENANT.test(key) || who.rows)) return [demoKeys(type.of.keys ?? {}, who, shapes, depth + 1)];
  if (type.t === "array" && key === "permissions" && type.of?.values?.length) return who.admin ? [...type.of.values] : [];
  if (type.t === "array") return ROLE_KEY.test(key) || key === "permissions" ? (type.of?.t === "object" ? [demoKeys(type.of.keys ?? {}, who, shapes, depth + 1)] : ROLE_KEY.test(key) ? [type.of?.values?.length ? demoChoice("role", type.of.values, who) : who.role] : []) : [];
  if (type.t === "json") return depth > 4 ? {} : filledIn(name, {}, who, shapes, depth + 1);
  if (type.t === "object") return /error|warning/.test(key) ? null : depth > 4 ? null : filledIn(name, demoKeys(type.keys ?? {}, who, shapes, depth + 1), who, shapes, depth + 1);
  return undefined;
}
// FUNCTION marks a key that holds one: the hook's stand-in makes it one
// that does nothing; anything sent as JSON leaves it out
export const FUNCTION = Symbol.for("vibegarden:function");
// A value as JSON keeps it, with what stands for a function left out
export const plain = (value) => JSON.parse(JSON.stringify(value, (_, v) => (v === FUNCTION ? undefined : v)) ?? "null");
export function demoKeys(keys, who, shapes, depth = 0) {
  const out = {};
  for (const [name, type] of Object.entries(keys)) {
    const value = type.t === "function" ? FUNCTION : demoValue(name, type, who, shapes, depth);
    if (value !== undefined) out[name] = value;
  }
  return out;
}

// The claims an app may look for on the account itself, named as its own
// code names them (user_type, accountType), and no others
function claims(who, shapes) {
  const out = {};
  if (who.known || who.admin) out.role = who.role;
  for (const [name, value] of Object.entries(who.fields ?? {})) out[name] = out[snake(name)] = value;
  for (const [key, set] of shapes?.compared ?? []) if (ROLE_KEY.test(key) && key !== "role" && !(key in out)) { const v = roleAmong([...set].sort(), who.journey, who.journeys); if (v) { out[key] = v; out[camel(key)] = v; } }
  // Claims of their own on a Firebase token: claims.staff === true
  for (const key of (shapes?.reads?.get("claim") ?? new Map()).keys()) if (!(key in out) && ADMIN_FLAG.test(snake(key))) out[key] = who.admin;
  // A claim named by an address of the app's own (Auth0): https://app.example/roles
  for (const name of shapes?.namespaces ?? []) { const key = name.split("/").at(-1); out[name] = /roles$/.test(key) ? [who.role] : /permissions$/.test(key) ? (who.admin ? [...(shapes.granted ?? [])].sort() : []) : /role$/.test(key) ? who.role : filledIn(key, {}, who, shapes); }
  return out;
}
// The account as Supabase gives it, which most app builders' apps read
export function demoUser(who, shapes) {
  const more = claims(who, shapes);
  return {
    id: DEMO_ID, aud: "authenticated", role: "authenticated", email: DEMO_EMAIL, email_confirmed_at: PAST, confirmed_at: PAST, phone: "", last_sign_in_at: PAST,
    app_metadata: { provider: "email", providers: ["email"], ...more },
    user_metadata: { full_name: DEMO_NAME, name: DEMO_NAME, email: DEMO_EMAIL, email_verified: true, onboarding_completed: true, ...more },
    identities: [], is_anonymous: false, created_at: PAST, updated_at: PAST,
  };
}
// A token with the right parts and no real signature: an app can read who it
// names, and no server takes it for a session
const b64 = (v) => Buffer.from(typeof v === "string" ? v : JSON.stringify(v)).toString("base64url");
// alg: what its header says signed it (Auth0's library reads only RS256)
export function demoToken(who, shapes, extra = {}, alg = "HS256") {
  const more = claims(who, shapes);
  return [b64({ alg, typ: "JWT" }), b64({ sub: DEMO_ID, id: DEMO_ID, userId: DEMO_ID, user_id: DEMO_ID, email: DEMO_EMAIL, email_verified: true, name: DEMO_NAME, aud: "authenticated", iat: PAST_S, auth_time: PAST_S, exp: FUTURE_S, session_id: demoId("session"), ...(who.admin ? { isAdmin: true, admin: true } : {}), ...more, role: "authenticated", user_role: who.role, ...extra }), b64("vibegarden-demo")].join(".");
}
export function demoSession(who, shapes) {
  return { access_token: demoToken(who, shapes), token_type: "bearer", expires_in: 3600, expires_at: FUTURE_S, refresh_token: "vibegarden-demo", user: demoUser(who, shapes) };
}

// ---- A record about them ----
// A table's columns: the schema's, else those of the type named for it
// (profiles: Profile, UserProfile)
export function columnsOf(table, shapes) {
  const known = shapes.tables.get(table)?.columns;
  if (known && Object.keys(known).length) return known;
  for (const many of [`${table}s`, table.replace(/y$/, "ies")]) { const held = shapes.tables.get(many)?.columns ?? shapes.tables.get(snake(many))?.columns; if (held && Object.keys(held).length) return held; }
  const one = camel(table.replace(/ies$/, "y").replace(/([^s])s$/, "$1")), name = one[0].toUpperCase() + one.slice(1);
  for (const n of [name, `User${name}`, `${name}Row`, `Db${name}`, `${name}Doc`, `${name}Document`, `${name}Data`, `${name}Record`, `${one}Schema`, `${one}DocSchema`, `${table}Schema`]) { const shape = namedShape(n, shapes); if (shape?.t === "object" && Object.keys(shape.keys).length) return shape.keys; }
  return {};
}
export function rowType(name, who, shapes) {
  const keys = columnsOf(name, shapes);
  return Object.keys(keys).length ? demoKeys(keys, who, shapes) : null;
}
// A row of a table for this person. given: the values it was asked for by
// ({ user_id: … }), which it must have
export function demoRow(table, asked, shapes, given = {}) {
  const who = { ...asked, mine: true, table };
  const columns = columnsOf(table, shapes);
  // A table nothing in the code describes: all that is asked of a person
  const row = Object.keys(columns).length || !/profile|user|account|member|customer/i.test(table) ? {} : demoPerson(who, shapes);
  for (const [name, type] of Object.entries(columns)) {
    let value = demoValue(name, type, who, shapes);
    // In a table of roles a plain name is the role's
    if (/role/i.test(table) && /^(?:name|slug|key|title)$/.test(name) && type.t === "string") value = type.values?.length ? demoChoice("role", type.values, who) : who.role;
    if (type.t === "string" && /(?:^|_)id$|Id$/.test(name) && type.ref) value = /users?$|profiles?$/.test(type.ref) ? DEMO_ID : demoId(type.ref.replace(/s$/, ""));
    row[name] = value === undefined || value === FUNCTION ? null : value;
  }
  // The person's own record is under their own id
  if ("id" in row && typeof row.id === "string" && /^(?:profiles?|users?|accounts?|members?|user_profiles?|customers?)$/i.test(table)) row.id = DEMO_ID;
  // What the code reads off such a record and no column gives it
  if (!Object.keys(columns).length) Object.assign(row, { id: demoId(thing(table)), ...row, ...filledIn(table, row, who, shapes) });
  else for (const name of Object.keys(columns)) if (columns[name].t === "json" && row[name] && !Object.keys(row[name]).length) row[name] = filledIn(name, row[name], who, shapes);
  return askedOf(row, columns, given);
}
// The row with the values it was asked for by, as the column keeps them
function askedOf(row, columns, given) {
  for (const [name, value] of Object.entries(given)) row[name] = columns[name]?.t === "number" ? Number(value) : columns[name]?.t === "boolean" ? value === "true" || value === true : value;
  return row;
}

// ---- Sample rows ----
// The nth (from 0) of a few rows of a table, for a list that would be empty:
// demoRow's, told apart from the others. The same code gives the same rows.
// Only for a table the code declares: nothing is guessed of one it doesn't
const MONEY = /price|amount|total|cost|revenue|budget|cents|salary|fee|sum/, SAMPLE_DAY = 86_400_000;
export function sampleRow(table, n, who, shapes, given = {}) {
  const columns = columnsOf(table, shapes), row = demoRow(table, who, shapes), what = thing(table).replace(/_/g, " ");
  for (const [name, type] of Object.entries(columns)) row[name] = varied(name, type, row[name], n, what, shapes);
  return askedOf(row, columns, given);
}
// A field's value on the nth (from 0) sample of what: told apart from the
// others where a person would tell them apart
export function varied(name, type, value, n, what, shapes) {
  const key = snake(name);
  if (value === null || value === undefined) return value;
  if (key === "id") return typeof value === "number" ? n + 1 : n ? demoId(`${what} ${n + 1}`) : value;
  if (/(?:^|_)id$/.test(key) || isRole(name, shapes, type.values)) return value;
  // Each of the states the app has, the one in good standing first
  if (type.values?.length) { const all = [value, ...type.values.filter((v) => v !== value)]; return all[n % all.length]; }
  if (typeof value === "string" && value.startsWith(PAST.slice(0, 10))) { const at = new Date(Date.parse(PAST) - n * SAMPLE_DAY).toISOString(); return value.length === 10 ? at.slice(0, 10) : at; }
  if (value === 0) return MONEY.test(key) ? (n + 1) * 10 : n + 1;
  if (value === DEMO_EMAIL && n) return DEMO_EMAIL.replace("@", `${n + 1}@`);
  if (value === DEMO_NAME && /^(?:full|first|given|display|user|customer|client|author|contact|owner|member)_?name$/.test(key)) return n ? `${DEMO_NAME} ${n + 1}` : value;
  if (value === DEMO_NAME || (value === "Example" && /^(?:title|label|subject|heading|name)$/.test(key))) return `Sample ${what} ${n + 1}`;
  return value === "Example" ? `Example ${n + 1}` : value;
}
// Names of types and tables that hold the signed-in person, the likeliest first
const PEOPLE = ["AuthUser", "CurrentUser", "SessionUser", "User", "SelectUser", "UserProfile", "Profile", "Account", "Me", "Member", "Customer"];
const PEOPLE_TABLES = ["users", "user", "profiles", "user_profiles", "accounts", "members", "customers"];

// The person as an app's own API would answer with them: every field its
// types and tables give one, under the app's own names
export function demoPerson(asked, shapes) {
  // mine: what stands on the person themself (demoValue's lists)
  const who = { ...asked, mine: true };
  const out = { id: DEMO_ID, _id: DEMO_ID, uid: DEMO_ID, userId: DEMO_ID, email: DEMO_EMAIL, name: DEMO_NAME, fullName: DEMO_NAME, full_name: DEMO_NAME, firstName: DEMO_NAME, lastName: "Example", username: "someone", displayName: DEMO_NAME, emailVerified: true, isAdmin: who.admin, is_admin: who.admin, createdAt: PAST, ...claims(who, shapes), role: who.role, roles: [who.role], permissions: who.admin ? [...(shapes.granted ?? [])].sort() : [] };
  const take = (keys) => { for (const [k, v] of Object.entries(demoKeys(keys, who, shapes))) if (v !== FUNCTION && v !== null) out[k] = k === "id" ? (typeof v === "number" ? v : DEMO_ID) : v; else if (!(k in out) && v === null) out[k] = null; };
  for (const table of PEOPLE_TABLES) if (shapes.tables.has(table)) take(shapes.tables.get(table).columns);
  for (const variable of PEOPLE_TABLES) if (shapes.byVariable.has(variable)) take(shapes.byVariable.get(variable).columns);
  for (const name of PEOPLE) { const shape = namedShape(name, shapes); if (shape?.keys && shape.t === "object") take(shape.keys); }
  return filledIn("$person", out, who, shapes);
}
