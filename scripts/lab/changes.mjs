// The lab app's changes as one fixed input: the pinned history, and each
// Claude Code session recorded against it (lab/sessions/<name>/), rebuilt
// from nothing and checked against an expected answer. The known answer for
// src/changes.mjs. Design: docs/specs/2026-12-14-changes-design.md
//
//   node scripts/lab/changes.mjs --mirror lab/upstream.git --pin <sha> --sessions lab/sessions --work lab/changes-work --out FILE
//
// A recording holds what the session left: its transcript and checkpoints
// (claude/), the commits it made as a bundle (app.bundle, pin..main), what
// it left uncommitted (worktree.patch), and session.json (pin, head, and the
// paths it was recorded at). Each is rebuilt in its own clone: the app at
// the recorded head with the patch applied, the transcript copied into a
// Claude home of its own with the recorded paths made the clone's, the
// archive made from that, and the changes built from the archive and git.
// Deterministic: the same recordings give the same bytes.
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { scanRepository } from "../../src/scan.mjs";
import { syncArchive, stableJson } from "../../src/archive.mjs";
import { buildChanges } from "../../src/changes.mjs";
import { projectKey } from "../../src/transcripts.mjs";
import { options } from "../args.mjs";

const { opt } = options(process.argv.slice(2));
const mirror = resolve(opt("--mirror")), pin = opt("--pin"), sessionsDir = resolve(opt("--sessions")), work = resolve(opt("--work")), outFile = resolve(opt("--out"));

function git(args, cwd) {
  const out = spawnSync("git", ["-c", "core.quotePath=false", ...args], { cwd, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (out.status !== 0) throw new Error(`git ${args.join(" ")}: ${out.stderr.trim()}`);
  return out.stdout;
}

// Every file under a folder
function filesUnder(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...filesUnder(path));
    else out.push(path);
  }
  return out;
}

// The app as the recording left it, in a fresh clone at `tree`
function rebuildApp(tree, recording, meta) {
  rmSync(tree, { recursive: true, force: true });
  mkdirSync(dirname(tree), { recursive: true });
  git(["clone", "--quiet", "--no-checkout", mirror, tree], dirname(tree));
  git(["config", "user.name", "Lab"], tree);
  git(["config", "user.email", "lab@example.invalid"], tree);
  const bundle = join(recording, "app.bundle");
  if (existsSync(bundle)) git(["fetch", "--quiet", bundle, "main:refs/heads/recorded"], tree);
  git(["checkout", "--quiet", "-B", "main", meta.head ?? pin], tree);
  const patch = join(recording, "worktree.patch");
  if (existsSync(patch) && statSync(patch).size) git(["apply", patch], tree);
}

// The recording's Claude home, its paths made the clone's
function rebuildHome(home, recording, meta, tree) {
  rmSync(home, { recursive: true, force: true });
  cpSync(join(recording, "claude"), home, { recursive: true });
  const projects = join(home, "projects");
  for (const name of readdirSync(projects)) {
    if (name !== projectKey(meta.recordedApp)) continue;
    const moved = join(projects, projectKey(tree));
    renameSync(join(projects, name), moved);
    for (const file of filesUnder(moved).filter((f) => f.endsWith(".jsonl"))) {
      writeFileSync(file, readFileSync(file, "utf8").split(meta.recordedApp).join(tree));
    }
  }
}

const recordings = {};
const names = existsSync(sessionsDir) ? readdirSync(sessionsDir).filter((n) => existsSync(join(sessionsDir, n, "session.json"))).sort() : [];
for (const name of names) {
  const recording = join(sessionsDir, name);
  const meta = JSON.parse(readFileSync(join(recording, "session.json"), "utf8"));
  if (meta.pin !== pin) { process.stderr.write(`  ${name}: recorded at ${meta.pin.slice(0, 7)}, not the pin: skipped\n`); continue; }
  const tree = join(work, name, "app"), home = join(work, name, "claude"), archive = join(work, name, "changes");
  rebuildApp(tree, recording, meta);
  rebuildHome(home, recording, meta, tree);
  rmSync(archive, { recursive: true, force: true });
  await syncArchive(tree, archive, { home });
  const { changes } = await buildChanges({ app: tree, scan: await scanRepository(tree), dir: archive });
  recordings[name] = { head: meta.head, changes };
}
mkdirSync(dirname(outFile), { recursive: true });
writeFileSync(outFile, stableJson({ version: 1, pin, recordings }));
