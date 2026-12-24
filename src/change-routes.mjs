// Which pages a version of the app had, read from its routes, and so which
// pages a change brought or took away. Never guessed from how a page failed
// to open: a missing page may draw nothing, send the browser Home or say
// "Not found", and so may one that is there.
// Spec: docs/specs/2026-12-16-named-changes-design.md
import { withChangeTree } from "./change-copy.mjs";
import { blobsOf, versionFiles } from "./change-tree.mjs";
import { readRoutes } from "./routes/index.mjs";
import { segmentShape } from "./routes/paths.mjs";
import { isSource } from "./source-files.mjs";

// An address by its shape: a parameter renamed (/blog/:id to /blog/:slug)
// leaves the page where it was
export const shapeOf = (path) => path.split("/").map(segmentShape).join("/");

const MADE_OF = /(?:^|\/)package\.json$|\.(?:html?|vue|svelte|astro|mdx)$/i;
// paths: null where they can't be told (guessed from the code, or not every
// file was read). empty: there is no app in it yet.
// fs: the version's files where they are read from git and not from dir
export async function listOf(dir, fs = null) {
  const { app, frameworks, files, fileLimit, routes } = await readRoutes(dir, { fs });
  if (!files.some((file) => isSource(file) || MADE_OF.test(file))) return { empty: true, paths: [] };
  return { app, frameworks, paths: routes.length && !fileLimit ? routes.map((r) => r.path) : null };
}

// The pages that are new or gone from one version to the next, as shape →
// { path, kind }. before is null for the app's first version. Nothing is said
// where either can't be told, or was read another way. Every app answers at
// "/", whether or not its code names it
export function pagesBetween(before, after) {
  const changed = new Map();
  if (!after?.paths || after.empty) return changed;
  const first = before === null || before?.empty;
  if (!first && (!before?.paths || before.app !== after.app || String(before.frameworks) !== String(after.frameworks))) return changed;
  const had = new Set(first ? [] : before.paths.map(shapeOf)), has = new Set(after.paths.map(shapeOf));
  const add = (paths, other, kind) => { for (const path of paths) if (!other.has(shapeOf(path)) && (first || path !== "/")) changed.set(shapeOf(path), { path, kind }); };
  add(after.paths, had, "new");
  if (!first) add(before.paths, has, "gone");
  return changed;
}

// A commit's list read from git, with nothing checked out. Undefined where
// it has to be read from its files laid out: it has files of its own laid
// over the commit, no such app folder, or git didn't answer
export async function listFromGit({ repo, app, version, blobs }) {
  if (!version.rev || Object.keys(version.files ?? {}).length) return undefined;
  try {
    const fs = await versionFiles(repo, app, version.rev, blobs);
    if (!fs) return undefined;
    const list = await listOf(fs.root, fs);
    return fs.failed() ? undefined : list;
  } catch {
    return undefined;
  }
}

// Each version's list, read once and kept in the store: from git where it
// is a commit as it stands (src/change-tree.mjs), else from its files laid
// out with nothing started
export function createRoutes({ repo, app, out, store, blobs = blobsOf(repo) }) {
  const reading = new Map(), unread = new Set();
  const kept = (version) => (unread.has(version.key) ? { paths: null } : store.routes(version.key));
  async function read(version, signal) {
    try {
      const list = await listFromGit({ repo, app, version, blobs }) ?? await withChangeTree({ repo, app, out, version, signal }, (dir) => listOf(dir));
      await store.setRoutes(version.key, list);
    } catch {
      signal.throwIfAborted();
      unread.add(version.key);
    }
  }
  const NONE = new Map();
  // What is known without reading: undefined where a version is still to be read
  function known([before, after]) {
    if (after.reason || (before.reason && !before.first)) return NONE;
    const lists = [before.first ? null : kept(before), kept(after)];
    return lists.includes(undefined) ? undefined : pagesBetween(...lists);
  }
  return {
    known,
    // The store was cleared
    clear: () => unread.clear(),
    async between(versions, signal) {
      if (known(versions) === undefined) {
        await Promise.all(versions.filter((v) => v.key && !kept(v)).map((version) => {
          if (!reading.has(version.key)) reading.set(version.key, read(version, signal).finally(() => reading.delete(version.key)));
          return reading.get(version.key);
        }));
      }
      return known(versions);
    },
  };
}
