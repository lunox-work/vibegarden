import assert from "node:assert/strict";
import { test } from "node:test";
import { lstat, mkdir, mkdtemp, readFile, readlink, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { linkSkill, skillTargets } from "../scripts/install-local.mjs";

const skill = fileURLToPath(new URL("../skills/vibegarden", import.meta.url));

async function home(t) {
  const dir = await realpath(await mkdtemp(join(tmpdir(), "vibegarden-home-")));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

test("the skill goes to Claude Code and to Codex's folder", async (t) => {
  const h = await home(t);
  assert.deepEqual(skillTargets(h, {}).map((x) => x.dir), [join(h, ".claude", "skills"), join(h, ".codex", "skills")]);
  await mkdir(join(h, ".agents", "skills"), { recursive: true });
  assert.equal(skillTargets(h, {})[1].dir, join(h, ".agents", "skills"));
  assert.equal(skillTargets(h, { CODEX_HOME: "/x/codex" })[1].dir, "/x/codex/skills");
});

test("the skill is linked, not copied; a folder already there is replaced only with force", async (t) => {
  const h = await home(t);
  const claude = join(h, ".claude", "skills");
  assert.equal(await linkSkill(skill, claude), "linked");
  const at = join(claude, "vibegarden");
  assert.ok((await lstat(at)).isSymbolicLink());
  assert.equal(await readlink(at), skill);
  assert.match(await readFile(join(at, "SKILL.md"), "utf8"), /^---\nname: vibegarden/);
  assert.equal(await linkSkill(skill, claude), "already");

  const codex = join(h, ".agents", "skills");
  await mkdir(join(codex, "vibegarden"), { recursive: true });
  await writeFile(join(codex, "vibegarden", "SKILL.md"), "an older copy");
  assert.equal(await linkSkill(skill, codex), "exists");
  assert.equal(await readFile(join(codex, "vibegarden", "SKILL.md"), "utf8"), "an older copy", "nothing is replaced without force");
  assert.equal(await linkSkill(skill, codex, { force: true }), "replaced");
  assert.ok((await lstat(join(codex, "vibegarden"))).isSymbolicLink());
});
