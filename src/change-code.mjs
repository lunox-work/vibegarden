// The rules a change made another (change-rules.mjs), each with the pages it
// is on: the changed files of both versions, read out of git with no folder
// made, and which pages reach each, from today's imports. A rule in code that
// many pages share, or behind a page, counts for every page that reaches it.
// Spec: docs/specs/2026-12-16-named-changes-design.md
import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { backendParts, pageParts } from "./behind.mjs";
import { constantsChanged, rulesReader } from "./change-rules.mjs";
import { importsReader, pageFiles, sharedFiles } from "./last-change.mjs";
import { resolveImport } from "./routes/imports.mjs";
import { isSource } from "./source-files.mjs";

// A change of more files than this is a rewrite, and its rules no news
const MAX_FILES = 400, MAX_USERS = 60;
// How rules are read: up by one when what is kept of a rule changes, so
// those kept before are read again (2: the code that holds each, and what it
// is on the page)
const READ = 2;
const byText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

// Many files of a version at once: path → its text, or null
async function textsAt(repo, rev, paths) {
  const texts = new Map(paths.map((path) => [path, null]));
  if (!paths.length) return texts;
  const bytes = await new Promise((done, fail) => {
    const git = spawn("git", ["-C", repo, "cat-file", "--batch"], { stdio: ["pipe", "pipe", "ignore"] }), chunks = [];
    git.stdout.on("data", (chunk) => chunks.push(chunk));
    git.on("error", fail);
    git.on("close", () => done(Buffer.concat(chunks)));
    git.stdin.on("error", () => {});
    git.stdin.end(paths.map((path) => `${rev}:${path}\n`).join(""));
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

// scan(): the scan of the app as it is now, or null. store: what is kept
export function createRules({ repo, app, out, store, scan = () => null }) {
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
    return { pages, importers, mine, aliases: ctx.aliases ?? [] };
  }

  async function read(entry, versions, { importers, mine, aliases }) {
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
  const placed = (rules, now) => rules.map((rule) => ({ ...rule, pages: [...now.pages.get(rule.file) ?? []].sort(byText) }));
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
      if (!reading.has(key)) reading.set(key, read(entry, versions, now).then(async (found) => { await store.setRules(key, found); return found; }).finally(() => reading.delete(key)));
      rules = await reading.get(key).catch(() => []);
    }
    return placed(rules, now);
  }
  // kept: the keys of those in use, for the store to keep
  return { between, known, kept: () => asked };
}
