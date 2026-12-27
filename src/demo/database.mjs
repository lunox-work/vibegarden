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
// - each of them a member of one organization, team or workspace where a
//   table joins people to one (its foreign keys say so), the one the app's
//   own seed made where it has a seed that writes only here (run in a copy
//   alone), else one made up; a session that names its group of the moment
//   names that one
// - Postgres is PGlite, in this process and in memory, served on a free port
//   so the app's own driver connects (pg, postgres, Prisma, Drizzle); SQLite
//   is a new file in the copy's private folder. Either is gone with the copy
//
// samples: a few rows more in each table that belongs to a person or to what
// they are a member of (sampleRows), so a list has something in it. The app's
// own server reads them, so what a page is given has the shape it expects.
// Without it lists stay empty, as for a page that breaks on one.
// Spec: docs/specs/2026-12-18-sign-in-that-holds-design.md (D2, F4)
// and docs/specs/2026-12-28-copy-rows-design.md
import { createHmac } from "node:crypto";
import { mkdir, readFile } from "node:fs/promises";
import { join, posix } from "node:path";
import { optionalImport, runQuietly, whyStopped } from "../optional.mjs";
import { freePort } from "../util.mjs";
import { DEMO_EMAIL, DEMO_ID, demoId, demoPerson, demoValue, demoWho, varied } from "./account.mjs";
import { NEON, serveNeon, standInNeon } from "./neon.mjs";
import { camel, snake } from "./shapes.mjs";
import { WHO } from "./supabase.mjs";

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
      const [cols, enums, unique, keys, checks] = await Promise.all([
        db.query("select table_name, column_name, data_type, udt_name, is_nullable, column_default, is_identity, character_maximum_length as longest from information_schema.columns where table_schema = 'public' and is_generated = 'NEVER' order by table_name, ordinal_position"),
        db.query("select t.typname, e.enumlabel from pg_type t join pg_enum e on e.enumtypid = t.oid order by t.typname, e.enumsortorder"),
        db.query("select t.relname as table_name, a.attname as column_name, i.indisprimary as primary, array_length(i.indkey, 1) as parts from pg_index i join pg_class t on t.oid = i.indrelid join pg_namespace n on n.oid = t.relnamespace join pg_attribute a on a.attrelid = t.oid and a.attnum = any(i.indkey) where n.nspname = 'public' and i.indisunique"),
        // Foreign keys of one column: what each refers to
        db.query("select t.relname as table_name, a.attname as column_name, r.relname as ref_table, ra.attname as ref_column from pg_constraint c join pg_class t on t.oid = c.conrelid join pg_namespace n on n.oid = t.relnamespace join pg_class r on r.oid = c.confrelid join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1] join pg_attribute ra on ra.attrelid = c.confrelid and ra.attnum = c.confkey[1] where c.contype = 'f' and n.nspname = 'public' and array_length(c.conkey, 1) = 1"),
        // A text column held to a few values by a check, not an enum
        db.query("select t.relname as table_name, a.attname as column_name, pg_get_constraintdef(c.oid) as said from pg_constraint c join pg_class t on t.oid = c.conrelid join pg_namespace n on n.oid = t.relnamespace join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1] where c.contype = 'c' and n.nspname = 'public' and array_length(c.conkey, 1) = 1"),
      ]);
      const labels = new Map();
      for (const { typname, enumlabel } of enums.rows) (labels.get(typname) ?? labels.set(typname, []).get(typname)).push(enumlabel);
      const tables = new Map();
      for (const c of cols.rows) {
        const table = tables.get(c.table_name) ?? tables.set(c.table_name, { name: c.table_name, columns: [] }).get(c.table_name);
        const of = (udt, type) => (labels.has(udt) ? { t: "string", values: labels.get(udt), db: "enum" } : /^(?:integer|bigint|smallint|numeric|real|double precision|int[248]|float[48])$/.test(type) ? { t: "number", db: "number" } : /^bool/.test(type) ? { t: "boolean", db: "boolean" } : /^time (?!stamp)|^timetz$|^time$/.test(type) ? { t: "date", db: "time" } : /^(?:timestamp|date|time)/.test(type) ? { t: "date", db: "date" } : /^jsonb?$/.test(type) ? { t: "json", db: "json" } : type === "uuid" ? { t: "string", db: "uuid" } : type === "bytea" ? { t: "unknown", db: "bytes" } : { t: "string", db: "text" });
        const type = c.data_type === "ARRAY" ? { t: "array", of: of(c.udt_name.replace(/^_/, ""), c.udt_name.replace(/^_/, "")), db: "array" } : of(c.udt_name, c.data_type === "USER-DEFINED" ? c.udt_name : c.data_type);
        table.columns.push({ name: c.column_name, type, nullable: c.is_nullable === "YES", defaulted: c.column_default !== null || c.is_identity === "YES", ...(c.longest ? { longest: c.longest } : {}) });
      }
      for (const u of unique.rows) {
        const column = tables.get(u.table_name)?.columns.find((c) => c.name === u.column_name);
        if (column && u.parts === 1) Object.assign(column, { unique: true, ...(u.primary ? { primary: true } : {}) });
        // One of several that no two rows may share all of
        else if (column && !u.primary) column.shared = true;
      }
      for (const k of keys.rows) {
        const column = tables.get(k.table_name)?.columns.find((c) => c.name === k.column_name);
        if (column) column.ref = { table: k.ref_table, column: k.ref_column };
      }
      for (const c of checks.rows) {
        const column = tables.get(c.table_name)?.columns.find((x) => x.name === c.column_name), values = /= ANY|\bIN\b/i.test(c.said) ? [...c.said.matchAll(/'((?:[^']|'')*)'/g)].map((m) => m[1].replaceAll("''", "'")) : [];
        if (column?.type.t === "string" && !column.type.values && values.length) column.allowed = values;
      }
      return [...tables.values()];
    },
    // The row as the database made it
    async insert(table, row) {
      const names = Object.keys(row), column = (n) => table.columns.find((c) => c.name === n);
      const values = names.map((n) => toPostgres(row[n], column(n).type));
      const into = names.length ? `(${names.map(q).join(", ")}) values (${names.map((n, i) => `$${i + 1}${column(n).type.db === "json" ? "::jsonb" : ""}`).join(", ")})` : "default values";
      return (await db.query(`insert into ${q(table.name)} ${into} returning *`, values)).rows[0] ?? null;
    },
    first: async (table) => (await db.query(`select * from ${q(table.name)} limit 1`)).rows[0] ?? null,
    some: async (table, n) => (await db.query(`select * from ${q(table.name)} limit ${n}`)).rows,
    most: async (table, column) => (await db.query(`select max(${q(column)}) as n from ${q(table.name)}`)).rows[0]?.n ?? null,
    async update(table, set, where) {
      const names = Object.keys(set), column = (n) => table.columns.find((c) => c.name === n), keys = Object.keys(where);
      const values = [...names.map((n) => toPostgres(set[n], column(n).type)), ...keys.map((k) => where[k])];
      await db.query(`update ${q(table.name)} set ${names.map((n, i) => `${q(n)} = $${i + 1}`).join(", ")} where ${keys.map((k, i) => `${q(k)} = $${names.length + i + 1}`).join(" and ")}`, values);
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
      for (const { name, sql } of db.prepare("select name, sql from sqlite_master where type = 'table' and name not like 'sqlite_%' and name not like '\\_%' escape '\\' order by name").all()) {
        const unique = new Set(), shared = new Set();
        for (const index of db.prepare(`pragma index_list(${q(name)})`).all()) {
          if (!index.unique) continue;
          const parts = db.prepare(`pragma index_info(${q(index.name)})`).all();
          if (parts.length === 1) unique.add(parts[0].name);
          else if (index.origin !== "pk") for (const part of parts) shared.add(part.name);
        }
        const columns = db.prepare(`pragma table_info(${q(name)})`).all().map((c) => {
          const raw = String(c.type ?? "").toUpperCase(), key = snake(c.name);
          const type = /BOOL/.test(raw) ? { t: "boolean", db: "flag" } : /DATE|TIME/.test(raw) ? { t: "date", db: "ms" } : /INT/.test(raw) && /(?:_at|_on|^expires|^date)$|^expires/.test(key) ? { t: "date", db: "seconds" } : /INT/.test(raw) && /^(?:is|has|can)_|(?:verified|enabled|active|completed|onboarded|banned|admin)$/.test(key) ? { t: "boolean", db: "flag" } : /INT|REAL|NUM|DEC|FLOA|DOUB/.test(raw) ? { t: "number", db: "number" } : /BLOB/.test(raw) ? { t: "unknown", db: "bytes" } : /JSON/.test(raw) ? { t: "json", db: "json" } : { t: "string", db: "text" };
          return { name: c.name, type, nullable: !c.notnull && !c.pk, defaulted: c.dflt_value !== null, ...(c.pk || unique.has(c.name) ? { unique: true } : shared.has(c.name) ? { shared: true } : {}), ...(c.pk ? { primary: true } : {}) };
        });
        // A text column held to a few values: check (status in ('open', 'done'))
        for (const m of String(sql ?? "").matchAll(/\bcheck\s*\(\s*["`[]?(\w+)["`\]]?\s+in\s*\(([^)]*)\)/gi)) { const column = columns.find((c) => c.name.toLowerCase() === m[1].toLowerCase()), values = [...m[2].matchAll(/'((?:[^']|'')*)'/g)].map((v) => v[1].replaceAll("''", "'")); if (column?.type.t === "string" && values.length) column.allowed = values; }
        out.push({ name, columns });
        // Foreign keys of one column; one that names no column refers to the primary key
        const keys = db.prepare(`pragma foreign_key_list(${q(name)})`).all(), parts = new Map();
        for (const k of keys) parts.set(k.id, (parts.get(k.id) ?? 0) + 1);
        for (const k of keys.filter((k) => parts.get(k.id) === 1)) { const column = columns.find((c) => c.name === k.from); if (column) column.ref = { table: k.table, column: k.to ?? null }; }
      }
      for (const t of out) for (const c of t.columns) if (c.ref && !c.ref.column) c.ref.column = out.find((o) => o.name === c.ref.table)?.columns.find((o) => o.primary)?.name ?? "id";
      return out;
    },
    async insert(table, row) {
      const names = Object.keys(row), column = (n) => table.columns.find((c) => c.name === n);
      const into = names.length ? `(${names.map(q).join(", ")}) values (${names.map(() => "?").join(", ")})` : "default values";
      const made = db.prepare(`insert into ${q(table.name)} ${into} returning *`).get(...names.map((n) => toSqlite(row[n], column(n).type)));
      return made ? { ...made } : null;
    },
    first: async (table) => { const row = db.prepare(`select * from ${q(table.name)} limit 1`).get(); return row ? { ...row } : null; },
    some: async (table, n) => db.prepare(`select * from ${q(table.name)} limit ${n}`).all().map((row) => ({ ...row })),
    most: async (table, column) => db.prepare(`select max(${q(column)}) as n from ${q(table.name)}`).get()?.n ?? null,
    async update(table, set, where) {
      const names = Object.keys(set), column = (n) => table.columns.find((c) => c.name === n), keys = Object.keys(where);
      db.prepare(`update ${q(table.name)} set ${names.map((n) => `${q(n)} = ?`).join(", ")} where ${keys.map((k) => `${q(k)} = ?`).join(" and ")}`).run(...names.map((n) => toSqlite(set[n], column(n).type)), ...keys.map((k) => where[k]));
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
// A table's name without the prefix every table of the app's has
// (Drizzle's pgTableCreator: app_user, app_session), set by unprefixed
const nameOf = (t) => t.base ?? t.name;
const isPeople = (t) => PEOPLE.test(nameOf(t)) && (/^accounts?$/i.test(nameOf(t)) ? t.columns.some((c) => EMAIL.test(c.name)) : t.columns.some((c) => EMAIL.test(c.name) || /^(?:name|user_?name|full_?name|display_?name|role)$/i.test(c.name) || USER_REF.test(c.name)));
// The column a table's rows are found by for a person
const refOf = (t) => t.columns.find((c) => USER_REF.test(c.name) && c.unique) ?? null;

// The table of people the others refer to a person by
const peopleTable = (tables) => tables.find((t) => /^(?:users?|app_?users?)$/i.test(nameOf(t))) ?? tables.find(isPeople) ?? null;
const keyOf = (table) => table?.columns.find((c) => c.primary) ?? table?.columns.find((c) => c.name === "id") ?? null;

// Who each journey is in the database: { journey → { id, email, token } }.
// The first who runs nothing has the demo login's own id and address, as in
// the browser; each other one of their own. Ids are numbers where the
// people's table counts them, after any it has already (start: the largest)
export function peopleOf(whos, tables, start = 0) {
  const users = peopleTable(tables), id = keyOf(users);
  const counted = id?.type.t === "number", plain = whos.find((w) => !w.admin) ?? whos[0];
  const order = [plain, ...whos.filter((w) => w !== plain)];
  return new Map(order.map((who, i) => [who.journey, {
    id: counted ? start + i + 1 : who === plain ? DEMO_ID : demoId(`person ${who.journey}`),
    email: who === plain ? DEMO_EMAIL : `${who.journey.replace(/[^\w-]/g, "")}.${DEMO_EMAIL}`,
    token: `vibegarden-demo-session-${who.journey.replace(/[^\w-]/g, "")}`,
  }]));
}

// What a column of a person's row is: theirs where the code names it, made
// up by its name and type where it must have one, else left to the database
function valueOf(column, { who, me, person, shapes, table, first, users }) {
  const key = snake(column.name);
  if (column.primary && (users || (column.name === "id" && PEOPLE.test(nameOf(table)) && !refOf(table)))) return me.id;
  if (USER_REF.test(column.name) && (!users || /^user_?id$/i.test(column.name))) return me.id;
  if (EMAIL.test(column.name)) return me.email;
  // One that may lead nowhere does: a made-up id of a plan or a team no
  // table holds is refused, and the whole person with it
  if (column.ref && column.nullable) return null;
  const told = [column.name, camel(column.name), key].map((n) => person[n]).find((v) => v !== undefined && v !== null);
  let value = told !== undefined && (column.type.t !== "string" || typeof told !== "object") ? told : demoValue(column.name, column.type, who, shapes);
  if (column.type.values?.length && !column.type.values.includes(value)) value = demoValue(column.name, column.type, who, shapes);
  // An hour of the day alone
  if (column.type.db === "time") return column.nullable ? null : /(?:^|_)(?:end|until|clos\w*|to)(?:_|$)/.test(key) ? "17:00:00" : "09:00:00";
  if (column.type.t === "date" && typeof value !== "string") value = value === null ? null : /expir|until|ends?$/.test(key) ? FUTURE : PAST;
  if (column.type.t === "string" && typeof value !== "string" && value !== null && value !== undefined) value = column.type.db === "uuid" ? null : typeof value === "object" ? null : String(value);
  if (column.type.db === "uuid" && typeof value === "string" && !/^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(value)) value = demoId(`${table.name}.${column.name}`);
  if ((value === null || value === undefined) && !column.nullable && !column.defaulted) value = column.type.t === "number" ? 0 : column.type.t === "boolean" ? false : column.type.t === "date" ? PAST : column.type.t === "json" ? {} : column.type.t === "array" ? [] : column.type.db === "uuid" ? demoId(`${table.name}.${column.name}`) : "Example";
  if (typeof value === "string" && column.longest && value.length > column.longest) value = value.slice(0, column.longest);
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
// Where at least half the tables share a prefix that a table of people
// has before its own name (app_user), each is read without it
export function unprefixed(tables) {
  const prefixes = new Set(tables.map((t) => /^([a-z][a-z0-9]*_)/i.exec(t.name)?.[1]).filter(Boolean));
  const prefix = [...prefixes].find((p) => tables.some((t) => new RegExp(`^${p}users?$`, "i").test(t.name)) && tables.filter((t) => t.name.startsWith(p)).length * 2 >= tables.length);
  if (prefix) for (const t of tables) if (t.name.startsWith(prefix) && t.name.length > prefix.length) t.base = t.name.slice(prefix.length);
  return tables;
}

// ---- What a person belongs to ----
// An organisation, team or workspace: what an app sends a signed-in person
// to make first (/onboarding) where they belong to none
const GROUP = /^(?:organi[sz]ations?|orgs?|teams?|workspaces?|tenants?|compan(?:y|ies)|households?|famil(?:y|ies)|business(?:es)?)$/;
// And these, only where the table that joins a person to one says it is a
// membership: else a like or a bookmark would be one
const LOOSE_GROUP = /^(?:projects?|groups?|spaces?|clubs?|communit(?:y|ies)|stores?|shops?|accounts?|boards?|class(?:es|rooms?)?|courses?|schools?|leagues?)$/;
const MEMBERSHIP = /(?:^|_)(?:members?|memberships?|users?|collaborators?|participants?|seats?|staff|employees?|enrol?ments?)$|^(?:users?|members?)_/;
// A session's or a person's group of the moment: activeOrganizationId
const ACTIVE = /^(?:active|current|selected|default|last)_(\w+?)_id$/;
const singular = (name) => snake(name).replace(/ies$/, "y").replace(/(?:ss|ch|sh|x)es$/, (m) => m.slice(0, -2)).replace(/s$/, "");
const isGroup = (group, by = null) => GROUP.test(snake(nameOf(group))) || (!!by && LOOSE_GROUP.test(snake(nameOf(group))) && MEMBERSHIP.test(snake(nameOf(by))));

// The tables that join a person to one row of a group, by their foreign
// keys alone: one to the people's table in a column named for a person, one
// to a group, and nothing else it must refer to. [{ table, mine, column, group }]
export function membershipsOf(tables, people = peopleTable(tables)) {
  if (!people) return [];
  const out = [];
  for (const table of tables) {
    if (table === people || SESSIONS.test(nameOf(table))) continue;
    const refs = table.columns.filter((c) => c.ref);
    const mine = refs.filter((c) => c.ref.table === people.name && USER_REF.test(c.name)), others = refs.filter((c) => c.ref.table !== people.name && c.ref.table !== table.name);
    if (mine.length !== 1 || others.length !== 1) continue;
    const group = tables.find((t) => t.name === others[0].ref.table);
    if (!group || SESSIONS.test(nameOf(group)) || !isGroup(group, table)) continue;
    if (refs.some((c) => c !== mine[0] && c !== others[0] && !c.nullable && !c.defaulted)) continue;
    out.push({ table, mine: mine[0], column: others[0], group });
  }
  return out;
}

// One row of each group, shared by every made-up person: the first the
// database has already (its migrations' or the app's seed's), else one made
// up, with what it must refer to made first and the first person as its
// owner. make(group) gives the value its rows are referred to by, or null
function groupsOf(driver, tables, { people, owner, who, shapes, said }) {
  const made = new Map();
  const valueFor = (group, column) => {
    if (column.primary) return column.defaulted ? undefined : column.type.t === "number" ? 1 : column.type.db === "uuid" || column.type.t === "string" ? demoId(`group ${group.name}`) : undefined;
    return valueOf(column, { who, me: owner, person: {}, shapes, table: group, first: true, users: false });
  };
  const make = async (group, depth = 0) => {
    if (made.has(group.name)) return made.get(group.name);
    const key = keyOf(group);
    if (!key) return null;
    let row = await driver.first(group).catch(() => null);
    if (!row) {
      const fresh = {};
      for (const column of group.columns) {
        let value;
        if (column.ref?.table === people?.name) value = owner.id;
        else if (column.ref) {
          const to = tables.find((t) => t.name === column.ref.table);
          value = to && to !== group && depth < 3 && isGroup(to) ? await make(to, depth + 1) : null;
          if (value === null && !column.nullable && !column.defaulted) return null;
        } else value = valueFor(group, column);
        if (value === undefined || (value === null && column.nullable)) continue;
        fresh[column.name] = value;
      }
      try { row = await driver.insert(group, fresh); } catch (error) { said.push(`${group.name}: ${String(error.message).split("\n")[0]}`); return null; }
    }
    const id = row?.[key.name] ?? null;
    if (id !== null) made.set(group.name, id);
    return id;
  };
  return { make, made };
}

function sessionRow(table, { me, style, joined = new Map() }) {
  const row = {};
  for (const column of table.columns) {
    const key = snake(column.name), active = ACTIVE.exec(key)?.[1];
    let value;
    // The group they were made a member of, where the session names one
    const group = [...joined.keys()].find((g) => column.ref?.table === g.name || (active && singular(nameOf(g)) === active));
    if (group) value = joined.get(group);
    else if (/^(?:session_?token|token)$/.test(key)) value = me.token;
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

// ---- Sample rows ----
// How many of each thing a list shows
const SAMPLES = 3;
// Tables never given any, beside those of who may do what (WHO): what signs
// a person in, what they pay by, their settings, what reaches another
// service, and the database's own
const NEVER_SAMPLED = /token|verif|password|credential|passkey|authenticator|two_?factor|totp|otp|secret|api_?key|oauth|subscription|billing|payment_method|setting|preference|config|feature_flag|quota|usage|rate_limit|migration|cache|queue|cron|webhook|integration|connect(?:ion|or)|push_|^(?:plans?|prices?|locks?)$/;
// A column no made-up value belongs in: a table that must have one is left out
const SEALED = /secret|password|(?:access|refresh|api|private)_?(?:token|key)|encrypted|hash$|^provider_?account_?id$/;
// A person named for something done to the row: nobody, where that may be
const UNDONE = /delet|archiv|bann|block|reject|cancel|revok|approv|review|assign/;
const PICTURE = /avatar|image|photo|picture|logo|banner|cover|thumbnail/, ADDRESS = /(?:^|_)(?:url|website|link|href)$/, SLUG = /^(?:slug|handle|key|code|user_?name)$/;
const DRAWN = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg'/%3E";
const needed = (column) => !column.nullable && !column.defaulted;

// What each column of a table leads to: a foreign key, or a column named for
// a table (project_id) where the app declares no keys. [{ column, to, at }]
function linksOf(table, tables, users) {
  return table.columns.flatMap((column) => {
    if (column.ref) { const to = tables.find((t) => t.name === column.ref.table); return to ? [{ column, to, at: column.ref.column }] : []; }
    if (column.primary) return [];
    const of = /^(\w+)_id$/.exec(snake(column.name))?.[1];
    const to = !of ? null : users && USER_REF.test(column.name) ? users : tables.find((t) => t !== table && singular(nameOf(t)) === of) ?? null, key = keyOf(to);
    return key && key.type.t === column.type.t ? [{ column, to, at: key.name }] : [];
  });
}

// A few rows in each table that belongs to a person or to a group they are
// in, and in those that belong to such a table, so an app's lists have
// something in them. What a row must refer to is given rows too. By each
// table's own name and columns alone, never the hour or chance: a version
// before a change and the one after have the same rows, and differ only in
// what the change did. people: each person's rows by table; groups: groupsOf's;
// skip: tables filled already. Gives how many rows went in
async function sampleRows(driver, tables, { whos, people, users, inserted, groups, skip, shapes, said }) {
  const links = new Map(tables.map((t) => [t, linksOf(t, tables, users)])), person = (l) => l.to === users || inserted.has(l.to), group = (l) => !person(l) && isGroup(l.to) || groups.made.has(l.to.name);
  const out = new Set(skip), leave = (t) => { chosen.delete(t); out.add(t); };
  const barred = (t) => out.has(t) || t === users || SESSIONS.test(nameOf(t)) || isGroup(t) || groups.made.has(t.name) || WHO.test(snake(nameOf(t))) || NEVER_SAMPLED.test(snake(nameOf(t)))
    || t.columns.some((c) => needed(c) && (c.type.db === "bytes" || SEALED.test(snake(c.name))))
    // One person and another (a follow, a message): never someone with themselves
    || links.get(t).filter((l) => person(l) && needed(l.column)).length > 1;
  const chosen = new Set();
  for (let more = true; more;) {
    more = false;
    for (const t of tables) if (!chosen.has(t) && !barred(t) && links.get(t).some((l) => person(l) || group(l) || (chosen.has(l.to) && l.to !== t))) { chosen.add(t); more = true; }
  }
  // What they must refer to, or else they can't be
  for (let again = true; again;) {
    again = false;
    for (const t of [...chosen]) for (const l of links.get(t)) {
      if (!needed(l.column) || person(l) || group(l) || chosen.has(l.to)) continue;
      if (l.to === t || barred(l.to)) leave(t); else chosen.add(l.to);
      again = true;
      break;
    }
  }
  // table → who (null: everyone's) → its rows
  const made = new Map(), first = whos[0], of = (table, who) => made.get(table)?.get(who) ?? made.get(table)?.get(null) ?? [];
  // The tables a whole group sees at once: three for the first of them and one
  // for each other, numbered on, so its list says no name twice
  const common = new Set();
  let count = 0;
  async function fill(table) {
    const theirs = links.get(table), own = theirs.some((l) => person(l) || (made.get(l.to) && !made.get(l.to).has(null))), rows = new Map();
    made.set(table, rows);
    if (theirs.some((l) => group(l) || (common.has(l.to) && !made.get(l.to).has(null)))) common.add(table);
    // The app's seed or migrations filled it, and it is nobody's: those are its rows
    const had = own ? [] : await driver.some(table, SAMPLES).catch(() => []);
    if (had.length) { rows.set(null, had); return; }
    const what = singular(nameOf(table)).replace(/_/g, " "), key = keyOf(table);
    const from = key?.type.t === "number" && !key.defaulted ? Number(await driver.most(table, key.name).catch(() => 0) ?? 0) || 0 : 0;
    for (const [w, who] of (own ? whos : [first]).entries()) {
      const mine = [], me = people.get(who.journey);
      rows.set(own ? who : null, mine);
      const all = common.has(table);
      for (let n = 0; n < (all && w ? 1 : SAMPLES); n++) {
        const row = {}, nth = all && w ? SAMPLES + w - 1 : w * SAMPLES + n, number = all ? nth : n, fit = (text, column) => (column.longest ? text.slice(-column.longest) : text);
        let whole = true;
        for (const column of table.columns) {
          const link = theirs.find((l) => l.column === column), name = snake(column.name);
          let value;
          if (link) {
            if (link.to === table || (column.nullable && UNDONE.test(name))) value = null;
            else if (person(link)) value = inserted.get(link.to)?.get(who.journey)?.[link.at] ?? (link.to === users ? me.id : null);
            else if (group(link)) value = await groups.make(link.to);
            else { const held = of(link.to, who); value = held.length ? held[n % held.length][link.at] ?? null : null; }
            if (value === null && needed(column)) whole = false;
            if (value === null && !column.nullable) continue;
          } else if (column.primary) {
            if (column.type.t === "number") { if (column.defaulted) continue; value = from + nth + 1; }
            else value = fit(demoId(`${nameOf(table)} ${who.journey} ${n + 1}`), column);
          } else if (column.type.db === "bytes" || (column.defaulted && ["json", "array", "boolean"].includes(column.type.t))) continue;
          else {
            const type = column.allowed ? { ...column.type, values: column.allowed } : column.type;
            value = valueOf({ ...column, type, unique: false }, { who, me, person: {}, shapes, table, first: true, users: false });
            if (value === null || value === undefined) { if (column.defaulted && column.type.t !== "date") continue; if (column.nullable) continue; }
            if (type.t === "string" && !type.values && type.db !== "uuid" && value === "Example" && PICTURE.test(name)) value = DRAWN;
            else if (type.t === "string" && !type.values && value === "Example" && ADDRESS.test(name)) value = "https://example.com";
            else if (type.t === "string" && !type.values && type.db !== "uuid" && SLUG.test(name) && !shapes?.compared?.has(name)) value = `sample-${what.replace(/ /g, "-")}-${number + 1}`;
            else value = varied(column.name, type, value, number, what, shapes);
            // One each, where no two rows may have the same
            if ((column.unique || column.shared) && nth && type.t !== "date") value = type.t === "number" ? Number(value) + nth : type.db === "uuid" ? demoId(`${nameOf(table)}.${column.name} ${nth}`) : type.t === "string" && !type.values && !new RegExp(`[ -]${nth + 1}$|\\D${nth + 1}@`).test(value) ? `${value}-${nth + 1}` : value;
            if (typeof value === "string" && column.longest && value.length > column.longest) value = column.unique || column.shared ? fit(value, column) : value.slice(0, column.longest);
          }
          if (value === undefined) continue;
          row[column.name] = value;
        }
        if (!whole) break;
        try { mine.push((await driver.insert(table, row)) ?? row); count++; } catch (error) { said.push(`${table.name}: ${String(error.message).split("\n")[0]}`); break; }
      }
    }
  }
  // What a row refers to first; where two refer to each other, what it must
  const waiting = [...chosen].sort((a, b) => (a.name < b.name ? -1 : 1)), ready = (t, all) => links.get(t).every((l) => l.to === t || !chosen.has(l.to) || made.has(l.to) || (!all && !needed(l.column)));
  while (waiting.length) {
    const next = waiting.find((t) => ready(t, true)) ?? waiting.find((t) => ready(t, false));
    if (!next) break;
    waiting.splice(waiting.indexOf(next), 1);
    await fill(next);
  }
  return count;
}

// Fills the database: { people, rows, sessions, groups, said } where said
// lists what didn't go in and groups names those the people were made
// members of. samples: with sample rows, sampled how many
export async function furnishRows(driver, { whos, shapes, style, samples = false }) {
  const tables = unprefixed(await driver.tables()), said = [], users = peopleTable(tables), id = keyOf(users);
  // After the people it has already, where it counts them (an app's seed)
  const start = id?.type.t === "number" ? Number(await driver.most?.(users, id.name).catch(() => 0) ?? 0) || 0 : 0;
  const people = peopleOf(whos, tables, start);
  // table → journey → the row made for that person
  const inserted = new Map(), keep = (table, who, row) => (inserted.get(table) ?? inserted.set(table, new Map()).get(table)).set(who.journey, row);
  let rows = 0, sessions = 0;
  const first = whos.find((w) => people.get(w.journey).id === DEMO_ID || people.get(w.journey).id === start + 1)?.journey;
  const memberships = membershipsOf(tables, users), joining = new Set(memberships.map((m) => m.table));
  const plain = whos.find((w) => w.journey === first) ?? whos[0];
  const groups = groupsOf(driver, tables, { people: users, owner: people.get(plain.journey), who: plain, shapes, said });
  // A person's own column that must name a group: one made first
  const theirGroups = async (table, row) => {
    for (const column of table.columns) {
      if (!column.ref || column.nullable || column.defaulted || column.ref.table === table.name) continue;
      const group = tables.find((t) => t.name === column.ref.table);
      if (group && isGroup(group)) { const value = await groups.make(group); if (value !== null) row[column.name] = value; }
    }
    return row;
  };
  // People first, then what refers to them, each tried again once where it
  // needed another table's row
  const theirs = tables.filter((t) => !SESSIONS.test(nameOf(t)) && !joining.has(t) && (isPeople(t) || refOf(t)));
  const order = theirs.sort((a, b) => Number(!/^(?:users?|app_?users?)$/i.test(a.name)) - Number(!/^(?:users?|app_?users?)$/i.test(b.name)) || (a.name < b.name ? -1 : 1));
  let left = order.flatMap((table) => whos.map((who) => ({ table, who })));
  for (let round = 0; left.length && round < 3; round++) {
    const again = [];
    for (const { table, who } of left) {
      const me = people.get(who.journey), person = { ...demoPerson(who, shapes), id: me.id, email: me.email };
      const users = table === order[0] && /^(?:users?|app_?users?)$/i.test(nameOf(table));
      try { keep(table, who, await driver.insert(table, await theirGroups(table, personRow(table, { who, me, person, shapes, table, first: who.journey === first, users })))); rows++; } catch (error) { again.push({ table, who, error }); }
    }
    if (again.length === left.length) { for (const { table, error } of again) said.push(`${table.name}: ${String(error.message).split("\n")[0]}`); break; }
    left = again;
  }
  // Each person a member of one row of each group, which the app would
  // otherwise send them to make first
  const joined = new Map();
  for (const m of memberships) {
    const value = await groups.make(m.group);
    if (value === null) { said.push(`${m.table.name}: no ${m.group.name} to join`); continue; }
    const key = keyOf(m.table), most = key?.type.t === "number" && !key.defaulted && key !== m.mine && key !== m.column ? Number(await driver.most(m.table, key.name).catch(() => 0) ?? 0) || 0 : 0;
    for (const [i, who] of whos.entries()) {
      const me = people.get(who.journey), person = { ...demoPerson(who, shapes), id: me.id, email: me.email };
      const row = personRow(m.table, { who, me, person, shapes, table: m.table, first: who.journey === first, users: false });
      row[m.mine.name] = me.id;
      row[m.column.name] = value;
      // Its own key is its own, not the person's
      if (key && key !== m.mine && key !== m.column) { if (key.defaulted) delete row[key.name]; else row[key.name] = key.type.t === "number" ? most + i + 1 : demoId(`${m.table.name} ${who.journey}`); }
      try { await driver.insert(m.table, row); rows++; joined.set(m.group, value); } catch (error) { said.push(`${m.table.name}: ${String(error.message).split("\n")[0]}`); }
    }
  }
  // A person's own column naming a group of the moment (currentTeamId)
  if (users) for (const column of users.columns.filter((c) => c.nullable && c.ref && c.ref.table !== users.name)) {
    const group = tables.find((t) => t.name === column.ref.table);
    if (!group || !isGroup(group) || (memberships.some((m) => m.group === group) && !joined.has(group))) continue;
    const value = await groups.make(group);
    if (value === null) continue;
    for (const who of whos) await driver.update(users, { [column.name]: value }, { [keyOf(users).name]: people.get(who.journey).id }).catch((error) => said.push(`${users.name}: ${String(error.message).split("\n")[0]}`));
    joined.set(group, value);
  }
  const session = style && tables.find((t) => SESSIONS.test(nameOf(t)) && t.columns.some((c) => USER_REF.test(c.name)));
  if (session) for (const who of whos) {
    try { await driver.insert(session, sessionRow(session, { me: people.get(who.journey), style, joined })); sessions++; } catch (error) { said.push(`${session.name}: ${String(error.message).split("\n")[0]}`); }
  }
  // Everyone's own rows last, once there are people and groups for them
  const sampled = samples ? await sampleRows(driver, tables, { whos: [plain, ...whos.filter((w) => w !== plain)], people, users, inserted, groups, skip: new Set([...theirs, ...joining]), shapes, said }) : 0;
  return { people, rows, sampled, sessions: sessions ? style : null, groups: [...joined.keys()].map(nameOf), said: [...new Set(said)] };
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

// ---- The app's own seed ----
// How long the app's own seed may take
const SEED_MS = 45_000;
const SEED_SCRIPT = /^(?:db[:_-])?seed$|^(?:db[:_-])?seed[:_-](?:dev|local|db|data|database)$|^(?:prisma|drizzle|database)[:_-]seed$/;
// A seed that reaches anything but the copy's own database isn't run: a
// tool for another service, or one that resets more than tables
const ELSEWHERE = /\b(?:docker|podman|supabase|psql|mysql|mongosh?|curl|wget|ssh|scp|rsync|vercel|netlify|neonctl|turso|railway|flyctl|heroku|aws|gcloud|az|firebase|wrangler|open)\b/;
// A database's address written in the code, not read from a setting: a seed
// could write there, wherever the copy's settings point
const WRITTEN_ADDRESS = /\b(?:postgres(?:ql)?|mysql|mariadb|mongodb(?:\+srv)?|rediss?):\/\/[^\s"'`]+/;

// The command the app seeds its database with, from its package's scripts
// or Prisma's own setting: { command, from } or { none: why }
export async function seedOf(ctx, sources = []) {
  const pkg = JSON.parse(await ctx.read("package.json").catch(() => null) ?? "{}") ?? {}, scripts = pkg.scripts ?? {};
  const name = Object.keys(scripts).filter((n) => SEED_SCRIPT.test(n)).sort((a, b) => a.length - b.length)[0];
  const config = (ctx.files ?? []).find((f) => /^(?:prisma\/)?prisma\.config\.[cm]?[jt]s$/.test(f));
  const prisma = pkg.prisma?.seed ?? (config ? /\bseed\s*:\s*["'`]([^"'`]+)["'`]/.exec((await ctx.read(config)) ?? "")?.[1] : null);
  const command = name ? scripts[name] : prisma, from = name ? `its ${name} script` : prisma ? "Prisma’s seed" : null;
  if (!command) return { none: "it has no seed script" };
  if (process.platform === "win32") return { none: "seeds aren’t run on Windows" };
  if (ELSEWHERE.test(command)) return { none: `${from} reaches more than its database` };
  for (const file of sources) {
    for (const line of ((await ctx.read(file)) ?? "").split("\n")) if (WRITTEN_ADDRESS.test(line) && !/\benv\b/.test(line)) return { none: `its code names a database’s address (${file})` };
  }
  return { command, from };
}

// Runs the seed in the copy, against its own database, with its made-up
// settings and its own packages, nothing fetched. Gives what to say, or null
async function seed(found, { dir, env, ms = SEED_MS }) {
  const bin = join(dir, "node_modules", ".bin");
  const result = await runQuietly("/bin/sh", ["-c", found.command], { cwd: dir, env: { ...env, PATH: `${bin}:${env.PATH ?? process.env.PATH ?? ""}`, npm_config_offline: "true", npm_config_yes: "false", CI: "1", CHECKPOINT_DISABLE: "1", PRISMA_HIDE_UPDATE_MESSAGE: "1" }, timeoutMs: ms });
  if (result.code === 0) return null;
  return `${found.from}: ${result.timedOut ? `took longer than ${ms / 1000} s` : result.code === null ? "couldn’t start" : `exited with ${result.code}`}`;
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
// samples: with sample rows in its lists.
// copy: a private copy's own folder, where Neon's stand-in may be put and
// the app's seed run (never so for the app's own folder)
export async function makeDatabase({ dir, home, ctx, sources, shapes, journeys, env, secret, found = null, copy = false, samples = false, seedMs = SEED_MS }) {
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
    // In place before anything of the app's runs here, its seed among them
    if (neon && !(copy && await standInNeon(dir, neon.url).catch(() => false))) { neon.close(); neon = null; }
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
    // Its own seed first, where it has one that writes only here; the
    // made-up people then join what it made
    const seeding = copy ? await seedOf(ctx, sources) : { none: null };
    const seeded = seeding.command ? await seed(seeding, { dir, env: all, ms: seedMs }) : null;
    if (seeded) said.push(seeded);
    const made = await furnishRows(driver, { whos, shapes, style, samples });
    said.push(...made.said);
    const cookie = (who) => { const me = made.people.get(who.journey); return me && made.sessions ? { style: made.sessions, token: me.token, ...(sessionCookie(made.sessions, me.token, secret) ?? {}) } : null; };
    return { kind: found.kind, orm: found.orm, tables: migrations.length ? "migrations" : "push", seed: seeding.command && !seeded ? seeding.from : null, url, neon: neon?.url ?? null, env: Object.fromEntries(Object.entries(all).filter(([name, value]) => value === url || name in extra)), people: made.people, rows: made.rows, sampled: made.sampled, groups: made.groups, sessions: made.sessions, cookie, said, close };
  } catch (error) { await close(); throw error; }
}

// Where the copy's database is said to be in the Dev panel and the log
export const databaseWords = (made) => (made ? `its own ${made.kind === "postgres" ? "Postgres" : "SQLite"} database${made.neon ? ", reached through a stand-in for Neon’s driver" : ""}, tables from its ${made.tables}${made.seed ? `, rows from ${made.seed}` : ""}, ${made.rows} row${made.rows === 1 ? "" : "s"}${made.groups?.length ? ` with the made-up people members of one ${made.groups.join(" and one ")}` : ""}${made.sampled ? `, ${made.sampled} sample row${made.sampled === 1 ? "" : "s"}` : ""}${made.sessions ? `, sessions for ${made.sessions}` : ""}${made.said.length ? ` (${made.said.join("; ")})` : ""}` : null);
