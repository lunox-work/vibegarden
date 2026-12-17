// Start one version of the app from a detached worktree. The browser only
// sees its loopback port, and the worktree is removed after the HTML is taken.
import { execFile, execFileSync } from "node:child_process";
import { rmSync } from "node:fs";
import { mkdir, mkdtemp, readFile, readdir, realpath, rename, rm, stat, symlink, writeFile } from "node:fs/promises";
import { dirname, join, resolve, sep } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { promisify } from "node:util";
import { blobHash, readBlob } from "./archive.mjs";
import { NO_DEV, OTHER_PACKAGES, devOf } from "./change-fit.mjs";
import { samePackages } from "./change-packages.mjs";
import { linkedArgs } from "./demo/copy.mjs";
import { packageManager } from "./init.mjs";
import { keptProcess } from "./kept-process.mjs";
import { LOCKFILES } from "./suite-paths.mjs";
import { freePort } from "./util.mjs";
import { NO_ROW } from "./work-log.mjs";

const exec = promisify(execFile);
const git = (repo, ...args) => exec("git", ["-C", repo, ...args]);
const hash = /^[a-f\d]{40}(?:[a-f\d]{24})?$/;

// One worktree command at a time for a repository: git fails where one reads
// the entry another is still writing. Another program's may get in between
// all the same, so a version that is there is tried again
const turns = new Map();
function inTurn(repo, work) {
  const next = (turns.get(repo) ?? Promise.resolve()).then(work, work);
  turns.set(repo, next.catch(() => {}));
  return next;
}
async function addWorktree(repo, copy, rev) {
  // Forced: a lane's folder is used again, and git may still have it listed
  for (let left = 3; ; left--) {
    try { return await inTurn(repo, () => git(repo, "worktree", "add", "--force", "--detach", copy, rev)); } catch (error) {
      const there = await git(repo, "cat-file", "-e", `${rev}^{commit}`).then(() => true, () => false);
      if (!there || left <= 1) throw error;
      await rm(copy, { recursive: true, force: true });
      await delay(100);
    }
  }
}

export async function comparisonVersions(repo, recipe) {
  if (recipe?.commit && hash.test(recipe.commit)) {
    // The history read it with the commit (changes.mjs): no git call for it
    if (typeof recipe.parent === "string" && hash.test(recipe.parent)) return { before: { rev: recipe.parent }, after: { rev: recipe.commit } };
    const parent = await git(repo, "rev-parse", "--verify", `${recipe.commit}^1`).then(({ stdout }) => stdout.trim(), () => null);
    if (parent) return { before: { rev: parent }, after: { rev: recipe.commit } };
    // A shallow copy ends at a commit that has a parent all the same
    const cut = await git(repo, "cat-file", "commit", recipe.commit).then(({ stdout }) => /^parent /m.test(stdout.split("\n\n")[0]), () => true);
    return { before: cut ? { reason: "The commit before it isn’t in this copy of the repository." } : { reason: "There was no earlier commit.", first: true }, after: { rev: recipe.commit } };
  }
  if (recipe?.base && hash.test(recipe.base)) return {
    before: { rev: recipe.base, files: recipe.before }, after: { rev: recipe.base, files: recipe.files },
  };
  const reason = recipe?.cannot ? `${recipe.cannot}.` : "This change has no saved revisions.";
  return { before: { reason }, after: { reason } };
}

async function overlay(path, files, archive) {
  for (const [file, blob] of Object.entries(files ?? {})) {
    const target = resolve(path, file);
    if (!target.startsWith(path + sep) || file.split(/[\\/]/).includes(".git") || (blob !== null && !hash.test(blob))) {
      throw new Error("A saved file could not be restored.");
    }
    const folder = dirname(target);
    let ancestor = folder;
    while (true) {
      const physical = await realpath(ancestor).catch(() => null);
      if (physical) {
        if (physical !== ancestor) throw new Error("A saved file points outside its original folder.");
        break;
      }
      ancestor = dirname(ancestor);
    }
    await rm(target, { force: true });
    if (blob !== null) {
      const bytes = await readBlob(archive, blob).catch(() => { throw new Error("A saved file is missing."); });
      if (blobHash(bytes) !== blob) throw new Error("A saved file could not be verified.");
      await mkdir(folder, { recursive: true });
      await writeFile(target, bytes);
    }
  }
}

