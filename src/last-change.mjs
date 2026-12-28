// When each page's code last changed, read from git: no tokens, no network.
// Read when the code is read, so the first snapshot carries it.
//
// A page's files are its page component files plus every file that only it
// reaches through imports; a file two pages reach (a layout, a Button)
// belongs to neither, so a shared change doesn't make every page look fresh.
// Each file's time is its modified time while it has changes not committed
// (the agent working now), else its last commit's. Outside git there are no
// times: file dates alone would say a fresh clone changed everything.
// Any failure means no times, never a failed run; a git that is there but
// too slow or failing says so (`failed`), apart from no git at all.
import { spawn, execFile } from "node:child_process";
import { stat } from "node:fs/promises";
import { isAbsolute, join, posix } from "node:path";
import { promisify } from "node:util";
import ts from "typescript";
import { inApp, inRepo, isOutside } from "./app-paths.mjs";
import { resolveImport, resolveStyle } from "./routes/imports.mjs";
import { backendParts, pageParts } from "./behind.mjs";
import { SOURCE, isSource } from "./source-files.mjs";

const exec = promisify(execFile);
const MAX_COMMITS = 5000;
const TIMEOUT_MS = 3000;
// Not a git repository, or no git: no dates, and nothing went wrong
const NO_GIT = /not a git repository/i;
// Literal pathspecs: a Next.js folder like [id] is a name, not a glob
const GIT = ["-c", "core.quotePath=false", "--no-optional-locks", "--literal-pathspecs"];

// The repository's first authored day, kept in the commit's own time zone.
// In a shallow checkout a boundary commit can look like a root.
export async function readFirstCommitDate(repo, { timeoutMs = TIMEOUT_MS } = {}) {
  const git = (args) => exec("git", [...GIT, "-C", repo, ...args], { timeout: timeoutMs });
  try {
    const { stdout: shallow } = await git(["rev-parse", "--is-shallow-repository"]);
    if (shallow.trim() !== "false") return null;
    const { stdout: roots } = await git(["log", "--max-parents=0", "--format=%as", "HEAD"]);
    return roots.split("\n").filter((date) => /^\d{4}-\d{2}-\d{2}$/.test(date)).sort()[0] ?? null;
  } catch {
    return null;
  }
}

