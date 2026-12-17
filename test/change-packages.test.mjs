// An old version's own packages (src/change-packages.mjs): what counts as a
// workspace, and which failed installs are remembered, where and for how long.
// No manager runs here: each test gives what stands in for one
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { mkdir, readFile, readdir, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { createPackages, workspaceFolders } from "../src/change-packages.mjs";
import { tempFolder } from "./fixtures/folder.mjs";

const UNLIKE = "This revision’s lockfile doesn’t match its package.json.", FAILED = "This revision’s packages couldn’t be installed.";
const OWN = "This revision’s packages include folders of its own, which can’t be installed apart from it.";
const app = (lock = "{}", more = {}) => ({ "package.json": { dependencies: { left: "1" } }, "package-lock.json": lock, ...more });

// A manager that installs ("ok"), says its lockfile is out of step ("unlike")
// or stops as on a network that is down ("down"). ran: each folder it ran in
function manager(how) {
  const ran = [];
  const start = (command, args, { cwd }) => {
    ran.push(cwd);
    const child = { stdout: new EventEmitter(), stderr: new EventEmitter() };
    const exited = (async () => {
      await new Promise(setImmediate);
      const now = typeof how === "function" ? how() : how;
      if (now === "ok") { await mkdir(join(cwd, "node_modules", "left"), { recursive: true }); return { code: 0 }; }
      if (now === "unlike") child.stderr.emit("data", "npm error code EUSAGE\n");
      return { code: 1 };
    })();
    return { child, exited, end() {} };
  };
  return { ran, options: { has: () => true, start } };
}
const ask = (packages, from, quiet = false) => packages.take(from, { signal: new AbortController().signal, quiet });
const exists = (path) => stat(path).then(() => true, () => false);

test("a pnpm-workspace.yaml with an empty list of packages, or none, is no workspace", async (t) => {
  for (const text of ["packages: []\n", "packages: [ ]  # none\n", "packages:\n", "packages:\nonlyBuiltDependencies:\n  - esbuild\n", "packages:\n  []\n", "packages: ~\n",
    "onlyBuiltDependencies:\n  - esbuild\n", "catalog:\n  packages: 1\n", "", null]) assert.equal(workspaceFolders(text), false, JSON.stringify(text));
  for (const text of ["packages:\n  - apps/*\n", "packages:\n- 'apps/*'\n", "packages: [\"apps/*\"]\n", "packages:\n  # the apps\n\n  - apps/*\n", "packages:\r\n  - apps/*\r\n",
    "packages:\n  [apps/*]\n", "onlyBuiltDependencies: []\npackages:\n  - web\n"]) assert.equal(workspaceFolders(text), true, JSON.stringify(text));

  const out = await tempFolder(t, "packages-out"), { ran, options } = manager("ok");
  const alone = await tempFolder(t, "packages-alone", app("{}", { "pnpm-workspace.yaml": "packages: []\nonlyBuiltDependencies:\n  - esbuild\n" }));
  const packages = createPackages(out, options);
  const taken = await ask(packages, alone);
  assert.equal(ran.length, 1, "its packages are installed");
  assert.ok(await exists(join(taken.modules, "left")));
  assert.equal(await readFile(join(ran[0], "pnpm-workspace.yaml"), "utf8"), "packages: []\nonlyBuiltDependencies:\n  - esbuild\n", "the manager reads its settings there");
  await taken.release();

  const many = await tempFolder(t, "packages-many", app("{}", { "pnpm-workspace.yaml": "packages:\n  - apps/*\n" }));
  await assert.rejects(ask(packages, many), { message: OWN, why: { retry: false } });
  assert.equal(ran.length, 1, "nothing is installed for a workspace");
  await packages.clear();
});

test("an install that may work next time is tried again at once for a person, and never written down", async (t) => {
  const out = await tempFolder(t, "packages-out"), from = await tempFolder(t, "packages-app", app());
  let how = "down";
  const { ran, options } = manager(() => how), packages = createPackages(out, options);
  await assert.rejects(ask(packages, from), { message: FAILED, why: { retry: true } });
  assert.equal(ran.length, 1);
  await assert.rejects(ask(packages, from, true), { message: FAILED }, "the background leaves it for a while");
  assert.equal(ran.length, 1);
  await assert.rejects(ask(packages, from), { message: FAILED });
  assert.equal(ran.length, 2, "a person's press runs the install again");
  assert.equal(await exists(join(out, "packages-failed.json")), false);

  // A new garden on the same folder knows nothing of it
  const next = manager("ok"), again = createPackages(out, next.options);
  const taken = await ask(again, from, true);
  assert.equal(next.ran.length, 1);
  await taken.release();
  how = "ok";
  await (await ask(packages, from)).release();
  assert.equal(ran.length, 3);
  await Promise.all([packages.clear(), again.clear()]);
});

test("an install that can't succeed is still known to the next garden on the same folder, for a day", async (t) => {
  const out = await tempFolder(t, "packages-out"), from = await tempFolder(t, "packages-app", app());
  const first = manager("unlike");
  await assert.rejects(ask(createPackages(out, first.options), from), { message: UNLIKE, why: { retry: false } });
  assert.equal(first.ran.length, 1);
  const file = join(out, "packages-failed.json");
  const saved = JSON.parse(await readFile(file, "utf8")), [key] = Object.keys(saved);
  assert.deepEqual(Object.keys(saved).length, 1);
  assert.equal(saved[key].reason, UNLIKE);
  assert.ok(Math.abs(Date.now() - saved[key].at) < 60_000);
  assert.deepEqual((await readdir(out)).filter((name) => name.startsWith("packages-failed")), ["packages-failed.json"], "written whole, nothing left beside it");

  // What a garden that has ended left: the next one's sweep removes it
  await mkdir(join(out, "packages", "999999999-left"), { recursive: true });
  const second = manager("ok"), packages = createPackages(out, second.options);
  await assert.rejects(ask(packages, from), { message: UNLIKE, why: { retry: false } }, "a person asking is told at once");
  await assert.rejects(ask(packages, from, true), { message: UNLIKE });
  assert.equal(second.ran.length, 0, "no install runs for it again");

  // Another lockfile is another install
  const other = await tempFolder(t, "packages-other", app("{\"lockfileVersion\":3}"));
  await (await ask(packages, other)).release();
  assert.equal(second.ran.length, 1);
  assert.equal(await exists(join(out, "packages", "999999999-left")), false, "the sweep ran");
  assert.deepEqual(JSON.parse(await readFile(file, "utf8")), saved, "and left the file");
  await packages.clear();

  // A second one is added to the first
  const third = manager("unlike"), more = await tempFolder(t, "packages-more", app("{\"lockfileVersion\":2}"));
  await assert.rejects(ask(createPackages(out, third.options), more), { message: UNLIKE });
  const both = JSON.parse(await readFile(file, "utf8"));
  assert.equal(Object.keys(both).length, 2);
  assert.deepEqual(both[key], saved[key]);

  // A day on, the first is forgotten and tried again
  both[key].at = Date.now() - 25 * 60 * 60_000;
  await writeFile(file, JSON.stringify(both));
  const late = manager("ok"), last = createPackages(out, late.options);
  await (await ask(last, from)).release();
  assert.equal(late.ran.length, 1, "the old one is installed again");
  await assert.rejects(ask(last, more), { message: UNLIKE });
  assert.equal(late.ran.length, 1, "the newer one is still known");
  await last.clear();

  // A file that can't be read is no reason to stop
  await writeFile(file, "{ not json");
  const torn = manager("ok"), after = createPackages(out, torn.options);
  await (await ask(after, more)).release();
  assert.equal(torn.ran.length, 1);
  await after.clear();
});
