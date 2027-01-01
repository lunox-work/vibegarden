// No background pictures here: pictures.test.mjs covers them
process.env.VIBEGARDEN_PICTURES ??= "0";
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFile } from "node:fs/promises";
import { summaryLines } from "../src/cli.mjs";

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
  // Lovable loads a skill by its description and asks that it lead with the trigger
  assert.match(description, /^Use when /);
  assert.match(text, /\[builders\.md\]\(builders\.md\)/);
});

// Lovable imports the folder that holds SKILL.md: the bare repository's
// address fails, since this repository's SKILL.md isn't at its root
test("the README imports the skill's folder into Lovable", async () => {
  const row = (await read("README.md")).split("\n").find((line) => line.startsWith("| Lovable |") && line.includes("Skills"));
  assert.ok(row, "Lovable row of the skills table");
  assert.match(row, /`https:\/\/github\.com\/lunox-work\/vibegarden\/tree\/main\/skills\/vibegarden`/);
});

test("builders.md installs the version this package is", async () => {
  const { version } = JSON.parse(await read("package.json"));
  const builders = await read("skills/vibegarden/builders.md");
  assert.ok(builders.includes(`"vibegarden": "^${version}"`), `builders.md should say "vibegarden": "^${version}"`);
});

test("builders.md gives the note for the coding agent as init writes it", async () => {
  const { instruction } = await import("../src/agent-instruction.mjs");
  assert.ok((await read("skills/vibegarden/builders.md")).includes(`\n${instruction("", { shots: false, pulls: false })}\n`));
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
// without asking, and one init: --once, which does nothing where init has run
// before. Any other init and signin (a sign-in) always ask. The stashed commands (test, before, after) and their flags
// stay out, so a skill from before the stash can't pre-approve them
test("the skill pre-approves read-only commands and init --once only", async () => {
  const front = /^---\n([\s\S]*?)\n---\n/.exec(await read("skills/vibegarden/SKILL.md"))[1];
  const allowed = [...front.matchAll(/^ {2}- (Bash\(.+\))$/gm)].map(([, rule]) => rule);
  for (const rule of ["Bash(npx vibegarden --open)", "Bash(npx vibegarden --live --open)", "Bash(npx vibegarden --json)"]) assert.ok(allowed.includes(rule), rule);
  const once = "Bash(npx -y vibegarden@latest init --once)";
  assert.ok(allowed.includes(once), once);
  for (const rule of allowed.filter((r) => r !== once)) {
    assert.match(rule, /^Bash\(npx vibegarden( |\))/, rule);
    assert.doesNotMatch(rule, /init|signin|test|before|after|traffic|--allow-writes|--reset/, rule);
    // A wildcard would let --allow-writes or --reset ride along
    assert.doesNotMatch(rule, /\*/, rule);
  }
});

// The report's skeleton is what the CLI prints, and a live run's lines come
// before it: an agent that reads the first lines as the summary would report
// a tree that isn't read yet
test("the skill's report is the CLI's summary, and says a live run prints its address first", async () => {
  const text = await read("skills/vibegarden/SKILL.md");
  const roles = [{ name: "guest", kind: "account" }, { name: "member", kind: "account" }, { name: "owner", kind: "context" }];
  const lines = summaryLines({ out: "<out>", graph: { roles } });
  assert.ok(text.includes(`\n${lines.join("\n")}\n`), `the skill should quote:\n${lines.join("\n")}`);
  assert.match(text, /prints `Live garden: [^`]+` first/);
  assert.match(text, /`Live garden: http:\/\/localhost:5199\/vibegarden\/`, opens that page at once, before it has read anything/);
  // What no longer holds: a list that waits for its comparisons
  assert.doesNotMatch(text, /only once both are in|lists only those with something to show/);
});

test("the skill carries the root LICENSE and NOTICE", async () => {
  assert.equal(await read("skills/vibegarden/LICENSE"), await read("LICENSE"));
  assert.equal(await read("skills/vibegarden/NOTICE"), await read("NOTICE"));
});
