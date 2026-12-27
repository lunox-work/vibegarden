// What a page of one version was made from (src/change-files.mjs), in a
// monorepo: the files of the packages the app takes in count as its own do
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { createVersionFiles } from "../src/change-files.mjs";
import { tempFolder } from "./fixtures/folder.mjs";

test("a page is opened again for another version of a package's file it loads, and in doubt for any of the packages'", async (t) => {
  const repo = await tempFolder(t, "made-from", {
    "apps/web/index.html": "<html>", "apps/web/src/main.js": "app",
    "packages/ui/button.js": "one", "packages/ui/unused.js": "one", "packages/ui/card.vue": "<template/>",
  });
  const git = (...args) => execFileSync("git", ["-C", repo, "-c", "user.name=T", "-c", "user.email=t@example.test", "-c", "commit.gpgsign=false", ...args], { encoding: "utf8" }).trim();
  const commit = async (files = {}) => {
    for (const [path, text] of Object.entries(files)) await writeFile(join(repo, path), text);
    git("add", "."); git("commit", "-qm", "A version");
    const rev = git("rev-parse", "HEAD");
    return { rev, key: rev };
  };
  git("init", "-q");
  const first = await commit(), button = await commit({ "packages/ui/button.js": "two" });
  const back = await commit({ "packages/ui/button.js": "one", "packages/ui/unused.js": "two" });
  const files = createVersionFiles(repo, "apps/web"), dir = join(repo, "apps/web");
  const loads = async (...paths) => {
    const made = await files.made(first, { dir, framework: "vite", addresses: ["/", "/src/main.js", ...paths.map((path) => `/@fs${join(repo, path)}`)].map((path) => `http://127.0.0.1:1${path}`) });
    return Promise.all([first, button, back].map((version) => files.print(version, paths.join(), made, "")));
  };
  const [a, b, c] = await loads("packages/ui/button.js");
  assert.notEqual(a, b, "the file it loads changed");
  assert.equal(a, c, "a file it doesn't load says nothing");
  // A component may take in more than its server says
  const [d, , e] = await loads("packages/ui/card.vue");
  assert.notEqual(d, e);
});
