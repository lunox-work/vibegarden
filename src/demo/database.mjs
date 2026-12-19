// A database of the copy's own (src/demo/copy.mjs), for an app whose server
// keeps its people, and perhaps their sessions, in Postgres or SQLite: so a
// made-up session is looked up and someone is found. Nothing in it is the
// person's:
//
// - its tables come from what that version of the code declares, best first:
//   its migrations in order (Prisma's, Drizzle's, plain SQL files), else
//   Prisma's or Drizzle's own push, run in the copy with made-up settings
// - its rows are the made-up person, one for each journey, in the tables that
//   hold people and in those with one row for each (a profile, settings),
//   and, for a library that keeps sessions as rows (Auth.js or Better Auth
//   with a database, Lucia), a session for each with the cookie that names it
// - Postgres is PGlite, in this process and in memory, served on a free port
//   so the app's own driver connects (pg, postgres, Prisma, Drizzle); SQLite
//   is a new file in the copy's private folder. Either is gone with the copy
//
// Lists stay empty, as they are in the browser's demo login.
// Spec: docs/specs/2026-12-18-sign-in-that-holds-design.md (D2)
import { createHmac } from "node:crypto";
import { mkdir, readFile } from "node:fs/promises";
import { join, posix } from "node:path";
import { optionalImport, runQuietly, whyStopped } from "../optional.mjs";
import { freePort } from "../util.mjs";
import { DEMO_EMAIL, DEMO_ID, demoId, demoPerson, demoValue, demoWho } from "./account.mjs";
import { NEON, serveNeon } from "./neon.mjs";
import { camel, snake } from "./shapes.mjs";

const PAST = "2026-01-01T00:00:00.000Z", FUTURE = "2099-01-01T00:00:00.000Z";
// How long the app's own push may take
const PUSH_MS = 60_000;

// ---- Which database, and how its tables are declared ----
const PG_DRIVERS = /^(?:pg|postgres|@prisma\/client|prisma|@prisma\/adapter-pg|kysely|slonik|pg-promise|@vercel\/postgres-kysely)$/;
const SQLITE_DRIVERS = /^(?:better-sqlite3|@libsql\/client|sqlite3|sqlite)$/;
const KINDS = { postgresql: "postgres", postgres: "postgres", pg: "postgres", sqlite: "sqlite", turso: "sqlite" };

// { kind: "postgres" | "sqlite", orm: "prisma" | "drizzle" | null, schema,
// config, envs } where the app's own data is one a copy can have, else null.
// schema: the Prisma schema's file or folder; config: Drizzle's; envs: the
// settings Prisma's schema names for its address
export async function databaseOf(ctx) {
  const pkg = JSON.parse(await ctx.read("package.json").catch(() => null) ?? "{}") ?? {};
  const deps = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies });
  const files = (ctx.files ?? []).filter((f) => !/(?:^|\/)node_modules\//.test(f));
  let prisma = null;
  for (const file of files.filter((f) => /\.prisma$/.test(f)).sort()) {
    const text = (await ctx.read(file)) ?? "", source = /datasource\s+\w+\s*\{([^}]*)\}/.exec(text);
    if (!source) continue;
    const provider = /provider\s*=\s*"(\w+)"/.exec(source[1])?.[1];
    // A schema in parts (prisma/schema/*.prisma) is pushed as its folder
    const parted = files.filter((f) => /\.prisma$/.test(f) && posix.dirname(f) === posix.dirname(file)).length > 1;
    prisma = { kind: KINDS[provider] ?? null, schema: parted ? posix.dirname(file) : file, envs: [...source[1].matchAll(/env\(\s*"(\w+)"\s*\)/g)].map((m) => m[1]) };
    break;
  }
  if (prisma) return prisma.kind ? { kind: prisma.kind, orm: "prisma", schema: prisma.schema, config: null, envs: prisma.envs } : null;
  const config = files.find((f) => /^drizzle\.config\.[cm]?[jt]s$/.test(f)) ?? null;
  if (config) {
    const text = (await ctx.read(config)) ?? "", said = /\b(?:dialect|driver)\s*:\s*["'](\w+)["']/.exec(text)?.[1];
    const kind = KINDS[said] ?? (said ? null : deps.some((d) => SQLITE_DRIVERS.test(d)) ? "sqlite" : deps.some((d) => PG_DRIVERS.test(d)) ? "postgres" : null);
    return kind ? { kind, orm: "drizzle", schema: null, config, envs: [] } : null;
  }
  // A driver alone, the tables in plain SQL
  if (deps.some((d) => /^(?:pg|postgres)$/.test(d))) return { kind: "postgres", orm: deps.includes("drizzle-orm") ? "drizzle" : null, schema: null, config: null, envs: [] };
  if (deps.some((d) => SQLITE_DRIVERS.test(d))) return { kind: "sqlite", orm: deps.includes("drizzle-orm") ? "drizzle" : null, schema: null, config: null, envs: [] };
  return null;
}

