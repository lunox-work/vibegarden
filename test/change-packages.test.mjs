// An old version's own packages (src/change-packages.mjs): what counts as a
// workspace, what they are compared with, where a set is kept and for how
// long, the install from package.json where the lockfile is out of step, and
// which failed installs are remembered. No manager runs here: each test
// gives what stands in for one
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { EventEmitter } from "node:events";
import { randomBytes } from "node:crypto";
import { link, mkdir, readFile, readdir, rm, stat, utimes, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { LOOSE_PACKAGES, ROOM, createPackages, lastWords, packagesSize, nearPackages, samePackages, satisfies, workspaceFolders } from "../src/change-packages.mjs";
import { putFiles, tempFolder } from "./fixtures/folder.mjs";

const FAILED = "This version’s packages couldn’t be installed.";
const OWN = "This version’s packages include folders of its own, which can’t be installed apart from it.";
const MARK = ".vibegarden-packages.json", DAY = 24 * 60 * 60_000;
const app = (lock = "{}", more = {}) => ({ "package.json": { dependencies: { left: "1" } }, "package-lock.json": lock, ...more });

// A manager that installs ("ok"), says its lockfile is out of step ("unlike"),
// stops as on a network that is down ("down"), stops with words ("404") or
// ends well with nothing installed ("empty"). how: one of them, or what
// gives one for the arguments it is run with. ran: each folder it ran in,
// args: what it was run with
function manager(how) {
  const ran = [], args = [];
  const start = (command, given, { cwd }) => {
    ran.push(cwd);
    args.push(given);
    const child = { stdout: new EventEmitter(), stderr: new EventEmitter() };
    const exited = (async () => {
      await new Promise(setImmediate);
      const now = typeof how === "function" ? how(given) : how;
      if (now === "ok") { await mkdir(join(cwd, "node_modules", "left"), { recursive: true }); return { code: 0 }; }
      if (now === "empty") return { code: 0 };
      if (now === "unlike") child.stderr.emit("data", "npm error code EUSAGE\n");
      // As npm does where hundreds are missing: more than is kept of what it says
      if (now === "unlike all over") { child.stderr.emit("data", "npm error code EUSAGE\n"); for (let i = 0; i < 900; i++) child.stderr.emit("data", `npm error Missing: package-number-${i}@1.0.0 from lock file\n`); child.stderr.emit("data", 'npm error Run "npm help ci" for more info\n'); }
      if (now === "old") child.stderr.emit("data", " ERR_PNPM_LOCKFILE_BREAKING_CHANGE  Lockfile /x/pnpm-lock.yaml not compatible with current pnpm\n");
      if (now === "404") child.stderr.emit("data", "npm error code E404\nnpm error 404 Not Found - GET https://sam:secret@registry.example/left\n\nnpm error A complete log of this run can be found in: /logs/2026-debug-0.log\n");
      return { code: 1 };
    })();
    return { child, exited, end() {} };
  };
  return { ran, args, options: { has: () => true, start } };
}
const ask = (packages, from, quiet = false) => packages.take(from, { signal: new AbortController().signal, quiet });
const exists = (path) => stat(path).then(() => true, () => false);
const aged = (path, ms) => { const at = new Date(Date.now() - ms); return utimes(path, at, at); };
const git = (dir, ...args) => execFileSync("git", ["-C", dir, "-c", "user.name=Sam", "-c", "user.email=sam@example.com", "-c", "commit.gpgsign=false", ...args], { stdio: "pipe" });

test("a version is compared with the lockfile HEAD has, so what isn't committed yet doesn't make every version another", async (t) => {
  const repo = await tempFolder(t, "packages-repo", { "web/package.json": { dependencies: { left: "1" } }, "web/package-lock.json": "{\"at\":1}" });
  const now = join(repo, "web");
  const then = await tempFolder(t, "packages-then", { "package.json": { dependencies: { left: "1" } }, "package-lock.json": "{\"at\":1}" });
  const other = await tempFolder(t, "packages-other", { "package.json": { dependencies: { left: "1" } }, "package-lock.json": "{\"at\":0}" });
  assert.equal(await samePackages(now, then), true, "in no repository, the folder's own lockfile is the one");
  git(repo, "init", "--quiet");
  assert.equal(await samePackages(now, then), true, "nor with no commit yet");
  git(repo, "add", ".");
  git(repo, "commit", "--quiet", "-m", "first");
  await new Promise((done) => setTimeout(done, 600));

  // One more dev dependency installed and not committed, as init leaves it
  await putFiles(now, { "package.json": { dependencies: { left: "1" }, devDependencies: { added: "1" } }, "package-lock.json": "{\"at\":2}" });
  assert.equal(await samePackages(now, then), true, "a version with HEAD's lockfile has the packages installed now");
  assert.equal(await samePackages(now, async (name) => readFile(join(then, name)).catch(() => null)), true, "read by name too");
  assert.equal(await samePackages(now, other), false, "one with another lockfile has others");
  const ahead = await tempFolder(t, "packages-ahead", { "package.json": { dependencies: { left: "1" }, devDependencies: { added: "1" } }, "package-lock.json": "{\"at\":2}" });
  assert.equal(await samePackages(now, ahead), true, "the working folder's own still counts");

  // Once committed, HEAD's is the new one, and the old version has others
  git(repo, "commit", "--quiet", "-am", "second");
  await new Promise((done) => setTimeout(done, 600));
  assert.equal(await samePackages(now, then), false);
  assert.equal(await samePackages(now, ahead), true);

  // Vibegarden and a builder's own plugins added since: a version from
  // before them runs on the packages installed now, whatever its lockfile
  await putFiles(now, { "package.json": { dependencies: { left: "1" }, devDependencies: { added: "1", vibegarden: "^0.6.3", "@lovable.dev/vite-plugin-hmr-gate": "^1" } }, "package-lock.json": "{\"at\":3}" });
  git(repo, "commit", "--quiet", "-am", "third");
  await new Promise((done) => setTimeout(done, 600));
  assert.equal(await samePackages(now, ahead), true, "the same packages but the tools added since");
  assert.equal(await samePackages(now, then), false, "a package of its own added since is another set");
  const older = await tempFolder(t, "packages-older-garden", { "package.json": { dependencies: { left: "1" }, devDependencies: { added: "1", vibegarden: "^0.6.1" } }, "package-lock.json": "{\"at\":9}" });
  assert.equal(await samePackages(now, older), true, "an older Vibegarden is a tool too, at any range");
  const bumped = await tempFolder(t, "packages-bumped", { "package.json": { dependencies: { left: "2" }, devDependencies: { added: "1" } }, "package-lock.json": "{\"at\":4}" });
  assert.equal(await samePackages(now, bumped), false, "nor another range");
});

test("a version is in a range as package.json writes one, and a prerelease or a range of another kind only where named exactly", () => {
  const cases = [
    ["1.2.5", "^1.2.3", true], ["2.0.0", "^1.2.3", false], ["0.2.5", "^0.2.3", true], ["0.3.0", "^0.2.3", false], ["0.0.4", "^0.0.3", false],
    ["1.2.9", "~1.2.3", true], ["1.3.0", "~1.2.3", false], ["1.9.0", "~1", true], ["1.2.3", "1.2.3", true], ["1.2.4", "=1.2.3", false],
    ["1.5.0", "1.x", true], ["2.0.0", "1.x", false], ["3.1.0", ">=2 <4", true], ["4.0.0", ">= 2 < 4", false], ["1.4.9", "1.0.0 - 1.4", true],
    ["1.5.0", "1.0.0 - 1.4", false], ["5.0.0", "^4 || ^5", true], ["1.0.0", "*", true], ["1.0.0", "", true], ["1.2.0", "<=1.2", true], ["1.3.0", "<=1.2", false],
    ["1.3.0", ">1.2", true], ["1.2.9", ">1.2", false], ["1.0.0-beta.1", "^1.0.0", false], ["1.0.0-beta.1", "1.0.0-beta.1", true],
    ["1.0.0", "npm:other@1", false], ["1.0.0", "workspace:*", false], ["1.0.0", "github:a/b", false], ["1.0.0", "latest", true],
  ];
  assert.deepEqual(cases.filter(([version, range, ok]) => satisfies(version, range) !== ok), []);
});

test("a version runs on the packages installed here where every one it asks for is in its range, with the same overrides", async (t) => {
  const now = await tempFolder(t, "near-now", {
    "package.json": { dependencies: { left: "^1.4.0" }, devDependencies: { tool: "^2.1.0" } },
    "node_modules/left/package.json": { version: "1.4.2" }, "node_modules/tool/package.json": { version: "2.3.0" }, "node_modules/@scope/kit/package.json": { version: "3.0.1" },
  });
  const then = (pkg) => tempFolder(t, "near-then", { "package.json": pkg, "pnpm-lock.yaml": "old" });
  assert.equal(await nearPackages(now, await then({ dependencies: { left: "^1.2.0" }, devDependencies: { tool: "~2.3.0" } })), true, "older ranges the installed versions are in");
  assert.equal(await nearPackages(now, await then({ dependencies: { left: "^1.2.0", "@scope/kit": "^3" } })), true, "a scoped one");
  assert.equal(await nearPackages(now, await then({ dependencies: { left: "^1.5.0" } })), false, "one installed below its range");
  assert.equal(await nearPackages(now, await then({ dependencies: { left: "^0.9.0" } })), false, "another major");
  assert.equal(await nearPackages(now, await then({ dependencies: { gone: "^1.0.0" } })), false, "one not installed here");
  assert.equal(await nearPackages(now, await then({ dependencies: { left: "^1.2.0" }, overrides: { left: "1.2.0" } })), false, "other overrides");
  assert.equal(await nearPackages(now, await then({ dependencies: { left: "^1.2.0" }, peerDependencies: { absent: "^1" } })), true, "a peer is the host's to bring");
  assert.equal(await nearPackages(now, await then({ dependencies: { left: "^1.2.0" }, devDependencies: { playwright: "1.0.0", "@types/node": "20.0.0", eslint: "8.0.0" } })), true, "a test, lint or type tool no page loads is passed over");
  assert.equal(await nearPackages(now, await then({ dependencies: { left: "^1.2.0", playwright: "1.0.0" } })), false, "but not as a dependency");
});

test("a set installed for another version is taken up for one it is near enough for, loose, with nothing installed", async (t) => {
  const out = await tempFolder(t, "near-out");
  // A manager that installs left at the version the lockfile names
  const ran = [], start = (command, given, { cwd }) => {
    ran.push(cwd);
    const exited = (async () => {
      const version = String(await readFile(join(cwd, "package-lock.json"))).trim();
      await mkdir(join(cwd, "node_modules", "left"), { recursive: true });
      await writeFile(join(cwd, "node_modules", "left", "package.json"), JSON.stringify({ version }));
      return { code: 0 };
    })();
    return { child: { stdout: new EventEmitter(), stderr: new EventEmitter() }, exited, end() {} };
  };
  const packages = createPackages(out, { has: () => true, start });
  const version = (range, lock) => tempFolder(t, "near-version", { "package.json": { dependencies: { left: range } }, "package-lock.json": lock });
  const signal = new AbortController().signal;
  assert.equal(await packages.near(await version("^1.2.0", "1.2.0"), { signal }), null, "none installed yet");
  const first = await packages.take(await version("^1.4.0", "1.4.1"), { signal });
  await first.release();
  assert.equal(ran.length, 1);

  const near = await packages.near(await version("^1.2.0", "1.2.0"), { signal });
  assert.ok(near, "an older range the set is in");
  assert.deepEqual([near.modules, near.dir, near.loose], [first.modules, join(out, "packages", (await readdir(join(out, "packages"))).find((name) => /^[0-9a-f]{24}$/.test(name))), true]);
  await near.release();
  assert.equal(await packages.near(await version("^2.0.0", "2.0.0"), { signal }), null, "another major");
  assert.equal(ran.length, 1, "nothing installed");
});

test("what a manager said last of a failure, without its log's path or a registry's credentials", () => {
  assert.equal(lastWords("npm error code E404\nnpm error 404 Not Found - GET https://sam:secret@registry.example/left\n\nnpm error A complete log of this run can be found in: /logs/2026-debug-0.log\n"),
    "npm error 404 Not Found - GET https://registry.example/left");
  assert.equal(lastWords("\u001b[31merror\u001b[39m Couldn't find package \"left@9\" on the registry.\ninfo Visit the docs for this command.\n"), "error Couldn't find package \"left@9\" on the registry.");
  assert.equal(lastWords("Resolving…\nDone in 2s\n"), "Done in 2s", "with no line that names an error, the last one");
  assert.equal(lastWords(""), "");
  assert.equal(lastWords(`error ${"x".repeat(500)}`).length, 300);
});

test("a lockfile out of step with its package.json: installed from package.json into the kept folder, and said to be loose", async (t) => {
  assert.equal(LOOSE_PACKAGES, "This version’s packages may differ from the ones it ran with.");
  const out = await tempFolder(t, "packages-out"), from = await tempFolder(t, "packages-app", app());
  const first = manager((args) => (args.includes("ci") ? "unlike" : "ok")), packages = createPackages(out, first.options);
  const taken = await ask(packages, from);
  assert.equal(taken.loose, true);
  assert.equal(first.ran.length, 2, "the strict install, then the one from package.json");
  assert.ok(first.ran.every((dir) => dir === first.ran[0] && dir.startsWith(join(out, "packages"))), "both in the kept folder");
  assert.deepEqual(first.args.map((a) => a[0]), ["ci", "install"]);
  assert.ok(first.args[1].includes("--no-save") && first.args[1].includes("--ignore-scripts"), "nothing saved, no script run");
  assert.ok(await exists(join(taken.modules, "left")));
  assert.deepEqual((await readdir(from)).sort(), ["package-lock.json", "package.json"], "nothing of the app is written");
  assert.equal(await readFile(join(from, "package-lock.json"), "utf8"), "{}");
  assert.equal(await exists(join(out, "packages-failed.json")), false, "nothing is remembered as failed");
  await taken.release();

  // The next garden finds the set and still knows it is loose
  const second = manager("ok"), again = createPackages(out, second.options);
  const found = await ask(again, from);
  assert.equal(second.ran.length, 0);
  assert.equal(found.loose, true);
  assert.equal(found.modules, taken.modules);
  await found.release();

  // One whose lockfile is in step isn't
  const strict = await tempFolder(t, "packages-strict", app("{\"lockfileVersion\":3}"));
  const whole = await ask(again, strict);
  assert.equal(whole.loose, false);
  assert.deepEqual(second.args.map((a) => a[0]), ["ci"]);
  await whole.release();

  // One whose reason stands above more than is kept of what npm says
  const all = manager((args) => (args.includes("ci") ? "unlike all over" : "ok")), far = await tempFolder(t, "packages-far", app("{\"lockfileVersion\":2,\"far\":true}"));
  const met = await ask(createPackages(out, all.options), far);
  assert.deepEqual([met.loose, all.args.map((a) => a[0])], [true, ["ci", "install"]]);
  await met.release();

  // One written by a manager too old for the one here to read
  const old = manager((args) => (args.includes("ci") ? "old" : "ok")), aged = await tempFolder(t, "packages-old", app("{\"lockfileVersion\":1}"));
  const got = await ask(createPackages(out, old.options), aged);
  assert.deepEqual([got.loose, old.args.map((a) => a[0])], [true, ["ci", "install"]]);
  await got.release();

  // Where that install fails too, the installer's last words come with it
  const third = manager((args) => (args.includes("ci") ? "unlike" : "404")), broken = await tempFolder(t, "packages-broken", app("{\"lockfileVersion\":2}"));
  await assert.rejects(ask(createPackages(out, third.options), broken), { message: FAILED, why: { retry: true, detail: "npm error 404 Not Found - GET https://registry.example/left" } });
  assert.equal(third.ran.length, 2);
  assert.equal(await exists(third.ran[0]), false, "and nothing half-installed is kept");
  assert.equal(await exists(join(out, "packages-failed.json")), false);
});

test("a set is kept under what it was installed from, for the next garden, and one garden at a time installs it", async (t) => {
  const out = await tempFolder(t, "packages-out"), from = await tempFolder(t, "packages-app", app());
  const root = join(out, "packages");

  // Two gardens on one output folder ask at once: one install
  const a = manager("ok"), b = manager("ok");
  const [one, two] = await Promise.all([ask(createPackages(out, a.options), from), ask(createPackages(out, b.options), from)]);
  assert.equal(a.ran.length + b.ran.length, 1);
  assert.equal(one.modules, two.modules);
  const [name] = await readdir(root);
  assert.match(name, /^[0-9a-f]{24}$/, "named for the lockfile and what the app asks for, not for a garden");
  assert.deepEqual(await readdir(root), [name], "no lock is left");
  await Promise.all([one.release(), two.release()]);

  // A garden that starts later, after the first has ended
  const later = manager("ok"), packages = createPackages(out, later.options);
  await (await ask(packages, from)).release();
  assert.equal(later.ran.length, 0, "it installs nothing");
  await packages.clear();
  assert.deepEqual(await readdir(root), [name], "and the set stays when a garden closes");

  // While another garden holds the lock, this one waits
  await writeFile(join(root, `${name}.lock`), "");
  let done = false;
  const waiting = ask(packages, from).then((taken) => { done = true; return taken; });
  await new Promise((resolve) => setTimeout(resolve, 600));
  assert.equal(done, false);
  await rm(join(root, `${name}.lock`));
  await (await waiting).release();
  assert.equal(later.ran.length, 0);

  // A lock a garden that ended left is taken over
  await writeFile(join(root, `${name}.lock`), "");
  await aged(join(root, `${name}.lock`), 2 * 60_000);
  await (await ask(packages, from)).release();
  assert.deepEqual(await readdir(root), [name]);

  // A folder that was never finished is installed again
  await rm(join(root, name, MARK));
  await (await ask(packages, from)).release();
  assert.equal(later.ran.length, 1);

  // A wait for the lock ends when the asker goes
  await writeFile(join(root, `${name}.lock`), "");
  const stop = new AbortController(), gone = packages.take(from, { signal: stop.signal, quiet: false });
  setTimeout(() => stop.abort(), 50);
  await assert.rejects(gone, { name: "AbortError" });
  await rm(join(root, `${name}.lock`));
  await (await ask(packages, from)).release();
  assert.equal(later.ran.length, 1);
});

test("sets go by age and number when one is let go of, never as a garden starts", async (t) => {
  const out = await tempFolder(t, "packages-out"), root = join(out, "packages");
  const { ran, options } = manager("ok");
  const folders = [];
  for (let i = 0; i < 5; i++) folders.push(await tempFolder(t, `packages-app${i}`, app(`{"at":${i}}`)));
  const made = createPackages(out, options), names = [];
  for (const from of folders.slice(0, 2)) {
    const taken = await ask(made, from);
    names.push(taken.modules.split("/").at(-2));
    await taken.release();
  }
  // The first hasn't been used for 15 days, the second was a minute or so ago;
  // what a garden from before this left, and a lock nobody holds
  await aged(join(root, names[0], MARK), 15 * DAY);
  await aged(join(root, names[1], MARK), 2 * 60_000);
  await mkdir(join(root, "4242-left"));
  await aged(join(root, "4242-left"), 15 * DAY);
  await writeFile(join(root, "old.lock"), "");
  await aged(join(root, "old.lock"), 2 * DAY);

  const packages = createPackages(out, options);
  await new Promise((done) => setTimeout(done, 100));
  assert.deepEqual((await readdir(root)).sort(), [...names, "4242-left", "old.lock"].sort(), "a garden that starts removes nothing");

  const taken = await ask(packages, folders[2]);
  assert.equal((await readdir(root)).length, 5, "nor does an install");
  await taken.release();
  const third = taken.modules.split("/").at(-2);
  assert.deepEqual((await readdir(root)).sort(), [names[1], third].sort(), "what nobody used for two weeks goes when a set is let go of");

  // Beyond the newest three, the one used longest ago goes; one another
  // garden is using (its mark is fresh, and not by this garden) stays
  const fourth = await ask(packages, folders[3]);
  await fourth.release();
  await aged(join(root, third, MARK), 20_000);
  const fifth = await ask(packages, folders[4]);
  await fifth.release();
  const left = await readdir(root);
  assert.equal(left.includes(names[1]), false, "the oldest went");
  assert.equal(left.includes(third), true, "another garden's in use stayed");
  assert.equal(left.length, 3);
  assert.equal(ran.length, 5);

  // One in use here is never removed, however many there are
  const held = await ask(packages, folders[3]);
  await aged(join(root, third, MARK), 2 * 60_000);
  await packages.sweep();
  assert.ok(await exists(held.modules));
  await held.release();
  assert.ok((await readdir(root)).length <= 3);
});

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

  await packages.clear();
});