const read = (file) => readFile(file).catch(() => null);
// The packages installed now, or, where this version had others, its own
// (change-packages.mjs) when they may be installed. held: what to release
async function linkDependencies({ repo, copy, app, packages, held, signal, quiet, prepared }) {
  for (const folder of new Set(["", app ?? ""])) {
    let from = join(repo, folder, "node_modules");
    if (!await samePackages(join(repo, folder), join(copy, folder))) {
      if (!packages) throw new Error(OTHER_PACKAGES);
      const taken = await packages.take(join(copy, folder), { signal, quiet });
      held.push(taken.release);
      from = taken.modules;
    }
    const modules = await realpath(from).catch(() => null);
    if (!modules) continue;
    const target = join(copy, folder, "node_modules");
    await mkdir(target);
    for (const entry of await readdir(modules, { withFileTypes: true })) {
      if (/^\.(?:vite(?:-temp)?|cache)$/.test(entry.name)) continue;
      await symlink(join(modules, entry.name), join(target, entry.name), entry.isDirectory() ? "dir" : "file");
    }
    await prepared?.lay(join(copy, folder), modules);
  }
}

// The packages as Vite prepares them at its first start (node_modules/.vite),
// kept for the next version in the same lane with the same ones. Vite goes by
// the folder it runs in as well, so a lane keeps one path; and it looks for
// itself whether what it finds still holds
function preparedIn(out, lane) {
  if (lane === null) return null;
  const laid = [];
  return {
    async lay(folder, modules) {
      const locks = [];
      for (const [name] of LOCKFILES) locks.push(blobHash(await read(join(folder, name)) ?? ""));
      const kept = join(out, "prepared", `${process.pid}-${lane}-${blobHash(JSON.stringify([modules, locks])).slice(0, 24)}`), at = join(folder, "node_modules", ".vite");
      await rename(kept, at).catch(() => {});
      laid.push([at, kept]);
    },
    // The server has ended: before its worktree goes
    async keep() {
      await mkdir(join(out, "prepared"), { recursive: true, mode: 0o700 });
      for (const [at, kept] of laid) {
        await rm(kept, { recursive: true, force: true });
        await rename(at, kept).catch(() => {});
      }
    },
  };
}
export const clearPrepared = (out) => rm(join(out, "prepared"), { recursive: true, force: true }).catch(() => {});

// The app's environment files git doesn't track (.env, .env.local): linked,
// so no second copy of a key is written. One the revision has is its own
async function linkEnv(repo, copy, app) {
  for (const folder of new Set(["", app ?? ""])) {
    for (const entry of await readdir(join(repo, folder), { withFileTypes: true })) {
      if (!/^\.env(?:\..+)?$/.test(entry.name) || entry.isDirectory()) continue;
      await symlink(join(repo, folder, entry.name), join(copy, folder, entry.name), "file")
        .catch((error) => { if (error.code !== "EEXIST") throw new Error("The app's environment files could not be read."); });
    }
  }
}

// What a version that didn't open may have been missing: the packages
// installed now, whether its own may be installed instead, and the .env
// files, by name, size and time, never by content
export async function setupPrint(repo, app, packages = null) {
  const said = [packages ? "its own packages" : "the packages here"];
  for (const folder of new Set(["", app ?? ""])) {
    for (const name of (await readdir(join(repo, folder)).catch(() => [])).sort()) {
      if (LOCKFILES.some(([file]) => file === name)) said.push([folder, name, blobHash(await read(join(repo, folder, name)) ?? "")]);
      else if (/^\.env(?:\..+)?$/.test(name)) said.push([folder, name, await stat(join(repo, folder, name)).then((s) => `${s.size}:${s.mtimeMs}`, () => "")]);
    }
  }
  return blobHash(JSON.stringify(said));
}

