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
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { scanRepository } from "../../src/scan.mjs";
import { syncArchive, stableJson } from "../../src/archive.mjs";
import { buildChanges } from "../../src/changes.mjs";
import { recordingApp, recordingHome, recordingMeta, recordingsIn } from "./recordings.mjs";
import { options } from "../args.mjs";

const { opt } = options(process.argv.slice(2));
const mirror = resolve(opt("--mirror")), pin = opt("--pin"), sessionsDir = resolve(opt("--sessions")), work = resolve(opt("--work")), outFile = resolve(opt("--out"));

function git(args, cwd) {
  const out = spawnSync("git", ["-c", "core.quotePath=false", ...args], { cwd, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (out.status !== 0) throw new Error(`git ${args.join(" ")}: ${out.stderr.trim()}`);
  return out.stdout;
}

// The app as the recording left it, in a fresh clone at `tree`
function rebuildApp(tree, recording, meta) {
  rmSync(tree, { recursive: true, force: true });
  mkdirSync(dirname(tree), { recursive: true });
  git(["clone", "--quiet", "--no-checkout", mirror, tree], dirname(tree));
  git(["config", "user.name", "Lab"], tree);
  git(["config", "user.email", "lab@example.invalid"], tree);
  recordingApp(tree, recording, meta, pin, git);
}

const recordings = {};
for (const name of recordingsIn(sessionsDir)) {
  const recording = join(sessionsDir, name);
  const meta = recordingMeta(recording);
  if (meta.pin !== pin) { process.stderr.write(`  ${name}: recorded at ${meta.pin.slice(0, 7)}, not the pin: skipped\n`); continue; }
  const tree = join(work, name, "app"), home = join(work, name, "claude"), archive = join(work, name, "changes");
  rebuildApp(tree, recording, meta);
  recordingHome(home, recording, meta, tree);
  rmSync(archive, { recursive: true, force: true });
  await syncArchive(tree, archive, { home });
  const { changes } = await buildChanges({ app: tree, scan: await scanRepository(tree), dir: archive });
  recordings[name] = { head: meta.head, changes };
}
mkdirSync(dirname(outFile), { recursive: true });
writeFileSync(outFile, stableJson({ version: 1, pin, recordings }));