test("a workspace is installed whole, from its lockfile and the package.json of each of its folders", async (t) => {
  const out = await tempFolder(t, "packages-out"), { ran, options } = manager("ok"), packages = createPackages(out, options);
  const files = (left) => app("{}", { "pnpm-workspace.yaml": "packages:\n  - apps/*\n", "apps/web/package.json": { name: "web", dependencies: { left, "@acme/ui": "workspace:*" } }, "apps/web/page.js": "code", "packages/ui/package.json": { name: "@acme/ui" }, "apps/web/node_modules/left/package.json": {} });
  const taken = await ask(packages, await tempFolder(t, "packages-many", files("1")));
  assert.equal(taken.workspace, true);
  assert.deepEqual(JSON.parse(await readFile(join(taken.dir, "apps/web/package.json"), "utf8")).dependencies, { left: "1", "@acme/ui": "workspace:*" });
  assert.ok(await exists(join(taken.dir, "packages/ui/package.json")));
  assert.equal(await exists(join(taken.dir, "apps/web/page.js")), false, "its code is the version's own copy's");
  assert.equal(await exists(join(taken.dir, "apps/web/node_modules")), false, "nor what is installed there now");
  await taken.release();
  const same = await ask(createPackages(out, options), await tempFolder(t, "packages-many", files("1")));
  assert.equal(same.dir, taken.dir);
  assert.equal(same.workspace, true, "the next garden knows it for one");
  await same.release();
  assert.equal(ran.length, 1);
  const other = await ask(packages, await tempFolder(t, "packages-many", files("2")));
  assert.notEqual(other.dir, taken.dir, "an app that asks for others has a set of its own");
  await other.release();
  const signal = new AbortController().signal;
  assert.equal(await packages.near(await tempFolder(t, "packages-single", { "package.json": { dependencies: {} } }), { signal }), null, "never taken up for another version as near enough");

  // A folder named by its path is copied in with its code, which isn't there
  const byPath = await tempFolder(t, "packages-many", { ...files("1"), "apps/web/package.json": { dependencies: { kit: "file:../../kit" } } });
  await assert.rejects(ask(packages, byPath), { message: OWN, why: { retry: false } });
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
  assert.equal(ran.length, 2, "the first garden finds the set the second installed");
  await Promise.all([packages.clear(), again.clear()]);
});