// The versions of a garden that ended before it could tidy: their folders
// are named for its process
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (error) { return error.code === "EPERM"; } };
export async function sweepCopies(repo, out) {
  let swept = false;
  for (const root of [join(out, "worktrees"), join(out, "behavior", "worktrees")]) {
    for (const name of await readdir(root).catch(() => [])) {
      const pid = /^comparison-(\d+)-/.exec(name)?.[1];
      if (!name.startsWith("comparison-") || (pid && alive(Number(pid)))) continue;
      await rm(join(root, name), { recursive: true, force: true }).catch(() => {});
      swept = true;
    }
  }
  for (const name of await readdir(join(out, "prepared")).catch(() => [])) {
    if (!alive(Number(name.split("-")[0]))) await rm(join(out, "prepared", name), { recursive: true, force: true }).catch(() => {});
  }
  // At every start: a garden that was stopped as it removed a version leaves
  // git listing a worktree whose folder is gone
  await inTurn(repo, () => git(repo, "worktree", "prune")).catch(() => {});
}

// The versions checked out now. A process that ends while `git worktree
// remove` is still going leaves the worktree behind, so what is left is
// removed as the process exits: there only synchronous code runs. No signal
// is listened for, which would take away Node's own exit on it
const live = new Set();
let onExit = false;
export function removeLiveWorktrees() {
  for (const tree of [...live]) {
    live.delete(tree);
    try { execFileSync("git", ["-C", tree.repo, "worktree", "remove", "--force", tree.copy], { stdio: "ignore", timeout: 10_000 }); } catch {}
    try { rmSync(tree.scratch, { recursive: true, force: true }); } catch {}
    // Where the removal didn't get to it, git forgets a folder that is gone
    try { execFileSync("git", ["-C", tree.repo, "worktree", "prune"], { stdio: "ignore", timeout: 10_000 }); } catch {}
  }
}
function keepLive(tree) {
  live.add(tree);
  if (!onExit) { onExit = true; process.on("exit", removeLiveWorktrees); }
  return tree;
}

function devArgs(manager, framework, host, port, more) {
  const flags = ["--host", host, "--port", String(port), "--strictPort"];
  if (framework === "next") flags.splice(0, flags.length, "--hostname", host, "--port", String(port), ...more);
  return ["run", "dev", ...(manager === "npm" ? ["--"] : []), ...flags];
}

// A version's files alone, nothing started and none of the app's packages
// borrowed: what a logic example runs against (logic-history.mjs)
// lane: which of the index's, each with a folder of its own name
// row: where it says what it is doing (src/work-log.mjs)
export async function withChangeTree({ repo, app, out, version, signal, lane = null, treeRoot = join(out, "worktrees"), row = NO_ROW }, run) {
  row.phase("checking out its files");
  await mkdir(treeRoot, { recursive: true });
  const name = join(await realpath(treeRoot), `comparison-${process.pid}-`);
  let scratch;
  if (lane === null) scratch = await mkdtemp(name);
  else {
    scratch = `${name}lane${lane}`;
    await rm(scratch, { recursive: true, force: true });
    await mkdir(scratch);
  }
  const copy = join(scratch, "app"), tree = keepLive({ repo, copy, scratch });
  try {
    signal.throwIfAborted();
    await addWorktree(repo, copy, version.rev)
      .catch(() => { throw new Error("This revision is unavailable."); });
    signal.throwIfAborted();
    if (Object.keys(version.files ?? {}).length) row.phase("putting back uncommitted files");
    await overlay(copy, version.files, join(out, "changes"));
    const dir = join(copy, app ?? "");
    if (await realpath(dir).catch(() => null) !== dir) throw new Error("This revision has no app folder.");
    return await run(dir, copy);
  } finally {
    row.phase("removing its files");
    await inTurn(repo, () => git(repo, "worktree", "remove", "--force", copy)).catch(() => {});
    await rm(scratch, { recursive: true, force: true });
    live.delete(tree);
  }
}