// Who made a commit, from its author and trailers. Agents by their known
// marks; anyone else by the author's name
const AGENTS = [
  ["Lovable", (c) => /lovable|gpt-engineer/i.test(c.author + " " + c.email)],
  ["Claude Code", (c) => /^co-authored-by:\s*claude\b/im.test(c.body) || /generated with \[?claude code/i.test(c.body) || /noreply@anthropic\.com/i.test(c.email)],
  ["Cursor", (c) => /cursoragent@cursor\.com/i.test(c.email + " " + c.body)],
  ["Copilot", (c) => /copilot/i.test(c.author) && /\[bot\]|github/i.test(c.author + c.email)],
  ["Codex", (c) => /codex/i.test(c.author + " " + c.email) || /^co-authored-by:\s*codex\b/im.test(c.body)],
  ["Replit", (c) => /^replit-commit-author:\s*agent/im.test(c.body)],
  ["Bolt", (c) => /\bbolt\b.*\[bot\]/i.test(c.author)],
];
export function whoMade(commit) {
  return AGENTS.find(([, test]) => test(commit))?.[0] ?? (commit.author || null);
}

// A commit's web address, from the repository's origin remote: GitHub,
// GitLab and Bitbucket, over SSH or HTTPS. Anything else, or a remote with
// no host we know, gives no link. A user name or token in an HTTPS remote is
// never carried over
const COMMIT_PATH = { "github.com": "commit", "gitlab.com": "-/commit", "bitbucket.org": "commits" };
export function commitUrl(remote, commit) {
  const r = String(remote ?? "").trim();
  const m = r.match(/^(?:ssh:\/\/)?git@([^:/]+)[:/](.+?)(?:\.git)?\/?$/) ?? r.match(/^https?:\/\/(?:[^@/]+@)?([^/:]+)\/(.+?)(?:\.git)?\/?$/);
  if (!m || !COMMIT_PATH[m[1]] || !/^[\w.-]+(\/[\w.-]+)+$/.test(m[2]) || !/^[0-9a-f]{4,40}$/.test(commit ?? "")) return null;
  return `https://${m[1]}/${m[2]}/${COMMIT_PATH[m[1]]}/${commit}`;
}

// The origin remote's address. A clone of a mirror on this machine (a path,
// or file://) gives the mirror's own origin, one step, so its commits still
// link to where the repository lives
export async function originOf(dir, timeoutMs = TIMEOUT_MS) {
  const get = (at) => exec("git", [...GIT, "-C", at, "remote", "get-url", "origin"], { timeout: timeoutMs }).then(({ stdout }) => stdout.trim(), () => null);
  const url = await get(dir);
  const local = url && (url.startsWith("file://") ? url.slice("file://".length) : isAbsolute(url) ? url : null);
  return (local && (await get(local))) || url;
}

// The files each route owns, as paths relative to the app folder. The map's
// `reached` is every file any page reaches, its own or shared; its `words`
// the shared modules that only hold words
// A component file's script: a Svelte or Vue file's <script> blocks, an
// Astro file's frontmatter (and its <script> blocks); a script file whole
export const COMPONENT = /\.(?:svelte|vue|astro)$/;
export function scriptOf(file, text) {
  if (!text || !COMPONENT.test(file)) return text;
  const parts = [...text.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1]);
  if (file.endsWith(".astro")) { const front = /^\s*---\r?\n([\s\S]*?)\r?\n---/.exec(text)?.[1]; if (front) parts.unshift(front); }
  return parts.join("\n");
}
// The same with everything else blank, so that a place in it is the file's own
export function scriptAt(file, text) {
  if (!text || !COMPONENT.test(file)) return text;
  const keep = [...text.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => { const from = m.index + m[0].indexOf(">") + 1; return [from, from + m[1].length]; });
  if (file.endsWith(".astro")) { const front = /^(\s*---\r?\n)([\s\S]*?)\r?\n---/.exec(text); if (front) keep.unshift([front[1].length, front[1].length + front[2].length]); }
  let out = "", at = 0;
  const blank = (s) => s.replace(/[^\r\n]/g, " ");
  for (const [from, to] of keep) { out += blank(text.slice(at, from)) + text.slice(from, to); at = to; }
  return out + blank(text.slice(at));
}

