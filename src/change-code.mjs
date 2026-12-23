// The rules a change made another (change-rules.mjs), each with the pages it
// is on: the changed files of both versions, read out of git with no folder
// made, and which pages reach each, from today's imports. A rule in code that
// many pages share, or behind a page, counts for every page that reaches it.
// Beside them, what its database migrations do (change-sql.mjs), read the
// same way, with the pages that use each table, function or file bucket.
// Spec: docs/specs/2026-12-16-named-changes-design.md,
// docs/specs/2026-12-18-sql-changes-design.md
import { execFile, spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { backendParts, pageParts } from "./behind.mjs";
import { constantsChanged, rulesReader } from "./change-rules.mjs";
import { isMigration, sqlLines } from "./change-sql.mjs";
import { importsReader, pageFiles, sharedFiles } from "./last-change.mjs";
import { resolveImport } from "./routes/imports.mjs";
import { isSource } from "./source-files.mjs";
import { sqlReader } from "./sql-read.mjs";
import { byText } from "./util.mjs";

// A change of more files than this is a rewrite, and its rules no news
const MAX_FILES = 400, MAX_USERS = 60;
// How rules are read: up by one when what is kept of a rule changes, so
// those kept before are read again (2: the code that holds each, and what it
// is on the page; 3: what its migrations do)
const READ = 3;
// What a change with migrations says where the SQL reader isn't installed
export const SQL_MISSING = "The database setup changed. It couldn’t be read here.";

// Many files of a version at once: path → its text, or null
export async function textsAt(repo, rev, paths) {
  const texts = await objectsAt(repo, paths.map((path) => `${rev}:${path}`));
  return new Map(paths.map((path) => [path, texts.get(`${rev}:${path}`) ?? null]));
}
// Many objects at once, each named as git cat-file is given it ("rev:path" or
// a blob's name): name → its text, or null
export async function objectsAt(repo, paths) {
  const texts = new Map(paths.map((path) => [path, null]));
  if (!paths.length) return texts;
  const bytes = await new Promise((done, fail) => {
    const git = spawn("git", ["-C", repo, "cat-file", "--batch"], { stdio: ["pipe", "pipe", "ignore"] }), chunks = [];
    git.stdout.on("data", (chunk) => chunks.push(chunk));
    git.on("error", fail);
    git.on("close", () => done(Buffer.concat(chunks)));
    git.stdin.on("error", () => {});
    git.stdin.end(paths.map((path) => `${path}\n`).join(""));
  });
  let at = 0;
  for (const path of paths) {
    const end = bytes.indexOf(10, at);
    if (end < 0) break;
    const head = / blob (\d+)$/.exec(bytes.toString("utf8", at, end));
    at = end + 1;
    if (!head) continue;
    texts.set(path, bytes.toString("utf8", at, at + Number(head[1])));
    at += Number(head[1]) + 1;
  }
  return texts;
}

// The migrations of a version: path in the repository → its blob's name.
// A version's own files are laid over its commit (null: removed)
const MIGRATION_FOLDERS = ["supabase/migrations", "prisma/migrations", "drizzle"];
async function migrationsAt(repo, version, prefix) {
  const listed = await new Promise((done) => {
    execFile("git", ["-C", repo, "ls-tree", "-r", "-z", version.rev, "--", ...MIGRATION_FOLDERS.map((f) => prefix + f)], { maxBuffer: 64 * 1024 * 1024 }, (error, stdout) => done(error ? "" : stdout));
  });
  const blobs = new Map();
  for (const row of listed.split("\0")) {
    const found = /^\d+ blob ([0-9a-f]+)\t(.+)$/.exec(row);
    if (found && isMigration(found[2].slice(prefix.length))) blobs.set(found[2], found[1]);
  }
  for (const [path, blob] of Object.entries(version.files ?? {})) {
    if (!path.startsWith(prefix) || !isMigration(path.slice(prefix.length))) continue;
    if (blob === null) blobs.delete(path);
    else blobs.set(path, blob);
  }
  return blobs;
}

// The tables, database functions and file buckets a file's code uses, as
// "table:x", "function:x", "bucket:x". The same calls src/behind.mjs ties
// pages to parts by, with buckets beside them
const USES = [
  ["table", /(?<!storage\s*)\.\s*from\s*(?:<[^>]*>)?\s*\(\s*["'`]([\w-]+)["'`]/g],
  ["function", /\.\s*rpc\s*(?:<[^>]*>)?\s*\(\s*["'`]([\w-]+)["'`]/g],
  ["bucket", /\bstorage\s*\.\s*from\s*\(\s*["'`]([\w-]+)["'`]/g],
];
const usesIn = (text) => USES.flatMap(([kind, re]) => [...text.matchAll(re)].map((m) => `${kind}:${m[1]}`));

// scan(): the scan of the app as it is now, or null. store: what is kept.
// sql: reads a migration into statements (src/sql-read.mjs)
export function createRules({ repo, app, out, store, scan = () => null, sql = sqlReader() }) {
  const prefix = app ? `${app.replace(/\/$/, "")}/` : "";
  // Once for each scan: which pages reach a file, who imports it, and what is
  // the app's own code and no tool's
  let reachOf = { ctx: null, made: null };
  function reach() {
    const now = scan();
    if (!now?.ctx) return Promise.resolve(null);
    if (reachOf.ctx !== now.ctx) reachOf = { ctx: now.ctx, made: work(now).catch(() => null) };
    return reachOf.made;
  }
  async function work(now) {
    const { ctx } = now, owned = await pageFiles(ctx, now.routes, now.app ? `${now.app}/` : "");
    const parts = await backendParts(ctx, owned.reached), calls = await pageParts(ctx, owned, parts), round = await sharedFiles(ctx, owned, parts);
    const pages = new Map(), add = (file, path) => (pages.get(file) ?? pages.set(file, new Set()).get(file)).add(path);
    for (const [path, { seen }] of owned.reach) for (const file of seen) add(file, path);
    for (const [path, used] of calls) for (const part of used) for (const file of parts.find((p) => p.kind === part.kind && p.name === part.name)?.files ?? []) add(file, path);
    const importers = new Map(), { importsOf } = importsReader(ctx);
    for (const file of [...ctx.files].filter(isSource)) for (const to of await importsOf(file)) (importers.get(to) ?? importers.set(to, []).get(to)).push(file);
    const mine = new Set([...pages.keys(), ...parts.flatMap((p) => p.files ?? []), ...[...round.values()].flat()]);
    // The pages that use each table, function and bucket, through any file they reach
    const uses = new Map();
    for (const [file, paths] of pages) {
      if (!isSource(file)) continue;
      for (const key of usesIn((await ctx.read(file)) ?? "")) for (const path of paths) (uses.get(key) ?? uses.set(key, new Set()).get(key)).add(path);
    }
    return { pages, importers, mine, uses, aliases: ctx.aliases ?? [] };
  }

  // What the change's migrations do. Each blob is read once, from git or,
  // for a version's own files, from the blobs kept beside the changes
  async function readSql(entry, versions) {
    const changed = (entry.files ?? []).map((f) => f.path).filter((path) => path.startsWith(prefix) && isMigration(path.slice(prefix.length)));
    if (!changed.length || changed.length > MAX_FILES) return [];
    const [before, after] = await Promise.all(versions.map((version) => migrationsAt(repo, version, prefix)));
    const laid = new Set(versions.flatMap((version) => Object.values(version.files ?? {})).filter(Boolean));
    const blobs = [...new Set([...before.values(), ...after.values()])];
    const inGit = await objectsAt(repo, blobs.filter((blob) => !laid.has(blob)));
    const textOf = async (blob) => (laid.has(blob) ? readFile(join(out, "changes", "blobs", blob), "utf8").catch(() => null) : inGit.get(blob) ?? null);
    const rel = (path) => path.slice(prefix.length);
    const statementsOf = async (blob) => {
      const read = await sql.read((await textOf(blob)) ?? "", blob);
      await new Promise((go) => { setImmediate(go); });
      return read;
    };
    const inOrder = (map) => [...map.keys()].sort(byText);
    const added = [];
    for (const path of inOrder(after)) {
      const blob = after.get(path), was = before.get(path);
      if (blob === was) continue;
      const now = await statementsOf(blob);
      if (now.missing) return [{ kind: "sql-missing", file: rel(path), name: SQL_MISSING }];
      if (now.unread) { added.push({ file: rel(path), unread: now.unread }); continue; }
      // An edited file: the statements it didn't have
      const had = was ? new Set(((await statementsOf(was)).statements ?? []).map((s) => s.text.replace(/\s+/g, " ").trim())) : new Set();
      added.push({ file: rel(path), statements: now.statements.filter((s) => !had.has(s.text.replace(/\s+/g, " ").trim())) });
    }
    if (!added.length) return [];
    const older = [];
    for (const path of inOrder(before)) {
      const read = await statementsOf(before.get(path));
      if (read.missing) return [{ kind: "sql-missing", file: rel(path), name: SQL_MISSING }];
      older.push({ file: rel(path), statements: read.statements ?? [] });
    }
    return sqlLines({ added, older });
  }

  async function read(entry, versions, now) {
    const [rules, lines] = await Promise.all([readRules(entry, versions, now), readSql(entry, versions)]);
    return [...rules, ...lines];
  }
  async function readRules(entry, versions, { importers, mine, aliases }) {
    const files = (entry.files ?? []).map((f) => f.path).filter((path) => path.startsWith(prefix)).map((path) => path.slice(prefix.length)).filter((path) => isSource(path) && mine.has(path)).sort(byText);
    if (!files.length || files.length > MAX_FILES) return [];
    const texts = versions.map(() => new Map());
    const load = (paths) => Promise.all(versions.map(async (version, i) => {
      const left = paths.filter((path) => !texts[i].has(path)), laid = version.files ?? {};
      const at = await textsAt(repo, version.rev, left.map((path) => prefix + path).filter((path) => !Object.hasOwn(laid, path)));
      for (const path of left) {
        const blob = Object.hasOwn(laid, prefix + path) ? laid[prefix + path] : undefined;
        texts[i].set(path, blob === undefined ? at.get(prefix + path) ?? null : blob === null ? null : await readFile(join(out, "changes", "blobs", blob), "utf8").catch(() => null));
      }
    }));
    const { importsOf, has } = importsReader(scan().ctx);
    const resolve = (from, name) => resolveImport(from, name, has, aliases);
    // With what they import, where their constants may be written
    const around = async (paths) => [...new Set([...paths, ...(await Promise.all(paths.map(importsOf))).flat()])];
    await load(await around(files));
    const sides = texts.map((of) => ({ text: (file) => of.get(file) ?? null, resolve }));
    const same = (file) => texts[0].get(file) === texts[1].get(file);
    // Who uses a constant that isn't what it was: through a file that only
    // passes it on, too
    const users = new Set();
    let from = [];
    for (const file of files) if (!same(file) && constantsChanged(file, ...sides)) { from.push(file); await new Promise((go) => { setImmediate(go); }); }
    for (let hop = 0; hop < 3 && from.length; hop++) {
      const next = [...new Set(from.flatMap((file) => importers.get(file) ?? []))].filter((file) => !users.has(file) && mine.has(file)).sort(byText);
      for (const file of next) users.add(file);
      if (users.size > MAX_USERS) { users.clear(); break; }
      await load(await around(next));
      from = next.filter((file) => /\bexport\s*(?:\*|\{[^}]*\})\s*from\b/.test(texts[1].get(file) ?? ""));
    }
    const rulesOf = rulesReader(...sides), rules = [];
    for (const file of [...new Set([...files.filter((f) => !same(f)), ...users])].sort(byText)) {
      rules.push(...rulesOf(file));
      // The garden may live in the app's own dev server: never held for long
      await new Promise((go) => { setImmediate(go); });
    }
    return rules;
  }

  // What a change's rules were and are: [{ kind, name, before, after, file,
  // pages }], read once and kept. Empty where there is no version before it
  const reading = new Map(), asked = new Set();
  async function keyOf(entry, versions) {
    const now = versions.some((v) => v.reason) ? null : await reach();
    if (!now) return {};
    const key = store.key(READ, versions.map((v) => v.key), (entry.files ?? []).map(({ path }) => [path, now.importers.get(path.slice(prefix.length)) ?? []]));
    asked.add(key);
    return { now, key };
  }
  // A migration's line is on the pages that use what it changed
  const placed = (rules, now) => rules.map((rule) => ({ ...rule, pages: [...(String(rule.kind).startsWith("sql") ? now.uses.get(rule.on) : now.pages.get(rule.file)) ?? []].sort(byText) }));
  // A missing SQL reader's answer is never kept: read again once it is there
  const keeps = (rules) => !rules.some((rule) => rule.kind === "sql-missing");
  // Without reading any: undefined where they are still to be read
  async function known(entry, versions) {
    const { now, key } = await keyOf(entry, versions), rules = key && store.rules(key);
    return !now ? [] : rules && placed(rules, now);
  }
  async function between(entry, versions) {
    const { now, key } = await keyOf(entry, versions);
    if (!now) return [];
    let rules = store.rules(key);
    if (!rules) {
      if (!reading.has(key)) reading.set(key, read(entry, versions, now).then(async (found) => { if (keeps(found)) await store.setRules(key, found); return found; }).finally(() => reading.delete(key)));
      rules = await reading.get(key).catch(() => []);
    }
    return placed(rules, now);
  }
  // kept: the keys of those in use, for the store to keep
  return { between, known, kept: () => asked };
}