test("an install that can't succeed is still known to the next garden on the same folder, for a day", async (t) => {
  const out = await tempFolder(t, "packages-out"), from = await tempFolder(t, "packages-app", app());
  const first = manager("empty");
  await assert.rejects(ask(createPackages(out, first.options), from), { message: FAILED, why: { retry: false } });
  assert.equal(first.ran.length, 1);
  const file = join(out, "packages-failed.json");
  const saved = JSON.parse(await readFile(file, "utf8")), [key] = Object.keys(saved);
  assert.deepEqual(Object.keys(saved).length, 1);
  assert.equal(saved[key].reason, FAILED);
  assert.ok(Math.abs(Date.now() - saved[key].at) < 60_000);
  assert.deepEqual((await readdir(out)).filter((name) => name.startsWith("packages-failed")), ["packages-failed.json"], "written whole, nothing left beside it");

  const second = manager("ok"), packages = createPackages(out, second.options);
  await assert.rejects(ask(packages, from), { message: FAILED, why: { retry: false } }, "a person asking is told at once");
  await assert.rejects(ask(packages, from, true), { message: FAILED });
  assert.equal(second.ran.length, 0, "no install runs for it again");

  // Another lockfile is another install
  const other = await tempFolder(t, "packages-other", app("{\"lockfileVersion\":3}"));
  await (await ask(packages, other)).release();
  assert.equal(second.ran.length, 1);
  assert.deepEqual(JSON.parse(await readFile(file, "utf8")), saved, "which leaves the file");
  await packages.clear();

  // A second one is added to the first
  const third = manager("empty"), more = await tempFolder(t, "packages-more", app("{\"lockfileVersion\":2}"));
  await assert.rejects(ask(createPackages(out, third.options), more), { message: FAILED });
  const both = JSON.parse(await readFile(file, "utf8"));
  assert.equal(Object.keys(both).length, 2);
  assert.deepEqual(both[key], saved[key]);

  // A day on, the first is forgotten and tried again
  both[key].at = Date.now() - 25 * 60 * 60_000;
  await writeFile(file, JSON.stringify(both));
  const late = manager("ok"), last = createPackages(out, late.options);
  await (await ask(last, from)).release();
  assert.equal(late.ran.length, 1, "the old one is installed again");
  await assert.rejects(ask(last, more), { message: FAILED });
  assert.equal(late.ran.length, 1, "the newer one is still known");
  await last.clear();

  // A file that can't be read is no reason to stop
  await writeFile(file, "{ not json");
  const torn = manager("ok"), after = createPackages(out, torn.options);
  await (await ask(after, more)).release();
  assert.equal(torn.ran.length, 1);
  await after.clear();
});

