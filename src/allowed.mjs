// What the person at this computer lets the garden use of theirs, for one app:
//   prompts   Claude Code's prompts, commands and edits for the app, read and
//             copied into the output folder (src/archive.mjs)
//   ownEnv    the app's .env files, for the versions the garden runs before
//             and after a change (src/change-copy.mjs)
// Both are on for whoever ran `vibegarden init` in the app, and off for
// anyone who has Vibegarden only because the repository does, until they turn
// each on in the garden. Kept beside the sign-ins, never in the app: nobody
// can say it for somebody else by committing it.
// VIBEGARDEN_PROMPTS and VIBEGARDEN_OLD_ENV, 1 or 0, go over what is kept.
// Spec: docs/specs/2027-01-01-asked-first-design.md
import { mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { appMark, wasSetUpByPerson } from "./suite-paths.mjs";

export const ALLOWED = { prompts: "VIBEGARDEN_PROMPTS", ownEnv: "VIBEGARDEN_OLD_ENV" };

// The same app in the repository's main folder, for one in a worktree of it
// (git's own, whose .git is a file that leads there), else null: the person
// has answered for the repository already
export function mainCopyOf(dir) {
  for (let at = resolve(dir); ; at = dirname(at)) {
    let held = null;
    try { held = statSync(join(at, ".git")); } catch {}
    if (held) {
      if (!held.isFile()) return null;
      const to = /^gitdir:\s*(.+?)[\\/]\.git[\\/]worktrees[\\/][^\\/]+\s*$/.exec(readFileSync(join(at, ".git"), "utf8"))?.[1];
      return to ? join(resolve(at, to), relative(at, resolve(dir))) : null;
    }
    if (dirname(at) === at) return null;
  }
}

const fileOf = (dir) => appMark(".allowed", dir);
function savedIn(dir) {
  try {
    const data = JSON.parse(readFileSync(fileOf(dir), "utf8"));
    return data?.version === 1 ? data : null;
  } catch { return null; }
}

// { prompts, ownEnv, fixed: those a variable decides, answered: whether the
// person has said anything here, by init or in the garden }
export function allowedIn(dir, { env = process.env } = {}) {
  let main = null;
  try { main = mainCopyOf(dir); } catch { /* a .git that can't be read */ }
  const places = main ? [dir, main] : [dir];
  const saved = places.map(savedIn).find(Boolean) ?? null, byInit = places.some(wasSetUpByPerson);
  const said = { fixed: [], answered: !!saved || byInit };
  for (const [name, variable] of Object.entries(ALLOWED)) {
    const fixed = { 0: false, 1: true }[env[variable]];
    if (fixed !== undefined) said.fixed.push(name);
    said[name] = fixed ?? (typeof saved?.[name] === "boolean" ? saved[name] : byInit);
  }
  return said;
}

// Keeps the person's answer. What they didn't say stays as it stood, so
// turning one on never turns the other on with it. Throws where it can't be kept
export function allow(dir, next) {
  const was = allowedIn(dir, { env: {} }), file = fileOf(dir);
  const kept = { version: 1, ...Object.fromEntries(Object.keys(ALLOWED).map((name) => [name, typeof next[name] === "boolean" ? next[name] : was[name]])) };
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  const part = `${file}.${process.pid}.part`;
  writeFileSync(part, `${JSON.stringify(kept)}\n`, { mode: 0o600 });
  renameSync(part, file);
}
