// npm run install:local: links the vibegarden command from this checkout
// (npm link) and links the skill into Claude Code's and Codex's skills
// folders, so edits to skills/vibegarden reach both at once. Other agents
// and app builders install the published skill instead:
//   npx skills add lunox-work/vibegarden
//
//   --force        replace a skill folder that is already there
//   --skills-only  leave the command alone
import { existsSync } from "node:fs";
import { lstat, mkdir, readlink, rm, symlink } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { homedir } from "node:os";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

// Where each agent reads skills from. Codex: $CODEX_HOME/skills, else
// ~/.agents/skills when it exists, else ~/.codex/skills
export function skillTargets(home = homedir(), env = process.env) {
  const codex = env.CODEX_HOME ? join(env.CODEX_HOME, "skills")
    : existsSync(join(home, ".agents", "skills")) ? join(home, ".agents", "skills") : join(home, ".codex", "skills");
  return [
    { agent: "Claude Code", dir: join(home, ".claude", "skills") },
    { agent: "Codex", dir: codex },
  ];
}

// "linked", "replaced", "already" (this link is there), or "exists"
// (something else is there and force wasn't given)
export async function linkSkill(source, dir, { force = false } = {}) {
  const target = join(dir, "vibegarden");
  const existing = await lstat(target).catch(() => null);
  if (existing?.isSymbolicLink() && resolve(dir, await readlink(target)) === resolve(source)) return "already";
  if (existing && !force) return "exists";
  if (existing) await rm(target, { recursive: true, force: true });
  await mkdir(dir, { recursive: true });
  await symlink(resolve(source), target, "dir");
  return existing ? "replaced" : "linked";
}

async function main(argv) {
  const force = argv.includes("--force");
  if (!argv.includes("--skills-only")) {
    const link = spawnSync("npm", ["link"], { cwd: root, stdio: "inherit" });
    if (link.status !== 0) process.exit(link.status ?? 1);
  }
  const source = join(root, "skills", "vibegarden");
  let blocked = false;
  for (const { agent, dir } of skillTargets()) {
    const result = await linkSkill(source, dir, { force });
    const at = join(dir, "vibegarden");
    if (result === "exists") { blocked = true; console.error(`${agent}: ${at} is already there (use --force to replace it)`); }
    else console.log(`${agent}: ${result === "already" ? "already linked" : result === "replaced" ? "replaced with a link" : "linked"} ${at}`);
  }
  console.log("Start a new agent session to use the Vibegarden skill. Run `vibegarden <repo>` for a static tree.");
  if (blocked) process.exit(1);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) await main(process.argv.slice(2));
