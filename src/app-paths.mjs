// A file's two names. Inside a scan it is named from the app's folder
// (app/page.tsx, and ../../packages/ui/src/button.tsx for one of a package
// beside the app); git, the changes and everything a person sees name it from
// the repository's top. app: the app's folder in the repository, "" or null
// where it is the repository's own.
// Spec: docs/specs/2026-12-27-shared-packages-design.md
import { posix } from "node:path";

const bare = (app) => (app ? app.replace(/\\/g, "/").replace(/^(?:\.?\/)+|\/+$/g, "") : "");

// The app's name for a file → the repository's
export const inRepo = (app, file) => {
  const at = bare(app);
  return !at ? file : file.startsWith("../") ? posix.join(at, file) : `${at}/${file}`;
};

// The repository's name for a file → the app's
export const inApp = (app, path) => {
  const at = bare(app);
  if (!at) return path;
  if (path.startsWith(`${at}/`)) return path.slice(at.length + 1);
  const from = at.split("/"), to = path.split("/");
  let same = 0;
  while (same < from.length && same < to.length - 1 && from[same] === to[same]) same++;
  return "../".repeat(from.length - same) + to.slice(same).join("/");
};

// Whether the app's name for a file leads out of its folder
export const isOutside = (file) => file.startsWith("../");
// A file as a person sees it: one outside the app by its place in the repository
export const shownAs = (app, file) => (isOutside(file) ? inRepo(app, file) : file);
