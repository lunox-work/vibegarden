// The Claude Code sessions recorded against the lab's pin (lab/sessions/<name>/):
// each holds its transcript and checkpoints (claude/), the commits it made
// as a bundle (app.bundle, pin..main), what it left uncommitted
// (worktree.patch) and session.json (pin, head, and the paths it was
// recorded at). Used by the changes check (changes.mjs) and by
// npm run lab -- session, which puts one on the lab's own app
import { cpSync, existsSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { projectKey } from "../../src/transcripts.mjs";

export function recordingsIn(dir) {
  return existsSync(dir) ? readdirSync(dir).filter((n) => existsSync(join(dir, n, "session.json"))).sort() : [];
}
export const recordingMeta = (recording) => JSON.parse(readFileSync(join(recording, "session.json"), "utf8"));

function filesUnder(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...filesUnder(path));
    else out.push(path);
  }
  return out;
}

// The recording's Claude home copied to `home`, its paths made `tree`'s, so
// Vibegarden reading `home` sees the session as one made in `tree`
export function recordingHome(home, recording, meta, tree, { fresh = true } = {}) {
  if (fresh) rmSync(home, { recursive: true, force: true });
  cpSync(join(recording, "claude"), home, { recursive: true });
  const projects = join(home, "projects"), from = join(projects, projectKey(meta.recordedApp)), to = join(projects, projectKey(tree));
  if (!existsSync(from) || from === to) return;
  rmSync(to, { recursive: true, force: true });
  renameSync(from, to);
  for (const file of filesUnder(to).filter((f) => f.endsWith(".jsonl"))) {
    writeFileSync(file, readFileSync(file, "utf8").split(meta.recordedApp).join(tree));
  }
}

// The app in `tree` (a clone of the lab's mirror) as the recording left it:
// its commits fetched from the bundle, checked out, what it left uncommitted
// applied. git(args, cwd) runs git and throws on failure
export function recordingApp(tree, recording, meta, pin, git) {
  const bundle = join(recording, "app.bundle");
  if (existsSync(bundle)) git(["fetch", "--quiet", "--force", bundle, "main:refs/heads/recorded"], tree);
  git(["checkout", "--quiet", "--detach", meta.head ?? pin], tree);
  const patch = join(recording, "worktree.patch");
  if (existsSync(patch) && statSync(patch).size) git(["apply", patch], tree);
}
