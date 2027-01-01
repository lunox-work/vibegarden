// Which folder of a repository holds the app to open, where nobody said.
// Spec: docs/specs/2027-01-01-github-app-design.md
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { devOf } from "../../src/change-fit.mjs";
import { manifestsUnder } from "../../src/change-packages.mjs";

const under = (folder, file) => !folder || file.startsWith(`${folder}/`);
// The app most of the changed files are in, or else the first that uses a
// changed package; with no files given, the first there is. "" is the
// repository's top, null that no app is touched. Throws where it has none
export async function appFolder(repo, files = null) {
  const all = (await Promise.all(["package.json", ...await manifestsUnder(repo)].map(async (file) => {
    const pkg = await readFile(join(repo, file), "utf8").then(JSON.parse).catch(() => null), folder = dirname(file);
    return pkg && typeof pkg === "object" ? { folder: folder === "." ? "" : folder, name: pkg.name, app: !!devOf(pkg), uses: Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }) } : null;
  }))).filter(Boolean).sort((a, b) => a.folder.split("/").length - b.folder.split("/").length || (a.folder < b.folder ? -1 : 1));
  const apps = all.filter((p) => p.app);
  if (!apps.length) throw new Error("No folder of it has a dev script that starts Vite, Next, Astro or Nuxt");
  if (!files) return apps[0].folder;
  // A file belongs to the deepest package it is in
  const touched = new Map();
  for (const file of files) { const home = all.findLast((p) => under(p.folder, file)); if (home) touched.set(home, (touched.get(home) ?? 0) + 1); }
  const most = apps.filter((p) => touched.has(p)).sort((a, b) => touched.get(b) - touched.get(a))[0];
  if (most) return most.folder;
  const changed = new Set([...touched.keys()].map((p) => p.name).filter(Boolean));
  // A shared package may be used through another
  for (let more = true; more;) { more = false; for (const p of all) if (p.name && !changed.has(p.name) && p.uses.some((name) => changed.has(name))) { changed.add(p.name); more = true; } }
  return apps.find((p) => p.uses.some((name) => changed.has(name)))?.folder ?? null;
}
