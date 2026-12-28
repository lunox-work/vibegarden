// What a turn's changed files mean on the tree, and the words for it, by the
// code that decides what Changes lists. The heavy half of src/turn-end.mjs,
// imported only once a file that matters has changed
import { mkdtemp, mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import ts from "typescript";
import { inApp } from "./app-paths.mjs";
import { archiveBlob } from "./archive.mjs";
import { createRules } from "./change-code.mjs";
import { sameShape } from "./change-formatting.mjs";
import { pagesBetween, shapeOf } from "./change-routes.mjs";
import { isMigration } from "./change-sql.mjs";
import { rulesBut, rulesOf, whatChanged } from "./changes.mjs";
import { title } from "./graph.mjs";
import { scanRepository } from "./scan.mjs";
import { servesActions } from "./parse-code.mjs";
import { SOURCE } from "./source-files.mjs";
export { textsAt } from "./change-code.mjs";

// ---- Whether a file is another at all ----
// A TypeScript file that runs the same: only types or comments moved
function runsAlike(before, after, path) {
  if (!/\.[cm]?tsx?$/.test(path) || before === null || after === null) return false;
  const js = (text) => ts.transpileModule(text, { fileName: path, compilerOptions: { target: ts.ScriptTarget.Latest, module: ts.ModuleKind.ESNext, jsx: ts.JsxEmit.Preserve, removeComments: true, verbatimModuleSyntax: false } }).outputText;
  try { return sameShape(js(before), js(after), path.replace(/tsx?$/, "jsx")); } catch { return false; }
}
// SQL and Prisma's schema, with spaces and comments set aside
const bare = (text) => text.replace(/--.*$|\/\/.*$|\/\*[\s\S]*?\*\//gm, "").replace(/\s+/g, " ").trim();
export const alike = (before, after, path) => before === after || sameShape(before, after, path) || runsAlike(before, after, path)
  || (/\.(?:sql|prisma)$/i.test(path) && before !== null && after !== null && bare(before) === bare(after));

// ---- What it means ----
const PATH_TO_PART = { api: (n) => n, function: (n) => `the ${n} function`, table: (n) => `the ${n} table` };
const SCHEMA = /(?:^|\/)(?:prisma\/(?:.+\/)?[\w-]+\.prisma|schema\.prisma|(?:drizzle|db|database)\/(?:.+\/)?schema(?:\/[\w-]+)?\.[cm]?ts)$/;
const ROUTES_IN = /\b(?:Routes?|createBrowserRouter|createRoute|RouterProvider)\b|\bpath\s*:/;

// Everything a turn's files changed that has a place on the tree:
// { added, removed, edited, every, frame, behind, rules, shared }
// until: the moment past which what a rule was and is goes unsaid, so that on a
// busy machine the rest is still said
export async function meaningOf({ repo, app = null, head, files, dirty = {}, until = Infinity }) {
  const rel = (path) => inApp(app, path);
  const paths = files.map((f) => rel(f.path));
  const scan = await scanRepository(repo, { app }), light = await rulesBut(scan);
  if (!light) return null;
  // Which pages call a part is read only where one changed
  const now = whatChanged(paths, light).parts.length ? await rulesOf(scan) : light, said = whatChanged(paths, now);
  // The app before the turn, read in memory: only where a page or a part may
  // have come or gone. A page's own file still there is the page it was,
  // unless it writes routes of its own
  const pageOwn = new Set(scan.routes.flatMap((r) => r.files ?? []));
  const named = new Set(scan.routes.flatMap((r) => r.evidence.map((e) => e.file)).filter((file) => !pageOwn.has(file)));
  const moved = files.some((f) => f.before === null || f.after === null || named.has(f.path) || (SOURCE.test(f.path) && (ROUTES_IN.test(f.before) || ROUTES_IN.test(f.after))));
  let between = new Map(), lost = [], fresh = [], broken = [];
  if (moved) {
    const old = await scanRepository(repo, { app, laid: new Map(files.map((f) => [rel(f.path), f.before])) });
    const listOf = (s) => ({ app: s.app, frameworks: s.frameworks, paths: s.guessed || s.fileLimit ? null : s.routes.map((r) => r.path) });
    between = pagesBetween(listOf(old), listOf(scan));
    const before = await rulesBut(old), key = (p) => `${p.kind}:${p.name}`;
    const had = new Set((before?.parts ?? []).map(key)), has = new Set(now.parts.map(key));
    // A page whose file was deleted and its route left in place
    const deleted = files.filter((f) => f.after === null).map((f) => rel(f.path)), still = new Set(scan.routes.map((r) => r.path));
    broken = before && deleted.length ? whatChanged(deleted, before).pages.filter((path) => still.has(path)) : [];
    lost = before ? whatChanged(paths, before).parts.filter((p) => !has.has(key(p))) : [];
    fresh = said.parts.filter((p) => !had.has(key(p))).map(key);
  }
  const added = [...between.values()].filter((p) => p.kind === "new").map((p) => p.path), removed = [...between.values()].filter((p) => p.kind === "gone").map((p) => p.path);
  const came = new Set(added.map(shapeOf)), edited = [...new Set([...said.pages, ...broken])].sort().filter((path) => !came.has(shapeOf(path)));
  const all = scan.routes.map((r) => r.path).filter((path) => !came.has(shapeOf(path)));
  // The routes' own file, where no page came or went by it
  const frame = between.size ? [] : paths.filter((path) => now.frame.has(path));
  const usedBy = (file) => [...now.owned.reach].filter(([, r]) => r.seen.has(file)).map(([path]) => path);
  const behindOf = (part) => [...now.calls].filter(([, used]) => used.some((p) => p.kind === part.kind && p.name === part.name)).map(([path]) => path);
  // A migration is told by what it does (rules), not by the table it makes
  const migrations = paths.filter(isMigration), moving = new Set(migrations);
  const bySql = (p) => { const of = now.parts.find((x) => x.kind === p.kind && x.name === p.name); return !!of && of.files.filter((f) => paths.includes(f)).every((f) => moving.has(f)); };
  const behind = [...said.parts.filter((p) => !bySql(p)).map((p) => ({ ...p, did: fresh.includes(`${p.kind}:${p.name}`) ? "added" : "edited", pages: behindOf(p) })), ...lost.filter((p) => p.kind !== "table" || !migrations.length).map((p) => ({ ...p, did: "removed", pages: [] }))];
  const shared = [];
  for (const f of files) {
    const path = rel(f.path), text = f.after ?? f.before;
    if (SCHEMA.test(path)) { shared.push({ schema: true, pages: usedBy(path) }); continue; }
    if (SOURCE.test(path) && f.after !== null && said.shared.includes(path) && !Object.values(said.byPage).some((p) => p.files?.includes(path))) shared.push({ file: path, actions: servesActions(text), pages: usedBy(path) });
  }
  const left = until - Date.now(), reading = left > 0 ? rulesBetween({ repo, app, head, files, dirty, scan }) : [];
  let timer;
  const rules = await Promise.race([reading, ...(Number.isFinite(left) ? [new Promise((done) => { timer = setTimeout(done, Math.max(0, left), []); })] : [])]);
  clearTimeout(timer);
  return { added, removed, edited, every: edited.length > 2 && edited.length === all.length, frame, behind, rules, shared, migrations: { files: migrations, pages: [...new Set(said.parts.filter(bySql).flatMap(behindOf))].sort() } };
}

// The rules and migrations that read otherwise, as Changes tells them: both
// versions laid over the commit the turn began at, their texts kept only
// while they are read
async function rulesBetween({ repo, app, head, files, dirty, scan }) {
  if (!head) return [];
  const dir = await mkdtemp(join(tmpdir(), "vibegarden-turn-"));
  try {
    await mkdir(join(dir, "changes", "blobs"), { recursive: true });
    const keep = (text) => (text === null ? null : archiveBlob(join(dir, "changes"), Buffer.from(text)).then((b) => b.hash));
    const side = async (which) => {
      const laid = {};
      for (const [path, text] of Object.entries(dirty)) if (text !== undefined) laid[path] = await keep(text);
      for (const f of files) laid[f.path] = await keep(f[which]);
      return { rev: head, files: laid, key: which };
    };
    const store = { key: (...parts) => JSON.stringify(parts), rules: () => undefined, setRules: async () => {} };
    const reader = createRules({ repo, app, out: dir, store, scan: () => scan });
    return await reader.between({ files: files.map(({ path }) => ({ path })) }, [await side("before"), await side("after")]);
  } catch { return []; } finally { await rm(dir, { recursive: true, force: true }).catch(() => {}); }
}

// ---- In words ----
// Names come from the code: one line, nothing a terminal would act on
const plain = (text, most = 60) => { const s = String(text ?? "").replace(/[\p{C}\u2028\u2029]+/gu, " ").replace(/\s+/g, " ").trim(); return s.length > most ? `${s.slice(0, most - 1)}…` : s; };
const and = (list) => (list.length < 2 ? list.join("") : `${list.slice(0, -1).join(", ")} and ${list.at(-1)}`);
function pagesSaid(paths, most = 2) {
  // Two pages of one name are told apart by their addresses
  const names = paths.map((path) => title(path)), name = (path, i) => plain(names.indexOf(names[i]) === names.lastIndexOf(names[i]) ? names[i] : path);
  const left = paths.length - most;
  // "and 1 more page" is no shorter than its name
  if (left <= 1) return and(paths.map(name));
  return and([...paths.slice(0, most).map(name), `${left} more pages`]);
}
const behindSaid = (pages) => (pages.length ? `, behind ${pagesSaid(pages)}` : "");
const MOST = 3;
// A line on the code behind that says what the edit does, more than that it
// is one: it takes the place of the part's or the file's own name
const means = (r) => r.kind === "backend" && r.label !== "Server code" && (r.after !== null || !/: (?:changed|new|removed)$/.test(r.name));
export function wordsFor({ behind, shared: sharing, ...m }) {
  const said = [], meant = m.rules.filter((r) => means(r) && r.label);
  m = { ...m, behind: behind.filter((p) => !meant.some((r) => [p.name, `Function ${p.name}`].includes(r.label))), shared: sharing.filter((s) => !(s.schema ? m.rules.some((r) => r.about === "schema" && means(r)) : meant.some((r) => r.file === s.file))) };
  if (m.added.length) said.push(`added ${pagesSaid(m.added)}`);
  if (m.removed.length) said.push(`removed ${pagesSaid(m.removed)}`);
  if (m.every) said.push(m.added.length ? "edited every other page" : "edited every page");
  else if (m.edited.length) said.push(`edited ${pagesSaid(m.edited)}`);
  // One for a part or a shared file told below by its name is left out
  const toldBelow = (r) => r.kind === "backend" && !means(r) && ((m.edited.length > 0 && /^(?:Code|Shared code|Server code)\b/.test(r.name)) || m.behind.some((p) => String(r.name).includes(p.name)) || (m.shared.length > 0 && /^(?:Code|Shared code|Server code|Action|Table definitions)\b/.test(r.name)));
  const told = m.rules.filter((r) => r.kind === "sql"), code = m.rules.filter((r) => !String(r.kind).startsWith("sql") && !toldBelow(r));
  // What a rule or a migration does, in Changes' own words
  // Without a before or an after its name says it whole ("new column “notes”")
  const lines = [...code, ...told].map((r) => (r.kind === "backend" && r.label && means(r) ? `${plain(r.name, 100)}${r.after === null ? "" : `: ${plain(r.before, 40)} → ${plain(r.after, 40)}`}${behindSaid((r.pages ?? []).filter((path) => !m.edited.includes(path)))}` : r.plain === false && (r.before || r.after) ? `${plain(r.name)}: changed` : r.before && r.after ? `${plain(r.name)}: ${plain(r.before, 40)} → ${plain(r.after, 40)}` : r.after ? `${plain(r.name)}: ${plain(r.after)}` : r.before ? `${plain(r.name)}: ${plain(r.before, 40)}, taken out` : plain(r.name)));
  said.push(...new Set(lines));
  // A migration that reads as nothing here, or can't be read
  const { files: sqlFiles, pages: sqlPages } = m.migrations;
  if (sqlFiles.length && !told.length) said.push(`${sqlFiles.length > 1 ? `${sqlFiles.length} database migrations` : "a database migration"}${behindSaid(sqlPages)}`);
  for (const did of ["added", "removed", "edited"]) {
    const of = m.behind.filter((p) => p.did === did);
    if (!of.length) continue;
    const names = of.map((p) => plain((PATH_TO_PART[p.kind] ?? ((n) => n))(p.name))), pages = [...new Set(of.flatMap((p) => p.pages))].sort();
    said.push(`${did} ${names.length > 3 ? `${names.slice(0, 2).join(", ")} and ${names.length - 2} more` : and(names)}${behindSaid(pages)}`);
  }
  if (m.shared.some((s) => s.schema) && !sqlFiles.length) said.push("edited the database schema");
  const shared = m.shared.filter((s) => s.file);
  if (shared.length) {
    const actions = shared.every((s) => s.actions), pages = [...new Set(shared.flatMap((s) => s.pages))].sort(), first = plain(shared[0].file.split("/").at(-1));
    said.push(`edited ${shared.length > 1 ? `${first} and ${shared.length - 1} more shared file${shared.length > 2 ? "s" : ""}` : `${first}${actions ? " (server actions)" : ""}`}${behindSaid(pages)}`);
  }
  if (!said.length && m.frame.length) said.push(`edited ${plain(m.frame[0].split("/").at(-1))}, round every page`);
  if (!said.length) return null;
  const left = said.length - MOST;
  return `${said.slice(0, MOST).join("; ")}${left > 0 ? `; and ${left} more` : ""}`;
}
