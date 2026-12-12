// No background pictures here: pictures.test.mjs covers them
process.env.VIBEGARDEN_PICTURES ??= "0";
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFile } from "node:fs/promises";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");

// Agent Skills: lowercase name matching the folder, description ≤ 1024
// characters. Builders (Lovable, Bolt) pick a skill by its description alone
test("the skill's frontmatter fits the Agent Skills format and names the builders", async () => {
  const text = await read("skills/vibegarden/SKILL.md");
  const front = /^---\n([\s\S]*?)\n---\n/.exec(text)?.[1];
  assert.ok(front, "frontmatter");
  const field = (name) => new RegExp(`^${name}: (.+)$`, "m").exec(front)?.[1];
  assert.equal(field("name"), "vibegarden");
  const description = field("description");
  assert.ok(description.length > 0 && description.length <= 1024, `description is ${description.length} characters`);
  for (const builder of ["Lovable", "Bolt", "Replit"]) assert.match(description, new RegExp(builder));
  assert.match(text, /\[builders\.md\]\(builders\.md\)/);
});

test("builders.md installs the version this package is", async () => {
  const { version } = JSON.parse(await read("package.json"));
  const builders = await read("skills/vibegarden/builders.md");
  assert.ok(builders.includes(`"vibegarden": "^${version}"`), `builders.md should say "vibegarden": "^${version}"`);
});

test("the plugin manifests are the version this package is", async () => {
  const { version } = JSON.parse(await read("package.json"));
  for (const path of [".claude-plugin/plugin.json", ".codex-plugin/plugin.json"]) {
    const manifest = JSON.parse(await read(path));
    assert.equal(manifest.name, "vibegarden", path);
    assert.equal(manifest.version, version, path);
  }
  for (const path of [".claude-plugin/marketplace.json", ".agents/plugins/marketplace.json"]) {
    assert.deepEqual(JSON.parse(await read(path)).plugins.map((p) => p.name), ["vibegarden"], path);
  }
});

// Only commands that change nothing in the repository or the app's data run
// without asking: init (package.json, dev config) and signin (a sign-in)
// always ask. The stashed commands (test, before, after) and their flags
// stay out, so a skill from before the stash can't pre-approve them
test("the skill pre-approves read-only commands only", async () => {
  const front = /^---\n([\s\S]*?)\n---\n/.exec(await read("skills/vibegarden/SKILL.md"))[1];
  const allowed = [...front.matchAll(/^ {2}- (Bash\(.+\))$/gm)].map(([, rule]) => rule);
  for (const rule of ["Bash(npx vibegarden --open)", "Bash(npx vibegarden --live --open)", "Bash(npx vibegarden --json)"]) assert.ok(allowed.includes(rule), rule);
  for (const rule of allowed) {
    assert.match(rule, /^Bash\(npx vibegarden( |\))/, rule);
    assert.doesNotMatch(rule, /init|signin|test|before|after|traffic|--allow-writes|--reset/, rule);
    // A wildcard would let --allow-writes or --reset ride along
    assert.doesNotMatch(rule, /\*/, rule);
  }
});

test("the skill carries the root LICENSE and NOTICE", async () => {
  assert.equal(await read("skills/vibegarden/LICENSE"), await read("LICENSE"));
  assert.equal(await read("skills/vibegarden/NOTICE"), await read("NOTICE"));
});
