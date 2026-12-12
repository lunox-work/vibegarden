// `vibegarden init`: puts /vibegarden in the app's dev server. It finds the
// app and its framework, adds the devDependency, and adds the plugin to
// vite.config.* or writes the Next route file. It edits a config only when
// the change is one import and one entry in a plugins array it can read;
// otherwise it changes nothing at all, prints the lines to add and exits 0.
// Run again, it changes nothing.
//
// --preview sets it up for an app builder's preview (Replit, Emergent): the
// plugin's read-only preview mode, or the vibegarden/next/preview route.
//
// It changes nothing until the app can load vibegarden: a dev config that
// imports a package it can't find stops the dev server (Vite fails its
// restart). When the app doesn't have it, or has an older version than this
// init, init says what it will do (install
// with the app's package manager, then the files it edits) and does it once
// the person presses Enter, or straight away with --yes; from a script or an
// agent without --yes it changes nothing. A copy linked from a checkout (npm
// link, file:) is not added to package.json, where an unpublished version
// would break the next install
import { existsSync, readFileSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { delimiter, dirname, join, relative, resolve, sep } from "node:path";
import { createInterface } from "node:readline";
import { lastLines, runQuietly } from "./optional.mjs";
import ts from "typescript";
import { findApp } from "./routes/detect.mjs";
import { LOCKFILES, VITE_CONFIGS, appLocation } from "./suite-paths.mjs";
import { exists } from "./util.mjs";

const INIT_USAGE = "vibegarden init [<app folder>] [--yes] [--preview] [--no-open]";
const IMPORT_LINE = 'import vibegarden from "vibegarden/vite";';
function nextRoute(ext, { agent = true, preview = false } = {}) {
  const param = ext === "ts" ? "request: Request" : "request";
  return `export const dynamic = "force-dynamic";

export async function GET(${param}) {
  if (process.env.NODE_ENV !== "development") return new Response(null, { status: 404 });
  const handler = await import("vibegarden/next${preview ? "/preview" : ""}");
  return handler.GET(request);
}

export const HEAD = GET;
${agent && !preview ? "export const POST = GET;\n" : ""}`;
}
const pluginCall = (preview) => (preview ? "vibegarden({ preview: true })" : "vibegarden()");
const NEXT_CONFIGS = ["next.config.js", "next.config.mjs", "next.config.ts"];
const optionalText = (path) => readFile(path, "utf8").catch((error) => {
  if (error.code === "ENOENT") return null;
  throw error;
});

// What Vibegarden 0.5.0's init wrote for before and after, set aside on
// 2026-12-12: a marked note in AGENTS.md (and CLAUDE.md when it stood
// alone) and four Claude Code hooks running bin/hook.mjs. A later init
// takes out exactly those, so the agent isn't sent to commands that are
// refused; the person's own words, hooks and settings stay as they are, and
// no file is removed
const NOTE_START = "<!-- vibegarden:start -->", NOTE_END = "<!-- vibegarden:end -->";
export const HOOK_MARK = "node_modules/vibegarden/bin/hook.mjs";
// The file without the note, or null when it has none
export function withoutAgentNote(text) {
  const from = text?.indexOf(NOTE_START) ?? -1, to = text?.indexOf(NOTE_END) ?? -1;
  if (from < 0 || to < from) return null;
  const before = text.slice(0, from).replace(/\s*$/, ""), after = text.slice(to + NOTE_END.length).replace(/^\s*/, "");
  return [before, after].filter(Boolean).join("\n\n") + (before || after ? "\n" : "");
}
const isOldHook = (group) => Array.isArray(group?.hooks) && group.hooks.length === 1 && String(group.hooks[0]?.command ?? "").includes(HOOK_MARK);
// The settings file without the old hooks: { text }, { unchanged }, or { reason } to leave it alone
export function withoutOldHooks(text) {
  if (text === null || !text.includes(HOOK_MARK)) return { unchanged: true };
  let settings;
  try { settings = JSON.parse(text); } catch { return { reason: "it isn't plain JSON" }; }
  const hooks = settings?.hooks;
  if (!hooks || typeof hooks !== "object" || Array.isArray(hooks) || Object.values(hooks).some((v) => !Array.isArray(v))) return { reason: "its hooks aren't in the usual shape" };
  const kept = {};
  for (const [event, groups] of Object.entries(hooks)) {
    const left = groups.filter((g) => !isOldHook(g));
    if (left.length || !groups.length) kept[event] = left;
  }
  const next = { ...settings };
  if (Object.keys(kept).length) next.hooks = kept; else delete next.hooks;
  const indent = text.match(/^[ \t]+(?=")/m)?.[0] ?? "  ";
  const out = JSON.stringify(next, null, indent) + (text.endsWith("\n") ? "\n" : "");
  return out === text ? { unchanged: true } : { text: out };
}
async function retiredWrites(dir, shown, say) {
  const writes = [];
  for (const name of ["AGENTS.md", "CLAUDE.md"]) {
    const path = join(dir, name), next = withoutAgentNote(await optionalText(path));
    if (next !== null) writes.push({ path, text: next, said: `Took the old Vibegarden note out of ${shown(path)}: recording every change before and after is set aside for now` });
  }
  const { repo } = await appLocation(dir);
  const settings = join(repo, ".claude", "settings.json"), edit = withoutOldHooks(await optionalText(settings));
  if (edit.reason) say(`Couldn't take the old Vibegarden hooks out of ${shown(settings)} safely: ${edit.reason}. Left it alone.`);
  else if (edit.text) writes.push({ path: settings, text: edit.text, said: `Took the old Vibegarden hooks out of ${shown(settings)}` });
  return writes;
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
function onPath(command, path = process.env.PATH ?? "") {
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

export function installCommand(manager, version) {
  const spec = `vibegarden@^${version}`;
  return { npm: ["npm", "install", "--save-dev", spec], pnpm: ["pnpm", "add", "--save-dev", spec], yarn: ["yarn", "add", "--dev", spec], bun: ["bun", "add", "--dev", spec] }[manager];
}

// Enter goes ahead; closing the input (Ctrl-D) doesn't. Ctrl-C stops init
function pressEnter(prompt) {
  const lines = createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((done) => {
    let answered = false;
    lines.question(prompt, () => { answered = true; lines.close(); done(true); });
    lines.on("close", () => { if (!answered) done(false); });
  });
}
const interactive = () => !!(process.stdin.isTTY && process.stdout.isTTY);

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

// A config made by a function, as app builders write it: defineConfig(({ mode })
// => ({ … })), or a function whose one statement returns the object
function returned(node) {
  if (!node || !(ts.isArrowFunction(node) || ts.isFunctionExpression(node))) return node;
  if (!ts.isBlock(node.body)) return unwrap(node.body);
  const [only, ...rest] = node.body.statements;
  return !rest.length && only && ts.isReturnStatement(only) ? unwrap(only.expression) : null;
}

function propertiesOf(config, key) {
  return config.properties.filter((prop) => {
    const name = prop.name;
    return name && (ts.isIdentifier(name) || ts.isStringLiteral(name)) && name.text === key;
  });
}

// vite.config with the import and the plugin, or why it can't be done safely
export function withVitePlugin(text, file, { preview = false } = {}) {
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
  config = returned(config);
  if (!config || !ts.isObjectLiteralExpression(config) || config.properties.some(ts.isSpreadAssignment)) return { reason: "its exported config isn't a plain object" };
  const properties = propertiesOf(config, "plugins");
  if (properties.length !== 1 || !ts.isPropertyAssignment(properties[0])) return { reason: "it needs one plugins list" };
  let list = unwrap(properties[0].initializer);
  // [react(), mode === "development" && tagger()].filter(Boolean): the list is before .filter
  if (ts.isCallExpression(list) && ts.isPropertyAccessExpression(list.expression) && list.expression.name.text === "filter") list = unwrap(list.expression.expression);
  if (!ts.isArrayLiteralExpression(list)) return { reason: "its plugins aren't a plain list" };
  const last = list.elements.at(-1);
  const at = last ? last.end : list.getStart(source) + 1;
  const entry = (last ? ", " : "") + pluginCall(preview);
  let next = text.slice(0, at) + entry + text.slice(at);
  const after = imports.length ? imports.at(-1).end : 0;
  next = after ? next.slice(0, after) + "\n" + IMPORT_LINE + next.slice(after) : IMPORT_LINE + "\n" + next;
  return { text: next };
}

// Next bundles dependencies in route handlers unless the config opts out.
function withNextExternal(text, file) {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const config = unwrap(exportedConfig(source));
  if (source.parseDiagnostics.length || !config || !ts.isObjectLiteralExpression(config) || config.properties.some(ts.isSpreadAssignment)) return null;
  const external = propertiesOf(config, "serverExternalPackages");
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
  return text.slice(0, at) + '\n  serverExternalPackages: ["vibegarden"],' + text.slice(at);
}

// The port a Vite config names (server: { port: 5190 }), else Vite's own
function vitePort(text) {
  return Number(text.match(/server\s*:\s*\{[^}]*?\bport\s*:\s*(\d+)/)?.[1] ?? 5173);
}

// The browser the garden pictures pages with, once: Playwright and Chromium
// install here, at setup. A live garden never installs them itself
async function readyBrowser({ say }) {
  const { launchBrowser } = await import("./browser.mjs");
  const browser = await launchBrowser({ say });
  await browser.close();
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
  const text = String(error?.message ?? error).split("\n")[0].trim();
  return /[.!?]$/.test(text) ? text : `${text}.`;
};

// browser: gets the picture browser ready; open: opens an address, true
// when it did; running: the app's dev server when one answers
export async function init(argv, { say = console.log, cwd = process.cwd(), run = runQuietly, ask = interactive() ? pressEnter : null, browser = readyBrowser, open = openApp, running = null } = {}) {
  if (argv.includes("--help") || argv.includes("-h")) { say(INIT_USAGE); return { changed: [] }; }
  const preview = argv.includes("--preview");
  const yes = argv.includes("--yes") || argv.includes("-y");
  const noOpen = argv.includes("--no-open");
  const args = argv.filter((a) => !["--preview", "--yes", "-y", "--no-open"].includes(a));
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
  let address = null;

  if (deps.next) {
    const appDir = (await exists(join(dir, "app"))) ? "app" : (await exists(join(dir, "src", "app"))) ? "src/app" : null;
    if (!appDir) {
      say(`${shown(dir)} uses Next.js's pages folder only, which has no route for /vibegarden. Run \`vibegarden\` beside your dev server instead: it keeps the garden live.`);
      return { changed: [] };
    }
    const ext = (await exists(join(dir, "tsconfig.json"))) ? "ts" : "js";
    const route = join(dir, appDir, "vibegarden", "[[...path]]", `route.${ext}`);
    const current = await optionalText(route);
    const wanted = nextRoute(ext, { preview });
    const ours = [nextRoute(ext, { agent: false }), nextRoute(ext), nextRoute(ext, { preview: true })];
    if (current === null) writes.push({ path: route, text: wanted, said: `Wrote ${shown(route)}`, flag: "wx" });
    else if (current !== wanted && ours.includes(current)) writes.push({ path: route, text: wanted, said: `Updated ${shown(route)} for ${preview ? "your builder's preview" : "live actions"}` });
    else if (!current.includes("vibegarden/next")) {
      say(`${shown(route)} is already there and isn't Vibegarden's. Changed nothing.`);
      return { changed: [] };
    }
    const name = await configName(dir, NEXT_CONFIGS);
    const config = join(dir, name ?? "next.config.mjs");
    const text = name ? await readFile(config, "utf8") : null;
    const next = text === null ? 'export default { serverExternalPackages: ["vibegarden"] };\n' : withNextExternal(text, name);
    if (next === null) {
      say(`Couldn't change ${shown(config)} safely. Changed nothing. Add "vibegarden" to serverExternalPackages, then run init again.`);
      return { changed: [] };
    }
    if (next !== text) writes.unshift({ path: config, text: next, said: `Set up ${shown(config)} for Vibegarden`, flag: name ? "w" : "wx" });
    address = "http://localhost:3000/vibegarden";
  } else if (deps.vite || await configName(dir, VITE_CONFIGS)) {
    const name = await configName(dir, VITE_CONFIGS);
    if (!name) {
      say([`${shown(dir)} has no vite.config file. Create one with these lines, then run this again:`, "", `  ${IMPORT_LINE}`, `  export default { plugins: [${pluginCall(preview)}] };`].join("\n"));
      return { changed: [] };
    }
    const path = join(dir, name), text = await readFile(path, "utf8");
    const edit = withVitePlugin(text, name, { preview });
    if (edit.reason) {
      say([`Couldn't change ${shown(path)} safely: ${edit.reason}. Changed nothing. Add these two lines yourself:`, "", `  ${IMPORT_LINE}`, `  ${pluginCall(preview)}   (inside plugins: [ … ])`].join("\n"));
      return { changed: [] };
    }
    if (edit.text) writes.push({ path, text: edit.text, said: edit.switched ? `Set the Vibegarden plugin in ${shown(path)} for ${preview ? "your builder's preview" : "this machine only"}` : `Added the Vibegarden plugin to ${shown(path)}` });
    address = `http://localhost:${vitePort(text)}/vibegarden/`;
  } else {
    say(`No Vite or Next.js in ${shown(dir)}, so there is no dev server to add /vibegarden to. Run \`vibegarden\` beside your dev server instead: it keeps the garden live.`);
    return { changed: [] };
  }

  writes.push(...await retiredWrites(dir, shown, say));

  // Missing, or older than this init: the plugin it writes needs this
  // version in the app. A copy linked from a checkout is the person's own
  // and is left as it is
  let has = vibegardenIn(dir);
  const own = await ownVersion();
  const older = has === "installed" ? installedVersion(dir) : null;
  const outdated = !!older && olderVersion(older, own);
  if (!has || outdated) {
    const command = installCommand(await packageManager(dir), own), line = command.join(" ");
    const names = writes.map((w) => shown(w.path));
    const files = names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names.join("");
    say(outdated
      ? `${shown(dir)} has vibegarden ${older}. To update it, init will run ${line}${files ? `, then change ${files}` : ""}.`
      : `To put /vibegarden in ${shown(dir)}, init will run ${line}${files ? `, then change ${files}` : ""}.`);
    if (!yes && !(ask && await ask("Press Enter to go ahead, or Ctrl-C to stop. "))) {
      say([outdated ? `Changed nothing: what init writes needs vibegarden ${own} in the app.` : `Changed nothing: a config that imports vibegarden before it is installed would stop your dev server.`,
        `Run vibegarden init --yes to go ahead, or run ${line} yourself and then vibegarden init.`].join("\n"));
      return { changed: [], missing: !has, outdated };
    }
    say(`${outdated ? "Updating" : "Installing"} vibegarden with ${command[0]}…`);
    let { code, tail } = await run(command[0], command.slice(1), { cwd: dir });
    // App builders install with bun, which doesn't hold packages to their peer
    // ranges; npm stops on the app's own disagreements (vibegarden has no peers)
    if (code !== 0 && command[0] === "npm" && /ERESOLVE|eresolve-report/.test(tail)) {
      say("npm stopped on a conflict between the app's own packages. Trying again with --legacy-peer-deps, which leaves their versions as they are…");
      ({ code, tail } = await run("npm", [...command.slice(1, -1), "--legacy-peer-deps", command.at(-1)], { cwd: dir }));
    }
    if (code !== 0) throw new Error(`${line} ${code === null ? "couldn't start" : `exited with ${code}`}. Changed nothing else.${tail.trim() ? `\n${lastLines(tail)}` : ""}`);
    has = vibegardenIn(dir);
    if (!has) throw new Error(`${line} finished, but ${shown(dir)} still can't load vibegarden. Changed nothing else.`);
    const now = has === "installed" ? installedVersion(dir) : null;
    if (now && olderVersion(now, own)) throw new Error(`${line} finished, but ${shown(dir)} still has vibegarden ${now}. Changed nothing else.`);
    done.push(pkgPath);
    say(outdated ? `Updated vibegarden in ${shown(dir)} to ${now ?? own}` : `Installed vibegarden in ${shown(dir)}`);
  }
  // The package manager may have written the devDependency itself
  const pkgNext = has === "installed" ? withDevDependency(await readFile(pkgPath, "utf8"), own) : null;
  if (pkgNext) writes.unshift({ path: pkgPath, text: pkgNext, said: `Added vibegarden to devDependencies in ${shown(pkgPath)}` });
  for (const w of writes) {
    if (w.prepare) {
      const ready = await w.prepare();
      if (!ready) continue;
      Object.assign(w, ready);
    }
    await mkdir(join(w.path, ".."), { recursive: true });
    await writeFile(w.path, w.text, { flag: w.flag ?? "w" });
    if (!done.includes(w.path)) done.push(w.path);
    say(w.said);
  }
  if (!done.length) say("Vibegarden is already set up here. Changed nothing.");
  if (preview) {
    say("Restart the dev server, then open /vibegarden in your builder's preview. Anyone with the preview link can see it.");
    return { changed: done, address: null };
  }
  // Last, so stopping it here leaves a complete setup; a failure never fails
  // init, and the garden draws its pages without pictures until it is there
  try { await browser({ say }); }
  catch (error) { say(`Couldn't get the browser ready: ${firstSentence(error)} The garden has no pictures until it is: run vibegarden init again to try once more.`); }
  if (deps.next) say("Start Next.js on loopback with next dev --hostname 127.0.0.1.");
  else {
    // The bubble is on the app's own pages: open them when the app runs
    running ??= (await import("./host/proxy.mjs")).runningApp;
    const app = await running(dir);
    if (app && !noOpen && await open(app.href)) say("Opened your app: the Vibegarden bubble is in its bottom right corner.");
    else if (app) say(`Your app is at ${app.href}: the Vibegarden bubble is in its bottom right corner.`);
    else say("Start your dev server: the Vibegarden bubble is in the bottom right corner of your app.");
  }
  say(`Open ${address} while your dev server runs.`);
  return { changed: done, address };
}