// The version's migrations, in the order they run: [{ name, sql }]
export async function migrationsOf(ctx, found) {
  const files = (ctx.files ?? []).filter((f) => !/(?:^|\/)node_modules\//.test(f)), read = async (f) => (await ctx.read(f)) ?? "";
  const byName = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  if (found.orm === "prisma") {
    // Beside the schema, or beside its folder of parts
    const base = /\.prisma$/.test(found.schema) ? posix.dirname(found.schema) : found.schema, near = [base, posix.dirname(base)].map((b) => (b === "." ? "" : `${b}/`));
    for (const at of near) {
      const lock = files.includes(`${at}migrations/migration_lock.toml`) ? /provider\s*=\s*"(\w+)"/.exec(await read(`${at}migrations/migration_lock.toml`))?.[1] : null;
      if (lock && KINDS[lock] !== found.kind) continue;
      const list = files.filter((f) => f.startsWith(`${at}migrations/`) && /^[^/]+\/migration\.sql$/.test(f.slice(`${at}migrations/`.length))).sort(byName);
      if (list.length) return Promise.all(list.map(async (f) => ({ name: f, sql: await read(f) })));
    }
    return [];
  }
  // Drizzle's journal names its files in order
  for (const journal of files.filter((f) => /(?:^|\/)meta\/_journal\.json$/.test(f)).sort(byName)) {
    let held;
    try { held = JSON.parse(await read(journal)); } catch { continue; }
    if (held?.dialect && KINDS[held.dialect] !== found.kind) continue;
    const folder = posix.dirname(posix.dirname(journal)), at = folder === "." ? "" : `${folder}/`;
    const list = [...(held?.entries ?? [])].sort((a, b) => a.idx - b.idx).map((e) => `${at}${e.tag}.sql`).filter((f) => files.includes(f));
    if (list.length) return Promise.all(list.map(async (f) => ({ name: f, sql: (await read(f)).replaceAll("--> statement-breakpoint", "") })));
  }
  if (found.orm) return [];
  // Plain SQL: a migrations folder's "up" files in order, else one schema file.
  // Supabase's are its own service's, and a copy answers for that already
  const plain = files.filter((f) => /\.sql$/.test(f) && !/(?:^|\/)(?:supabase|seeds?|tests?|fixtures)\//.test(f) && !/(?:^|[./_-])down\.sql$/.test(f) && !/seed/i.test(posix.basename(f)));
  const steps = plain.filter((f) => /(?:^|\/)migrations?\//.test(f)).sort((a, b) => byName(posix.basename(a), posix.basename(b)) || byName(a, b));
  const list = steps.length ? steps : plain.filter((f) => /(?:^|\/)(?:schema|init|setup|tables|database|db)\.sql$/.test(f)).sort(byName).slice(0, 1);
  // dbmate keeps both ways in one file
  return Promise.all(list.map(async (f) => ({ name: f, sql: (await read(f)).split(/^--\s*migrate:down\b/m)[0] })));
}

// SQL as its statements, for a file that failed whole: quotes, quoted names,
// dollar-quoted bodies and comments kept whole
export function statementsOf(sql) {
  const out = [];
  let start = 0, i = 0;
  while (i < sql.length) {
    const c = sql[i], two = sql.slice(i, i + 2);
    if (two === "--") { const end = sql.indexOf("\n", i); i = end < 0 ? sql.length : end + 1; continue; }
    if (two === "/*") { const end = sql.indexOf("*/", i + 2); i = end < 0 ? sql.length : end + 2; continue; }
    if (c === "'" || c === '"' || c === "`") { let j = i + 1; while (j < sql.length && !(sql[j] === c && sql[j + 1] !== c)) j += sql[j] === c ? 2 : 1; i = j + 1; continue; }
    const dollar = c === "$" && /^\$(?:[A-Za-z_]\w*)?\$/.exec(sql.slice(i));
    if (dollar) { const end = sql.indexOf(dollar[0], i + dollar[0].length); i = end < 0 ? sql.length : end + dollar[0].length; continue; }
    if (c === ";") { const one = sql.slice(start, i).trim(); if (one) out.push(one); start = i + 1; }
    i++;
  }
  const last = sql.slice(start).trim();
  if (last && last.replace(/--[^\n]*|\/\*[\s\S]*?\*\//g, "").trim()) out.push(last);
  return out;
}

// ---- Postgres, in this process ----
// Extensions PGlite carries, by the name a migration creates them by
const CONTRIB = { "uuid-ossp": "uuid_ossp", pgcrypto: "pgcrypto", citext: "citext", pg_trgm: "pg_trgm", hstore: "hstore", ltree: "ltree", fuzzystrmatch: "fuzzystrmatch", unaccent: "unaccent", btree_gin: "btree_gin", btree_gist: "btree_gist", cube: "cube", earthdistance: "earthdistance", intarray: "intarray", isn: "isn", lo: "lo", seg: "seg", tablefunc: "tablefunc", moddatetime: "moddatetime" };
async function extensionsFor(texts, load) {
  const wanted = new Set();
  for (const text of texts) for (const m of text.matchAll(/create\s+extension\s+(?:if\s+not\s+exists\s+)?"?([\w-]+)"?|extensions\s*=\s*\[([^\]]*)\]/gi)) for (const name of (m[1] ?? m[2]).split(/[\s,]+/).map((n) => n.replace(/["()]/g, "").replace(/\(.*$/, ""))) if (CONTRIB[name]) wanted.add(CONTRIB[name]);
  const out = {};
  for (const name of wanted) { const module = await load(`@electric-sql/pglite/contrib/${name}`).catch(() => null); if (module?.[name]) out[name] = module[name]; }
  return out;
}

const q = (name) => `"${name.replaceAll('"', '""')}"`;
function postgresDriver(db) {
  return {
    exec: (sql) => db.exec(sql),
    async tables() {
      const [cols, enums, unique] = await Promise.all([
        db.query("select table_name, column_name, data_type, udt_name, is_nullable, column_default, is_identity from information_schema.columns where table_schema = 'public' order by table_name, ordinal_position"),
        db.query("select t.typname, e.enumlabel from pg_type t join pg_enum e on e.enumtypid = t.oid order by t.typname, e.enumsortorder"),
        db.query("select t.relname as table_name, a.attname as column_name, i.indisprimary as primary, array_length(i.indkey, 1) as parts from pg_index i join pg_class t on t.oid = i.indrelid join pg_namespace n on n.oid = t.relnamespace join pg_attribute a on a.attrelid = t.oid and a.attnum = any(i.indkey) where n.nspname = 'public' and i.indisunique"),
      ]);
      const labels = new Map();
      for (const { typname, enumlabel } of enums.rows) (labels.get(typname) ?? labels.set(typname, []).get(typname)).push(enumlabel);
      const tables = new Map();
      for (const c of cols.rows) {
        const table = tables.get(c.table_name) ?? tables.set(c.table_name, { name: c.table_name, columns: [] }).get(c.table_name);
        const of = (udt, type) => (labels.has(udt) ? { t: "string", values: labels.get(udt), db: "enum" } : /^(?:integer|bigint|smallint|numeric|real|double precision|int[248]|float[48])$/.test(type) ? { t: "number", db: "number" } : /^bool/.test(type) ? { t: "boolean", db: "boolean" } : /^(?:timestamp|date|time)/.test(type) ? { t: "date", db: "date" } : /^jsonb?$/.test(type) ? { t: "json", db: "json" } : type === "uuid" ? { t: "string", db: "uuid" } : type === "bytea" ? { t: "unknown", db: "bytes" } : { t: "string", db: "text" });
        const type = c.data_type === "ARRAY" ? { t: "array", of: of(c.udt_name.replace(/^_/, ""), c.udt_name.replace(/^_/, "")), db: "array" } : of(c.udt_name, c.data_type === "USER-DEFINED" ? c.udt_name : c.data_type);
        table.columns.push({ name: c.column_name, type, nullable: c.is_nullable === "YES", defaulted: c.column_default !== null || c.is_identity === "YES" });
      }
      for (const u of unique.rows) {
        const column = tables.get(u.table_name)?.columns.find((c) => c.name === u.column_name);
        if (column && u.parts === 1) Object.assign(column, { unique: true, ...(u.primary ? { primary: true } : {}) });
      }
      return [...tables.values()];
    },
    async insert(table, row) {
      const names = Object.keys(row), column = (n) => table.columns.find((c) => c.name === n);
      const values = names.map((n) => toPostgres(row[n], column(n).type));
      await db.query(`insert into ${q(table.name)} (${names.map(q).join(", ")}) values (${names.map((n, i) => `$${i + 1}${column(n).type.db === "json" ? "::jsonb" : ""}`).join(", ")})`, values);
    },
  };
}
const arrayText = (list) => `{${list.map((v) => `"${String(v).replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`).join(",")}}`;
function toPostgres(value, type) {
  if (value === null || value === undefined) return null;
  if (type.db === "json") return JSON.stringify(value);
  if (type.db === "array") return arrayText(Array.isArray(value) ? value : [value]);
  if (type.db === "number") return typeof value === "number" ? value : Number.isFinite(Number(value)) ? Number(value) : 0;
  if (type.db === "boolean") return !!value;
  return typeof value === "object" ? JSON.stringify(value) : value;
}

// ---- SQLite, in a file ----
function sqliteDriver(db) {
  return {
    exec: async (sql) => db.exec(sql),
    async tables() {
      const out = [];
      for (const { name } of db.prepare("select name from sqlite_master where type = 'table' and name not like 'sqlite_%' and name not like '\\_%' escape '\\' order by name").all()) {
        const unique = new Set();
        for (const index of db.prepare(`pragma index_list(${q(name)})`).all()) {
          if (!index.unique) continue;
          const parts = db.prepare(`pragma index_info(${q(index.name)})`).all();
          if (parts.length === 1) unique.add(parts[0].name);
        }
        const columns = db.prepare(`pragma table_info(${q(name)})`).all().map((c) => {
          const raw = String(c.type ?? "").toUpperCase(), key = snake(c.name);
          const type = /BOOL/.test(raw) ? { t: "boolean", db: "flag" } : /DATE|TIME/.test(raw) ? { t: "date", db: "ms" } : /INT/.test(raw) && /(?:_at|_on|^expires|^date)$|^expires/.test(key) ? { t: "date", db: "seconds" } : /INT/.test(raw) && /^(?:is|has|can)_|(?:verified|enabled|active|completed|onboarded|banned|admin)$/.test(key) ? { t: "boolean", db: "flag" } : /INT|REAL|NUM|DEC|FLOA|DOUB/.test(raw) ? { t: "number", db: "number" } : /BLOB/.test(raw) ? { t: "unknown", db: "bytes" } : /JSON/.test(raw) ? { t: "json", db: "json" } : { t: "string", db: "text" };
          return { name: c.name, type, nullable: !c.notnull && !c.pk, defaulted: c.dflt_value !== null, ...(c.pk || unique.has(c.name) ? { unique: true } : {}), ...(c.pk ? { primary: true } : {}) };
        });
        out.push({ name, columns });
      }
      return out;
    },
    async insert(table, row) {
      const names = Object.keys(row), column = (n) => table.columns.find((c) => c.name === n);
      db.prepare(`insert into ${q(table.name)} (${names.map(q).join(", ")}) values (${names.map(() => "?").join(", ")})`).run(...names.map((n) => toSqlite(row[n], column(n).type)));
    },
  };
}
function toSqlite(value, type) {
  if (value === null || value === undefined) return null;
  if (type.db === "flag" || typeof value === "boolean") return value ? 1 : 0;
  if (type.db === "ms" || type.db === "seconds") { const at = Date.parse(value); return Number.isFinite(at) ? (type.db === "ms" ? at : Math.floor(at / 1000)) : value; }
  if (type.db === "number") return typeof value === "number" ? value : Number.isFinite(Number(value)) ? Number(value) : 0;
  return typeof value === "object" ? JSON.stringify(value) : value;
}

// ---- The rows ----
const PEOPLE = /^(?:users?|profiles?|user_?profiles?|members?|customers?|people|persons?|accounts?|app_?users?)$/i;
const SESSIONS = /^(?:sessions?|user_?sessions?|auth_?sessions?)$/i;
const USER_REF = /^(?:user_?id|owner_?id|profile_?id|member_?id|account_?id|auth_?user_?id)$/i;
const EMAIL = /^e_?mail(?:_?address)?$/i;
// An account is a person only where it has their address: Auth.js's and
// Better Auth's are a provider's link to one
const isPeople = (t) => PEOPLE.test(t.name) && (/^accounts?$/i.test(t.name) ? t.columns.some((c) => EMAIL.test(c.name)) : t.columns.some((c) => EMAIL.test(c.name) || /^(?:name|user_?name|full_?name|display_?name|role)$/i.test(c.name) || USER_REF.test(c.name)));
// The column a table's rows are found by for a person
const refOf = (t) => t.columns.find((c) => USER_REF.test(c.name) && c.unique) ?? null;

// Who each journey is in the database: { journey → { id, email, token } }.
// The first who runs nothing has the demo login's own id and address, as in
// the browser; each other one of their own. Ids are numbers where the
// people's table counts them
export function peopleOf(whos, tables) {
  const users = tables.find((t) => /^(?:users?|app_?users?)$/i.test(t.name)) ?? tables.find(isPeople), id = users?.columns.find((c) => c.primary) ?? users?.columns.find((c) => c.name === "id");
  const counted = id?.type.t === "number", plain = whos.find((w) => !w.admin) ?? whos[0];
  const order = [plain, ...whos.filter((w) => w !== plain)];
  return new Map(order.map((who, i) => [who.journey, {
    id: counted ? i + 1 : who === plain ? DEMO_ID : demoId(`person ${who.journey}`),
    email: who === plain ? DEMO_EMAIL : `${who.journey.replace(/[^\w-]/g, "")}.${DEMO_EMAIL}`,
    token: `vibegarden-demo-session-${who.journey.replace(/[^\w-]/g, "")}`,
  }]));
}

// What a column of a person's row is: theirs where the code names it, made
// up by its name and type where it must have one, else left to the database
function valueOf(column, { who, me, person, shapes, table, first, users }) {
  const key = snake(column.name);
  if (column.primary && (users || (column.name === "id" && PEOPLE.test(table.name) && !refOf(table)))) return me.id;
  if (USER_REF.test(column.name) && (!users || /^user_?id$/i.test(column.name))) return me.id;
  if (EMAIL.test(column.name)) return me.email;
  const told = [column.name, camel(column.name), key].map((n) => person[n]).find((v) => v !== undefined && v !== null);
  let value = told !== undefined && (column.type.t !== "string" || typeof told !== "object") ? told : demoValue(column.name, column.type, who, shapes);
  if (column.type.values?.length && !column.type.values.includes(value)) value = demoValue(column.name, column.type, who, shapes);
  if (column.type.t === "date" && typeof value !== "string") value = value === null ? null : /expir|until|ends?$/.test(key) ? FUTURE : PAST;
  if (column.type.t === "string" && typeof value !== "string" && value !== null && value !== undefined) value = column.type.db === "uuid" ? null : typeof value === "object" ? null : String(value);
  if (column.type.db === "uuid" && typeof value === "string" && !/^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(value)) value = demoId(`${table.name}.${column.name}`);
  if ((value === null || value === undefined) && !column.nullable && !column.defaulted) value = column.type.t === "number" ? 0 : column.type.t === "boolean" ? false : column.type.t === "date" ? PAST : column.type.t === "json" ? {} : column.type.t === "array" ? [] : column.type.db === "uuid" ? demoId(`${table.name}.${column.name}`) : "Example";
  // A second person's may not be the first's where only one may have it
  if (!first && column.unique && typeof value === "string" && !column.primary) value = `${value}-${who.journey}`;
  return value;
}
function personRow(table, ctx) {
  const row = {};
  for (const column of table.columns) {
    const value = valueOf(column, ctx);
    if (value === undefined || (value === null && column.nullable)) continue;
    row[column.name] = value;
  }
  return row;
}
function sessionRow(table, { me, style }) {
  const row = {};
  for (const column of table.columns) {
    const key = snake(column.name);
    let value;
    if (/^(?:session_?token|token)$/.test(key)) value = me.token;
    else if (column.primary || key === "id") value = style === "lucia" || !table.columns.some((c) => /^(?:session_?token|token)$/.test(snake(c.name))) ? me.token : column.type.t === "number" ? undefined : demoId(`session ${me.token}`);
    else if (USER_REF.test(column.name)) value = me.id;
    else if (/expire/.test(key)) value = FUTURE;
    else if (/_at$|^created|^updated/.test(key)) value = PAST;
    else if (!column.nullable && !column.defaulted) value = column.type.t === "number" ? 0 : column.type.t === "boolean" ? false : column.type.t === "date" ? PAST : column.type.t === "json" ? {} : "vibegarden";
    if (value !== undefined) row[column.name] = value;
  }
  return row;
}

// How the app keeps who is signed in, where it keeps sessions as rows:
// "authjs" (with an adapter and not told to use a token), "better-auth" or
// "lucia"; else null
export async function sessionStyle(ctx, sources = []) {
  const pkg = JSON.parse(await ctx.read("package.json").catch(() => null) ?? "{}") ?? {}, deps = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies });
  if (deps.includes("better-auth")) return "better-auth";
  if (deps.includes("lucia")) return "lucia";
  if (deps.some((d) => /^(?:next-auth|@auth\/(?:core|sveltekit|express|solid-start|qwik))$/.test(d)) && deps.some((d) => /^@(?:auth|next-auth)\/[\w-]+-adapter$/.test(d))) {
    for (const file of sources) if (/strategy\s*:\s*["']jwt["']/.test((await ctx.read(file)) ?? "")) return null;
    return "authjs";
  }
  return null;
}

// The cookie a session row is named by: { name, value }, or null where the
// copy names it as before (Auth.js's is named for its version there)
export function sessionCookie(style, token, secret) {
  if (style === "better-auth") return { name: "better-auth.session_token", value: encodeURIComponent(`${token}.${createHmac("sha256", secret).update(token).digest("base64")}`) };
  if (style === "lucia") return { name: "auth_session", value: token };
  return null;
}

// Fills the database: { people, rows, sessions, said } where said lists what
// didn't go in
export async function furnishRows(driver, { whos, shapes, style }) {
  const tables = await driver.tables(), people = peopleOf(whos, tables), said = [];
  let rows = 0, sessions = 0;
  const first = whos.find((w) => people.get(w.journey).id === DEMO_ID || people.get(w.journey).id === 1)?.journey;
  // People first, then what refers to them, each tried again once where it
  // needed another table's row
  const theirs = tables.filter((t) => !SESSIONS.test(t.name) && (isPeople(t) || refOf(t)));
  const order = theirs.sort((a, b) => Number(!/^(?:users?|app_?users?)$/i.test(a.name)) - Number(!/^(?:users?|app_?users?)$/i.test(b.name)) || (a.name < b.name ? -1 : 1));
  let left = order.flatMap((table) => whos.map((who) => ({ table, who })));
  for (let round = 0; left.length && round < 3; round++) {
    const again = [];
    for (const { table, who } of left) {
      const me = people.get(who.journey), person = { ...demoPerson(who, shapes), id: me.id, email: me.email };
      const users = table === order[0] && /^(?:users?|app_?users?)$/i.test(table.name);
      try { await driver.insert(table, personRow(table, { who, me, person, shapes, table, first: who.journey === first, users })); rows++; } catch (error) { again.push({ table, who, error }); }
    }
    if (again.length === left.length) { for (const { table, error } of again) said.push(`${table.name}: ${String(error.message).split("\n")[0]}`); break; }
    left = again;
  }
  const session = style && tables.find((t) => SESSIONS.test(t.name) && t.columns.some((c) => USER_REF.test(c.name)));
  if (session) for (const who of whos) {
    try { await driver.insert(session, sessionRow(session, { me: people.get(who.journey), style })); sessions++; } catch (error) { said.push(`${session.name}: ${String(error.message).split("\n")[0]}`); }
  }
  return { people, rows, sessions: sessions ? style : null, said: [...new Set(said)] };
}

// Runs the migrations, each whole and else statement by statement: what
// PGlite or SQLite can't do (an extension it hasn't, a schema it isn't
// given) is left out. Gives how many statements were left out
async function migrate(driver, migrations) {
  let missed = 0;
  for (const { sql } of migrations) {
    try { await driver.exec(sql); } catch {
      for (const one of statementsOf(sql)) await driver.exec(one).catch(() => { missed++; });
    }
  }
  return missed;
}

// The app's own push, from its own packages in the copy: Prisma's or Drizzle's
async function push(found, { dir, env, url }) {
  const bin = (name) => join(dir, "node_modules", ".bin", process.platform === "win32" ? `${name}.cmd` : name);
  let args, name;
  if (found.orm === "prisma") {
    const version = await readFile(join(dir, "node_modules", "prisma", "package.json"), "utf8").then((t) => Number.parseInt(JSON.parse(t).version, 10), () => 0);
    name = "prisma";
    // From 7 the address is in its own config, and nothing is generated
    args = ["db", "push", "--accept-data-loss", ...(found.schema ? ["--schema", found.schema] : []), ...(version >= 7 ? ["--url", url] : ["--skip-generate"])];
  } else if (found.orm === "drizzle" && found.config) {
    name = "drizzle-kit";
    args = ["push", "--force", ...(/^drizzle\.config\.ts$/.test(found.config) ? [] : ["--config", found.config])];
  } else return "nothing declares its tables";
  const result = await runQuietly(bin(name), args, { cwd: dir, env: { ...env, CHECKPOINT_DISABLE: "1", PRISMA_HIDE_UPDATE_MESSAGE: "1", CI: "1" }, timeoutMs: PUSH_MS });
  return result.code === 0 ? null : `${name} push: ${whyStopped(result, name)}`;
}

// The copy's database, made and filled: { kind, url, env, people, cookie(who),
// said, close } or null where the app has none a copy can have. Throws only
// where it can't be made at all, with why. dir: where the copy runs, its
// packages in place; home: its private folder; env: what it runs with, which
// the push runs with too; whos: each journey's made-up person (demoWho)
export async function makeDatabase({ dir, home, ctx, sources, shapes, journeys, env, secret, found = null }) {
  found ??= await databaseOf(ctx);
  if (!found) return null;
  const whos = journeys.filter((j) => j !== "guest").map((j) => demoWho(j, journeys, shapes));
  if (!whos.length) return null;
  const migrations = await migrationsOf(ctx, found), style = await sessionStyle(ctx, sources);
  const said = [];
  let driver, url, close, extra = {}, neon = null;
  if (found.kind === "postgres") {
    const load = (specifier) => optionalImport(specifier);
    const { PGLiteSocketServer } = await load("@electric-sql/pglite-socket");
    const { PGlite } = await load("@electric-sql/pglite");
    const schemaText = found.orm === "prisma" && /\.prisma$/.test(found.schema) ? (await ctx.read(found.schema)) ?? "" : "";
    const db = await PGlite.create("memory://", { extensions: await extensionsFor([schemaText, ...migrations.map((m) => m.sql)], load) });
    const port = await freePort();
    const server = new PGLiteSocketServer({ db, port, host: "127.0.0.1", maxConnections: 32 });
    try { await server.start(); } catch (error) { await db.close().catch(() => {}); throw error; }
    url = `postgresql://postgres:postgres@127.0.0.1:${port}/postgres?sslmode=disable`;
    extra = { PGHOST: "127.0.0.1", PGPORT: String(port), PGUSER: "postgres", PGPASSWORD: "postgres", PGDATABASE: "postgres", PGSSLMODE: "disable" };
    driver = postgresDriver(db);
    // Neon's serverless driver speaks HTTP or a WebSocket: an endpoint of
    // its own on the same database (src/demo/neon.mjs)
    const pkg = JSON.parse(await ctx.read("package.json").catch(() => null) ?? "{}") ?? {};
    if (NEON in { ...pkg.dependencies, ...pkg.devDependencies }) neon = await serveNeon(db).catch(() => null);
    close = async () => { neon?.close(); await server.stop().catch(() => {}); await db.close().catch(() => {}); };
  } else {
    const sqlite = await import("node:sqlite").catch(() => null);
    if (!sqlite?.DatabaseSync) throw new Error("This Node.js has no SQLite of its own (Node 22.13 or later has)");
    await mkdir(home, { recursive: true });
    const file = join(home, "vibegarden-copy.db"), db = new sqlite.DatabaseSync(file);
    const pkg = JSON.parse(await ctx.read("package.json").catch(() => null) ?? "{}") ?? {};
    // better-sqlite3 opens a path; Prisma and libSQL an address
    url = found.orm !== "prisma" && "better-sqlite3" in { ...pkg.dependencies, ...pkg.devDependencies } ? file : `file:${file}`;
    driver = sqliteDriver(db);
    close = async () => { try { db.close(); } catch {} };
  }
  try {
    const all = { ...env, ...extra };
    for (const name of [...found.envs, "DATABASE_URL"]) all[name] = url;
    for (const name of Object.keys(all)) if (/(?:DATABASE|POSTGRES|PG|NEON|DB|DIRECT|SQLITE|TURSO|LIBSQL)\w*_?(?:URL|URI)\w*$|^POSTGRES_PRISMA_URL$/.test(name)) all[name] = url;
    if (migrations.length) { const missed = await migrate(driver, migrations); if (missed) said.push(`${missed} statement${missed === 1 ? "" : "s"} of its migrations left out`); }
    else { const why = await push(found, { dir, env: all, url }); if (why) said.push(why); }
    const made = await furnishRows(driver, { whos, shapes, style });
    said.push(...made.said);
    const cookie = (who) => { const me = made.people.get(who.journey); return me && made.sessions ? { style: made.sessions, token: me.token, ...(sessionCookie(made.sessions, me.token, secret) ?? {}) } : null; };
    return { kind: found.kind, orm: found.orm, tables: migrations.length ? "migrations" : "push", url, neon: neon?.url ?? null, env: Object.fromEntries(Object.entries(all).filter(([name, value]) => value === url || name in extra)), people: made.people, rows: made.rows, sessions: made.sessions, cookie, said, close };
  } catch (error) { await close(); throw error; }
}

// Where the copy's database is said to be in the Dev panel and the log
export const databaseWords = (made) => (made ? `its own ${made.kind === "postgres" ? "Postgres" : "SQLite"} database${made.neon ? ", reached through a stand-in for Neon’s driver" : ""}, tables from its ${made.tables}, ${made.rows} row${made.rows === 1 ? "" : "s"}${made.sessions ? `, sessions for ${made.sessions}` : ""}${made.said.length ? ` (${made.said.join("; ")})` : ""}` : null);
