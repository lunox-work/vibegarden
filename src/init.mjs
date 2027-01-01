// `vibegarden init`: puts /vibegarden in the app's dev server. It finds the
// app and its framework, adds the devDependency, and adds the plugin to
// vite.config.*, or puts what next.config.* exports through withVibegarden
// (withNextStandIn), which is all a Next app needs. Where that can't be done,
// in an app an earlier init gave a route, and for --preview, Next gets the
// route file and the bubble in its root layout (withNextBubble) instead; a
// static site (output: "export") gets no route, which its build would stop at
// (exportsStatic). It edits a config only when
// the change is one import and one entry in a plugins array it can read (or
// a plugins array of its own where there is none), and writes a vite.config
// only for an app Vite serves from its own index.html with no config;
// otherwise it changes nothing at all, prints the lines to add and exits 0.
// It also writes the Claude Code hook (claudeHooks) in the repository's
// .claude/settings.json; --no-hook leaves it out, or takes it out.
// It leaves the coding agent a few lines in AGENTS.md (agentWrites): to write
// down what it changes, which Changes shows.
// Run again, it changes nothing.
//
// A bare `vibegarden` a person runs at a terminal runs it by itself the
// first time in an app (firstUse), and the skill's agent runs `init --once`,
// which does nothing where init has run before.
// Spec: docs/specs/2026-12-24-init-on-first-use-design.md
//
// --preview sets it up for an app builder's preview (Replit, Emergent): the
// plugin's read-only preview mode, or the vibegarden/next/preview route.
//
// It changes nothing until the app can load vibegarden: a dev config that
// imports a package it can't find stops the dev server (Vite fails its
// restart). When the app doesn't have it, or has an older version than this
// init, init says what it will do (install with the app's package manager,
// then the files it edits) and does it: running init is the go-ahead, at a
// terminal or not. --yes is still accepted, and changes nothing. A copy
// linked from a checkout (npm
// link, file:) is not added to package.json, where an unpublished version
// would break the next install
import { existsSync, readFileSync } from "node:fs";
import { mkdir, readdir, readFile, rm, rmdir, stat, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { delimiter, dirname, join, relative, resolve, sep } from "node:path";
import { lastLines, runQuietly, stillInstalling, whyStopped, wontStart } from "./optional.mjs";
import ts from "typescript";
import { SHOTS_COMMAND, instructionWrites, withAskedIgnored } from "./agent-instruction.mjs";
import { ASKED_FOLDER } from "./change-understood.mjs";
import { NOTES_FOLDER } from "./change-notes.mjs";
import { allowedIn } from "./allowed.mjs";
import { findApp } from "./routes/detect.mjs";
import { LOCKFILES, VITE_CONFIGS, appLocation, markSetUp, suitePaths, wasSetUp } from "./suite-paths.mjs";
import { loadSettings } from "./settings.mjs";
import { exists, firstLine } from "./util.mjs";

const INIT_USAGE = "vibegarden init [<app folder>] [--preview] [--no-open] [--no-hook] [--once]";
const IMPORT_LINE = 'import vibegarden from "vibegarden/vite";';
// cached: the app turns on Next's Cache Components, whose build stops at any
// file that says what is dynamic; a route that reads its request is, there
function nextRoute(ext, { agent = true, preview = false, cached = false } = {}) {
  const param = ext === "ts" ? "request: Request" : "request";
  return `${cached ? "" : 'export const dynamic = "force-dynamic";\n\n'}export async function GET(${param}) {
  if (process.env.NODE_ENV !== "development") return new Response(null, { status: 404 });
  const handler = await import("vibegarden/next${preview ? "/preview" : ""}");
  return handler.GET(request);
}

export const HEAD = GET;
${agent && !preview ? "export const POST = GET;\n" : ""}`;
}
// The route as init wrote it, in either mode or an older one, whatever a
// formatter did to its spaces, quotes and semicolons
const bare = (text) => text.replace(/[\s;'"]/g, "");
const isOurRoute = (text) => ["ts", "js"].some((ext) => [{ agent: false }, {}, { preview: true }, { cached: true }, { preview: true, cached: true }].some((mode) => bare(nextRoute(ext, mode)) === bare(text)));
const pluginCall = (preview) => (preview ? "vibegarden({ preview: true })" : "vibegarden()");
const NEXT_CONFIGS = ["next.config.js", "next.config.mjs", "next.config.ts"];
const optionalText = (path) => readFile(path, "utf8").catch((error) => {
  if (error.code === "ENOENT") return null;
  throw error;
});

// What Vibegarden 0.5.0's init wrote for before and after, set aside on
// 2026-12-12: a marked note in AGENTS.md (and CLAUDE.md when it stood
// alone; src/agent-instruction.mjs) and four Claude Code hooks running bin/hook.mjs. A later init
// takes out exactly those, so the agent isn't sent to commands that are
// refused, and writes today's two hooks (claudeHooks); the person's own
// words, hooks and settings stay as they are, and no file is removed
export const HOOK_MARK = "node_modules/vibegarden/bin/hook.mjs";
const isOurs = (hook) => String(hook?.command ?? "").includes(HOOK_MARK);
// The app a hook of ours is for: --app's folder, "" for the repository's own
const appOf = (hook) => { const m = / --app ("(?:[^"\\]|\\.)*"|\S+?)(?:;|\s|$)/.exec(hook.command); return m ? m[1].replace(/^"|"$/g, "") : ""; };
const verbOf = (hook) => /\b(turn-start|turn-end|listen)\b/.exec(hook.command.split(HOOK_MARK).at(-1))?.[1] ?? null;
const isOldHook = (hook) => isOurs(hook) && !verbOf(hook);

// Today's hooks: a line to the person as a turn ends, where it changed
// something to look at on the tree (src/turn-start.mjs, src/turn-end.mjs;
// docs/specs/2026-12-23-change-hook-design.md). script: the hook's file from
// the repository's root. A clone with no node_modules yet, or a machine with
// no node, says nothing: a file that isn't there is an import that fails
// quietly, and the shell always leaves with 0
// And the one that waits beside an open session for what the person sends it
// from the garden (src/inbox.mjs), for a week at most: it alone may leave with
// 2, which is what hands the prompt over (asyncRewake)
const WEEK_S = 7 * 24 * 3600;
const HOOK_EVENTS = { SessionStart: [["listen", WEEK_S]], UserPromptSubmit: [["turn-start", 10]], Stop: [["turn-end", 20], ["listen", WEEK_S]] };
export function claudeHooks(script, app = null) {
  const run = `node -e "import(require('node:url').pathToFileURL(process.argv[1])).catch(()=>{})"`;
  return Object.fromEntries(Object.entries(HOOK_EVENTS).map(([event, hooks]) => [event, hooks.map(([verb, timeout]) => (
    { type: "command", command: `${run} "$CLAUDE_PROJECT_DIR/${script}" ${verb}${app ? ` --app "${app}"` : ""}; ${verb === "listen" ? "[ $? -eq 2 ] && exit 2; " : ""}exit 0`, timeout, ...(verb === "listen" ? { asyncRewake: true } : {}) }))]));
}
// The settings file with those hooks (null: without any of ours) in place of
// any this app had: { text, had, old } or { unchanged }, or { reason } to
// leave it alone. The person's own hooks, their order and every other
// setting stay. oldOnly: only 0.5.0's go
export function withClaudeHooks(text, wanted, app = null, { oldOnly = false } = {}) {
  if (text === null || !text.trim()) return wanted ? { text: `${JSON.stringify({ hooks: Object.fromEntries(Object.entries(wanted).map(([event, hooks]) => [event, [{ hooks }]])) }, null, 2)}\n` } : { unchanged: true };
  if (!wanted && !text.includes(HOOK_MARK)) return { unchanged: true };
  let settings;
  try { settings = JSON.parse(text); } catch { return { reason: "it isn't plain JSON" }; }
  if (!settings || typeof settings !== "object" || Array.isArray(settings)) return { reason: "it isn't plain JSON settings" };
  const hooks = settings.hooks ?? {};
  if (typeof hooks !== "object" || Array.isArray(hooks) || Object.values(hooks).some((v) => !Array.isArray(v))) return { reason: "its hooks aren't in the usual shape" };
  const next = {};
  let old = false, had = false;
  for (const [event, groups] of Object.entries(hooks)) {
    const kept = [];
    const due = new Map((wanted?.[event] ?? []).map((hook) => [verbOf(hook), hook]));
    for (const group of groups) {
      if (!Array.isArray(group?.hooks) || !group.hooks.some(isOurs)) { kept.push(group); continue; }
      const left = [];
      for (const hook of group.hooks) {
        if (isOldHook(hook)) old = true;
        else if (!oldOnly && isOurs(hook) && appOf(hook) === (app ?? "")) {
          had = true;
          // Updated where it stands
          const now = due.get(verbOf(hook));
          if (now) { left.push({ ...hook, ...now }); due.delete(verbOf(hook)); }
        } else left.push(hook);
      }
      if (left.length) kept.push({ ...group, hooks: left });
    }
    if (due.size) kept.push({ hooks: [...due.values()] });
    if (kept.length || !groups.length) next[event] = kept;
  }
  for (const event of Object.keys(wanted ?? {})) next[event] ??= [{ hooks: wanted[event] }];
  const out = { ...settings };
  if (Object.keys(next).length) out.hooks = next; else delete out.hooks;
  const indent = text.match(/^[ \t]+(?=")/m)?.[0] ?? "  ";
  if (JSON.stringify(out) === JSON.stringify(settings)) return { unchanged: true };
  return { text: JSON.stringify(out, null, indent) + (text.endsWith("\n") ? "\n" : ""), had, old };
}
// The settings file with, or without, the one rule that lets Claude Code run
// the command the agent's note asks for (src/shots.mjs) without asking: that
// command whole, and nothing after it. Null where nothing changes, or where
// the person's own rules ask about it, refuse it or aren't in the usual shape
export const SHOTS_RULE = `Bash(${SHOTS_COMMAND})`;
export function withShotsRule(text, wanted) {
  let settings;
  try { settings = text?.trim() ? JSON.parse(text) : {}; } catch { return null; }
  if (!settings || typeof settings !== "object" || Array.isArray(settings)) return null;
  const { permissions = {} } = settings;
  if (!permissions || typeof permissions !== "object" || Array.isArray(permissions) || [permissions.allow, permissions.ask, permissions.deny].some((list) => list !== undefined && !Array.isArray(list))) return null;
  const { allow = [], ask = [], deny = [] } = permissions, has = allow.includes(SHOTS_RULE);
  if (has === wanted || (wanted && [...ask, ...deny].includes(SHOTS_RULE))) return null;
  const left = wanted ? [...allow, SHOTS_RULE] : allow.filter((rule) => rule !== SHOTS_RULE), rules = { ...permissions, allow: left }, out = { ...settings, permissions: rules };
  if (!left.length) delete rules.allow;
  if (!Object.keys(rules).length) delete out.permissions;
  return JSON.stringify(out, null, text?.match(/^[ \t]+(?=")/m)?.[0] ?? "  ") + (!text?.trim() || text.endsWith("\n") ? "\n" : "");
}
// Whether the agent is asked to show a before and after in its chat: not
// where the settings turn it off, or leave out the note that asks
async function asksShots(dir) {
  const { repo, app } = await appLocation(dir), { settings } = await suitePaths(repo, join(dir, ".vibegarden"), null, app || null).then(loadSettings);
  return settings.changes !== "deterministic" && settings.shots !== false;
}
// The note for the coding agent (src/agent-instruction.mjs), unless the app's
// settings go by the code alone. Where git ignores what the agent would write,
// it never comes in with a change: said
async function agentWrites(dir, shown, say, { preview }) {
  const { repo, app } = await appLocation(dir), at = app ? app.split(sep).join("/") : "";
  const { settings } = await suitePaths(repo, join(dir, ".vibegarden"), null, app || null).then(loadSettings);
  const on = settings.changes !== "deterministic", folder = join(dir, NOTES_FOLDER);
  const writes = await instructionWrites({ dir, at, repo, shown, on, preview, shots: !preview && settings.shots !== false });
  const ignored = (path) => runQuietly("git", ["check-ignore", "-q", path], { cwd: repo, timeoutMs: 5000 }).then((r) => r.code === 0, () => false);
  // What a person asked for stays out of the repository. The line stays with the
  // note taken out: files written before may still be there
  if (on && !await ignored(join(dir, ASKED_FOLDER, "a.json"))) {
    const path = join(dir, ".vibegarden", ".gitignore"), text = await optionalText(path), next = withAskedIgnored(text);
    if (next) writes.push({ path, text: next, said: `${text === null ? "Wrote" : "Added a line to"} ${shown(path)}: what your coding agent writes of what you asked for stays on this computer` });
  }
  if (on && writes.length && await ignored(join(folder, "a.json"))) say(`git ignores ${shown(folder)}, where your coding agent writes down its changes, so Changes can’t show them.`);
  return writes;
}
// Where the app loads the hook's file from, from the repository's root: its
// own node_modules, or one above it in a workspace. Null with none
async function hookScript(repo, dir) {
  for (let at = dir; ; at = dirname(at)) {
    if (await exists(join(at, HOOK_MARK))) return relative(repo, join(at, HOOK_MARK)).split(sep).join("/");
    if (at === repo || dirname(at) === at) return null;
  }
}
// The Claude Code hooks in the repository's shared settings. Worked out after
// the install, which decides which node_modules holds the hook's file.
// hook: false takes them out (--no-hook), and a builder's preview never gets
// them: there is no Claude Code session of the person's there
async function hookWrites(dir, shown, say, { hook, preview }) {
  const { repo, app } = await appLocation(dir), path = join(repo, ".claude", "settings.json"), before = await optionalText(path);
  const place = app ? app.split(sep).join("/") : null, on = hook && !preview;
  const left = (reason) => say(`Couldn't ${on ? "add the Claude Code hook to" : "take the Vibegarden hooks out of"} ${shown(path)} safely: ${reason}. Left it alone.`);
  if (!on) {
    // Only what is ours goes; --preview takes out 0.5.0's alone
    const edit = withClaudeHooks(before, null, place, { oldOnly: hook });
    if (edit.reason) { left(edit.reason); return []; }
    // The rule goes with the last app's hooks; --preview leaves it as it is
    const text = edit.text ?? before, last = !hook && text && !text.includes(HOOK_MARK) ? withShotsRule(text, false) : null;
    if (!edit.text && !last) return [];
    return [{ path, text: last ?? edit.text, said: [edit.text && `Took the ${edit.had ? "" : "old "}Vibegarden hooks out of ${shown(path)}`, last && `Took the rule for ${SHOTS_COMMAND} out of ${shown(path)}`].filter(Boolean).join("\n") }];
  }
  const asks = await asksShots(dir);
  // The hooks' edit with the rule's on top: { text, said }, or null for neither. An
  // app that isn't asked takes the rule out only where no other app has hooks
  const hooksIn = (text) => { try { return Object.values(JSON.parse(text || "{}")?.hooks ?? {}).flat(); } catch { return []; } };
  const ruled = (edit) => {
    const text = edit?.text ?? before, others = !asks && hooksIn(text).some((group) => group?.hooks?.some((one) => isOurs(one) && appOf(one) !== (place ?? "")));
    const next = others ? null : withShotsRule(text, asks);
    if (!edit?.text && !next) return null;
    return { text: next ?? edit.text, said: [edit?.said, next && (asks ? `Added a rule to ${shown(path)}: Claude Code may run ${SHOTS_COMMAND} without asking, to show you the before and after of what it changed` : `Took the rule for ${SHOTS_COMMAND} out of ${shown(path)}`)].filter(Boolean).join("\n") };
  };
  const dry = withClaudeHooks(before, claudeHooks(HOOK_MARK, place), place);
  if (dry.reason) { left(dry.reason); return []; }
  const here = await hookScript(repo, dir);
  if (here && withClaudeHooks(before, claudeHooks(here, place), place).unchanged && !ruled(null)) return [];
  return [{ path, prepare: async () => {
    const script = await hookScript(repo, dir);
    // Nowhere to run it from (Yarn's Plug'n'Play): only 0.5.0's go
    if (!script) {
      const without = withClaudeHooks(before, null, place, { oldOnly: true });
      return without.text ? { text: without.text, said: `Took the old Vibegarden hooks out of ${shown(path)}` } : null;
    }
    const edit = withClaudeHooks(before, claudeHooks(script, place), place);
    if (!edit.text) return ruled(null);
    return ruled({ text: edit.text, said: edit.had ? `Updated the Vibegarden hook in ${shown(path)}`
      : `Added a Claude Code hook to ${shown(path)}${edit.old ? ", in place of the old Vibegarden hooks" : ""}: when a turn changes a page or what is behind it, one line says so with a link to it on the tree, and what you send from the garden goes to the session you have open. To take it out: vibegarden init --no-hook` });
  } }];
}

async function configName(dir, names) {
  for (const name of names) if (await exists(join(dir, name))) return name;
  return null;
}

// How the app has vibegarden: "installed" from a registry, "linked" from a
// checkout (the resolved path leaves node_modules), or null when it can't
export function vibegardenIn(dir) {
  try {
    const found = createRequire(join(dir, "package.json")).resolve("vibegarden/package.json");
    return found.includes(`${sep}node_modules${sep}`) ? "installed" : "linked";
  } catch { return null; }
}

// The version of vibegarden the app has installed, or null
function installedVersion(dir) {
  try {
    const found = createRequire(join(dir, "package.json")).resolve("vibegarden/package.json");
    return JSON.parse(readFileSync(found, "utf8")).version ?? null;
  } catch { return null; }
}
// Whether version a is older than b, by major, minor and patch
export function olderVersion(a, b) {
  const parts = (v) => String(v).split(/[.+-]/).slice(0, 3).map((n) => Number.parseInt(n, 10) || 0);
  const [x, y] = [parts(a), parts(b)];
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] < y[i];
  return false;
}

// A command this machine can run, from PATH
export function onPath(command, path = process.env.PATH ?? "") {
  return path.split(delimiter).some((dir) => dir && existsSync(join(dir, command)));
}
// The app's package manager: its packageManager field, else the nearest
// lockfile in its folder or above it (a workspace keeps one at its root).
// The package.json's packageManager wins. A folder with lockfiles for more
// than one (an app builder's export carries bun's and npm's) gets the one
// that installed its node_modules, else the first this machine has
export async function packageManager(dir, { has = onPath } = {}) {
  for (let at = dir; ; at = dirname(at)) {
    const named = JSON.parse((await optionalText(join(at, "package.json"))) ?? "{}").packageManager?.match(/^(npm|pnpm|yarn|bun)@/)?.[1];
    if (named) return named;
    const found = [];
    for (const [file, manager] of LOCKFILES) if (!found.includes(manager) && await exists(join(at, file))) found.push(manager);
    if (found.length > 1 && found.includes("npm") && await exists(join(at, "node_modules", ".package-lock.json"))) return "npm";
    if (found.length) return found.find((manager) => has(manager)) ?? found[0];
    if (dirname(at) === at || await exists(join(at, ".git"))) return "npm";
  }
}

// pnpm 11 and on stop an install whose packages have build scripts the app
// hasn't allowed (ERR_PNPM_IGNORED_BUILDS), the app's own esbuild included.
// That stays a note, as in pnpm 10: allowing them is the app's choice, and
// vibegarden needs no build script. Older pnpm takes the setting too
export function installCommand(manager, version) {
  const spec = `vibegarden@^${version}`;
  return { npm: ["npm", "install", "--save-dev", spec], pnpm: ["pnpm", "add", "--save-dev", "--config.strict-dep-builds=false", spec], yarn: ["yarn", "add", "--dev", spec], bun: ["bun", "add", "--dev", spec] }[manager];
}
// The packages whose build scripts pnpm held back, from the end of what it
// said (pnpm 10 and 11: "Ignored build scripts: a@1, b@2."; pnpm 12 lists
// "Packages awaiting approval:" with a build line each), and the command it
// names for allowing them
export function heldBuilds(tail) {
  const text = String(tail ?? "");
  const listed = text.match(/Ignored build scripts: ([^\n]+)/)?.[1].replace(/\.\s*$/, "").split(/,\s*/) ?? [];
  const awaiting = text.split(/Packages awaiting approval:\n/)[1]?.split("\n").map((line) => line.match(/^\s+(\S+)\s+.*\bbuild\b/)?.[1]).filter(Boolean) ?? [];
  const names = [...new Set([...listed, ...awaiting].map((name) => name.trim()).filter(Boolean))];
  return names.length ? { names, approve: text.match(/Run "(pnpm approve[\w-]*)"/)?.[1] ?? "pnpm approve-builds" } : null;
}

// What an install may change in the app's files: its package.json and every
// lockfile from its folder up to the repository's root (a workspace keeps
// one at its root), as they were before it ran, and its node_modules folders
async function beforeInstall(dir) {
  const files = new Map(), modules = new Map();
  for (let at = dir; ; at = dirname(at)) {
    if (at === dir) files.set(join(at, "package.json"), await optionalText(join(at, "package.json")));
    for (const [name] of LOCKFILES) {
      const path = join(at, name), text = await optionalText(path);
      // A lockfile new in the app's folder is the install's own
      if (text !== null || at === dir) files.set(path, text);
    }
    modules.set(join(at, "node_modules"), await stat(join(at, "node_modules")).then((s) => s.mtimeMs, () => null));
    if (dirname(at) === at || await exists(join(at, ".git"))) return { files, modules };
  }
}
// Puts the package.json and lockfiles back as they were before an install
// that stopped, and says so in words: what was put back, and whether
// node_modules changed (init can't put that back)
async function afterFailedInstall({ files, modules }, manager, shown) {
  const back = [];
  for (const [path, text] of files) {
    const now = await optionalText(path);
    if (now === text) continue;
    if (text === null) await rm(path, { force: true });
    else await writeFile(path, text);
    back.push(shown(path));
  }
  let touched = false;
  for (const [path, mtime] of modules) if (await stat(path).then((s) => s.mtimeMs, () => null) !== mtime) touched = true;
  const names = back.length > 1 ? `${back.slice(0, -1).join(", ")} and ${back.at(-1)}` : back.join("");
  return [
    back.length ? `Put back ${names} as ${back.length > 1 ? "they were" : "it was"}.` : "",
    touched ? `node_modules may still hold what ${manager} added: ${manager} install puts it back in step with package.json.` : "",
    "Changed nothing else.",
  ].filter(Boolean).join(" ");
}

// The version of pnpm or yarn a packageManager field pins ("pnpm@12.23.0",
// with or without its +sha512 hash), or null
export function pinOf(field) {
  const [, manager, version] = String(field ?? "").match(/^(pnpm|yarn)@(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)(?:\+.*)?$/) ?? [];
  return manager ? { manager, version } : null;
}
// The pin of the nearest package.json that names a manager, from the folder
// up to its repository's root
export async function pinnedManager(dir) {
  for (let at = dir; ; at = dirname(at)) {
    const field = JSON.parse((await optionalText(join(at, "package.json"))) ?? "{}").packageManager;
    if (field) return pinOf(field);
    if (dirname(at) === at || await exists(join(at, ".git"))) return null;
  }
}
// What runs that very version through npx, for where the manager on PATH
// won't start (corepack's shim can't start pnpm 12). Yarn 2 and on is
// published as @yarnpkg/cli-dist; the yarn package stops at 1
export function throughNpx({ manager, version }) {
  const pkg = manager === "yarn" && Number(version.split(".")[0]) >= 2 ? `@yarnpkg/cli-dist@${version}` : `${manager}@${version}`;
  return ["npx", "-y", "-p", pkg, manager];
}
// How long `<manager> --version` may take to say whether it starts: corepack
// or npx may download the manager first
export const STARTS_WITHIN_MS = 60_000;

async function ownVersion() {
  return JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8")).version;
}

// package.json with the devDependency, keeping its indent and final newline
function withDevDependency(text, version) {
  const pkg = JSON.parse(text);
  if (pkg.dependencies?.vibegarden || pkg.devDependencies?.vibegarden) return null;
  pkg.devDependencies = { ...pkg.devDependencies, vibegarden: `^${version}` };
  pkg.devDependencies = Object.fromEntries(Object.entries(pkg.devDependencies).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
  const indent = text.match(/^[ \t]+(?=")/m)?.[0] ?? "  ";
  return JSON.stringify(pkg, null, indent) + (text.endsWith("\n") ? "\n" : "");
}

function exportedConfig(source) {
  const exported = source.statements.find(ts.isExportAssignment)?.expression ??
    source.statements.find((node) => ts.isExpressionStatement(node) &&
      ts.isBinaryExpression(node.expression) && node.expression.left.getText(source) === "module.exports")?.expression.right;
  const vars = source.statements.filter(ts.isVariableStatement).flatMap((node) => [...node.declarationList.declarations]);
  return exported && ts.isIdentifier(exported) ? vars.find((node) => node.name.getText(source) === exported.text)?.initializer : exported;
}

function unwrap(node) {
  while (node && (ts.isSatisfiesExpression(node) || ts.isAsExpression(node) || ts.isParenthesizedExpression(node))) node = node.expression;
  return node;
}

// The object a next.config exports, followed through what wraps it: a name
// to the object it was declared with, withX(config) and withX(options)(config)
// to the config handed in, plugins.reduce((config, plugin) => plugin(config),
// config) to where it starts. A wrapper's first argument is the config
// (withX(config, options)), never a later one, which holds the wrapper's own
// options. Null when no object is written there
function nextConfigObject(source) {
  const vars = source.statements.filter(ts.isVariableStatement).flatMap((node) => [...node.declarationList.declarations]);
  const seen = new Set();
  const follow = (node, depth = 0) => {
    node = unwrap(node);
    if (!node || depth > 8) return null;
    if (ts.isObjectLiteralExpression(node)) return node;
    if (ts.isIdentifier(node)) {
      if (seen.has(node.text)) return null;
      seen.add(node.text);
      const declared = vars.filter((v) => v.name.getText(source) === node.text);
      return declared.length === 1 && declared[0].initializer ? follow(declared[0].initializer, depth + 1) : null;
    }
    if (!ts.isCallExpression(node)) return null;
    const callee = unwrap(node.expression);
    if (ts.isPropertyAccessExpression(callee) && callee.name.text === "reduce") return node.arguments.length === 2 ? follow(node.arguments[1], depth + 1) : null;
    const first = node.arguments[0];
    return first && !ts.isSpreadElement(first) ? follow(first, depth + 1) : null;
  };
  return follow(exportedConfig(source));
}
// Whether a next.config turns on Cache Components, in a choice too
export const cachesComponents = (text) => /\bcacheComponents["']?\s*:\s*(?!false\b)\S/.test(String(text ?? "").replace(/\/\*[\s\S]*?\*\/|(^|[^:])\/\/.*$/gm, "$1"));
// Whether a next.config may make a static site: output: "export", in a choice
// too (output: process.env.CI ? "export" : undefined), by a name the file
// declares, or set afterwards (config.output = "export"). Such a build stops
// at any route that answers as it is asked, so init writes none there: the
// dev server serves /vibegarden through withNextStandIn's line alone
export function exportsStatic(text, file) {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const named = new Set();
  let found = false;
  const says = (node) => {
    if (ts.isStringLiteralLike(node) && node.text === "export") found = true;
    else if (ts.isIdentifier(node)) named.add(node.text);
    ts.forEachChild(node, says);
  };
  const isOutput = (name) => (ts.isIdentifier(name) || ts.isStringLiteral(name)) && name.text === "output";
  const look = (node) => {
    if (ts.isPropertyAssignment(node) && isOutput(node.name)) says(node.initializer);
    if (ts.isShorthandPropertyAssignment(node) && isOutput(node.name)) named.add("output");
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken && ts.isPropertyAccessExpression(node.left) && isOutput(node.left.name)) says(node.right);
    ts.forEachChild(node, look);
  };
  look(source);
  const declared = (node) => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && named.has(node.name.text) && node.initializer) {
      const value = unwrap(node.initializer), either = ts.isConditionalExpression(value) ? [value.whenTrue, value.whenFalse].map(unwrap) : [value];
      if (either.some((v) => ts.isStringLiteralLike(v) && v.text === "export")) found = true;
    }
    ts.forEachChild(node, declared);
  };
  if (!found && named.size) declared(source);
  return found;
}
// Whether a next.config names vibegarden in a list of external packages
// already, wherever in the file that list is written
function namesExternal(source) {
  let named = false;
  const look = (node) => {
    if (ts.isPropertyAssignment(node) && (ts.isIdentifier(node.name) || ts.isStringLiteral(node.name)) && EXTERNAL_KEYS.includes(node.name.text)) {
      const list = unwrap(node.initializer);
      if (list && ts.isArrayLiteralExpression(list) && list.elements.some((e) => ts.isStringLiteral(e) && e.text === "vibegarden")) named = true;
    }
    if (!named) ts.forEachChild(node, look);
  };
  look(source);
  return named;
}
const EXTERNAL_KEYS = ["serverExternalPackages", "serverComponentsExternalPackages"];
// The line a person adds to a next.config init couldn't change
const nextExternalLine = (legacy = false) => (legacy ? 'experimental: { serverComponentsExternalPackages: ["vibegarden"] },' : 'serverExternalPackages: ["vibegarden"],');

// A config made by a function, as app builders write it: defineConfig(({ mode })
// => ({ … })), or a function that works things out first and ends by
// returning the object, its one return. Returns { config, body }: body, the
// function's own statements, where a list it names is looked for
function returned(node) {
  if (!node || !(ts.isArrowFunction(node) || ts.isFunctionExpression(node))) return { config: node, body: [] };
  if (!ts.isBlock(node.body)) return { config: unwrap(node.body), body: [] };
  const statements = node.body.statements, last = statements.at(-1);
  let returns = 0;
  const count = (n) => { if (ts.isReturnStatement(n)) returns++; if (!ts.isFunctionLike(n) && !ts.isClassLike(n)) ts.forEachChild(n, count); };
  ts.forEachChild(node.body, count);
  return returns === 1 && last && ts.isReturnStatement(last) ? { config: unwrap(last.expression), body: statements } : { config: null, body: [] };
}

// The list a name stands for: a const declared once with a plain list, in
// the config function or at the top of the file, never assigned again
function namedList(name, statements, source) {
  const found = statements.filter(ts.isVariableStatement).flatMap((s) => [...s.declarationList.declarations].map((d) => ({ d, constant: (s.declarationList.flags & ts.NodeFlags.Const) !== 0 })))
    .filter(({ d }) => ts.isIdentifier(d.name) && d.name.text === name);
  if (found.length !== 1 || !found[0].constant) return null;
  const list = unwrap(found[0].d.initializer);
  if (!list || !ts.isArrayLiteralExpression(list)) return null;
  let assigned = false;
  const look = (n) => { if (ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.EqualsToken && ts.isIdentifier(n.left) && n.left.text === name) assigned = true; ts.forEachChild(n, look); };
  look(source);
  return assigned ? null : list;
}

function propertiesOf(config, key) {
  return config.properties.filter((prop) => {
    const name = prop.name;
    return name && (ts.isIdentifier(name) || ts.isStringLiteral(name)) && name.text === key;
  });
}

// vite.config with the import and the plugin, or why it can't be done safely
export function withVitePlugin(text, file, options = {}) {
  const edit = vitePluginEdit(text, file, options);
  return !edit.text || readsAsBefore(text, edit.text, file) ? edit : { reason: "the edit wouldn't leave it readable" };
}
function vitePluginEdit(text, file, { preview = false } = {}) {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith("ts") ? ts.ScriptKind.TS : ts.ScriptKind.JS);
  if (source.parseDiagnostics.length) return { reason: "it has a syntax error" };
  const imports = source.statements.filter(ts.isImportDeclaration);
  if (imports.some((node) => node.moduleSpecifier.text === "vibegarden/vite")) {
    // Already set up: switch between the two plain calls init writes
    const from = pluginCall(!preview), to = pluginCall(preview);
    if (text.split(from).length === 2 && !text.includes(to)) return { text: text.replace(from, to), switched: true };
    return { unchanged: true };
  }
  if (/\brequire\s*\(/.test(text) && !source.statements.some(ts.isImportDeclaration)) return { reason: "it uses require" };
  let config = unwrap(exportedConfig(source));
  if (config && ts.isCallExpression(config) && config.expression.getText(source) === "defineConfig") config = unwrap(config.arguments[0]);
  const made = returned(config);
  config = made.config;
  if (!config || !ts.isObjectLiteralExpression(config) || config.properties.some(ts.isSpreadAssignment)) return { reason: "its exported config isn't a plain object" };
  const properties = propertiesOf(config, "plugins");
  const withImport = (next) => {
    const after = imports.length ? imports.at(-1).end : 0;
    return after ? next.slice(0, after) + "\n" + IMPORT_LINE + next.slice(after) : IMPORT_LINE + "\n" + next;
  };
  // No plugins yet: a list of its own, first in the object, laid out as
  // the object's first property is
  if (!properties.length) {
    const open = config.getStart(source) + 1, first = config.properties[0];
    const entry = `plugins: [${pluginCall(preview)}]`;
    if (!first) return { text: withImport(text.slice(0, open) + ` ${entry} ` + text.slice(config.end - 1)) };
    const between = text.slice(open, first.getStart(source)), line = between.lastIndexOf("\n");
    const insert = line >= 0 ? `\n${between.slice(line + 1)}${entry},` : ` ${entry},`;
    return { text: withImport(text.slice(0, open) + insert + text.slice(open)) };
  }
  if (properties.length !== 1 || !(ts.isPropertyAssignment(properties[0]) || ts.isShorthandPropertyAssignment(properties[0]))) return { reason: "it needs one plugins list" };
  let list = ts.isShorthandPropertyAssignment(properties[0]) ? properties[0].name : unwrap(properties[0].initializer);
  // [react(), mode === "development" && tagger()].filter(Boolean): the list is before .filter
  if (ts.isCallExpression(list) && ts.isPropertyAccessExpression(list.expression) && list.expression.name.text === "filter") list = unwrap(list.expression.expression);
  // const plugins = [react(), …], then plugins.filter(Boolean): that list
  if (ts.isIdentifier(list)) list = namedList(list.text, [...made.body, ...source.statements], source) ?? list;
  if (!ts.isArrayLiteralExpression(list)) return { reason: "its plugins aren't a plain list" };
  const last = list.elements.at(-1);
  const at = last ? last.end : list.getStart(source) + 1;
  const entry = (last ? ", " : "") + pluginCall(preview);
  return { text: withImport(text.slice(0, at) + entry + text.slice(at)) };
}

// The bubble on a Next app's pages: two lines in the root layout, a
// next/script element loaded only in development (a build leaves it out)
// and its import. Returns { text } (null when the layout has it already)
// or { reason } when the layout can't be changed safely: no single
// </body>, or something else already named Script
export const NEXT_BUBBLE_IMPORT = 'import Script from "next/script";';
export const nextBubbleElement = (name = "Script") => `{process.env.NODE_ENV === "development" && <${name} src="/vibegarden/bubble.js" strategy="afterInteractive" />}`;
// The pages router's _document takes a plain script (next/script there
// runs before the page only), so it needs no import
export const DOCUMENT_BUBBLE = '{process.env.NODE_ENV === "development" && <script src="/vibegarden/bubble.js" defer />}';
// A _document for a pages folder that has none: Next's own, with the bubble
export const nextDocument = () => `import { Html, Head, Main, NextScript } from "next/document";

export default function Document() {
  return (
    <Html>
      <Head />
      <body>
        <Main />
        <NextScript />
        ${DOCUMENT_BUBBLE}
      </body>
    </Html>
  );
}
`;
// document: the pages router's _document, which takes DOCUMENT_BUBBLE
export function withNextBubble(text, { document = false } = {}) {
  if (text.includes("/vibegarden/bubble.js")) return { text: null };
  const bodies = text.split("</body>").length - 1;
  if (bodies !== 1) return { reason: bodies ? "it has more than one </body>" : "it has no </body>" };
  if (document) {
    const out = text.replace(/^([ \t]*)<\/body>/m, (whole, indent) => `${indent}  ${DOCUMENT_BUBBLE}\n${whole}`);
    const done = out === text ? text.replace("</body>", `${DOCUMENT_BUBBLE}</body>`) : out;
    return readsAsBefore(text, done, "_document.tsx") ? { text: done } : { reason: "the edit wouldn't leave it readable" };
  }
  const imported = /^import\s+(\w+)\s+from\s+["']next\/script["'];?[ \t]*$/m.exec(text)?.[1];
  if (!imported && /\bScript\b/.test(text)) return { reason: "it already has something named Script" };
  const name = imported ?? "Script";
  // The element before </body>: on a line of its own when </body> is
  let out = text.replace(/^([ \t]*)<\/body>/m, (whole, indent) => `${indent}  ${nextBubbleElement(name)}\n${whole}`);
  if (out === text) out = text.replace("</body>", `${nextBubbleElement(name)}</body>`);
  if (!imported) {
    // The import on the line after the last import statement, else after
    // the directives ("use client"), else at the top: where the parser
    // says they end, so a comment after one is no trouble
    const source = ts.createSourceFile("layout.tsx", out, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const imports = source.statements.filter(ts.isImportDeclaration);
    const directives = [];
    for (const st of source.statements) {
      if (!ts.isExpressionStatement(st) || !ts.isStringLiteral(st.expression)) break;
      directives.push(st);
    }
    const last = imports.at(-1) ?? directives.at(-1);
    if (!last) out = `${NEXT_BUBBLE_IMPORT}\n${out}`;
    else {
      const eol = out.indexOf("\n", last.end);
      out = eol < 0 ? `${out}\n${NEXT_BUBBLE_IMPORT}` : `${out.slice(0, eol + 1)}${NEXT_BUBBLE_IMPORT}\n${out.slice(eol + 1)}`;
    }
  }
  return readsAsBefore(text, out, "layout.tsx") ? { text: out } : { reason: "the edit wouldn't leave it readable" };
}

// Whether an edit leaves a file that read without a syntax error still so:
// init never writes one it made unreadable (a file broken already is no worse)
export function readsAsBefore(before, after, file) {
  // A .ts file may hold <T> casts, which TSX reads as markup; .js reads JSX
  const kind = /\.tsx$/.test(file) ? ts.ScriptKind.TSX : /\.[cm]?ts$/.test(file) ? ts.ScriptKind.TS : ts.ScriptKind.JSX;
  const errors = (text) => ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, kind).parseDiagnostics.length;
  return errors(before) > 0 || errors(after) === 0;
}

// Whether something is spread into a config that may set one of these keys: a
// spread is read through where its object is written there, in a choice
// (...(process.env.X ? { allowedDevOrigins } : {})), and nowhere else
function spreadsOver(config, keys) {
  const clear = (node) => {
    node = unwrap(node);
    if (!node) return false;
    if (ts.isConditionalExpression(node)) return clear(node.whenTrue) && clear(node.whenFalse);
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken) return clear(node.right);
    return ts.isObjectLiteralExpression(node) && node.properties.every((p) => (ts.isSpreadAssignment(p) ? clear(p.expression) : (ts.isIdentifier(p.name) || ts.isStringLiteral(p.name)) && !keys.includes(p.name.text)));
  };
  return config.properties.some((p) => ts.isSpreadAssignment(p) && !clear(p.expression));
}
// Next bundles dependencies in route handlers unless the config opts out:
// serverExternalPackages, which Next 14 and older call
// experimental.serverComponentsExternalPackages. The config's object is
// found through what wraps it (nextConfigObject). The text as it is when it
// names vibegarden there already; null when it can't be changed safely
export function withNextExternal(text, file, options = {}) {
  const next = nextExternalEdit(text, file, options);
  return next === null || readsAsBefore(text, next, file) ? next : null;
}
function nextExternalEdit(text, file, { legacy = false } = {}) {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  if (source.parseDiagnostics.length) return null;
  if (namesExternal(source)) return text;
  let config = nextConfigObject(source);
  if (!config || spreadsOver(config, [...EXTERNAL_KEYS, "experimental"])) return null;
  if (legacy) {
    const experimental = propertiesOf(config, "experimental");
    if (experimental.length > 1) return null;
    if (!experimental.length) {
      const at = config.getStart(source) + 1;
      return text.slice(0, at) + '\n  experimental: { serverComponentsExternalPackages: ["vibegarden"] },' + text.slice(at);
    }
    const inner = ts.isPropertyAssignment(experimental[0]) ? unwrap(experimental[0].initializer) : null;
    if (!inner || !ts.isObjectLiteralExpression(inner) || inner.properties.some(ts.isSpreadAssignment)) return null;
    config = inner;
  }
  const key = legacy ? "serverComponentsExternalPackages" : "serverExternalPackages";
  const external = propertiesOf(config, key);
  if (external.length > 1) return null;
  if (external.length) {
    const property = external[0];
    if (!ts.isPropertyAssignment(property) || !ts.isArrayLiteralExpression(property.initializer)) return null;
    const list = property.initializer;
    if (list.elements.some((node) => ts.isStringLiteral(node) && node.text === "vibegarden")) return text;
    const last = list.elements.at(-1);
    const at = last?.end ?? list.getStart(source) + 1;
    return text.slice(0, at) + (last ? ', "vibegarden"' : '"vibegarden"') + text.slice(at);
  }
  const at = config.getStart(source) + 1;
  return text.slice(0, at) + (legacy ? ` ${key}: ["vibegarden"],` : `\n  ${key}: ["vibegarden"],`) + text.slice(at);
}
// next.config's export through withVibegarden, in next dev alone: how the
// garden sketches pages whose sign-in is checked on the server
// (src/host/next-config.cjs). Asked for as it is needed, since a deployed
// app is started without its devDependencies. bubble: the app's pages get the
// bubble from here too, so its layout needs no line. Null when there is no one
// export to put it round
export function withNextStandIn(text, file, { bubble = false } = {}) {
  if (text.includes("vibegarden/next/config")) return text;
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  if (source.parseDiagnostics.length) return null;
  const exported = source.statements.filter((n) => (ts.isExportAssignment(n) && !n.isExportEquals) || (ts.isExpressionStatement(n) && ts.isBinaryExpression(n.expression) && n.expression.operatorToken.kind === ts.SyntaxKind.EqualsToken && n.expression.left.getText(source) === "module.exports"));
  if (exported.length !== 1) return null;
  const value = ts.isExportAssignment(exported[0]) ? exported[0].expression : exported[0].expression.right, from = value.getStart(source), said = text.slice(from, value.end);
  // In a TypeScript config the two parameters are named and typed: a rest
  // parameter with no type fails an app's strict type-check (TS7019, TS2556)
  const typed = /\.[cm]?ts$/.test(file), asks = bubble ? ", { bubble: true }" : "";
  const through = (name) => (typed
    ? `process.env.NODE_ENV === "development" ? async (phase: string, context: { defaultConfig: unknown }) => (await import("vibegarden/next/config")).withVibegarden(${name}${asks})(phase, context) : ${name}`
    : `process.env.NODE_ENV === "development" ? async (...args) => (await import("vibegarden/next/config")).withVibegarden(${name}${asks})(...args) : ${name}`);
  if (ts.isIdentifier(value)) return text.slice(0, from) + through(said) + text.slice(value.end);
  const name = ["nextConfig", "appConfig", "nextAppConfig"].find((n) => !new RegExp(`\\b${n}\\b`).test(text));
  if (!name) return null;
  const at = exported[0].getStart(source);
  return `${text.slice(0, at)}const ${name} = ${said};\n\n${text.slice(at, from)}${through(name)}${text.slice(value.end)}`;
}
// The line a person puts a static site's config through where init couldn't
const NEXT_STATIC_LINE = 'export default process.env.NODE_ENV === "development" ? async (...args) => (await import("vibegarden/next/config")).withVibegarden(nextConfig)(...args) : nextConfig;';
// A route of init's own, with the folders made for it where nothing else is
// in them, and the types next dev made of it: Next 16's build reads those
// too (.next/dev/types/validator.ts), and stops at a route that is gone. The
// next dev or build makes them again
async function removeRoute(route, dir, config = "") {
  await rm(route, { force: true });
  await rmdir(dirname(route)).then(() => rmdir(dirname(dirname(route)))).catch(() => {});
  const made = resolve(dir, config.match(/\bdistDir\s*:\s*["'`]([^"'`$]+)["'`]/)?.[1] ?? ".next");
  if (!made.startsWith(dir + sep)) return;
  for (const types of [join(made, "types"), join(made, "dev", "types")]) {
    await rm(join(types, "app", "vibegarden", "[[...path]]"), { recursive: true, force: true });
    const validator = join(types, "validator.ts");
    if ((await optionalText(validator))?.includes("app/vibegarden/[[...path]]/route")) await rm(validator, { force: true });
  }
}
// The major version of Next the app has: the installed one, else its range
function nextMajor(dir, range) {
  try {
    const found = createRequire(join(dir, "package.json")).resolve("next/package.json");
    return Number.parseInt(JSON.parse(readFileSync(found, "utf8")).version, 10);
  } catch {
    return Number.parseInt(String(range ?? "").match(/\d+/)?.[0] ?? "", 10);
  }
}
// Yarn Plug'n'Play keeps no node_modules: the app's own .pnp.cjs, or one
// above it in a workspace, is the only sign a package is there
function plugAndPlay(dir) {
  for (let at = dir; ; at = dirname(at)) {
    if (existsSync(join(at, ".pnp.cjs"))) return true;
    if (dirname(at) === at || existsSync(join(at, ".git"))) return false;
  }
}

// The Vite config init writes for an app that has none: the vanilla
// template's index.html at the root, served by Vite with no config
const viteConfig = (preview) => `import { defineConfig } from "vite";\n${IMPORT_LINE}\n\nexport default defineConfig({\n  plugins: [${pluginCall(preview)}],\n});\n`;

// The browser the garden pictures pages with, once: Playwright and Chromium
// install here, at setup, as a bare vibegarden at a terminal does. A garden
// in the app's dev server never installs them itself
async function readyBrowser({ say }) {
  const { launchBrowser } = await import("./browser.mjs");
  const browser = await launchBrowser({ say });
  await browser.close();
}
// The SQL reader a change's migrations are read with (src/sql-read.mjs),
// once, for the same reason: only where the app has migrations
const MIGRATION_FOLDERS = ["supabase/migrations", "prisma/migrations", "drizzle"];
const hasMigrations = (dir) => MIGRATION_FOLDERS.some((folder) => existsSync(join(dir, folder)));
async function readySql({ say }) {
  const { optionalImport } = await import("./optional.mjs");
  await optionalImport("libpg-query", { say });
}
// Opens the app for a person at a terminal (the rule a run opens the tree
// by). True when it opened
async function openApp(url) {
  const { openFile, shouldOpen } = await import("./cli.mjs");
  if (!shouldOpen({ open: true })) return false;
  openFile(url);
  return true;
}
const firstSentence = (error) => {
  const text = firstLine(error).trim();
  return /[.!?]$/.test(text) ? text : `${text}.`;
};

// Waits a little for the app's dev server to serve the garden: a changed
// dev config restarts it. True once it does
async function gardenAnswers(origin, { ms = 10000 } = {}) {
  const { servesGarden } = await import("./host/proxy.mjs");
  for (const until = Date.now() + ms; Date.now() < until; await new Promise((done) => setTimeout(done, 300))) {
    if (await servesGarden(origin)) return true;
  }
  return false;
}

// browser: gets the picture browser ready; sql: the SQL reader; open: opens an address, true
// when it did; running: the app's dev server when one answers; serves:
// waits for that server to serve the garden; outside: says why an app has no
// dev server to put the garden in
// What the garden uses of the person's own, said as init ends. Nothing of
// one they turned off
export function allowedLines({ prompts, ownEnv }) {
  const uses = [...(prompts ? ["saves your Claude Code prompts for this app on this computer"] : []), ...(ownEnv ? ["runs older versions with your .env files"] : [])];
  return uses.length ? [`For you, the garden ${uses.join(", and ")}. Anyone else who gets this repository is asked first. To change it: Privacy, in the menu under the app's name.`] : [];
}
export async function init(argv, options = {}) {
  const { say = console.log, cwd = process.cwd() } = options;
  if (argv.includes("--help") || argv.includes("-h")) { say(INIT_USAGE); return { changed: [] }; }
  const { dir } = await findApp(resolve(cwd, argv.find((a) => !a.startsWith("-")) ?? "."));
  if (argv.includes("--once")) {
    const { setUpInside } = await import("./host/app-ports.mjs");
    const inside = await setUpInside(dir);
    if (inside) markSetUp(dir, { found: true });
    if (inside || wasSetUp(dir)) {
      say(inside ? "Vibegarden is already set up here. Changed nothing." : "vibegarden init has run here before. Changed nothing. To run it again: vibegarden init");
      return { changed: [] };
    }
  }
  const result = await setUp(argv.filter((a) => a !== "--once"), options);
  // Only a run that ended: one that threw changed nothing, and is tried again
  markSetUp(dir);
  return result;
}

// Whether a bare run may set the app up: a person at a terminal, as
// wantsLive has it, but never with --live from an agent's shell. An app
// builder's shell is left out (Replit's, Bolt's): its preview is open to
// others, so the person is asked there (skills/vibegarden/builders.md). So is
// a run with --config, whose journeys the app's own dev server doesn't take
export function setsUp(opt, { stdout = process.stdout, env = process.env, versions = process.versions } = {}) {
  return !!(opt.init && !opt.json && !opt.config && stdout.isTTY && !env.CI && !env.REPL_ID && !versions.webcontainer);
}
// The first bare run in an app: init, once, saying so first. Never stops the
// run: a failure is said, and the garden opens beside the app instead. True
// when it changed the app
export async function firstUse(folder, { say = console.log, running = null, serves = gardenAnswers, ...options } = {}) {
  const { dir } = await findApp(folder).catch(() => ({ dir: folder }));
  const { setUpInside } = await import("./host/app-ports.mjs");
  if (await setUpInside(dir)) { markSetUp(dir, { found: true }); return false; }
  if (wasSetUp(dir) || !(await exists(join(dir, "package.json")))) return false;
  let first = true;
  const tell = (line) => {
    if (first) { first = false; say("First run in this app: putting /vibegarden in its dev server. To leave the app as it is: vibegarden --no-init"); }
    say(line);
  };
  try {
    running ??= (await import("./host/proxy.mjs")).runningApp;
    // Looked for before anything changes: Next answers nothing while it
    // restarts for its changed config, and would be taken for not running
    const served = await running(dir);
    const { changed } = await init(["--no-open"], { ...options, cwd: dir, say: tell, running: async () => served, outside: () => {} });
    if (!changed.length) return false;
    // The run opens the garden itself, once the restarted dev server has it
    if (served) await serves(served.origin);
    return true;
  } catch (error) {
    tell(`Couldn't set Vibegarden up in this app: ${error.message}`);
    return false;
  }
}

async function setUp(argv, { say = console.log, cwd = process.cwd(), run = runQuietly, browser = readyBrowser, sql = readySql, open = openApp, running = null, serves = gardenAnswers, outside = say } = {}) {
  const preview = argv.includes("--preview");
  const noOpen = argv.includes("--no-open"), hook = !argv.includes("--no-hook");
  // --yes and -y were the go-ahead when init asked for one: still accepted
  const args = argv.filter((a) => !["--preview", "--yes", "-y", "--no-open", "--no-hook"].includes(a));
  const extra = args.find((a, i) => a.startsWith("-") || i > 0);
  if (extra) throw new Error(`unknown argument ${extra}\nusage: ${INIT_USAGE}`);
  const start = resolve(cwd, args[0] ?? ".");
  const app = await findApp(start);
  const dir = app.dir, shown = (path) => relative(cwd, path) || ".";
  const pkgPath = join(dir, "package.json");
  if (!(await exists(pkgPath))) throw new Error(`no package.json in ${shown(dir)}`);
  const pkgText = await readFile(pkgPath, "utf8");
  const pkg = JSON.parse(pkgText);
  const deps = { ...pkg.dependencies, ...pkg.devDependencies };
  const writes = [], done = [];

  if (deps.next) {
    const appDir = (await exists(join(dir, "app"))) ? "app" : (await exists(join(dir, "src", "app"))) ? "src/app" : null;
    if (!appDir) {
      outside(`${shown(dir)} uses Next.js's pages folder only, which has no route for /vibegarden. Run \`vibegarden\` beside your dev server instead: it keeps the garden live.`);
      return { changed: [] };
    }
    const ext = (await exists(join(dir, "tsconfig.json"))) ? "ts" : "js";
    const route = join(dir, appDir, "vibegarden", "[[...path]]", `route.${ext}`);
    const current = await optionalText(route);
    const name = await configName(dir, NEXT_CONFIGS);
    const config = join(dir, name ?? "next.config.mjs");
    const text = name ? await readFile(config, "utf8") : null;
    const wanted = nextRoute(ext, { preview, cached: cachesComponents(text) });
    const ours = [{ agent: false }, {}, { preview: true }, { cached: true }, { preview: true, cached: true }].map((mode) => nextRoute(ext, mode));
    // The config alone, where it can be put through withVibegarden: that
    // answers /vibegarden ahead of Next and puts the bubble on the app's
    // pages, so the app gets no route and its layout no line. An app that has
    // a route already keeps the setup it has, and a builder's preview needs one
    const alone = preview || current !== null ? null
      : withNextStandIn(text ?? "const nextConfig = {};\n\nexport default nextConfig;\n", name ?? "next.config.mjs", { bubble: true });
    if (alone !== null) {
      if (alone !== text) writes.push({ path: config, text: alone, said: `Set up ${shown(config)} for Vibegarden`, flag: name ? "w" : "wx" });
    } else {
      // A static site's build can't hold the route: none is written, and one
      // an earlier init wrote goes
      const fixed = text !== null && exportsStatic(text, name);
      if (fixed && (current === null || current.includes("vibegarden/next"))) {
        const mine = current !== null && isOurRoute(current);
        if (current !== null && !mine) say(`${shown(route)} has changed since vibegarden init wrote it, so it is left as it is. next build can't export it (output: "export"): delete it. The dev server serves /vibegarden without it.`);
        if (preview) {
          if (mine) await removeRoute(route, dir, text);
          say(`${shown(config)} makes a static site (output: "export"), whose build can't hold the route a builder's preview needs. ${mine ? `Removed ${shown(route)}, and changed` : "Changed"} nothing${mine ? " else" : ""}.`);
          return { changed: mine ? [route] : [] };
        }
        if (mine) writes.push({ path: route, remove: text, said: `Removed ${shown(route)}: next build can't export it (output: "export"), and the dev server serves /vibegarden without it` });
      } else if (current === null) writes.push({ path: route, text: wanted, said: `Wrote ${shown(route)}`, flag: "wx" });
      else if (current !== wanted && ours.includes(current)) writes.push({ path: route, text: wanted, said: `Updated ${shown(route)} for ${preview ? "your builder's preview" : "live actions"}` });
      else if (!current.includes("vibegarden/next")) {
        say(`${shown(route)} is already there and isn't Vibegarden's. Changed nothing.`);
        return { changed: [] };
      }
      const legacy = nextMajor(dir, deps.next) < 15;
      // With no route there is nothing for Next to bundle
      const external = fixed ? text : text === null
        ? (legacy ? 'export default { experimental: { serverComponentsExternalPackages: ["vibegarden"] } };\n' : 'export default { serverExternalPackages: ["vibegarden"] };\n')
        : withNextExternal(text, name, { legacy });
      // A builder's preview is open to others: nobody is stood in for there.
      // A config it can't go round is left as it is; the rest still works
      // It goes round one whose list can't be written to, too: without it the
      // app's middleware answers first, and its Content-Security-Policy can
      // leave the garden empty
      const next = preview ? external : withNextStandIn(external ?? text, name ?? "next.config.mjs") ?? external;
      // A config that can't be changed safely is left alone, with the one line
      // to add, and the rest goes on: the route and the bubble are written
      if (fixed && next === text && !text.includes("vibegarden/next/config")) say([`Couldn't change ${shown(config)} safely, so it is left as it is. For /vibegarden in your dev server, put what it exports (nextConfig here) through this line:`, "", `  ${NEXT_STATIC_LINE}`].join("\n"));
      if (external === null) say([next === null || next === text ? `Couldn't change ${shown(config)} safely, so it is left as it is. Add this line to the config it exports:` : `Couldn't add vibegarden to ${shown(config)}'s external packages safely. Add this line to the config it exports:`, "", `  ${nextExternalLine(legacy)}`].join("\n"));
      if (next !== null && next !== text) writes.unshift({ path: config, text: next, said: `Set up ${shown(config)} for Vibegarden`, flag: name ? "w" : "wx" });
      // The bubble, in the root layout: one that can't be changed safely is
      // left alone, with the two lines to add, and the rest goes on
      for (const file of ["layout.tsx", "layout.jsx", "layout.js", "layout.ts"]) {
        const layout = join(dir, appDir, file), text = await optionalText(layout);
        if (text === null) continue;
        const edit = withNextBubble(text);
        if (edit.reason) say([`Couldn't add the bubble to ${shown(layout)} safely: ${edit.reason}. Add these two lines yourself:`, "", `  ${NEXT_BUBBLE_IMPORT}`, `  ${nextBubbleElement()}   (just before </body>)`].join("\n"));
        else if (edit.text) writes.push({ path: layout, text: edit.text, said: `Added the Vibegarden bubble to ${shown(layout)}` });
        break;
      }
      // Pages in a pages folder beside it: the bubble in its _document, a
      // _document of Next's own written where there is none
      const pagesDir = (await exists(join(dir, "pages"))) ? "pages" : (await exists(join(dir, "src", "pages"))) ? "src/pages" : null;
      const pageFiles = pagesDir ? (await readdir(join(dir, pagesDir)).catch(() => [])).filter((f) => /\.[jt]sx?$/.test(f) && !/^_(?:app|document)\./.test(f)) : [];
      if (pagesDir && (pageFiles.length || (await exists(join(dir, pagesDir, "_app.tsx"))) || (await exists(join(dir, pagesDir, "_app.js"))))) {
        let found = false;
        for (const file of ["_document.tsx", "_document.jsx", "_document.js", "_document.ts"]) {
          const document = join(dir, pagesDir, file), text = await optionalText(document);
          if (text === null) continue;
          found = true;
          const edit = withNextBubble(text, { document: true });
          if (edit.reason) say([`Couldn't add the bubble to ${shown(document)} safely: ${edit.reason}. Add this line yourself, just before </body>:`, "", `  ${DOCUMENT_BUBBLE}`].join("\n"));
          else if (edit.text) writes.push({ path: document, text: edit.text, said: `Added the Vibegarden bubble to ${shown(document)}` });
          break;
        }
        if (!found) {
          const document = join(dir, pagesDir, `_document.${ext === "ts" ? "tsx" : "js"}`);
          writes.push({ path: document, text: nextDocument(), said: `Wrote ${shown(document)} with the Vibegarden bubble`, flag: "wx" });
        }
      }
    }
  } else if (deps.nuxt) {
    outside(`Nuxt serves ${shown(dir)}'s pages itself, so /vibegarden can't go in its dev server. Run \`vibegarden\` beside your dev server instead: it keeps the garden live, with the bubble on your app's pages.`);
    return { changed: [] };
  } else if (deps.vite || await configName(dir, VITE_CONFIGS)) {
    const name = await configName(dir, VITE_CONFIGS);
    if (!name && await exists(join(dir, "index.html"))) {
      // Vite's vanilla template runs with no config: init writes one, as an
      // ES module (.mjs unless the package is one already)
      const file = pkg.type === "module" ? "vite.config.js" : "vite.config.mjs", path = join(dir, file);
      writes.push({ path, text: viteConfig(preview), said: `Wrote ${shown(path)}`, flag: "wx" });
    } else if (!name) {
      say([`${shown(dir)} has no vite.config file. Create one with these lines, then run this again:`, "", `  ${IMPORT_LINE}`, `  export default { plugins: [${pluginCall(preview)}] };`].join("\n"));
      return { changed: [] };
    } else {
      const path = join(dir, name), text = await readFile(path, "utf8");
      const edit = withVitePlugin(text, name, { preview });
      if (edit.reason) {
        say([`Couldn't change ${shown(path)} safely: ${edit.reason}. Changed nothing. Add these two lines yourself:`, "", `  ${IMPORT_LINE}`, `  ${pluginCall(preview)}   (inside plugins: [ … ])`].join("\n"));
        return { changed: [] };
      }
      if (edit.text) writes.push({ path, text: edit.text, said: edit.switched ? `Set the Vibegarden plugin in ${shown(path)} for ${preview ? "your builder's preview" : "this machine only"}` : `Added the Vibegarden plugin to ${shown(path)}` });
    }
  } else {
    outside(`No Vite or Next.js in ${shown(dir)}, so there is no dev server to add /vibegarden to. Run \`vibegarden\` beside your dev server instead: it keeps the garden live.`);
    return { changed: [] };
  }

  writes.push(...await agentWrites(dir, shown, say, { preview }), ...await hookWrites(dir, shown, say, { hook, preview }));

  // Missing, or older than this init: the plugin it writes needs this
  // version in the app. A copy linked from a checkout is the person's own
  // and is left as it is
  const pnp = plugAndPlay(dir);
  let has = vibegardenIn(dir) ?? (pnp && deps.vibegarden ? "installed" : null);
  const own = await ownVersion();
  const older = has === "installed" ? installedVersion(dir) : null;
  const outdated = !!older && olderVersion(older, own);
  // The picture browser gets ready alongside the install and before the
  // writes: a dev server restarted by its changed config finds it there.
  // Never for a builder's preview, and a failure never fails init
  let browserReady = null;
  let sqlReady = null;
  const readyBrowserNow = () => {
    if (preview) return;
    browserReady ??= browser({ say }).then(() => null, (error) => error);
    if (hasMigrations(dir)) sqlReady ??= sql({ say }).then(() => null, (error) => error);
  };
  if (!has || outdated) {
    const command = installCommand(await packageManager(dir), own), line = command.join(" ");
    const names = writes.map((w) => shown(w.path));
    const files = names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names.join("");
    say(outdated
      ? `${shown(dir)} has vibegarden ${older}. To update it, init will run ${line}${files ? `, then change ${files}` : ""}.`
      : `To put /vibegarden in ${shown(dir)}, init will run ${line}${files ? `, then change ${files}` : ""}.`);
    readyBrowserNow();
    const before = await beforeInstall(dir);
    const stopped = async (why) => {
      // The browser, if it is still getting ready, finishes first: nothing is left running
      await Promise.all([browserReady, sqlReady]);
      return new Error(`${why}. ${await afterFailedInstall(before, command[0], shown)}`);
    };
    say(`${outdated ? "Updating" : "Installing"} vibegarden with ${command[0]}…`);
    const still = (seconds) => say(stillInstalling(seconds));
    // The app's own install is never stopped half way: a killed npm can
    // leave node_modules half written. Its progress lines still show
    let result = await run(command[0], command.slice(1), { cwd: dir, still, timeoutMs: null });
    // The manager itself wouldn't start, so it wrote nothing: where the app
    // pins its version, that version runs through npx instead
    let ran = line;
    if (wontStart(result)) {
      const starts = async (cmd) => (await run(cmd[0], [...cmd.slice(1), "--version"], { cwd: dir, timeoutMs: STARTS_WITHIN_MS })).code === 0;
      if (!await starts([command[0]])) {
        const pin = await pinnedManager(dir), npx = pin?.manager === command[0] ? throughNpx(pin) : null;
        const tried = `${command[0]} --version failed${npx ? `, and so did ${[...npx, "--version"].join(" ")}` : ""}`;
        if (!npx || !await starts(npx)) {
          await Promise.all([browserReady, sqlReady]);
          throw new Error(`The package manager ${command[0]}, not Vibegarden, couldn't start here (${tried}), so init changed nothing; once ${command[0]} starts, run ${line} and then vibegarden init again.`);
        }
        const fallback = [...npx, ...command.slice(1)];
        ran = fallback.join(" ");
        say(`${command[0]} on this computer couldn't start, so init runs the ${command[0]} ${pin.version} the app names through npx: ${ran}`);
        result = await run(fallback[0], fallback.slice(1), { cwd: dir, still, timeoutMs: null });
      }
    }
    // App builders install with bun, which doesn't hold packages to their peer
    // ranges; npm stops on the app's own disagreements (vibegarden has no peers)
    if (result.code !== 0 && command[0] === "npm" && /ERESOLVE|eresolve-report/.test(result.tail ?? "")) {
      say("npm stopped on a conflict between the app's own packages. Trying again with --legacy-peer-deps, which leaves their versions as they are…");
      result = await run("npm", [...command.slice(1, -1), "--legacy-peer-deps", command.at(-1)], { cwd: dir, still, timeoutMs: null });
    }
    const tail = result.tail ?? "";
    if (result.code !== 0) {
      const error = await stopped(whyStopped(result, ran));
      if (tail.trim()) error.message += `\n${lastLines(tail)}`;
      throw error;
    }
    has = vibegardenIn(dir) ?? (pnp ? "installed" : null);
    if (!has) throw await stopped(`${ran} finished, but ${shown(dir)} still can't load vibegarden`);
    const now = has === "installed" ? installedVersion(dir) : null;
    if (now && olderVersion(now, own)) throw await stopped(`${ran} finished, but ${shown(dir)} still has vibegarden ${now}`);
    const held = command[0] === "pnpm" ? heldBuilds(tail) : null;
    if (held) say(`pnpm didn't run the build scripts of ${held.names.join(", ")}, as it doesn't until the app allows them (${held.approve}). Vibegarden needs none.`);
    done.push(pkgPath);
    // The lockfile the install wrote is a changed file like the rest
    for (const [path, text] of before.files) if (path !== pkgPath && await optionalText(path) !== text) done.push(path);
    say(outdated ? `Updated vibegarden in ${shown(dir)} to ${now ?? own}` : `Installed vibegarden in ${shown(dir)}`);
  }
  readyBrowserNow();
  const [failed, sqlFailed] = await Promise.all([browserReady, sqlReady]);
  if (failed) say(`Couldn't get the browser ready: ${firstSentence(failed)} The garden has no pictures until it is: run vibegarden init again to try once more.`);
  if (sqlFailed) say(`Couldn't get the SQL reader ready: ${firstSentence(sqlFailed)} The garden can't say what a change's migrations do until it is: run vibegarden init again to try once more.`);
  // The package manager may have written the devDependency itself
  const pkgNext = has === "installed" ? withDevDependency(await readFile(pkgPath, "utf8"), own) : null;
  if (pkgNext) writes.unshift({ path: pkgPath, text: pkgNext, said: `Added vibegarden to devDependencies in ${shown(pkgPath)}` });
  for (const w of writes) {
    if (w.prepare) {
      const ready = await w.prepare();
      if (!ready) continue;
      Object.assign(w, ready);
    }
    if (w.remove !== undefined) await removeRoute(w.path, dir, w.remove);
    else {
      await mkdir(join(w.path, ".."), { recursive: true });
      await writeFile(w.path, w.text, { flag: w.flag ?? "w" });
    }
    if (!done.includes(w.path)) done.push(w.path);
    say(w.said);
  }
  if (!done.length) say("Vibegarden is already set up here. Changed nothing.");
  else say(`Files changed: ${done.map(shown).join(", ")}`);
  if (preview) {
    say("Restart the dev server, then open /vibegarden in your builder's preview. Anyone with the preview link can see it.");
    return { changed: done, address: null };
  }
  // Whoever runs init has the garden use what is theirs, and is told so
  markSetUp(dir);
  for (const line of allowedLines(allowedIn(dir))) say(line);
  // The garden's address: where the app's dev server runs now, else the
  // port its setup names, else the framework's own
  const proxy = await import("./host/proxy.mjs");
  running ??= proxy.runningApp;
  const served = await running(dir);
  const path = deps.next ? "/vibegarden" : "/vibegarden/";
  const named = served ? null : await proxy.configuredPort(dir);
  const address = served ? new URL(path, served).href : `http://localhost:${named ?? (deps.next ? 3000 : 5173)}${path}`;
  // Opens an address once the restarted dev server serves the garden
  const opened = async (url) => {
    if (!served || noOpen) return false;
    await serves(served.origin);
    return open(url);
  };
  // localhost, not 127.0.0.1: Next asks itself at localhost, and a sign-in
  // in its middleware (Clerk) fails every page on 127.0.0.1
  if (deps.next) say("Start Next.js on loopback with next dev --hostname localhost.");
  else if (await exists(join(dir, "index.html"))) {
    // The bubble is on the app's own pages, which Vite serves from index.html
    if (await opened(served?.href)) say("Opened your app: the Vibegarden bubble is in its bottom right corner.");
    else if (served) say(`Your app is at ${served.href}: the Vibegarden bubble is in its bottom right corner.`);
    else say("Start your dev server: the Vibegarden bubble is in the bottom right corner of your app.");
  } else if (await opened(address)) {
    // A framework that renders its pages on the server (SvelteKit, React
    // Router, Nuxt) has no index.html of its own: the garden is opened
    say(`Opened the garden: ${address}`);
    return { changed: done, address };
  }
  // Next takes the next free port when 3000 is busy: with no dev server
  // running and no port named, the address is the one Next prints
  if (deps.next && !served && !named) say(`Open ${path} on the port Next prints while your dev server runs: ${address} unless 3000 is taken.`);
  else say(`Open ${address} while your dev server runs.`);
  return { changed: done, address };
}