test("pnpm's sets, linked from its store, are kept by the dozen; other managers' copies by three", async (t) => {
  const out = await tempFolder(t, "packages-out"), root = join(out, "packages");
  const { options } = manager("ok");
  const packages = createPackages(out, options);
  for (let i = 0; i < 5; i++) {
    const from = await tempFolder(t, `packages-pnpm${i}`, { "package.json": { dependencies: { left: "1" } }, "pnpm-lock.yaml": `at: ${i}\n` });
    const taken = await ask(packages, from);
    assert.equal(taken.manager, "pnpm");
    await taken.release();
  }
  assert.equal((await readdir(root)).filter((name) => !name.endsWith(".lock")).length, 5);
  for (let i = 0; i < 5; i++) {
    const from = await tempFolder(t, `packages-npm${i}`, app(`{"at":${i}}`));
    await (await ask(packages, from)).release();
  }
  const marks = await Promise.all((await readdir(root)).filter((name) => !name.endsWith(".lock")).map((name) => readFile(join(root, name, MARK), "utf8").then(JSON.parse)));
  assert.deepEqual(marks.map((m) => m.manager).sort(), ["npm", "npm", "npm", "pnpm", "pnpm", "pnpm", "pnpm", "pnpm"]);
});

// A manager whose every set holds a megabyte: its own copy, or with store,
// a hard link to the one file in that store, as pnpm's are
function heavy(store = null) {
  const start = (command, given, { cwd }) => ({
    child: { stdout: new EventEmitter(), stderr: new EventEmitter() },
    exited: (async () => {
      const dir = join(cwd, "node_modules", "left");
      await mkdir(dir, { recursive: true });
      if (store) await link(store, join(dir, "index.js"));
      else await writeFile(join(dir, "index.js"), randomBytes(MB));
      return { code: 0 };
    })(),
    end() {},
  });
  return { has: () => true, start };
}
const MB = 1024 * 1024;
const sets = async (root) => (await readdir(root)).filter((name) => !name.endsWith(".lock")).sort();
const keyOf = (taken) => taken.modules.split("/").at(-2);