// A garden in a Next app runs inside its dev server, which keeps its own
// choices in the environment (TURBOPACK=auto, and stops a version started
// with --webpack): a version starts as from a terminal, without them
const NEXT_OWN = /^(?:TURBOPACK|IS_TURBOPACK_TEST|NEXT_RUNTIME|NEXT_PRIVATE_\w+|__NEXT_\w+)$/;
export const terminalEnv = (env) => Object.fromEntries(Object.entries(env).filter(([name]) => !NEXT_OWN.test(name)));

// quiet: in the background, behind everything else the machine is doing.
// furnish: for a demo login an app's own server has to take, what the version
// is run with in place of the app's settings (change-demo.mjs)
export async function withChangeCopy({ repo, app, out, version, signal, quiet = false, packages = null, lane = null, furnish = null, row = NO_ROW }, run) {
  const held = [], prepared = preparedIn(out, lane);
  try {
    return await withChangeTree({ repo, app, out, version, signal, lane, row }, async (dir, copy) => {
      let server, furnished = null;
      try {
        const pkg = await readFile(join(dir, "package.json"), "utf8").then(JSON.parse, () => null);
        const framework = devOf(pkg);
        if (!framework) throw new Error(NO_DEV);
        row.phase(packages ? "its packages" : "linking the packages");
        await linkDependencies({ repo, copy, app, packages, held, signal, quiet, prepared });
        await linkEnv(repo, copy, app);
        const manager = await packageManager(dir), more = await linkedArgs(dir, framework);
        // Next asks itself at localhost for what a middleware lets through
        const host = furnish && framework === "next" ? "localhost" : "127.0.0.1", port = await freePort(), url = new URL(`http://${host}:${port}/`);
        furnished = await furnish?.({ dir, copy, home: dirname(copy), url: url.origin, framework }) ?? null;
        // Its predev may need what only its maker's machine has (a server key) and
        // stop the dev server before it starts: then once more without it
        for (const bare of pkg.scripts.predev ? [false, true] : [false]) {
          row.phase(bare ? "its dev server, without its predev" : "starting its dev server", "app");
          server = keptProcess(manager, devArgs(manager, framework, host, port, more), {
            cwd: dir, quiet,
            env: { ...(furnished?.env ?? terminalEnv(process.env)), BROWSER: "none", PORT: String(port), VIBEGARDEN_HISTORICAL: "1", ...(bare ? { npm_config_ignore_scripts: "true", npm_config_enable_pre_post_scripts: "false" } : {}) },
          });
          // Long for a busy machine: a version that is only slow isn't one that failed
          const deadline = Date.now() + 45000;
          let stopped = null;
          while (!stopped && Date.now() < deadline) {
            stopped = await Promise.race([server.exited, delay(150, null, { signal })]);
            const response = stopped ? null : await fetch(url, { redirect: "manual", signal: AbortSignal.any([signal, AbortSignal.timeout(1500)]) }).catch(() => null);
            if (response) {
              await response.body?.cancel().catch(() => {});
              return await run(url, dir, framework, furnished);
            }
          }
          if (!stopped) break;
          if (bare || !pkg.scripts.predev) throw new Error("The dev server for this revision stopped before it opened.");
        }
        throw new Error("The dev server for this revision took too long to open.");
      } finally {
        if (server) {
          row.phase("stopping its dev server");
          server.end();
          await Promise.race([server.exited, delay(2000, undefined, { ref: false })]);
          await prepared?.keep().catch(() => {});
        }
        furnished?.close();
      }
    });
  } finally { for (const release of held) await release(); }
}
