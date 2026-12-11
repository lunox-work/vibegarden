// Report files are staged together. Writers publish one report at a time,
// and a failed publication restores the files it was replacing.
import { link, mkdir, open, readFile, readdir, realpath, rename, rm } from "node:fs/promises";
import { basename, dirname, join } from "node:path";

export async function physicalPath(path) {
  try { return await realpath(path); }
  catch (error) {
    if (error.code !== "ENOENT" || dirname(path) === path) throw error;
    return join(await physicalPath(dirname(path)), basename(path));
  }
}

export async function withOutputLock(out, publish) {
  const path = join(out, ".vibegarden-publish");
  let lock;
  try { lock = await open(path, "wx", 0o600); }
  catch (error) {
    if (error.code === "EEXIST") throw new Error(`The output folder is already being published: ${out}`);
    throw error;
  }
  try { return await publish(); }
  finally {
    await lock.close();
    await rm(path, { force: true });
  }
}

export async function publishFiles(stage, out, finalize) {
  const backup = join(stage, "backup");
  const files = [];
  for (const group of ["shots", "clips"]) {
    const entries = await readdir(join(stage, group)).catch((error) => {
      if (error.code !== "ENOENT") throw error;
      return [];
    });
    if (entries.length) {
      await mkdir(join(out, group), { recursive: true, mode: group === "clips" ? 0o700 : 0o755 });
      files.push(...entries.map((name) => join(group, name)));
    }
  }
  files.push("crawl.json", "COVERAGE.md", "index.html", "flow.json");
  await mkdir(backup);
  const replaced = [];
  try {
    for (const file of files) {
      const path = join(out, file);
      const saved = join(backup, String(replaced.length));
      // Keep the old file readable until the staged file replaces it.
      const hadFile = await link(path, saved).then(() => true, (error) => {
        if (error.code !== "ENOENT") throw error;
        return false;
      });
      await rename(join(stage, file), path);
      replaced.push({ path, saved: hadFile ? saved : null });
    }
    return await finalize();
  } catch (error) {
    for (const { path, saved } of replaced.reverse()) {
      if (saved) await rename(saved, path);
      else await rm(path, { force: true });
    }
    throw error;
  }
}

// Screenshots and clips that nothing published refers to any more: a renamed
// or removed test's media, or a partial run's review copies once a full run
// replaced them. The history keeps the live clips it may still archive, and
// pictures.json the live garden's own pictures (pictures.mjs). Only called
// after a full run.
export async function sweepMedia(out) {
  const read = (file) => readFile(join(out, file), "utf8").catch((error) => {
    if (error.code === "ENOENT") return "";
    throw error;
  });
  const referenced = (await Promise.all(["flow.json", "crawl.json", join("history", "history.json"), "pictures.json"].map(read))).join("\n");
  const warnings = [];
  for (const group of ["shots", "clips"]) {
    const names = await readdir(join(out, group)).catch(() => []);
    for (const name of names) {
      if (referenced.includes(`${group}/${name}`)) continue;
      await rm(join(out, group, name), { force: true }).catch((error) => warnings.push(error.message));
    }
  }
  return warnings;
}
