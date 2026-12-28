// The rules a change made another (change-rules.mjs), each with the pages it
// is on: the changed files of both versions, read out of git with no folder
// made, and which pages reach each, from today's imports, followed by name
// (code-reach.mjs): a rule in code many pages share counts for those that use
// that part of it. Beside them, what its database migrations do
// (change-sql.mjs), read the same way, with the pages that use each table,
// function or file bucket, and what else it changed of the code behind the
// pages (change-backend.mjs).
// Spec: docs/specs/2026-12-16-named-changes-design.md,
// docs/specs/2026-12-18-sql-changes-design.md,
// docs/specs/2026-12-23-backend-changes-design.md
import { execFile, spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import ts from "typescript";
import { inApp, inRepo, isOutside, shownAs } from "./app-paths.mjs";
import { besideContext, besideOwner } from "./beside-app.mjs";
import { addressOf, backendParts, everyPart, partsCalled } from "./behind.mjs";
import { backendLines, calledOtherwise, codeAt, ENV, envNames, functionOf, guardFile, matched, mayBeBehind, named, procedureIn, setsUpSignIn, sureOf, toldBy, unplaced, wordsOf } from "./change-backend.mjs";
import { clicksReader, newEnds, sameSites } from "./change-clicks.mjs";
import { controlsInMarkup, sameControl } from "./change-controls.mjs";
import { factsIn, factsSaid, ledBy, stillWritten, writtenIn } from "./change-facts.mjs";
import { createNotes, withNotes } from "./change-notes.mjs";
import { askedIn, heldInCode } from "./change-understood.mjs";
import { doneFor } from "./change-round.mjs";
import { constantsChanged, rulesReader } from "./change-rules.mjs";
import { hidden, hiddenCode } from "./change-secrets.mjs";
import { isMigration, sqlLines } from "./change-sql.mjs";
import { blobsOf, isKept } from "./change-tree.mjs";
import { codeReach } from "./code-reach.mjs";
import { COMPONENT, importsReader, layoutsRound, pageFiles, scriptAt, sharedFiles } from "./last-change.mjs";
import { draws, parseCode, servesActions } from "./parse-code.mjs";
import { resolveImport } from "./routes/imports.mjs";
import { isTaken } from "./routes/packages.mjs";
import { isSource } from "./source-files.mjs";
import { sqlReader } from "./sql-read.mjs";
import { byText, squash } from "./util.mjs";

// A change of more files than this is a rewrite, and its rules no news
const MAX_FILES = 400, MAX_USERS = 60;
// How rules are read: up by one when what is kept of a rule changes, so
// those kept before are read again (2: the code that holds each, and what it
// is on the page; 3: what its migrations do; 4: the code behind the pages, and which part
// of a file a rule is in; 5: what that code means, and no key shown; 6: limits
// and checks that came or went, and who is let in; 7: moved files and tidying;
// 8: what a query asks for, what a guard asks first and what a part can do;
// 9: for whom a rule holds and what sets it off; 10: words caught where they
// are thrown, requests made another way, procedures renamed)
const READ = 10;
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
  // What never changes under its name is asked of the one git process kept
  // for the repository (src/change-tree.mjs); the rest, and all of them where
  // that one doesn't answer, of a process of their own
  const kept = paths.filter(isKept), blobs = blobsOf(repo);
  const answered = await Promise.all(kept.map((path) => blobs.text(path))).catch(() => null);
  if (answered) kept.forEach((path, i) => texts.set(path, answered[i]));
  const rest = answered ? paths.filter((path) => !isKept(path)) : paths;
  if (rest.length) for (const [path, text] of await ownCatFile(repo, rest)) texts.set(path, text);
  return texts;
}
async function ownCatFile(repo, paths) {
  const texts = new Map(paths.map((path) => [path, null]));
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
async function migrationsAt(repo, version, prefix) {
  const listed = await new Promise((done) => {
    execFile("git", ["-C", repo, "ls-tree", "-r", "-z", version.rev, ...(prefix ? ["--", prefix] : [])], { maxBuffer: 64 * 1024 * 1024 }, (error, stdout) => done(error ? "" : stdout));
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

// A change's lines on the code behind the pages: so many at most, what
// decides who gets in first
const MAX_BEHIND = 30, ORDER = ["guard", "access", "api", "action", "function", "job", "redirect", "env", "schema", "part", "data", "server", "other", "config"];
const listed = (names) => (names.length > 2 ? `${names[0]} and ${names.length - 1} more` : names.join(" and "));
// A file by its name, and its folder's where the name is any folder's
const fileSaid = (file) => file.split("/").slice(/(?:^|\/)(?:index|route|page|\+server|main|mod|__init__)\.\w+$/.test(file) ? -2 : -1).join("/");
// Code behind more parts than this is named by its file
const MANY = 4;
// The app's files, and those of the packages it takes in
const everyFile = (ctx) => [...ctx.files, ...(ctx.joined ?? [])];
// Tools and scripts beside the app: their data code is no page's
const ASIDE = /(?:^|\/)(?:__tests__|__mocks__|tests?|e2e|cypress|build|dist|public|vendor|node_modules)\/|\.(?:test|spec|stories|config|min|d)\.[cm]?[jt]sx?$/;
const TOOLS = /^(?:scripts?|tools?|bin|bots?|docs?|examples?)\//;

// try { … } catch { return [] }: what is thrown inside stops nobody, unless the
// catch throws again or hands on what the error says
function swallows(root) {
  let found = false;
  (function walk(node) { if (found) return; if (ts.isTryStatement(node) && node.catchClause && !/\bthrow\b|\.message\b|[eE]rror(?:Message|Response)\(|String\(/.test(node.catchClause.block.getText())) { found = true; return; } ts.forEachChild(node, walk); })(root);
  return found;
}
// scan(): the scan of the app as it is now, or null. store: what is kept.
// sql: reads a migration into statements (src/sql-read.mjs)
// notes(): whether the lines the agent wrote of a change count too
// (src/change-notes.mjs); left: told how many of them were left out
export function createRules({ notes = () => false, left, ...given }) {
  const read = createCode(given), noted = createNotes({ repo: given.repo, out: given.out, objects: objectsAt, left });
  const paths = () => (given.scan?.()?.routes ?? []).map((route) => route.path);
  // What was asked, as the agent understood it, of the rules given for a change
  // (src/change-understood.mjs): a rule that one is held against says which (asked)
  const asked = new WeakMap();
  const both = (ask) => async (entry, versions) => {
    const rules = await read[ask](entry, versions);
    if (!rules || !entry.notes?.length || !notes()) return rules;
    const [lines, wanted] = await Promise.all([noted.notesOf(entry, versions, paths()), askedIn(entry, given.repo, paths())]);
    if (!wanted.length) return withNotes(rules, lines);
    const held = heldInCode(wanted, rules, lines), marked = (rule) => { const of = held.flatMap(({ found }, k) => (found.includes(rule) ? [k] : [])); return of.length ? { ...rule, asked: of } : rule; };
    const all = withNotes(rules.map(marked), lines.map(marked));
    asked.set(all, held);
    return all;
  };
  // The pages the steps of its notes lead to (src/change-replay.mjs)
  const frames = async (entry) => (notes() ? noted.framesIn(entry, paths()) : []);
  return { between: both("between"), known: both("known"), frames, asked: (rules) => asked.get(rules) ?? [], kept: read.kept };
}
function createCode({ repo, app, out, store, scan = () => null, sql = sqlReader() }) {
  const own = createReader({ repo, app, out, store, scan, sql });
  if (!app) return own;
  // The server that stands beside the app (beside-app.mjs): what a change did
  // there, on no page of the app's. Looked at only where it changed something
  let of = { ctx: null, made: null }, there = null;
  const inside = `${app.replace(/\/$/, "")}/`, outside = new Map();
  const server = createReader({ repo, app: null, out, store, scan: () => there && { ctx: there.ctx, routes: [], app: null, whole: true }, sql });
  // What the change did outside the app: of commits, for a turn's files are the app's
  function touched(versions) {
    const [a, b] = versions.map((v) => v.rev), key = `${a} ${b}`;
    if (!a || !b || a === b || versions.some((v) => v.reason)) return Promise.resolve([]);
    if (!outside.has(key)) outside.set(key, new Promise((done) => { execFile("git", ["-C", repo, "diff", "--name-only", "--no-renames", "-z", a, b, "--", ".", `:(exclude)${inside}`], { maxBuffer: 16 * 1024 * 1024 }, (error, stdout) => done(error ? [] : stdout.split("\0").filter(Boolean).map((path) => ({ path })))); }));
    return outside.get(key);
  }
  async function beside(entry, versions) {
    const files = await touched(versions), now = scan();
    if (!files.length || files.length > MAX_FILES || !now?.ctx) return null;
    if (of.ctx !== now.ctx) of = { ctx: now.ctx, made: besideContext(repo, inside.slice(0, -1), (file) => now.ctx.joined?.length > 0 && now.ctx.has(inApp(app, file))).catch(() => null) };
    there = await of.made;
    const its = there ? files.filter(({ path }) => there.owns(path)) : [];
    return its.length ? { ...entry, files: its } : null;
  }
  const both = (ask) => async (entry, versions) => {
    const [mine, its] = await Promise.all([own[ask](entry, versions), beside(entry, versions).then((one) => (one ? server[ask](one, versions) : [])).catch(() => [])]);
    return mine && its && [...mine, ...its];
  };
  return { between: both("between"), known: both("known"), kept: () => new Set([...own.kept(), ...server.kept()]) };
}
function createReader({ repo, app, out, store, scan, sql }) {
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
    const parts = await backendParts(ctx, owned.reached), round = await sharedFiles(ctx, owned, parts), reach = codeReach(ctx);
    const into = (map, key, value) => (map.get(key) ?? map.set(key, new Set()).get(key)).add(value);
    const unitsOf = ({ units }) => [...units].flatMap(([file, names]) => [...names].map((name) => `${file}\n${name}`));
    // What each part of the backend reaches: its files, or its one route of a
    // server's file. The check before pages open, and each server action, too
    const every = await everyPart(ctx), reached = new Map();
    const starts = new Map();
    const start = (key, at) => (starts.get(key) ?? starts.set(key, []).get(key)).push(at);
    for (const part of every) for (const file of part.own) if (isSource(file)) start(`${part.kind}:${part.name}`, { file, ...(part.unit ? { unit: part.unit } : {}) });
    for (const file of everyFile(ctx)) {
      if (guardFile(file) && !isOutside(file)) start("guard:", { file });
      else if (isSource(file) && servesActions((await ctx.read(file)) ?? "")) for (const unit of (await reach.at(file))?.units ?? []) if (!unit.member) for (const name of unit.names) start(`action:${wordsOf(name)}`, { file, unit: name });
    }
    for (const [key, at] of starts) reached.set(key, await reach.from(at));
    // The pages that use each unit of a file and each file, and each table,
    // function and bucket, themselves or through the parts they call; and the
    // parts each unit is behind
    const pages = new Map(), unitPages = new Map(), uses = new Map(), behind = new Map(), unitKeys = new Map(), callers = new Map();
    const take = (path, of) => {
      for (const unit of unitsOf(of)) into(unitPages, unit, path);
      for (const key of of.keys) into(uses, key, path);
    };
    for (const [key, of] of reached) { for (const unit of unitsOf(of)) into(behind, unit, key); for (const [unit, keys] of of.unitKeys) unitKeys.set(unit, keys); }
    // A page has what its layouts show on it, whichever way its framework lays them round it
    const laid = await layoutsRound(ctx, owned, now.routes ?? [], now.app ? `${now.app}/` : "");
    for (const [path, { seen }] of owned.reach) for (const file of [...seen, ...(laid.get(path)?.seen ?? [])]) into(pages, file, path);
    const routes = new Map((now.routes ?? []).map((route) => [route.path, route])), strip = (f) => inApp(now.app, f);
    for (const [path] of owned.reach) {
      const route = routes.get(path), of = await reach.from([...(route?.files ?? []).map(strip), ...(laid.get(path)?.files ?? [])].map((file) => ({ file })));
      take(path, of);
      for (const [unit, keys] of of.unitKeys) unitKeys.set(unit, keys);
      const called = partsCalled(of, every);
      for (const key of called) {
        into(uses, key.toLowerCase(), path);
        into(callers, key, path);
        const its = reached.get(key);
        if (its) { take(path, its); for (const file of its.units.keys()) into(pages, file, path); }
      }
    }
    const importers = new Map(), { importsOf } = importsReader(ctx);
    for (const file of everyFile(ctx).filter((f) => isSource(f) || COMPONENT.test(f))) for (const to of await importsOf(file)) (importers.get(to) ?? importers.set(to, []).get(to)).push(file);
    const mine = new Set([...pages.keys(), ...parts.flatMap((p) => p.files ?? []), ...[...round.values()].flat(), ...[...reached.values()].flatMap((of) => [...of.units.keys()])]);
    // Where most pages are known by their address alone there is no file to go
    // from: all the app's own code counts then, on the pages that are known
    const bare = (now.routes ?? []).filter((route) => !route.files?.length).length;
    if (now.whole || bare * 2 > (now.routes ?? []).length) for (const file of ctx.files) if ((isSource(file) || COMPONENT.test(file)) && !TOOLS.test(file) && !ASIDE.test(file)) mine.add(file);
    // Where a server's file is mounted, all its routes at one place
    const mounts = new Map();
    for (const { own: [file], path, name } of every) if (path) { const at = name === path ? "" : path === "/" ? name : name.slice(0, -path.length); mounts.set(file, mounts.has(file) && mounts.get(file) !== at ? "" : at); }
    return { mounts, pages, unitPages, callers, behind, unitKeys, importers, mine, uses, routes: [...owned.reach.keys()], aliases: ctx.aliases ?? [] };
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
    const statementsOf = async (blob) => {
      const read = await sql.read((await textOf(blob)) ?? "", blob);
      await new Promise((go) => { setImmediate(go); });
      return read;
    };
    const inOrder = (map) => [...map.keys()].sort(byText);
    const added = [], oneLine = (s) => s.text.replace(/\s+/g, " ").trim(), left = new Set();
    // Migrations written over as one: what a removed file did is done already
    for (const path of inOrder(before)) if (!after.has(path)) for (const s of (await statementsOf(before.get(path))).statements ?? []) left.add(oneLine(s));
    for (const path of inOrder(after)) {
      const blob = after.get(path), was = before.get(path);
      if (blob === was) continue;
      const now = await statementsOf(blob);
      if (now.missing) return [{ kind: "sql-missing", file: rel(path), name: SQL_MISSING }];
      if (now.unread) { added.push({ file: rel(path), unread: now.unread }); continue; }
      // An edited file: the statements it didn't have
      const had = was ? new Set(((await statementsOf(was)).statements ?? []).map(oneLine)) : left;
      added.push({ file: rel(path), statements: now.statements.filter((s) => !had.has(oneLine(s))) });
    }
    if (!added.length) return [];
    const older = [], mine = added.some((a) => a.statements?.some((s) => /^\s*create\s+table/i.test(s.text))) ? await madeByCode(versions[0]) : new Set();
    for (const path of inOrder(before)) {
      const read = await statementsOf(before.get(path));
      if (read.missing) return [{ kind: "sql-missing", file: rel(path), name: SQL_MISSING }];
      older.push({ file: rel(path), statements: read.statements ?? [] });
    }
    return sqlLines({ added, older }).map((l) => (/: new table$/.test(l.name) && mine.has(String(l.on ?? "").replace(/^table:/, "").toLowerCase()) ? { ...l, name: l.name.replace(/new table$/, "now set up by a migration") } : l));
  }

  async function read(entry, versions, now) {
    const texts = versions.map(() => new Map());
    // Each file of each version read once, for the rules and what is behind
    const load = (paths) => Promise.all(versions.map(async (version, i) => { for (const [path, text] of await textsOf(version, paths.filter((path) => !texts[i].has(path)))) texts[i].set(path, text); }));
    const [rules, lines] = await Promise.all([readRules(entry, versions, now, { texts, load }), readSql(entry, versions)]);
    const behind = await readBehind(entry, versions, rules, lines, { texts, load });
    let made = null;
    const bothOf = (...of) => (made ??= sidesOf(...of));
    const held = await sure(entry, behind, versions, { texts, load, rules, bothOf });
    const led = await clicked(entry, held, versions, now, { texts, load, bothOf, rules }).catch(() => held);
    const told = await onlyFor(entry, led, versions, { texts, bothOf }).catch(() => led);
    return [...rules.map(addressed), ...lines, ...told].map(keyless);
  }
  // For whom the server newly does all that a line says, or no longer: what
  // each of it is asked of before, in the version that has it. Of what is
  // done in there itself: a helper may be called by others too
  async function onlyFor(entry, lines, versions, { texts, bothOf }) {
    const may = (l) => l.state === "changed" && /^(?:api|action|function|server)$/.test(l.about) && l.means && !l.value && l.gains.length + l.losses.length > 0 && l.gains.length + l.losses.length <= 8;
    if (!lines.some(may)) return lines;
    const sides = bothOf(entry, versions, texts), out = [];
    for (const line of lines) {
      if (!may(line)) { out.push(line); continue; }
      const all = new Set();
      for (const [facts, { ctx, reach }] of [[line.losses, sides[0]], [line.gains, sides[1]]]) {
        if (!facts.length) continue;
        const file = line.from && !ctx.has(line.file) ? line.from : line.file, here = ctx.has(file) ? await reach.at(file) : null, of = here ? doneFor(here, line.in ?? [], facts) : [null];
        for (const who of of) all.add(who);
      }
      const [who] = all;
      out.push(all.size === 1 && who ? { ...line, who } : line);
    }
    return out;
  }
  const changedIn = (entry) => new Set(mineOf(entry));
  // The code of each of the two versions, to be followed by name
  function sidesOf(entry, versions, texts) {
    const today = scan().ctx, changed = changedIn(entry);
    return texts.map((of, i) => {
      const files = new Set(everyFile(today).filter((f) => !changed.has(f) || of.get(f) !== null));
      for (const f of changed) if (of.get(f) !== undefined && of.get(f) !== null) files.add(f);
      const ctx = { files, has: (f) => files.has(f), aliases: today.aliases, read: async (f) => { if (!of.has(f)) for (const [path, text] of await textsOf(versions[i], [f])) of.set(path, text); return of.get(f); } };
      return { ctx, reach: codeReach(ctx, { names: false }) };
    });
  }
  // What pressing a button, sending a form or filling in a field leads to now
  // and led to before (change-clicks.mjs), beside what the part's line says.
  // Of the parts the change edits, and of those that use a hook, a store or a
  // context it edits
  const SHARES = /\buse[A-Z]\w*|\b(?:defineStore|createContext|createStore)\b/;
  async function clicked(entry, lines, versions, now, { texts, load, bothOf, rules }) {
    const changed = [...changedIn(entry)].filter((path) => isSource(path) || COMPONENT.test(path));
    if (!changed.length || changed.length > MAX_FILES) return lines;
    await load(changed);
    const drawn = (path) => draws(path, texts[0].get(path), texts[1].get(path)), was = new Map(lines.filter((l) => l.from).map((l) => [l.file, l.from])), parts = changed.filter((path) => drawn(path) && texts[1].get(path));
    // Up from what is shared to the parts that use it
    const shared = changed.filter((path) => texts[1].get(path) && SHARES.test(path.split("/").at(-1) + texts[1].get(path)) && !(drawn(path) && !/\bcreateContext\b/.test(texts[1].get(path)))), users = new Map(), auto = changed.length && [...scan().ctx.files].some((f) => /^(?:app\/)?nuxt\.config\./.test(f));
    let from = shared.map((path) => [path, path]);
    for (let hop = 0; hop < 3 && from.length && users.size <= MAX_USERS; hop++) {
      const next = [];
      for (const [path, source] of from) for (const up of now.importers.get(path) ?? []) if (!users.has(up) && !parts.includes(up) && !shared.includes(up)) { users.set(up, source); next.push([up, source]); }
      await load(next.map(([up]) => up));
      from = next.filter(([up]) => !drawn(up));
    }
    const looked = [...parts.map((file) => [file, null]), ...(users.size <= MAX_USERS ? [...users].filter(([file]) => drawn(file)) : [])];
    if (!looked.length) return lines;
    const sides = bothOf(entry, versions, texts), givers = sides.map(() => null);
    const readers = sides.map(({ ctx, reach }, i) => clicksReader(reach, {
      read: ctx.read,
      auto: !auto ? undefined : async (name) => {
        if (!givers[i]) { givers[i] = new Map(); const all = [...ctx.files].filter((f) => /(?:^|\/)(?:composables|stores?|utils|hooks)\//.test(f) && isSource(f)).slice(0, 300); for (const f of all) for (const m of ((await ctx.read(f)) ?? "").matchAll(/\bexport\s+(?:async\s+)?(?:const|function)\s+(\w+)/g)) if (!givers[i].has(m[1])) givers[i].set(m[1], f); }
        return givers[i].get(name) ?? null;
      },
      asks: serverDoes({ ctx, reach }),
    }));
    // An edit of the server's own is its line's to say
    const told = new Set(lines.filter((l) => !/^(?:part|data)$/.test(l.about) && l.state === "changed").flatMap((l) => [...l.gains ?? [], ...l.losses ?? []])), out = [...lines];
    for (const [file, by] of looked) {
      const old = texts[0].get(file) ? file : was.get(file), before = Boolean(old), its = out.findIndex((l) => l.file === file && /^(?:part|data)$/.test(l.about) && l.state === (before ? "changed" : "new"));
      if (!before && its < 0) continue;
      const aside = toldBy(rules, file), nothing = { ends: new Set(), unknown: new Set(), also: new Set() }, keep = (f) => { if (/^(?:paged|sort|gives|checks) /.test(f)) return false; const as = f.startsWith("go ") ? `send ${f.slice(3)}` : f; return !told.has(as) && !aside(as); };
      // What it does by itself, when something changes, it does all the same
      const itself = (parts) => new Set([...parts.values()].flatMap((one) => [...one.ends, ...one.also].map((f) => f.replace(/^unsaid /, ""))));
      const [a, b, x0, y0] = await Promise.all([before ? readers[0].of(old) : [], readers[1].of(file), before ? readers[0].opening(old) : new Map(), before ? readers[1].opening(file) : new Map()]);
      const gains = [], losses = [], places = [], pairs = sameSites(a, b), paired = new Set(pairs.map(([, y]) => y)), alone = [itself(x0), itself(y0)];
      for (const [x, y] of pairs) {
        const name = y.words ?? x.words, [more, less] = [newEnds(y, x).filter((f) => keep(f) && !alone[0].has(f)), newEnds(x, y).filter((f) => keep(f) && !alone[1].has(f))];
        if (!more.length && !less.length) continue;
        const of = name ? `${y.kind === "fill" ? "field" : "button"} ${name}` : b.filter((one) => one.ends.size && one.part === y.part && one.kind === y.kind).length === 1 && y.part ? (y.form ? "form" : "it") : null;
        if (!of) continue;
        for (const f of more) gains.push(`leads ${of}\t${f}`);
        for (const f of less) losses.push(`leads ${of}\t${f}`);
        places.push(y);
      }
      // What it does by itself as it opens, of a part both versions have
      const lone = [...y0.keys()].filter((name) => x0.has(name)).filter((name) => [newEnds(y0.get(name), x0.get(name)), newEnds(x0.get(name), y0.get(name))].some((of) => of.filter(keep).length));
      if (lone.length === 1) { const [x, y] = [x0.get(lone[0]), y0.get(lone[0])]; for (const f of newEnds(y, x).filter(keep)) gains.push(`leads opening\t${f}`); for (const f of newEnds(x, y).filter(keep)) losses.push(`leads opening\t${f}`); if (!places.length) places.push({ part: lone[0], at: null }); }
      // Done as it opens now and by a control before, or the other way about:
      // the same, by another way
      const ends = (facts) => new Set(facts.filter((f) => f.startsWith("leads ")).map((f) => f.slice(f.indexOf("\t") + 1))), [up, down] = [ends(gains), ends(losses)], both = (f) => { const end = f.slice(f.indexOf("\t") + 1); return up.has(end) && down.has(end); };
      for (const facts of [gains, losses]) facts.splice(0, facts.length, ...facts.filter((f) => !both(f)));
      // The one thing that sets it off, where nothing else on the part does:
      // no other control, and nothing that runs again as something is picked
      const facts = [...gains.map((f) => [f, b, y0, 1]), ...losses.map((f) => [f, a, x0, 0])], endOf = (f) => f.slice(f.indexOf("\t") + 1), does = (one, end) => one.ends.has(end) || one.also.has(end);
      const only = facts.every(([f, controls, opens, side]) => { const byItself = f.startsWith("leads opening\t"); return controls.filter((one) => does(one, endOf(f))).length === (byItself ? 0 : 1) && [...opens.values()].filter((one) => does(one, endOf(f))).length === (byItself ? 1 : 0) && !(byItself && runsAgain(texts[side].get(side ? file : old) ?? "")); });
      // What is new to press, where its line says it is new
      if (its >= 0) for (const y of b) if (!paired.has(y) && y.words && y.ends.size && out[its].gains?.some((f) => f.startsWith(`${y.kind} ${y.words}\t`))) for (const f of newEnds(y, nothing)) gains.push(`with ${y.kind === "fill" ? "field" : "button"} ${y.words}\t${f}`);
      if (!gains.length && !losses.length) continue;
      const mine = its;
      if (mine >= 0) {
        // Said by the button that does it, and not once more of the part
        const ended = (facts) => new Set(facts.map((f) => f.slice(f.indexOf("\t") + 1))), said = [ended(gains), ended(losses)], line = out[mine];
        out[mine] = named({ ...line, only, gains: [...(line.gains ?? []).filter((f) => !said[0].has(f)), ...gains], losses: [...(line.losses ?? []).filter((f) => !said[1].has(f)), ...losses] });
      } else {
        const at = by ?? file, code = codeAt(at, texts[0].get(at === file ? old : at) ?? null, texts[1].get(at) ?? null, at === file ? places[0].at : null), part = places[0].part;
        const label = wordsOf(part ?? file.split("/").at(-1).replace(/\.\w+$/, "")).replace(/^./, (c) => c.toUpperCase());
        const units = ((await sides[1].reach.at(file))?.units ?? []).filter((u) => !part || u.names.includes(part)).flatMap((u) => u.names);
        out.push(named({ kind: "backend", file, before: null, after: null, plain: true, about: "part", state: "changed", label, only, gains, losses, in: units, ...(code ? { code } : {}) }));
      }
    }
    // What one part of the change no longer leads to and another does by now:
    // it moved
    const lead = (f) => (f.startsWith("leads ") ? f.slice(f.indexOf("\t") + 1) : null), by = (key) => { const all = new Map(); for (const l of out) for (const f of l[key] ?? []) if (lead(f)) all.set(lead(f), new Set([...all.get(lead(f)) ?? [], l.file])); return all; }, [came, went] = [by("gains"), by("losses")];
    const moved = new Set([...came].filter(([end, files]) => [...went.get(end) ?? []].some((file) => !files.has(file))).map(([end]) => end));
    // "volume" kept as "squeak volume" by now: under another name, not gone
    const kept = out.flatMap((l) => (l.gains ?? []).filter((f) => f.startsWith("keep ")).map((f) => f.slice(5))), other = (f) => f.startsWith("keep ") && kept.some((k) => k !== f.slice(5) && (k.endsWith(` ${f.slice(5)}`) || f.endsWith(` ${k}`)));
    const under = (f) => { const end = lead(f); return other(end ?? f); };
    if (!moved.size && !kept.length) return out;
    return out.flatMap((l) => {
      const gains = l.gains?.filter((f) => !moved.has(lead(f))), losses = l.losses?.filter((f) => !moved.has(lead(f)) && !under(f));
      if ((gains?.length ?? 0) === (l.gains?.length ?? 0) && (losses?.length ?? 0) === (l.losses?.length ?? 0)) return [l];
      return gains?.length || losses?.length || lines.some((x) => x.file === l.file && x.about === l.about) ? [named({ ...l, gains, losses })] : [];
    });
  }
  // An effect that waits on what somebody picks on the page: [theme], a state
  const runsAgain = (text) => { const states = new Set([...text.matchAll(/\[\s*(\w+)\s*,\s*\w+\s*\]\s*=\s*(?:React\.)?use(?:State|Reducer|LocalStorage)\b/g)].map((m) => m[1])); return [...text.matchAll(/\}\s*,\s*\[([^\]]*)\]\s*\)/g)].some((m) => m[1].split(/[^\w$]+/).some((name) => states.has(name))); };
  // What the app's server does at an address: the facts of the route's own
  // method, for a press may do through it now what it did by itself
  // reads: and what it reads, of any method
  function serverDoes({ ctx, reach }, reads = false) {
    let routes = null;
    const kept = new Map();
    return async (fact) => {
      const m = /^(?:call|does) (send to|delete through) (\/.*)$/.exec(fact);
      if (!m) return [];
      if (!kept.has(fact)) kept.set(fact, (async () => {
        routes ??= [...ctx.files].flatMap((f) => { const at = addressOf(f, true); return at ? [[at, f]] : []; });
        const parts = m[2].replace(/\/$/, "").split("/"), out = new Set();
        const file = routes.find(([at]) => { const its = at.split("/"); return its.length === parts.length && its.every((p, i) => p === parts[i] || p.startsWith(":") || parts[i].includes("…")); })?.[1];
        if (!file) return [];
        for (const [path, names] of (await reach.from([{ file }])).units) { const here = await reach.at(path); if (here) for (const one of here.units) if (!one.side && one.names.some((n) => names.has(n)) && !(!reads && path === file && /^(?:GET|HEAD|OPTIONS)$/.test(one.names[0])) && !setsUpSignIn(one.node.getText())) factsIn(one.node, one.skip, out); }
        return [...out].filter((f) => (reads ? /^(?:does|add|change|save|delete|read) / : /^(?:does|add|change|save|delete) /).test(f));
      })().catch(() => []));
      return kept.get(fact);
    };
  }
  // "Get sign-in" of a route's own file: said by its address
  const addressed = (rule) => {
    const at = addressOf(rule.file) ?? (guardFile(rule.file) ? "Check before pages open" : null);
    if (!at || rule.name.startsWith(at) || !/ (?:sign-in|role checked|permission checked|lets in)$/.test(rule.name)) return rule;
    const name = rule.name.replace(/^(?:Get|Post|Put|Patch|Delete|Handler|Middleware|Proxy) (?=sign-in$|lets in$)/, "");
    return { ...rule, name: `${at}, ${name[0].toLowerCase()}${name.slice(1)}` };
  };
  // What is kept of a line, with no key in it
  const keyless = ({ from, ...line }) => ({
    ...line,
    ...Object.fromEntries(["before", "after"].filter((side) => typeof line[side] === "string").map((side) => [side, hidden(line[side])])),
    ...(line.code ? { code: Object.fromEntries(Object.entries(line.code).map(([side, at]) => [side, hiddenCode(at)])) } : {}),
  });
  // What code can newly do, or no longer, held against all that it calls in
  // the other version: a check moved into a helper is no check that is gone.
  // Where what it calls can't be read, or a package's own call came or went
  // with it, the line says only that it changed
  async function sure(entry, lines, versions, { texts, load, rules, bothOf }) {
    // A check of the app's own that came or went is in what the code calls
    const calls = (line) => line.state === "changed" && ["api", "action", "function", "guard", "server", "part"].includes(line.about) && !line.value;
    const has = (line) => line.state === "changed" && (line.gains?.length || line.losses?.length || calls(line));
    if (!lines.some(has)) return lines;
    // Gained in one file and lost in another: moved
    const [gained, lost] = ["gains", "losses"].map((k) => new Set(lines.filter(has).flatMap((l) => l[k] ?? [])));
    const dropped = new Set(lines.filter((l) => l.state !== "new").flatMap((l) => l.losses ?? []));
    const today = scan().ctx, changed = changedIn(entry);
    const reachNow = codeReach(today), near = new Set();
    for (const line of lines.filter(has)) for (const file of (await reachNow.from([{ file: line.file }])).units.keys()) near.add(file);
    if (near.size <= MAX_FILES) await load([...near]);
    const sides = bothOf(entry, versions, texts);
    const both = (path) => sides.every(({ ctx }) => ctx.has(path));
    const known = async ({ reach, ctx }, { file: now, from, unit: named, about, procedure }) => {
      // Before, a file renamed was another, and what it gave may have been too
      const file = from && !ctx.has(now) ? from : now, unit = named && file !== now && !(await reach.at(file))?.local.has(named) ? null : named;
      const out = new Set(), written = new Set(), calls = new Set(), { units } = ctx.has(file) ? await reach.from([{ file, ...(unit ? { unit } : {}) }], { ends: (one) => setsUpSignIn(one.node.getText()) }) : { units: new Map() };
      let whole = true, catches = false;
      const lost = new Set();
      for (const [path, names] of units) {
        // Another part on the page says for itself what it does
        // (one that came or went with the change may be what was here, or is)
        if (about === "part" && path !== file && !(changed.has(path) && !both(path)) && draws(path, await ctx.read(path))) continue;
        const here = await reach.at(path);
        if (!here) { whole = false; continue; }
        // What another file does as it is loaded, and how people sign in, is
        // no news of the code that brings it in
        for (const one of here.units) if (one.side ? path === file : one.names.some((name) => names.has(name)) && (path === file || !setsUpSignIn(one.node.getText()))) { catches ||= swallows(one.node); const node = procedure && path === file ? procedureIn(one.node, procedure) : one.node; if (node) { factsIn(node, one.skip, out); writtenIn(node, one.skip, written); } }
        if (COMPONENT.test(path)) controlsInMarkup((await ctx.read(path)) ?? "", out);
        for (const name of here.lost) lost.add(name);
        if (path === file) for (const name of here.outside) calls.add(name);
      }
      return { out, written, calls, whole, lost, catches };
    };
    // What a component that went with the change did, or one that came does:
    // taken apart or put together, whoever brings it in (Nuxt does by itself)
    const parts = lines.some((line) => /^(?:part|data)$/.test(line.about)) ? sides.map(({ ctx }, i) => { const out = new Set(); for (const path of changed) if (ctx.has(path) && !both(path) && draws(path, texts[i].get(path))) { const text = scriptAt(path, texts[i].get(path) ?? null); if (text) factsIn(parseCode(text, true), null, out); if (COMPONENT.test(path)) controlsInMarkup(texts[i].get(path) ?? "", out); } return out; }) : [new Set(), new Set()];
    // "Please select a session" is t("select-a-session") now: the same words, by
    // a key, or the other way about
    const keyed = texts.map((of) => { const out = []; for (const path of changed) for (const m of (of.get(path) ?? "").matchAll(/\bt\w*\(\s*["'`]([\w.\-:]{6,80})["'`]/g)) out.push(new Set(wordsOf(m[1].split(/[.:]/).at(-1)).split(" ").filter((w) => w.length > 3))); return out; });
    const translated = (f, side) => { if (!f.startsWith("stop ")) return false; const words = f.slice(5).toLowerCase().split(/[^\p{L}\d]+/u).filter((w) => w.length > 3); return words.length > 1 && keyed[side].some((key) => key.size > 1 && [...key].filter((w) => words.includes(w)).length >= Math.max(2, Math.ceil(Math.min(key.size, words.length) * 0.7))); };
    // A setting the database's own schema named already: env("DATABASE_URL")
    const schemas = await Promise.all(sides.map(async ({ ctx }) => (await Promise.all([...ctx.files].filter((f) => f.endsWith(".prisma")).slice(0, 5).map((f) => ctx.read(f)))).join("\n")));
    const namedBefore = (f, side) => translated(f, side) || (f.startsWith("env ") && schemas[side].includes(`env("${f.slice(4)}")`));
    const stays = (line, side) => (f) => !/^(?:part|data)$/.test(line.about) || !(parts[side].has(f) || sameControl(f, parts[side]));
    // What a part it brings in does is that part's to say
    const own = new Map(); for (const l of lines) for (const f of l.gains ?? []) if (!own.has(f)) own.set(f, l);
    const told = (line, f) => line.about === "part" && !line.gains?.includes(f) && own.has(f) && own.get(f) !== line;
    // forgetPassword(), which sent to /api/forget-password, is now the sign-in
    // package's requestPasswordReset(): the same asked another way
    const swapped = (line) => { const [a, b] = texts.map((of) => new Set([...(of.get(line.file) ?? "").matchAll(/\bawait\s+(?:\w+\.)*(\w+)\s*\(/g)].map((m) => m[1]))), words = new Set([...b].filter((n) => !a.has(n)).flatMap((n) => n.split(/(?=[A-Z])|_/).map((w) => w.toLowerCase())).filter((w) => w.length > 4)); const text = texts[1].get(line.file) ?? "", brings = [...text.matchAll(/from\s+["'](@?[a-z][\w-]*)/g)].map((m) => m[1].replace("@", "").toUpperCase());
      // The setting of a package it still brings in: that reads it by itself
      return (f) => (/^env /.test(f) && brings.some((name) => name.length > 3 && f.slice(4).replace(/^(?:NEXT_PUBLIC|NUXT_PUBLIC|NUXT|VITE|PUBLIC|REACT_APP|EXPO_PUBLIC)_/, "").startsWith(name))) || /^(?:call|does) send to \//.test(f) && f.split("/").at(-1).split(/\W+/).some((w) => words.has(w)); };
    // What else of the change's own code does by now, or did: brought in anew
    // from a file nobody edited, or written into another
    const reached = await Promise.all(sides.map(async ({ ctx, reach }) => {
      const out = new Map(), { units } = await reach.from([...changed].filter((path) => ctx.has(path) && (isSource(path) || COMPONENT.test(path))).map((file) => ({ file })), { ends: (one) => setsUpSignIn(one.node.getText()) });
      for (const [path, names] of units) for (const one of (await reach.at(path))?.units ?? []) if (!one.side && one.names.some((name) => names.has(name))) out.set(`${path}\n${one.names[0]}`, factsIn(one.node, one.skip));
      return out;
    })).catch(() => [new Map(), new Map()]);
    const came = [0, 1].map((side) => { const out = new Set(); for (const [unit, facts] of reached[side]) { const had = reached[1 - side].get(unit); if (facts !== had) for (const f of facts) if (!had?.has(f)) out.add(f); } return out; });
    // One's own gains are among what came
    const cameBy = (side) => (f) => came[side].has(f) && /^(?:does|call|keep|read|add|change|save|delete|ask|answer|stop|send|need|check|bar|env|hear|math) /.test(f);
    const doing = sides.map((side) => serverDoes(side, true)), SENDS = /^(?:call|does) (?:send to|delete through) \//;
    const done = [];
    for (const line of lines) {
      // Code of its own now for what another part did: moved, no news of it
      const moved = (f) => dropped.has(f) || sameControl(f, dropped) || !stays(line, 0)(f);
      if (line.state === "new" && line.gains?.some(moved)) { done.push(named({ ...line, gains: line.gains.filter((f) => !moved(f)) })); continue; }
      if (!has(line)) { done.push(line); continue; }
      const [was, is] = await Promise.all(sides.map((side) => known(side, line).catch(() => ({ out: new Set(), written: new Set(), calls: new Set(), whole: false, lost: new Set() }))));
      // What can't be found in either version hides nothing one of them alone does
      const seen = (a, b) => a.whole && [...a.lost].every((name) => b.lost.has(name));
      const less = (a, b) => [...a.calls].every((name) => b.calls.has(name));
      const more = (a, b) => (calls(line) && seen(a, b) && seen(b, a) ? [...a.out].filter((f) => (line.about === "part" ? /^(?:does|call|keep|sort|checks) / : /^(?:answer|stop|send|does|checks) /).test(f) && !b.out.has(f) && !(a.catches && f.startsWith("stop "))) : []), all = (own, others) => [...new Set([...own ?? [], ...others])];
      // A package may refuse in its own words, and never reads the app's tables
      const PLAIN = /^(?:query|need|check|bar|header|env|math|filter|search|cookie|method|field|apart|model|takes|gate|pick|link|press|fill|cut|sort|gives|paged|checks|does|call|keep|read|add|change|save|delete|ask) /, may = (a, b) => { const same = less(a, b); return (f) => same || PLAIN.test(f); };
      // What it sends itself, whatever the rest does
      const itsOwn = (facts) => (facts ?? []).filter((f) => f.startsWith("gives "));
      const gains = seen(was, is) ? all(line.gains, more(is, was)).filter((f) => !was.out.has(f) && !was.out.has(`unsaid ${f}`) && !lost.has(f) && !sameControl(f, lost) && sureOf(f, was.out, is.out) && !told(line, f) && !stillWritten(f, was.written)).filter(may(was, is)).filter((f) => !cameBy(0)(f) && !namedBefore(f, 0)) : itsOwn(line.gains), losses = seen(is, was) ? all(line.losses, more(was, is)).filter((f) => !is.out.has(f) && !is.out.has(`unsaid ${f}`) && !gained.has(f) && !sameControl(f, gained) && sureOf(f, is.out, was.out) && !stillWritten(f, is.written)).filter(may(is, was)).filter((f) => !cameBy(1)(f) && !namedBefore(f, 1)) : itsOwn(line.losses);
      const aside = toldBy(rules, line.file), again = swapped(line);
      // What it asked the app's own address for it does itself by now, or the
      // other way about: the same is done
      const through = async (facts, side) => new Set((await Promise.all(facts.filter((f) => SENDS.test(f)).map((f) => doing[side](f)))).flat()), did = (set) => (f) => { const q = /^query (\w+)\|([^|]+)/.exec(f); return set.has(q ? `${q[1]} ${q[2]}` : f); };
      const [asked, asks] = [await through(losses, 0), await through(gains, 1)], still = (set, out) => (f) => set.size > 0 && SENDS.test(f) && [...set].filter((g) => !g.startsWith("read ")).every((g) => out.has(g));
      const [newly, gone] = [gains.filter((f) => !did(asked)(f) && !still(asks, was.out)(f)), losses.filter((f) => !did(asks)(f) && !still(asked, is.out)(f))];
      done.push(named({ ...line, gains: newly.filter((f) => !aside(f)).filter(stays(line, 0)), losses: gone.filter((f) => !aside(f) && !again(f)).filter(stays(line, 1)) }));
      await new Promise((go) => { setImmediate(go); });
    }
    return done;
  }
  const rel = (path) => inApp(app, path), full = (file) => inRepo(app, file);
  // Of a change's files, the app's and those of the packages it takes in, by
  // the app's names for them. What a server beside it holds and no page's
  // code brings in is told by itself (beside-app.mjs)
  let ownerOf = { ctx: null, owns: null };
  function mineOf(entry) {
    const now = app ? scan() : null, paths = (entry.files ?? []).map((f) => f.path);
    if (!now?.ctx?.joined?.length) return paths.filter((path) => path.startsWith(prefix)).map(rel);
    if (ownerOf.ctx !== now.ctx) ownerOf = { ctx: now.ctx, owns: besideOwner(now.ctx.beside, app) };
    return paths.filter((path) => path.startsWith(prefix) || now.ctx.has(rel(path)) || (isTaken(now, path) && !ownerOf.owns(path))).map(rel);
  }
  // Some files of a version, as text: from git, or from the blobs kept
  // beside the changes for those laid over it. App-relative path → text or null
  async function textsOf(version, paths) {
    if (!paths.length) return new Map();
    const laid = version.files ?? {}, at = await textsAt(repo, version.rev, paths.map(full).filter((path) => !Object.hasOwn(laid, path)));
    return new Map(await Promise.all(paths.map(async (path) => {
      const blob = Object.hasOwn(laid, full(path)) ? laid[full(path)] : undefined;
      return [path, blob === undefined ? at.get(full(path)) ?? null : blob === null ? null : await readFile(join(out, "changes", "blobs", blob), "utf8").catch(() => null)];
    })));
  }
  // new file → the one it was: most of its lines are that one's. A short
  // one only under the same name, for any two are alike in a line or two
  function renamed(fresh, gone, before, after, may = () => true) {
    const out = new Map(), taken = new Set(), linesOf = (text) => new Set((text ?? "").split("\n").map((line) => line.trim()).filter((line) => line.length > 3)), called = (file) => file.replace(/\.\w+$/, "").split("/").slice(/\/(?:page|route|layout|index)\.\w+$/.test(file) ? -2 : -1).join("/").toLowerCase();
    if (!fresh.length || !gone.length || fresh.length * gone.length > 2500) return out;
    const old = gone.map((file) => [file, linesOf(before.get(file))]), found = [];
    for (const file of fresh) {
      const lines = linesOf(after.get(file));
      for (const [from, all] of old) if (may(from, file)) {
        const share = [...lines].filter((line) => all.has(line)).length / Math.max(lines.size, all.size, 1), same = called(from) === called(file) || (guardFile(from) && guardFile(file));
        if (share >= (same ? 0.4 : 0.6) && (same || Math.max(lines.size, all.size) > 5)) found.push([share + (same ? 1 : 0), file, from]);
      }
    }
    for (const [, file, from] of found.sort((a, b) => b[0] - a[0])) if (!out.has(file) && !taken.has(from)) { out.set(file, from); taken.add(from); }
    return out;
  }
  // What else it changed of the code behind the pages
  // The settings among some that a version's code reads already
  async function settingsRead(names, version) {
    if (!names.length) return new Set();
    const found = await new Promise((done) => { execFile("git", ["-C", repo, "grep", "-hoE", `(process\\.env|import\\.meta\\.env|env)(\\.|\\[["'])(${[...new Set(names)].join("|")})[A-Za-z0-9_]*`, version.rev, "--", ...(prefix ? [prefix] : ["."])], { maxBuffer: 16 * 1024 * 1024 }, (error, stdout) => done(stdout ?? "")); });
    return new Set([...found.matchAll(/([A-Za-z_]\w*)\s*$/gm)].map((m) => m[1]));
  }
  async function readBehind(entry, versions, rules, lines, { texts: [before, after], load }) {
    const paths = mineOf(entry).filter(mayBeBehind).sort(byText);
    if (!paths.length || paths.length > MAX_FILES) return [];
    await load(paths);
    const found = [], migrated = lines.length > 0;
    // One moved or renamed is held against what it was: into a group's
    // folder, .js to .ts, middleware.ts to Next's proxy.ts
    const was = renamed(paths.filter((file) => before.get(file) === null && after.get(file) !== null), paths.filter((file) => before.get(file) && after.get(file) === null), before, after, (from, to) => guardFile(from) === guardFile(to) && addressOf(from) === addressOf(to) && functionOf(from) === functionOf(to)), moved = new Set(was.values()), calledProxy = (text) => text.replace(/\bmiddleware\b/g, "proxy");
    const called = calledOtherwise(paths.map((file) => ({ file, before: before.get(file) ?? null, after: after.get(file) ?? null })));
    await new Promise((go) => { setImmediate(go); });
    // What the change's other files say, for what only moved between them
    const plain = [before, after].map((of) => new Map(paths.filter((file) => isSource(file) || COMPONENT.test(file)).map((file) => [file, unplaced(of.get(file) ?? "")])));
    const elsewhere = (...own) => plain.map((of) => [...of].filter(([file]) => !own.includes(file)).map(([, text]) => text).join("\n"));
    // An example of the settings, edited by itself, tells how to set it up
    const alone = paths.every((file) => ENV.test(file)) && !(entry.files ?? []).some((f) => isSource(f.path));
    if (alone && paths.every((file) => /example|sample|template/i.test(file))) return [];
    const asked = await settingsRead(paths.filter((file) => ENV.test(file)).flatMap((file) => [...envNames(after.get(file)).keys()]), versions[0]);
    for (const file of paths) {
      if (moved.has(file)) continue;
      const from = was.get(file);
      if (from && (before.get(from) === after.get(file) || (guardFile(file) && calledProxy(before.get(from)) === calledProxy(after.get(file))))) continue;
      // One that can't be parsed or lined up says nothing, and stops no other
      try { found.push(...backendLines({ files: [{ file, before: before.get(from ?? file), after: after.get(file) }], rules, migrated, called, deep: true, elsewhere: elsewhere(file, from), asked })
        .map((l) => (from ? { ...l, from } : l))); } catch { /* the rest */ }
      await new Promise((go) => { setImmediate(go); });
    }
    // How people sign in, put into a file of its own from one that is edited or gone
    if (paths.some((file) => setsUpSignIn(before.get(file) ?? ""))) for (const [i, l] of found.entries()) if (l.label === "How people sign in" && l.state === "new") found[i] = named({ ...l, state: "changed", gains: [], losses: [] });
    // Or put back from one of its own into the route that asks
    if (paths.some((file) => setsUpSignIn(after.get(file) ?? ""))) for (const [i, l] of found.entries()) if (l.label === "How people sign in" && l.state === "removed") found[i] = named({ ...l, state: "changed", gains: [], losses: [] });
    return settled(found);
  }
  // Tables the app's own code made as it started: CREATE TABLE IF NOT EXISTS
  async function madeByCode(version) {
    const found = await new Promise((done) => { execFile("git", ["-C", repo, "grep", "-hiE", "create table (if not exists )?", version.rev, "--", ...["ts", "js", "mjs", "tsx"].map((end) => `:(glob)${prefix}**/*.${end}`)], { maxBuffer: 4 * 1024 * 1024 }, (error, stdout) => done(stdout ?? "")); });
    return new Set([...found.matchAll(/create\s+table\s+(?:if\s+not\s+exists\s+)?["'`]?(\w+)/gi)].map((m) => m[1].toLowerCase()));
  }
  // An action or a table that went from one file and came in another moved:
  // what differs in it is said, and that it is new or gone is not
  function settled(found) {
    const keyOf = (l, sign) => { const table = l.about === "schema" ? /^(.+): (new table|table removed)$/.exec(l.name) : null; return table ? ((table[2] === "new table") === (sign === "new") ? `schema\n${table[1]}` : null) : l.label && l.state === sign && ["action", "api", "server", "function"].includes(l.about) ? `${l.about}\n${l.label}` : null; };
    // One of a file that does what one gone from it did, under a name much like it
    const words = (l) => new Set(l.label.toLowerCase().split(/[^\p{L}\d]+/u)), facts = (all) => JSON.stringify([...all ?? []].sort());
    for (const l of found.filter((one) => one.state === "new" && one.about === "action")) {
      const was = found.find((one) => one.state === "removed" && one.about === "action" && one.file === l.file && l.gains?.length && facts(one.losses) === facts(l.gains) && ((a, b) => [...a].filter((w) => b.has(w)).length * 3 >= Math.max(a.size, b.size) * 2)(words(one), words(l)));
      if (was) { found = found.filter((one) => one !== was).map((one) => (one === l ? named({ ...l, state: "changed", gains: [], losses: [], code: { before: was.code?.before, after: l.code?.after } }) : one)); }
    }
    const gone = new Map(found.filter((l) => keyOf(l, "removed")).map((l) => [keyOf(l, "removed"), l])), dropped = new Set(), text = (of) => squash((of?.text ?? "").replace(/\bexport\b/g, ""));
    const out = found.map((l) => {
      const key = keyOf(l, "new"), was = key && gone.get(key);
      if (!was || was.file === l.file || dropped.has(was)) return l;
      dropped.add(was);
      const gains = (l.gains ?? []).filter((f) => !(was.losses ?? []).includes(f)), losses = (was.losses ?? []).filter((f) => !(l.gains ?? []).includes(f));
      if (!gains.length && !losses.length && text(was.code?.before) === text(l.code?.after)) return null;
      const code = { before: was.code?.before, after: l.code?.after };
      return l.about === "schema" ? { ...l, name: l.name.replace(/new table$/, "changed"), plain: false, code } : named({ ...l, state: "changed", gains, losses, code });
    });
    return out.filter((l) => l && !dropped.has(l));
  }
  async function readRules(entry, versions, { importers, mine, aliases }, { texts, load }) {
    const files = mineOf(entry).filter((path) => (isSource(path) || COMPONENT.test(path)) && mine.has(path)).sort(byText);
    if (!files.length || files.length > MAX_FILES) return [];
    const { importsOf, has } = importsReader(scan().ctx);
    const resolve = (from, name) => resolveImport(from, name, has, aliases);
    // With what they import, where their constants may be written
    const around = async (paths) => [...new Set([...paths, ...(await Promise.all(paths.map(importsOf))).flat()])];
    await load(await around(files));
    // A file moved or renamed in the change is held against what it was
    const was = new Map(), gone = mineOf(entry).filter((path) => isSource(path) && !mine.has(path));
    const fresh = files.filter((file) => texts[0].get(file) === null && texts[1].get(file) !== null);
    if (fresh.length && gone.length && fresh.length * gone.length <= 2500) {
      await load(gone);
      for (const [file, from] of renamed(fresh, gone.filter((file) => texts[1].get(file) === null && texts[0].get(file)), ...texts)) was.set(file, from);
    }
    const sides = texts.map((of, i) => (i ? { text: (file) => scriptAt(file, of.get(file) ?? null), resolve } : { text: (file) => scriptAt(file, of.get(was.get(file) ?? file) ?? null), resolve: (from, name) => resolve(was.get(from) ?? from, name) }));
    const same = (file) => sides[0].text(file) === sides[1].text(file);
    // Who uses a constant that isn't what it was: through a file that only
    // passes it on, too
    const users = new Set();
    let from = [];
    const names = new Set();
    for (const file of files) { const said = same(file) ? null : constantsChanged(file, ...sides); if (!said) continue; for (const name of said) names.add(name); from.push(file); await new Promise((go) => { setImmediate(go); }); }
    for (let hop = 0; hop < 3 && from.length; hop++) {
      let next = [...new Set(from.flatMap((file) => importers.get(file) ?? []))].filter((file) => !users.has(file) && mine.has(file)).sort(byText);
      // Of many, those that name what changed
      if (next.length + users.size > MAX_USERS && next.length <= MAX_FILES && !names.has("default")) {
        await load(next);
        const named = new RegExp(`(?<![\\w$])(?:${[...names].map((name) => name.replace(/\$/g, "\\$")).join("|")})(?![\\w$])|\\bexport\\s*\\*`);
        next = next.filter((file) => named.test(texts[1].get(file) ?? ""));
      }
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
    // Where a check before every page asks already, a page that asks too is no news
    const guard = [...scan().ctx.files].find(guardFile);
    if (guard && rules.some((rule) => / sign-in$/.test(rule.name))) await load([guard]);
    const asked = guard && texts.every((of) => /\bauthMiddleware\(/.test(of.get(guard) ?? ""));
    return rulesOf.settled(rules).filter((rule) => !(asked && !guardFile(rule.file) && / sign-in$/.test(rule.name) && [rule.before, rule.after].includes("not needed"))).map((rule) => ({ ...rule, ...(rule.within ? { in: rule.within } : {}) }));
  }

  // What a change's rules were and are: [{ kind, name, before, after, file,
  // pages }], read once and kept. Empty where there is no version before it
  const reading = new Map(), asked = new Set();
  async function keyOf(entry, versions) {
    const now = versions.some((v) => v.reason) ? null : await reach();
    if (!now) return {};
    const key = store.key(READ, versions.map((v) => v.key), (entry.files ?? []).map(({ path }) => [path, now.importers.get(rel(path)) ?? []]));
    asked.add(key);
    return { now, key };
  }
  // The pages that use some units of a file: those of the units that are
  // still there, else (renamed or gone since) every page that reaches the file
  function pagesUsing(now, file, units) {
    const known = (units ?? []).filter((name) => now.unitPages.has(`${file}\n${name}`) || now.behind.has(`${file}\n${name}`));
    return known.length ? new Set(known.flatMap((name) => [...now.unitPages.get(`${file}\n${name}`) ?? []])) : now.pages.get(file) ?? new Set();
  }
  // A line on the code behind the pages, named by the parts it is behind and
  // the tables it uses, or null for code of the pages alone
  function placedBehind(line, now) {
    // A part of a page is seen: of its code only what it can do is news. New
    // code of the server's is told by what calls it, unless it says what it does
    if (line.about === "part" && !line.means) return null;
    if (line.about === "server" && line.state === "new" && !factsSaid(line) && !line.label && !line.name) return null;
    const { about, file, in: units = [] } = line, on = (pages, label = null) => ({ ...(label ? named({ ...line, label }) : line), pages: [...pages].sort(byText) });
    if (about === "guard") {
      const [was, is] = [line.was, line.matcher].map((matcher) => now.routes.filter((path) => matched(matcher, path))), more = is.filter((path) => !was.includes(path)), less = was.filter((path) => !is.includes(path));
      const placed = on([...new Set([...is, ...was])]);
      // Which pages it runs before, where both versions write them out
      const moved = line.state === "changed" && line.was && line.matcher ? [...(more.length ? [`now runs before ${listed(more)}`] : []), ...(less.length ? [`no longer runs before ${listed(less)}`] : [])] : [];
      if (!moved.length) return placed;
      const rest = placed.name.slice(`${line.label}: changed`.length).replace(/^, /, "");
      const means = [...moved, ...(rest ? [rest] : line.only ? [] : ["and its code changed"])].join(", ");
      return { ...placed, name: `${line.label}: ${means}`, means, plain: true, before: null, after: null };
    }
    if (line.on) return on(now.uses.get(line.on) ?? []);
    if (about === "redirect") return on(line.to ? now.routes.filter((path) => path === line.to) : []);
    if (["env", "config", "job", "access", "other"].includes(about)) return on([]);
    const pages = pagesUsing(now, file, units);
    if (about === "api" && line.label?.startsWith("/") && line.unit && now.mounts.get(file)) return on(pages, `${now.mounts.get(file)}${line.label === "/" ? "" : line.label}`);
    if (line.label || line.name) return on(pages);
    // Of the parts it is behind, those its pages call; with none, what a page
    // uses itself isn't told by an address nobody on it asks for
    const all = [...new Set(units.flatMap((name) => [...now.behind.get(`${file}\n${name}`) ?? []]))], called = all.filter((key) => !key.startsWith("api:") || now.callers.has(key)), behind = pages.size ? called : all, of = (kind) => behind.filter((key) => key.startsWith(`${kind}:`)).map((key) => key.slice(kind.length + 1)).sort(byText);
    const [apis, actions, functions] = [of("api"), of("action"), of("function")];
    // Behind so many that the first of them says nothing: told by its file
    if (behind.length > MANY) return on(pages, `Shared code in ${fileSaid(file)}`);
    if (behind.includes("guard:")) return on(pages, "Code behind the check before pages open");
    const names = [...apis, ...actions.map((name) => `action ${name}`), ...functions.map((name) => `function ${name}`)];
    if (names.length && about === "server") return on(pages, `Code behind ${listed(names)}`);
    const keys = line.aside ? [] : [...new Set([...line.keys ?? [], ...units.flatMap((name) => [...now.unitKeys.get(`${file}\n${name}`) ?? []])])], tables = keys.filter((key) => key.startsWith("table:")).map((key) => key.slice(6)).sort(byText);
    const others = keys.filter((key) => !key.startsWith("table:")).map((key) => key.slice(key.indexOf(":") + 1)).sort(byText);
    // Code for a table reads it: no news of new code
    if (tables.length && line.state === "new" && line.gains) line = { ...line, gains: line.gains.filter((f) => !f.startsWith("read ")) };
    if (keys.length && !(TOOLS.test(file) && !pages.size)) return on(pages, tables.length ? `Code for the ${listed(tables)} ${tables.length === 1 ? "table" : "tables"}` : `Code that uses ${listed(others)}`);
    if (line.sure || all.length) return on(pages, line.aside ? `Server code in ${fileSaid(file)}` : "Server code");
    // A function of the pages' own that does something else now, by its name
    const [unit] = units, own = unit && !/^(?:\(|default$)/.test(unit) ? wordsOf(unit.split(".").at(-1)) : null;
    return own && units.length < 3 && factsSaid(line) && line.state === "changed" && !TOOLS.test(file) ? on(pages, own.replace(/^./, (c) => c.toUpperCase())) : null;
  }
  // "Code behind /api/plans, in billing.ts: changed"
  function apart({ name, label, file }) {
    const head = label && name.startsWith(label) ? label : name.split(": ")[0];
    return `${head}, in ${fileSaid(file)}${name.slice(head.length)}`;
  }
  // "Max upload size, for people on Free": its name as it is read, beside the
  // thing alone and for whom and when it is so
  function forWhom({ who, when, thing, only, ...line }) {
    if (line.kind === "backend") {
      // "Editor: changed, “Save” can now send to /api/notes", all by one press
      const facts = [...line.gains ?? [], ...line.losses ?? []], [of] = line.state === "changed" && facts.length ? facts.map((f) => (f.startsWith("leads ") ? f.slice(6).split("\t")[0] : null)) : [null], led = of && facts.every((f) => f.startsWith(`leads ${of}\t`)) ? ledBy(of) : null, own = only && led?.when && line.means?.startsWith(`${led.said} `);
      if (!own && !who) return line;
      const means = own ? line.means.slice(led.said.length + 1) : line.means;
      return { ...line, name: `${line.label}${who ? `, for ${who}` : ""}${own ? `, on ${led.when}` : ""}: ${means}`, means, thing: line.label, ...(who ? { who } : {}), ...(own ? { when: led.when } : {}) };
    }
    if (!who && !when) return line;
    const what = (who && thing) || line.name;
    return { ...line, name: `${what}${who ? `, for ${who}` : ""}${when ? `, on ${when}` : ""}`, thing: what, ...(who ? { who } : {}), ...(when ? { when } : {}) };
  }
  // Each with the pages it is on: a migration's line, those that use what it changed
  function placed(rules, now) {
    const said = [], behind = [];
    for (const rule of rules) {
      if (rule.kind === "backend") { const line = placedBehind(rule, now); if (line) behind.push(line); }
      else said.push({ ...rule, pages: [...(String(rule.kind).startsWith("sql") ? now.uses.get(rule.on?.toLowerCase()) : pagesUsing(now, rule.file, rule.in)) ?? []].sort(byText) });
    }
    // One value many files share is one change, on all their pages, and for
    // those alone who all of them name
    const same = new Map();
    for (const line of said) {
      const key = !String(line.kind).startsWith("sql") && (line.before !== null || line.after !== null) ? JSON.stringify([line.name, line.before, line.after]) : line;
      const had = same.get(key);
      same.set(key, had ? { ...had, ...Object.fromEntries(["who", "when"].map((of) => [of, had[of] === line[of] ? had[of] : undefined])), pages: [...new Set([...had.pages, ...line.pages])].sort(byText) } : line);
    }
    // The same check put before many actions is one change
    const alike = new Map();
    for (const line of behind) { const kind = line.state === "changed" && line.means ? /^(Action|Form action)\b/.exec(line.label ?? "")?.[1] : null; if (kind) { const key = `${kind}\n${JSON.stringify([line.gains, line.losses].map((facts) => [...facts ?? []].sort()))}`; alike.set(key, [...alike.get(key) ?? [], line]); } }
    for (const [key, list] of alike) if (list.length > 2) {
      const kind = key.split("\n")[0], [first] = list, names = [...new Set(list.map((line) => (kind === "Action" ? line.label.slice(7) : fileSaid(line.file))))], label = kind === "Action" ? `Actions ${listed(names)}` : `Form actions in ${listed(names)}`;
      behind[behind.indexOf(first)] = { ...first, label, name: `${label}: changed, ${first.means}`, pages: [...new Set(list.flatMap((line) => line.pages))].sort(byText) };
      for (const line of list.slice(1)) behind.splice(behind.indexOf(line), 1);
    }
    // Two that read alike are told apart by their files
    const times = new Map();
    for (const { name } of behind) times.set(name, (times.get(name) ?? 0) + 1);
    for (const [i, line] of behind.entries()) if (times.get(line.name) > 1 && line.before === null && line.after === null) behind[i] = { ...line, name: apart(line) };
    // Those that say what the change does before those that say only that it did
    const vague = (line) => Number(!line.means && line.before === null && line.after === null && /: (?:changed|new|removed)$/.test(line.name));
    behind.sort((a, b) => vague(a) - vague(b) || ORDER.indexOf(a.about) - ORDER.indexOf(b.about));
    const left = behind.length - MAX_BEHIND;
    return [...[...same.values()].map(forWhom), ...(left > 1 ? [...behind.slice(0, MAX_BEHIND).map(forWhom), { kind: "backend", file: behind[MAX_BEHIND].file, name: `${left} more parts of the code behind the pages: changed`, before: null, after: null, pages: [] }] : behind.map(forWhom))];
  }
  // A package's file by its place in the repository, as a person sees it
  const shown = (lines) => lines.map((line) => (line.file && isOutside(line.file) ? { ...line, file: shownAs(app, line.file), ...(line.code ? { code: Object.fromEntries(Object.entries(line.code).map(([side, of]) => [side, of?.file ? { ...of, file: shownAs(app, of.file) } : of])) } : {}) } : line));
  // A missing SQL reader's answer is never kept: read again once it is there
  const keeps = (rules) => !rules.some((rule) => rule.kind === "sql-missing");
  // Without reading any: undefined where they are still to be read
  async function known(entry, versions) {
    const { now, key } = await keyOf(entry, versions), rules = key && store.rules(key);
    return !now ? [] : rules && shown(placed(rules, now));
  }
  async function between(entry, versions) {
    const { now, key } = await keyOf(entry, versions);
    if (!now) return [];
    let rules = store.rules(key);
    if (!rules) {
      if (!reading.has(key)) reading.set(key, read(entry, versions, now).then(async (found) => { if (keeps(found)) await store.setRules(key, found); return found; }).finally(() => reading.delete(key)));
      rules = await reading.get(key).catch(() => []);
    }
    return shown(placed(rules, now));
  }
  // kept: the keys of those in use, for the store to keep
  return { between, known, kept: () => asked };
}