const PUBLIC = /["'`(]\/([\w@./ %-]+\.(?:png|jpe?g|gif|webp|avif|svg|mp4|webm|woff2?|json|geojson|csv|mdx?|ya?ml))(?=["'`)?#])/g;
// A module that writes out what pages show (the plans, a menu, a palette, a
// button's looks), alone or beside helpers: what it says is on the pages that
// import it. One with nothing but helpers, addresses and keys says nothing
// of a page's look
const SHOWN_TEXT = /\p{L}[\p{L}\d’',.!?-]* +\p{L}|^\p{Lu}\p{Ll}+[.!?]?$|[^\x00-\x7F]*[\u0370-\u1FFF\u3040-\uD7FF]|^#[\da-f]{3,8}$|^(?:rgb|hsl|oklch)a?\(/iu, SHOWN_WORD = /^\p{Lu}\p{Ll}+[.!?]?$/u;
const shownText = (said) => (/^[\w]+$/.test(said) ? SHOWN_WORD.test(said) : SHOWN_TEXT.test(said));
const LOOKS = /^(?:cva|tv|clsx|cn|twMerge|cx)$/;
export function saysWords(text) {
  if (!text || text.length > 300_000 || !/\bexport\b/.test(text) || !/["'`]/.test(text)) return false;
  const source = ts.createSourceFile("a.ts", text, ts.ScriptTarget.Latest, false), bare = (node) => { while (node && (ts.isAsExpression(node) || ts.isSatisfiesExpression(node) || ts.isParenthesizedExpression(node) || (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === "freeze" && node.arguments.length === 1))) node = ts.isCallExpression(node) ? node.arguments[0] : node.expression; return node; };
  // What it writes out, a function's own words aside
  const shows = (node) => { node = bare(node); return !node || ts.isFunctionLike(node) ? false : ts.isStringLiteralLike(node) ? shownText(node.text) : ts.isPropertyAssignment(node) ? shows(node.initializer) : ts.isObjectLiteralExpression(node) ? node.properties.some(shows) : ts.isArrayLiteralExpression(node) ? node.elements.some(shows) : false; };
  return source.statements.some((s) => {
    const given = ts.isVariableStatement(s) ? s.declarationList.declarations.map((d) => bare(d.initializer)) : ts.isExportAssignment(s) ? [bare(s.expression)] : [];
    return given.some((node) => node && ((ts.isCallExpression(node) && ts.isIdentifier(node.expression) && LOOKS.test(node.expression.text)) || shows(node)));
  });
}

// The texts a script loads by their folder, as tests of a file's path
function foldersIn(text, file) {
  const out = [];
  if (text.includes("import.meta.glob")) for (const [, asked] of text.matchAll(/import\.meta\.glob\w*(?:<[^>]*>)?\(\s*\[?\s*["'`]([^"'`]+)["'`]/g)) {
    const path = asked.startsWith("/") ? asked.slice(1) : posix.join(posix.dirname(file), asked);
    const said = path.replace(/[.+^$()|\\]/g, "\\$&").replace(/\{([^}]*)\}/g, (_, any) => `(?:${any.split(",").join("|")})`).replace(/\*\*\/|\*/g, (star) => (star === "*" ? "[^/]*" : "(?:.*/)?"));
    try { const re = new RegExp(`^${said}$`); out.push((f) => re.test(f)); } catch { /* not one it can read */ }
  }
  if (/\breaddir(?:Sync)?\s*\(|\breadFile(?:Sync)?\s*\(/.test(text)) for (const [, name] of text.matchAll(/["'`]((?:\.\/)?(?:src\/)?(?:content|posts|articles|blog|docs|data|_posts)(?:\/[\w-]+)*)["'`]/g)) { const at = `${name.replace(/^\.\//, "")}/`; out.push((f) => f.startsWith(at) && /\.(?:mdx?|json|ya?ml)$/.test(f)); }
  return out;
}

// The files a file imports that are in the app, resolved, cached per ctx
const importCache = new WeakMap();
export function importsReader(ctx) {
  if (importCache.has(ctx)) return importCache.get(ctx);
  // The app's, and those of the packages it takes in (src/routes/packages.mjs)
  const fileSet = new Set([...ctx.files, ...(ctx.joined ?? [])]);
  const has = (f) => fileSet.has(f);
  const imports = new Map();
  async function importsOf(file) {
    if (!imports.has(file)) {
      const text = SOURCE.test(file) || COMPONENT.test(file) ? scriptOf(file, await ctx.read(file)) : null;
      const targets = [];
      if (text) for (const { fileName } of ts.preProcessFile(text, true, true).importedFiles) {
        const target = resolveImport(file, fileName, has, ctx.aliases ?? []);
        if (target && !targets.includes(target)) targets.push(target);
      }
      // A picture or data of the public folder is named by its address, not imported
      const said = text ?? (/\.(?:css|scss|sass|less)$/.test(file) ? await ctx.read(file) : null);
      if (said) for (const [, name] of said.matchAll(PUBLIC)) for (const target of [`public/${name}`, `static/${name}`]) if (has(target) && !targets.includes(target)) targets.push(target);
      const add = (target) => { if (target && target !== file && has(target) && !targets.includes(target)) targets.push(target); };
      // A stylesheet takes in others by name: @import "./theme.css", @use "tokens"
      if (said && !text) for (const [, name] of said.matchAll(/@(?:import|use|forward)\s+(?:url\(\s*)?["']([^"':]+)["']/g)) {
        add(resolveImport(file, name, has, ctx.aliases ?? []) ?? resolveStyle(file, name, has));
      }
      // import.meta.glob("./posts/*.md"), and a folder of texts read from disk
      if (text) for (const folder of foldersIn(text, file)) for (const target of fileSet) if (folder(target)) add(target);
      imports.set(file, targets);
    }
    return imports.get(file);
  }
  const reader = { has, importsOf };
  importCache.set(ctx, reader);
  return reader;
}

export async function pageFiles(ctx, routes, prefix = "") {
  const { has, importsOf } = importsReader(ctx);
  const strip = (f) => (prefix && f.startsWith(prefix) ? f.slice(prefix.length) : f);
  const reach = new Map(), reachedBy = new Map();
  for (const route of routes) {
    const named = (route.files ?? []).map(strip).filter(has);
    // SvelteKit's code for a page stands beside it: its load and its actions
    const own = [...new Set(named.flatMap((f) => [f, ...(f.endsWith("+page.svelte") ? ["+page.server.ts", "+page.ts", "+page.server.js", "+page.js"].map((name) => f.replace(/\+page\.svelte$/, name)).filter(has) : [])]))];
    // Its layouts show round it, so what they reach is on the page too
    const round = (route.layouts ?? []).map(strip).filter(has);
    const seen = new Set([...own, ...round]), queue = [...seen];
    while (queue.length) for (const next of await importsOf(queue.shift())) if (!seen.has(next)) { seen.add(next); queue.push(next); }
    reach.set(route.path, { own, seen });
    for (const f of seen) reachedBy.set(f, (reachedBy.get(f) ?? 0) + 1);
  }
  const owned = new Map();
  for (const [path, { own, seen }] of reach) {
    const files = new Set(own);
    for (const f of seen) if (reachedBy.get(f) === 1) files.add(f);
    if (files.size) owned.set(path, [...files]);
  }
  owned.reached = new Set(reachedBy.keys());
  owned.words = new Set();
  for (const f of reachedBy.keys()) if (reachedBy.get(f) > 1 && /\.[cm]?[jt]s$/.test(f) && saysWords(await ctx.read(f) ?? "")) owned.words.add(f);
  // What each page reaches, its own files (own) and every file on it (seen)
  owned.reach = new Map([...reach].map(([path, { own, seen }]) => [path, { own, seen }]));
  return owned;
}

// Layouts by their framework's name. Each is over the pages below its
// folder: Next.js layout and template files (under app/, src/app/), the
// pages router's _app and _document, React Router's and Remix's app/root,
// TanStack's routes/__root, SvelteKit's +layout. Nuxt's app.vue and
// layouts/ are over every page
const LAYOUT = /(?:^|\/)(?:(?:src\/)?app\/(?:.*\/)?(?:layout|template)|(?:src\/)?pages\/_(?:app|document)|app\/root|routes\/__root)\.[cm]?[jt]sx?$|(?:^|\/)\+layout(?:\.server)?\.(?:svelte|[jt]s)$/;
const EVERY_PAGE_LAYOUT = /^(?:app\/)?(?:app\.vue|layouts\/[^/]+\.vue)$/;
// Style config every page shows
const STYLE_CONFIG = /^(?:tailwind|postcss)\.config\.[cm]?[jt]s$/;

// The app's frame. above: the files that import a page's own file, at any
// depth (App.tsx, main.tsx), and the module scripts a Vite app's index.html
// loads. round: what they import that no page reaches (a header mounted
// round the router, the global CSS). Neither holds a page's own file or a
// backend part's
export async function frameFiles(ctx, owned, parts = []) {
  const { importsOf } = importsReader(ctx);
  const reach = owned.reach ?? new Map();
  const ownedFiles = new Set([...owned.values()].flat()), partFiles = new Set(parts.flatMap((p) => p.files ?? []));
  const pageOwn = new Set([...reach.values()].flatMap((r) => r.own));
  const reached = owned.reached ?? new Set();
  const sources = [...ctx.files].filter((f) => isSource(f) || COMPONENT.test(f));
  // Who imports each file
  const importers = new Map();
  for (const file of sources) for (const target of await importsOf(file)) {
    if (!importers.has(target)) importers.set(target, []);
    importers.get(target).push(file);
  }
  // The files reached from some starting files, not through a page's
  const below = async (start) => {
    const seen = new Set(start), queue = [...start];
    while (queue.length) for (const next of await importsOf(queue.shift())) if (!seen.has(next) && !pageOwn.has(next)) { seen.add(next); queue.push(next); }
    return seen;
  };
  const notPages = (files) => [...files].filter((f) => !ownedFiles.has(f) && !partFiles.has(f) && !reached.has(f));
  // Every file that imports a page's own file, at any depth
  const importing = new Set(), queue = [...pageOwn];
  while (queue.length) for (const from of importers.get(queue.shift()) ?? []) if (!importing.has(from) && !pageOwn.has(from)) { importing.add(from); queue.push(from); }
  const above = new Set([...importing].filter((f) => !ownedFiles.has(f) && !partFiles.has(f)));
  const round = new Set(notPages(await below(importing)).filter((f) => !above.has(f)));
  // A Vite app's entry: the module scripts its index.html loads run on
  // every page, whether or not they import a page (a router by hand)
  const page = [...ctx.files].filter((f) => /(?:^|\/)index\.html$/.test(f)).sort((a, b) => a.length - b.length)[0];
  if (page) {
    const base = page.slice(0, page.lastIndexOf("/") + 1);
    const html = await Promise.resolve(ctx.read(page)).catch(() => "") ?? "";
    const entries = [...html.matchAll(/<script\b[^>]*\btype=["']module["'][^>]*\bsrc=["']\/?([^"'?#]+)["']/gi)].map((m) => base + m[1]).filter((f) => ctx.files.has?.(f) ?? [...ctx.files].includes(f));
    for (const f of entries) if (!ownedFiles.has(f)) { above.add(f); round.delete(f); }
    for (const f of notPages(await below(entries))) if (!above.has(f)) round.add(f);
  }
  return { above, round, below, notPages, ownedFiles, partFiles };
}

// The layouts the framework goes by, each over the pages whose own files are
// below its folder
export function layoutsIn(ctx) {
  return [...ctx.files].filter((file) => LAYOUT.test(file) || EVERY_PAGE_LAYOUT.test(file))
    .map((file) => ({ file, folder: EVERY_PAGE_LAYOUT.test(file) ? "" : file.slice(0, file.lastIndexOf("/") + 1) }));
}

// The layouts round each page, for what is said to be on it: those its router
// names (route.layouts) and those the framework goes by. Of Nuxt's layouts/
// it is in one alone, the one it names or the default.
// Route path → { files: the layouts, seen: they and what they import }
export async function layoutsRound(ctx, owned, routes, prefix = "") {
  const { importsOf } = importsReader(ctx), named = layoutsIn(ctx), given = new Map(routes.map((route) => [route.path, route.layouts ?? []])), below = new Map(), round = new Map();
  const reached = async (file) => {
    if (!below.has(file)) {
      const seen = new Set([file]), queue = [file];
      while (queue.length) for (const next of await importsOf(queue.shift())) if (!seen.has(next)) { seen.add(next); queue.push(next); }
      below.set(file, seen);
    }
    return below.get(file);
  };
  for (const [path, { own }] of owned.reach ?? []) {
    const files = new Set((given.get(path) ?? []).map((f) => (prefix && f.startsWith(prefix) ? f.slice(prefix.length) : f)));
    const its = named.some(({ file }) => NUXT_LAYOUT.test(file)) ? nuxtLayoutOf((await Promise.all(own.map((f) => ctx.read(f)))).join("\n")) : null;
    for (const { file, folder } of named) if (!own.includes(file) && own.some((f) => f.startsWith(folder)) && (!NUXT_LAYOUT.test(file) || NUXT_LAYOUT.exec(file)[1] === its)) files.add(file);
    if (files.size) round.set(path, { files: [...files], seen: new Set((await Promise.all([...files].map(reached))).flatMap((seen) => [...seen])) });
  }
  return round;
}
const NUXT_LAYOUT = /^(?:app\/)?layouts\/([^/]+)\.vue$/;
// definePageMeta({ layout: "admin" }), or false for none. One worked out as it runs is not known
function nuxtLayoutOf(text) {
  const meta = /\bdefinePageMeta\s*(?:<[^>]*>)?\s*\(([^]*?)\)/.exec(text)?.[1] ?? "", said = /\blayout\s*:\s*(?:(["'`])([\w-]+)\1|(\S))/.exec(meta);
  return said ? said[2] ?? null : "default";
}

// The code each page shows but doesn't own, for its pictures alone: what
// it reaches that another page reaches too (a card on two pages); the
// app's frame, the files that import a page's own file (App.tsx, main.tsx)
// and the module scripts a Vite app's index.html loads,
// with what they import that no page reaches (a layout, its header, the
// global CSS); its layouts by name with what they import that no page
// reaches; and the style config. Never a backend part's file (that is
// the code behind). owned: pageFiles' map; parts: backendParts'.
// Route path → [files], app-relative
export async function sharedFiles(ctx, owned, parts = []) {
  const reach = owned.reach ?? new Map();
  const { above, round, below, notPages, ownedFiles, partFiles } = await frameFiles(ctx, owned, parts);
  const frame = new Set([...above, ...round]);
  for (const f of ctx.files) if (STYLE_CONFIG.test(f)) frame.add(f);
  const layouts = [];
  for (const { file, folder } of layoutsIn(ctx)) if (!ownedFiles.has(file) && !partFiles.has(file)) layouts.push({ folder, files: [file, ...notPages(await below([file]))] });
  const shared = new Map();
  for (const [path, files] of owned) {
    const { own = [], seen = new Set() } = reach.get(path) ?? {};
    const mine = new Set(files);
    const list = new Set(frame);
    for (const f of seen) if (!mine.has(f) && !partFiles.has(f)) list.add(f);
    for (const layout of layouts) if (own.some((f) => f.startsWith(layout.folder))) for (const f of layout.files) list.add(f);
    for (const f of mine) list.delete(f);
    if (list.size) shared.set(path, [...list].sort());
  }
  return shared;
}

// What moves the browser from code: a router's navigate, push or replace,
// React Router's <Navigate>, a redirect, SvelteKit's goto, Nuxt's
// navigateTo, and location set or replaced. Leaning to a wait: a router
// held (useNavigate, useRouter, whatever its name) and any mention of
// pushState or replaceState, which a hand-made router reaches by a name
// it builds, count too
const REDIRECT = /\bnavigate\s*\(|<Navigate\b|\bredirect\s*\(|\buse(?:Navigate|Router)\s*\(|\b(?:push|replace)State\b|\b(?:router|history)\.(?:push|replace)\s*\(|\blocation\.(?:assign|replace)\s*\(|\b(?:window|document)\.location\s*=(?!=)|\blocation\.href\s*=(?!=)|\bgoto\s*\(|\bnavigateTo\s*\(/;

// The pages none of whose code can move the browser by itself: not their
// own, not what they reach, not the app's frame or their layouts
// (sharedFiles). Such a page needs no wait for a redirect before its
// picture. Route paths; empty on any failure, so every page waits
export async function redirectFree(scan) {
  const free = new Set();
  const ctx = scan?.ctx;
  if (!ctx) return free;
  try {
    const prefix = scan.app ? `${scan.app}/` : "";
    const owned = await pageFiles(ctx, scan.routes, prefix);
    const shared = await sharedFiles(ctx, owned, []);
    const moves = new Map();
    const movesIn = async (file) => {
      if (!moves.has(file)) moves.set(file, REDIRECT.test(scriptOf(file, await ctx.read(file)) ?? ""));
      return moves.get(file);
    };
    for (const route of scan.routes) {
      const files = new Set([...(owned.reach?.get(route.path)?.seen ?? []), ...(shared.get(route.path) ?? [])]);
      if (!files.size) continue;
      let any = false;
      for (const f of files) if (await movesIn(f)) { any = true; break; }
      if (!any) free.add(route.path);
    }
  } catch { return new Set(); }
  return free;
}

// Each of `paths` with its newest commit: path → { commit, at, subject, by,
// files }, where `files` is every wanted path that commit is the newest for.
// One read of the log however many paths there are, with no pathspecs: git
// given 778 of them took 6.3 s on a real app with 4,800 commits, where the
// whole log read plain takes 0.2 s. The log is read as it comes and matched
// here, and git is stopped as soon as every path has its commit. The cap
// counts the repository's commits, newest first, not only those that touch
// a wanted path.
// Without pathspecs git does no history simplification, so on a merged
// history where it would have left a side branch out (the merge took the
// other side's file whole), the answer here is the newest commit in log
// order that lists the file: the newer date, which is the honest one.
// --relative keeps an app below the repository's root on its own paths and
// leaves out what is outside it; --no-renames lists a moved file under its
// new name, as a pathspec did.
// Exported for its tests
// place: dir's own place in the repository ("apps/web/"), for paths that lead
// out of it (../../packages/ui/src/button.tsx): the log is read whole then
export function lastCommits(dir, paths, deadline, place = "") {
  const whole = paths.some(isOutside), named = (f) => (whole ? inRepo(place, f) : f);
  return new Promise((done) => {
    const found = new Map(), want = new Map(paths.map((f) => [named(f), f]));
    if (!want.size) return done(found);
    const git = spawn("git", [...GIT, "-C", dir, "log", ...(whole ? [] : ["--relative"]), "--name-only", "--no-renames", "--no-merges", `-n${MAX_COMMITS}`,
      "--format=%x1e%h%x1f%ct%x1f%an%x1f%ae%x1f%B%x1d"], { stdio: ["ignore", "pipe", "ignore"] });
    // Stopped at the deadline: the dates found so far, marked cut short
    const timer = setTimeout(() => { found.cut = true; git.kill(); }, Math.max(0, deadline - Date.now()));
    let buffer = "", finished = false;
    const finish = () => { if (finished) return; finished = true; clearTimeout(timer); git.kill(); done(found); };
    const take = (record) => {
      const end = record.indexOf("\x1d");
      if (end < 0) return;
      const [commit, ct, author, email, body = ""] = record.slice(0, end).split("\x1f");
      const files = record.slice(end + 1).split("\n").filter((f) => want.has(f)).map((f) => want.get(f));
      if (!files.length) return;
      const entry = { commit, at: Number(ct) * 1000, subject: body.split("\n")[0].trim(), by: whoMade({ author, email, body }), files };
      for (const f of files) { found.set(f, entry); want.delete(named(f)); }
    };
    git.stdout.setEncoding("utf8");
    git.stdout.on("data", (chunk) => {
      buffer += chunk;
      const records = buffer.split("\x1e");
      buffer = records.pop();
      for (const r of records) { take(r); if (!want.size) break; }
      if (!want.size) finish();
    });
    git.on("error", finish);
    git.on("close", () => { if (!finished) { take(buffer); finish(); } });
  });
}

// Files with changes not committed, relative to dir. Porcelain paths are
// the repository root's, so the app's prefix in the repository goes
// folders: those of the packages it takes in, from there
async function uncommittedFiles(dir, repoPrefix, timeout, folders = []) {
  const { stdout } = await exec("git", [...GIT, "-C", dir, "status", "--porcelain=v1", "-z", "--untracked-files=all", "--no-renames", "--", ".", ...folders], { timeout, maxBuffer: 32 * 1024 * 1024 });
  const files = new Set();
  for (const entry of stdout.split("\0")) {
    if (entry.length < 4 || entry[0] === "D" || entry[1] === "D") continue;
    const path = entry.slice(3);
    if (path.startsWith(repoPrefix) || folders.length) files.add(inApp(repoPrefix, path));
  }
  return files;
}

// scan: scanRepository's result. Returns route path → lastChange, or an
// empty map
export async function readLastChanges(scan, options) {
  return (await readChanges(scan, options)).pages;
}

// Both dates for each page: `pages`, route path → lastChange, the newest
// change to the page's own files; `behind`, route path → the newest change
// to the backend parts its own files call (src/behind.mjs), with `through`
// naming the part; `shared`, route path → the newest change to the code the
// page shows but doesn't own (sharedFiles), for its pictures alone. Empty
// maps outside git or on any failure; `failed: true` when git is there but
// timed out or failed, so a caller can keep the dates it had
export async function readChanges(scan, { timeoutMs = TIMEOUT_MS } = {}) {
  const pages = new Map(), behind = new Map(), shared = new Map();
  const ctx = scan?.ctx;
  if (!ctx) return { pages, behind, shared };
  const deadline = Date.now() + timeoutMs;
  let failed = false;
  try {
    const dir = ctx.root, prefix = scan.app ? `${scan.app}/` : "";
    const [{ stdout: repoPrefix }, owned, remote] = await Promise.all([
      exec("git", [...GIT, "-C", dir, "rev-parse", "--show-prefix"], { timeout: timeoutMs }),
      pageFiles(ctx, scan.routes, prefix),
      originOf(dir, timeoutMs),
    ]);
    const parts = await backendParts(ctx, owned.reached);
    const calls = await pageParts(ctx, owned, parts);
    const sharedOf = await sharedFiles(ctx, owned, parts);
    const all = [...new Set([...owned.values(), ...parts.map((p) => p.files), ...sharedOf.values()].flat())].sort();
    if (!all.length) return { pages, behind, shared };
    const dirty = await uncommittedFiles(dir, repoPrefix.trim(), Math.max(1, deadline - Date.now()), (ctx.packages ?? []).map((folder) => inApp(scan.app, folder)));
    const fileTimes = new Map();
    await Promise.all(all.filter((f) => dirty.has(f)).map(async (f) => {
      const s = await stat(join(dir, f)).catch(() => null);
      if (s) fileTimes.set(f, s.mtimeMs);
    }));
    const commits = await lastCommits(dir, all.filter((f) => !fileTimes.has(f)), deadline, repoPrefix.trim());
    if (commits.cut) failed = true;
    // The newest change among some files, in a lastChange's shape
    const newest = (files) => {
      let best = null;
      for (const f of files) {
        const at = fileTimes.get(f) ?? commits.get(f)?.at;
        if (at != null && (!best || at > best.at)) best = { at, file: f };
      }
      if (!best) return null;
      const commit = fileTimes.has(best.file) ? null : commits.get(best.file);
      // How many of the files the same change touched: the same commit, or
      // work not committed yet
      const touched = commit ? files.filter((f) => !fileTimes.has(f) && commits.get(f) === commit).length : files.filter((f) => fileTimes.has(f)).length;
      return {
        at: new Date(best.at).toISOString(), file: inRepo(scan.app, best.file), files: touched,
        ...(commit ? { commit: commit.commit, subject: commit.subject, by: commit.by, ...(commitUrl(remote, commit.commit) ? { url: commitUrl(remote, commit.commit) } : {}) } : { uncommitted: true }),
      };
    };
    for (const [path, files] of owned) {
      const change = newest(files);
      if (change) pages.set(path, change);
    }
    for (const [path, used] of calls) {
      let best = null;
      for (const part of used) {
        const change = newest(part.files);
        if (change && (!best || change.at > best.at)) best = { ...change, through: { kind: part.kind, name: part.name } };
      }
      if (best) behind.set(path, best);
    }
    for (const [path, files] of sharedOf) {
      const change = newest(files);
      if (change) shared.set(path, { at: change.at, file: change.file });
    }
  } catch (error) {
    const none = error?.code === "ENOENT" || NO_GIT.test(String(error?.stderr ?? ""));
    return { pages: new Map(), behind: new Map(), shared: new Map(), ...(none ? {} : { failed: true }) };
  }
  return { pages, behind, shared, ...(failed ? { failed } : {}) };
}
