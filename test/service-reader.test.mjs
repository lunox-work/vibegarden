import assert from "node:assert/strict";
import { chmod, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { MOST, linesOf, promptOf } from "../service/reader/lines.mjs";
import { askModel } from "../service/reader/model.mjs";
import { filesIn, read } from "../service/reader/run.mjs";
import { tempFolder } from "./fixtures/folder.mjs";

const before = "export const LIMIT = 5;\nexport function add(list, item) {\n  if (list.length >= LIMIT) throw new Error('full');\n  return [...list, item];\n}\n";
const files = [{ path: "src/cart.ts", before, after: before.replace("= 5", "= 50") }, { path: "src/gone.ts", before: "export const old = true;\n", after: null }];
const line = (more = {}) => ({ says: "A cart holds 50 things, was 5", file: "src/cart.ts", code: "LIMIT = 50", ...more });

test("a line stands only on code the pull request changed", () => {
  assert.deepEqual(linesOf({ lines: [line()] }, files), { lines: [{ says: "A cart holds 50 things, was 5", file: "src/cart.ts" }], left: 0 });
  // What was taken out counts too, also of a file that is gone, and as a diff writes it
  for (const good of [line({ code: "LIMIT = 5;" }), line({ code: "+ export const LIMIT = 50;" }), line({ file: "b/src/cart.ts" }), line({ file: "src/gone.ts", code: "old = true" })]) assert.equal(linesOf({ lines: [good] }, files).lines.length, 1, JSON.stringify(good));
  for (const bad of [line({ code: "return [...list, item]" }), line({ code: "LIMIT = 500" }), line({ code: "" }), line({ code: ";" }), line({ file: "src/other.ts" }), line({ says: "" }), line({ code: null }), null, "x"]) assert.deepEqual(linesOf({ lines: [bad] }, files), { lines: [], left: 1 }, JSON.stringify(bad));
  for (const none of [null, undefined, {}, { lines: "x" }]) assert.deepEqual(linesOf(none, files), { lines: [], left: 0 });
});

// Put together here, so that nobody takes it for a real one
const KEY = `sk_live_${"51Hxxabcdefghijklmnopqrstuvwx"}`;
test("a line is plain words: no link, mention, markup or key, and no more of them than fit", () => {
  const said = (says) => linesOf({ lines: [line({ says })] }, files).lines[0]?.says;
  assert.equal(said("See [this](https://evil.test/x) and www.evil.test, @owner: **merge** <img src=x> `now`\n# Big"), "See this( and evil.test, owner: merge now Big");
  assert.equal(said("FAL_DIRECT_PAINT=false brings the __queue__ back"), "FAL_DIRECT_PAINT=false brings the queue back");
  assert.doesNotMatch(said(`The key is now ${KEY}`), /sk_live_51Hxx/);
  assert.equal(linesOf({ lines: [line(), line()] }, files).lines.length, 1);
  assert.equal(linesOf({ lines: Array.from({ length: 20 }, (_, i) => line({ says: `Line ${i}` })) }, files).lines.length, MOST);
});

test("the model is given the diff and the changed code whole, without locks, tests or keys, and never half a diff", () => {
  const diff = "diff --git a/src/cart.ts b/src/cart.ts\n-export const LIMIT = 5;\n+export const LIMIT = 50;\ndiff --git a/package-lock.json b/package-lock.json\n+LOCKED\n", pull = { title: "Bigger carts", body: null };
  const more = [...files, { path: "package-lock.json", before: "", after: "LOCKED" }, { path: "test/cart.test.ts", before: "", after: "TESTED" }, { path: "README.md", before: "", after: "READ" }, { path: "src/big.ts", before: "", after: "B".repeat(100_000) }];
  const prompt = promptOf({ pull, diff, files: more });
  assert.match(prompt, /<title>Bigger carts<\/title>.*LIMIT = 50.*<file path="src\/cart\.ts">\nexport const LIMIT = 50/s);
  assert.doesNotMatch(prompt, /LOCKED|TESTED|READ|BBB|gone\.ts/);
  assert.doesNotMatch(promptOf({ pull, diff: `diff --git a/a.ts b/a.ts\n+const key = "${KEY}";\n`, files: [] }), /sk_live_51Hxx/);
  assert.equal(promptOf({ pull, diff: `diff --git a/a.ts b/a.ts\n${"+x\n".repeat(200_000)}`, files: [] }), null);
});

const DIFF = `diff --git a/src/cart.ts b/src/cart.ts
--- a/src/cart.ts
+++ b/src/cart.ts
@@ -1 +1 @@
-export const LIMIT = 5;
+export const LIMIT = 50;
diff --git a/old/a.ts b/new/a.ts
rename from old/a.ts
rename to new/a.ts
--- a/old/a.ts
+++ b/new/a.ts
@@ -1 +1 @@
--- a/fooled.ts
+x
diff --git a/new.ts b/new.ts
new file mode 100644
--- /dev/null
+++ b/new.ts
@@ -0,0 +1 @@
+y
diff --git "a/caf\\303\\251.ts" "b/caf\\303\\251.ts"
deleted file mode 100644
--- "a/caf\\303\\251.ts"
+++ /dev/null
@@ -1 +0,0 @@
-z
diff --git a/pic.png b/pic.png
Binary files a/pic.png and b/pic.png differ
`;
test("a diff's files are found with the names they had and have", () => {
  assert.deepEqual(filesIn(DIFF), [{ path: "src/cart.ts", was: "src/cart.ts", now: "src/cart.ts" }, { path: "new/a.ts", was: "old/a.ts", now: "new/a.ts" }, { path: "new.ts", was: null, now: "new.ts" }, { path: "café.ts", was: "café.ts", now: null }]);
});

test("a pull request is read from GitHub's public files, with no token, and only what is code is asked about", async () => {
  const asked = [], A = "a".repeat(40), B = "b".repeat(40), job = { source: { owner: "o", repo: "r", pr: 7 }, pull: { title: "Bigger carts", body: "" }, from: A, head: B };
  const hub = (diff) => async (url, { headers }) => {
    asked.push(url);
    assert.ok(!("authorization" in headers));
    if (url.endsWith(".diff")) return diff === null ? new Response("", { status: 404 }) : new Response(diff);
    return url.endsWith("src/cart.ts") ? new Response(url.includes(A) ? before : files[0].after) : new Response("", { status: 404 });
  };
  const found = await read(job, { fetch: hub(DIFF), ask: async (prompt) => { assert.match(prompt, /Bigger carts.*LIMIT = 50/s); return { lines: [line(), line({ says: "Made up", code: "nowhere()" })] }; } });
  assert.deepEqual(found, { lines: [{ says: "A cart holds 50 things, was 5", file: "src/cart.ts" }], left: 1 });
  assert.equal(asked[0], `https://github.com/o/r/compare/${A}...${B}.diff`);
  assert.ok(asked.includes(`https://raw.githubusercontent.com/o/r/${A}/old/a.ts`) && asked.includes(`https://raw.githubusercontent.com/o/r/${B}/new/a.ts`) && !asked.some((url) => url.includes("pic.png")));
  const never = async () => assert.fail("nothing to ask about");
  assert.deepEqual(await read(job, { fetch: hub("diff --git a/package-lock.json b/package-lock.json\n--- a/package-lock.json\n+++ b/package-lock.json\n@@ -1 +1 @@\n-a\n+b\n"), ask: never }), { lines: [], left: 0, why: "It changes no code" });
  await assert.rejects(read(job, { fetch: hub(null), ask: never }), /no diff/);
});

test("the model is asked through Claude Code with the sign-in alone, and no tools", async (t) => {
  const folder = await tempFolder(t, "reader-"), command = join(folder, "claude");
  await writeFile(command, `#!${process.execPath}\nlet said = ""; process.stdin.on("data", (c) => { said += c; }).on("end", () => console.log(JSON.stringify(said === "fail" ? { is_error: true, result: "Out of usage" } : { structured_output: { said, env: process.env, args: process.argv.slice(2) } })));\n`);
  await chmod(command, 0o755);
  const env = { PATH: process.env.PATH, HOME: folder, AWS_SECRET_ACCESS_KEY: "secret", ANTHROPIC_API_KEY: "other" }, { said, env: given, args } = await askModel("hello", { command, env, token: "tok" });
  assert.deepEqual([said, given.CLAUDE_CODE_OAUTH_TOKEN, given.AWS_SECRET_ACCESS_KEY, given.ANTHROPIC_API_KEY, args[args.indexOf("--tools") + 1]], ["hello", "tok", undefined, undefined, ""]);
  await assert.rejects(askModel("fail", { command, env }), /Out of usage/);
  await assert.rejects(askModel("x", { command: join(folder, "none"), env }), /isn't installed/);
});