test("past the room they may take, the sets used longest ago go first, and never one in use", async (t) => {
  assert.equal(ROOM, 2e9);
  const out = await tempFolder(t, "packages-out"), root = join(out, "packages");
  const packages = createPackages(out, { ...heavy(), room: 2.5 * MB });
  const folders = [];
  for (let i = 0; i < 4; i++) folders.push(await tempFolder(t, `packages-room${i}`, app(`{"at":${i}}`)));
  assert.equal(await packagesSize(out), null, "none yet");
  const names = [];
  for (const from of folders.slice(0, 3)) {
    const taken = await ask(packages, from);
    names.push(keyOf(taken));
    await taken.release();
    await new Promise((done) => setTimeout(done, 5));
  }
  assert.deepEqual(await sets(root), names.slice(1).sort(), "three of a megabyte don't fit in two and a half: the one used longest ago went");
  const size = await packagesSize(out);
  assert.ok(size >= 2 * MB && size < 2.5 * MB, String(size));

  // One in use takes its room first, and stays however little is left
  const held = await ask(packages, folders[3]);
  await (await ask(packages, folders[2])).release();
  assert.deepEqual(await sets(root), [keyOf(held), names[2]].sort(), "the newest idle one stays beside the one in use; the older goes");
  // Another garden on the folder, with less room: the idle one, let go of
  // a while ago, goes; the one this garden uses stays
  await aged(join(root, names[2], MARK), 2 * 60_000);
  const small = createPackages(out, { ...heavy(), room: MB / 2 });
  await small.sweep();
  assert.ok(await exists(held.modules), "a set in use is never removed, past the room or not");
  assert.deepEqual(await sets(root), [keyOf(held)]);
  await held.release();
});

