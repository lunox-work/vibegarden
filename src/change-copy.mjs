// Start one version of the app from a detached worktree. The browser only
// sees its loopback port, and the worktree is removed after the HTML is taken.
import { execFile, spawn } from "node:child_process";
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { dirname, join, resolve, sep } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { promisify } from "node:util";
import { blobHash, readBlob } from "./archive.mjs";
import { packageManager } from "./init.mjs";
import { LOCKFILES } from "./suite-paths.mjs";
import { freePort } from "./util.mjs";

const exec = promisify(execFile);
const git = (repo, ...args) => exec("git", ["-C", repo, ...args]);
const hash = /^[a-f\d]{40}(?:[a-f\d]{24})?$/;

export async function comparisonVersions(repo, recipe) {
  if (recipe?.commit && hash.test(recipe.commit)) {
    const parent = await git(repo, "rev-parse", "--verify", `${recipe.commit}^1`).then(({ stdout }) => stdout.trim(), () => null);
    return { before: parent ? { rev: parent } : { reason: "There was no earlier commit." }, after: { rev: recipe.commit } };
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
async function linkDependencies(repo, copy, app) {
  for (const folder of new Set(["", app ?? ""])) {
    for (const [name] of LOCKFILES) {
      const [now, then] = await Promise.all([read(join(repo, folder, name)), read(join(copy, folder, name))]);
      if ((now || then) && !(now && then && now.equals(then))) {
        throw new Error("This revision uses different dependencies.");
      }
    }
    const modules = await realpath(join(repo, folder, "node_modules")).catch(() => null);
    if (!modules) continue;
    const target = join(copy, folder, "node_modules");
    await mkdir(target);
    for (const entry of await readdir(modules, { withFileTypes: true })) {
      if (/^\.(?:vite(?:-temp)?|cache)$/.test(entry.name)) continue;
      await symlink(join(modules, entry.name), join(target, entry.name), entry.isDirectory() ? "dir" : "file");
    }
  }
}

function devArgs(manager, framework, port) {
  const flags = ["--host", "127.0.0.1", "--port", String(port), "--strictPort"];
  if (framework === "next") flags.splice(0, flags.length, "--hostname", "127.0.0.1", "--port", String(port));
  return ["run", "dev", ...(manager === "npm" ? ["--"] : []), ...flags];
}

// A snapshot can also run without serving it or borrowing the live app's dependencies.
export async function withChangeTree({ repo, app, out, version, signal, treeRoot = join(out, "worktrees") }, run) {
  await mkdir(treeRoot, { recursive: true });
  const scratch = await mkdtemp(join(await realpath(treeRoot), "comparison-"));
  const copy = join(scratch, "app");
  try {
    signal.throwIfAborted();
    await git(repo, "worktree", "add", "--detach", copy, version.rev)
      .catch(() => { throw new Error("This revision is unavailable."); });
    signal.throwIfAborted();
    await overlay(copy, version.files, join(out, "changes"));
    const dir = join(copy, app ?? "");
    if (await realpath(dir).catch(() => null) !== dir) throw new Error("This revision has no app folder.");
    return await run(dir, copy);
  } finally {
    await git(repo, "worktree", "remove", "--force", copy).catch(() => {});
    await rm(scratch, { recursive: true, force: true });
  }
}

export async function withChangeCopy({ repo, app, out, version, signal }, run) {
  return withChangeTree({ repo, app, out, version, signal }, async (dir, copy) => {
    let server, exited;
    try {
      const pkg = await readFile(join(dir, "package.json"), "utf8").then(JSON.parse, () => null);
      const framework = /^\s*(vite|next)(?=\s|$)/.exec(pkg?.scripts?.dev ?? "")?.[1];
      if (!framework) throw new Error("This revision has no supported Vite or Next dev command.");
      await linkDependencies(repo, copy, app);
      const port = await freePort(), manager = await packageManager(dir);
      const url = new URL(`http://127.0.0.1:${port}/`);
      server = spawn(manager, devArgs(manager, framework, port), {
        cwd: dir, detached: process.platform !== "win32", stdio: "ignore",
        env: { ...process.env, BROWSER: "none", PORT: String(port), VIBEGARDEN_HISTORICAL: "1" },
      });
      exited = new Promise((done) => { server.once("exit", () => done(true)); server.once("error", () => done(true)); });
      const deadline = Date.now() + 25000;
      while (Date.now() < deadline) {
        const stopped = await Promise.race([exited, delay(150, false, { signal })]);
        if (stopped) throw new Error("The dev server for this revision stopped before it opened.");
        const response = await fetch(url, { redirect: "manual", signal: AbortSignal.any([signal, AbortSignal.timeout(1500)]) }).catch(() => null);
        if (response) {
          await response.body?.cancel().catch(() => {});
          return await run(url);
        }
      }
      throw new Error("The dev server for this revision took too long to open.");
    } finally {
      if (server?.pid) {
        try { process.kill(process.platform === "win32" ? server.pid : -server.pid, "SIGKILL"); } catch {}
        await Promise.race([exited, delay(2000, undefined, { ref: false })]);
      }
    }
  });
}
