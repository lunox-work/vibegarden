import assert from "node:assert/strict";
import { test } from "node:test";
import { MOST, linesOf, promptOf } from "../service/reader/lines.mjs";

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