test("a set's files linked from pnpm's store take no room of its own, so they don't count", async (t) => {
  const out = await tempFolder(t, "packages-out"), root = join(out, "packages");
  const store = join(await tempFolder(t, "packages-store"), "file");
  await writeFile(store, randomBytes(MB));
  const packages = createPackages(out, { ...heavy(store), room: 1.5 * MB });
  for (let i = 0; i < 3; i++) {
    const from = await tempFolder(t, `packages-linked${i}`, { "package.json": { dependencies: { left: "1" } }, "pnpm-lock.yaml": `at: ${i}\n` });
    await (await ask(packages, from)).release();
  }
  assert.equal((await sets(root)).length, 3, "three sets of linked megabytes stay in a megabyte and a half");
  assert.ok(await packagesSize(out) < MB / 2, "and the room they take is their folders' alone");

  // A copy of the same megabyte is the set's own, and counts
  const copies = createPackages(out, { ...heavy(), room: 1.5 * MB });
  await (await ask(copies, await tempFolder(t, "packages-copied", app()))).release();
  assert.ok(await packagesSize(out) >= MB);
  assert.equal((await sets(root)).length, 4);
});

// What corepack's shim leaves when it can't start the pnpm a package.json
// pins (pnpm 12 ships bin/pnpm.mjs where it looks for bin/pnpm.cjs)
const SHIM = "node:internal/modules/cjs/loader:1404\n  throw err;\n  ^\n\nError: Cannot find module '/home/sam/.cache/node/corepack/v1/pnpm/12.23.0/bin/pnpm.cjs'\n    at Function._resolveFilename (node:internal/modules/cjs/loader:1401:15)\n    at Function._load (node:internal/modules/cjs/loader:1211:37) {\n  code: 'MODULE_NOT_FOUND',\n  requireStack: []\n}\n\nNode.js v22.17.1\n";
test("a manager on PATH that won't start: the version the package.json pins runs through npx, and where that won't either, the set fails without a stack", async (t) => {
  const pinned = { "package.json": { dependencies: { left: "1" }, packageManager: "pnpm@12.23.0" }, "pnpm-lock.yaml": "lockfileVersion: '9.0'\n" };
  // npx: whether npx starts that version
  const broken = (npx) => {
    const ran = [];
    const start = (command, given, { cwd }) => {
      ran.push([command, ...given]);
      const child = { stdout: new EventEmitter(), stderr: new EventEmitter() };
      const exited = (async () => {
        await new Promise(setImmediate);
        if (command === "pnpm" || !npx) { child.stderr.emit("data", SHIM); return { code: 1 }; }
        if (given.includes("--version")) return { code: 0 };
        await mkdir(join(cwd, "node_modules", "left"), { recursive: true });
        return { code: 0 };
      })();
      return { child, exited, end() {} };
    };
    return { ran, options: { has: () => true, start } };
  };
  const out = await tempFolder(t, "packages-out");
  const works = broken(true);
  const taken = await ask(createPackages(out, works.options), await tempFolder(t, "packages-pinned", pinned));
  assert.ok(await exists(join(taken.modules, "left")));
  assert.deepEqual(works.ran.map((r) => r.slice(0, 6)), [
    ["pnpm", "install", "--frozen-lockfile", "--ignore-scripts", "--prod=false", "--prefer-offline"],
    ["pnpm", "--version"],
    ["npx", "-y", "-p", "pnpm@12.23.0", "pnpm", "--version"],
    ["npx", "-y", "-p", "pnpm@12.23.0", "pnpm", "install"],
  ]);
  await taken.release();

  const tried = "The package manager pnpm couldn’t start here: pnpm --version failed, and so did npx -y -p pnpm@12.23.0 pnpm --version.";
  const fails = broken(false);
  await assert.rejects(ask(createPackages(await tempFolder(t, "packages-out"), fails.options), await tempFolder(t, "packages-pinned", pinned)), { message: FAILED, why: { retry: true, detail: tried } });
  assert.equal(fails.ran.length, 3, "the install, then the two checks");
  // No pin: nothing to fall back on
  const bare = { ...pinned, "package.json": { dependencies: { left: "1" } } };
  await assert.rejects(ask(createPackages(await tempFolder(t, "packages-out"), broken(true).options), await tempFolder(t, "packages-bare", bare)), { message: FAILED, why: { retry: true, detail: "The package manager pnpm couldn’t start here: pnpm --version failed." } });
});

test("a pnpm lockfile that differs in the dev tools no page loads alone is the same, a workspace's folders and catalogs included", async (t) => {
  const lock = ({ catalog = "", dev = "", dep = "", more = "" } = {}) => `lockfileVersion: '9.0'

catalogs:
  default:
${catalog}    sharp:
      specifier: ^0.35.4
      version: 0.35.4

importers:

  .: {}

  apps/web:
    dependencies:
      left:
        specifier: ^1.2.0
        version: 1.4.2
${dep}${dev ? `    devDependencies:\n${dev}` : ""}
packages:

  left@1.4.2: {}
${more}`;
  const entry = (name, version) => `      ${name}:\n        specifier: ^${version}\n        version: ${version}\n`;
  const at = (text) => tempFolder(t, "pages-lock", { "package.json": { private: true }, "pnpm-lock.yaml": text });
  const now = await at(lock({ catalog: "    playwright:\n      specifier: ^1.62.1\n      version: 1.63.0\n", dev: entry("playwright", "1.63.0") }));
  assert.equal(await samePackages(now, await at(lock())), true, "without the tool, in the folder or its catalog");
  assert.equal(await samePackages(now, await at(lock({ dev: entry("'@types/node'", "26.0.0") }))), true, "with another tool");
  assert.equal(await samePackages(now, await at(lock({ dev: entry("tailwindcss", "4.0.0") }))), false, "a dev dependency pages are made with counts");
  assert.equal(await samePackages(now, await at(lock({ dep: entry("playwright", "1.63.0") }))), false, "and a tool asked for as a dependency");
  assert.equal(await samePackages(now, await at(lock({ more: "\n  right@2.0.0: {}\n" }))), false, "and a package only one of them installs");
});
