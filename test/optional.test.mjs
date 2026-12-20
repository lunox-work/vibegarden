import assert from "node:assert/strict";
import { test } from "node:test";
import { link, mkdir, mkdtemp, readFile, readdir, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { OPTIONAL, isMissing, lastLines, optionalImport, packageOf, runQuietly, stillInstalling, whyStopped, windowsQuote } from "../src/optional.mjs";
import { launchBrowser, runInstaller, shellOnly } from "../src/browser.mjs";

// Runtime folder for this file; optionalImport reads it on every call
const runtime = await realpath(await mkdtemp(join(tmpdir(), "vibegarden-runtime-")));
process.env.VIBEGARDEN_RUNTIME = runtime;
test.after(() => rm(runtime, { recursive: true, force: true }));

const absent = (specifier) => Promise.reject(Object.assign(new Error(`Cannot find package '${packageOf(specifier)}' imported from x`), { code: "ERR_MODULE_NOT_FOUND" }));

// Stands in for npm: a module playwright whose browser launch is scripted
let launches = [];
async function fakeNpm(dir, spec) {
  fakeNpm.calls.push(spec);
  const pkg = join(dir, "node_modules", "playwright");
  await mkdir(pkg, { recursive: true });
  await writeFile(join(pkg, "package.json"), JSON.stringify({ name: "playwright", type: "module", exports: { ".": "./index.mjs", "./package.json": "./package.json" } }));
  await writeFile(join(pkg, "index.mjs"), "export const chromium = { launch: (options) => globalThis.fakeLaunch(options) };\n");
  return { code: 0, tail: "" };
}
fakeNpm.calls = [];
globalThis.fakeLaunch = (options) => {
  const next = launches.shift();
  if (next instanceof Error) throw next;
  return { options, ...next };
};

test("the optional ranges are the ones the repository tests with", async () => {
  const { dependencies, devDependencies } = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
  for (const [name, { range }] of Object.entries(OPTIONAL)) {
    assert.equal(devDependencies[name], range, `${name} in devDependencies`);
    assert.equal(dependencies[name], undefined, `${name} stays out of dependencies, so npx fetches less`);
  }
});

test("only the package itself being absent counts as missing", () => {
  assert.equal(packageOf("@modelcontextprotocol/sdk/client/index.js"), "@modelcontextprotocol/sdk");
  assert.equal(packageOf("playwright"), "playwright");
  assert.ok(isMissing({ code: "ERR_MODULE_NOT_FOUND", message: "Cannot find package 'playwright' imported from /x" }, "playwright"));
  assert.ok(!isMissing({ code: "ERR_MODULE_NOT_FOUND", message: "Cannot find package 'playwright-core' imported from /x/playwright" }, "playwright"));
  assert.ok(!isMissing(new SyntaxError("Unexpected token"), "playwright"));
});

test("a missing package is installed into the runtime folder once, then loaded from there", async () => {
  const said = [];
  const options = { own: absent, install: fakeNpm, say: (line) => said.push(line) };
  const [a, b] = await Promise.all([optionalImport("playwright", options), optionalImport("playwright", options)]);
  assert.deepEqual(fakeNpm.calls, [`playwright@${OPTIONAL.playwright.range}`], "two callers, one install");
  assert.deepEqual(said, ["Installing Playwright for the browser run (once)…"]);
  assert.equal(a, b);
  assert.equal(typeof a.chromium.launch, "function");
  await optionalImport("playwright", options);
  assert.equal(fakeNpm.calls.length, 1, "already installed");
  assert.equal(JSON.parse(await readFile(join(runtime, "package.json"), "utf8")).private, true);
});

test("a failed install says why and what to do", async () => {
  const failing = async () => ({ code: 1, tail: "npm error 404 Not Found\n" });
  await assert.rejects(
    optionalImport("@modelcontextprotocol/sdk/client/index.js", { own: absent, install: failing, say: () => {} }),
    /Couldn't install the MCP client: npm exited with 1\. Install @modelcontextprotocol\/sdk next to vibegarden and run it again\.\n {2}npm error 404 Not Found/,
  );
  await assert.rejects(optionalImport("left-pad"), /isn't one of vibegarden's optional packages/);
});

// Uses the runtime copy the test above installed
test("the browser: Playwright's Chromium, else Chrome, else Chromium installed once", async () => {
  const missing = new Error("browserType.launch: Executable doesn't exist at /cache/chromium");
  const said = [];
  let installs = 0;
  const installChromium = async () => { installs++; return { code: 0, tail: "" }; };
  const system = async () => null;

  launches = [{ name: "chromium" }];
  assert.equal((await launchBrowser({ system, installChromium, say: (l) => said.push(l) })).name, "chromium");

  launches = [missing, { name: "chrome" }];
  const chrome = await launchBrowser({ system, installChromium, say: (l) => said.push(l) });
  assert.equal(chrome.options.channel, "chrome");
  assert.equal(installs, 0);

  launches = [missing, new Error("browserType.launch: Chromium distribution 'chrome' is not found"), { name: "installed" }];
  assert.equal((await launchBrowser({ system, installChromium, say: (l) => said.push(l) })).name, "installed");
  assert.equal(installs, 1);
  assert.deepEqual(said, ["Installing Chromium for the browser run (once)…"]);

  // Chromium there but failing for another reason: that error, not an install
  const crashed = new Error("browserType.launch: Target page, context or browser has been closed");
  launches = [crashed, new Error("browserType.launch: Chromium distribution 'chrome' is not found")];
  await assert.rejects(launchBrowser({ system, installChromium, say: () => {} }), /Chromium distribution 'chrome'/);
  assert.equal(installs, 1);

  launches = [missing, new Error("browserType.launch: Chromium distribution 'chrome' is not found")];
  await assert.rejects(launchBrowser({ system, installChromium: async () => ({ code: 1, tail: "no space left" }), say: () => {} }), /Couldn't install Chromium: the installer exited with 1\.\n {2}no space left/);

  // A system Chromium (a builder's sandbox) before any install
  launches = [missing, new Error("browserType.launch: Chromium distribution 'chrome' is not found"), { name: "system" }];
  const sandbox = await launchBrowser({ system: async () => "/usr/bin/chromium", installChromium, say: () => {} });
  assert.equal(sandbox.options.executablePath, "/usr/bin/chromium");
  assert.equal(installs, 1);
});

// After the browser test: it loads Playwright from a folder of its own.
// Another process may read package.json and load.mjs at any moment, and Node
// keeps what it read for good. A second name for the old load.mjs, and a link to
// nothing as package.json, show which way each was written: through the file
// itself, empty for a moment, or as a new one put in its place
test("the runtime folder's own files are put in place whole, never emptied and refilled", async () => {
  const dir = await mkdtemp(join(runtime, "shared-"));
  const old = "export const load = null; // an older vibegarden's\n";
  await writeFile(join(dir, "load.mjs"), old);
  await link(join(dir, "load.mjs"), join(dir, "old.mjs"));
  await symlink(join(dir, "written-through.json"), join(dir, "package.json"));
  process.env.VIBEGARDEN_RUNTIME = dir;
  try {
    const options = { own: absent, install: fakeNpm, say: () => {} };
    const loaded = await Promise.all(Array.from({ length: 8 }, () => optionalImport("playwright", options)));
    for (const { chromium } of loaded) assert.equal(typeof chromium.launch, "function");
  } finally { process.env.VIBEGARDEN_RUNTIME = runtime; }
  assert.equal(await readFile(join(dir, "old.mjs"), "utf8"), old, "the old file is left as it was");
  assert.match(await readFile(join(dir, "load.mjs"), "utf8"), /import\(specifier\)/);
  assert.deepEqual((await readdir(dir)).sort(), ["load.mjs", "node_modules", "old.mjs", "package.json"], "nothing written through the link, nothing left over");
});

test("a long install says it is still going, and one past its time is stopped", async () => {
  const still = [];
  const quick = await runQuietly(process.execPath, ["-e", "setTimeout(() => console.log('done'), 120)"], { still: (s) => still.push(s), everyMs: 40 });
  assert.equal(quick.code, 0);
  assert.match(quick.tail, /done/);
  assert.ok(still.length >= 1, "a line while it runs");
  const stuck = await runQuietly(process.execPath, ["-e", "setTimeout(() => {}, 10000)"], { timeoutMs: 100 });
  assert.equal(stuck.timedOut, true);
  assert.equal(stuck.code, null);
  assert.equal(whyStopped(stuck, "npm"), "npm took longer than 5 minutes");
  assert.equal(whyStopped({ code: 1 }, "npm"), "npm exited with 1");
  assert.equal(whyStopped({ code: null }, "npm"), "npm couldn't start");
  // A manager Node couldn't load, or corepack stopped before handing over to
  const shim = "node:internal/modules/cjs/loader:1404\n  throw err;\n\nError: Cannot find module '/x/corepack/v1/pnpm/12.23.0/bin/pnpm.cjs'\n    at Function._load (node:internal/modules/cjs/loader:1211:37) {\n  code: 'MODULE_NOT_FOUND',\n  requireStack: []\n}\n\nNode.js v22.17.1\n";
  assert.equal(whyStopped({ code: 1, tail: shim }, "pnpm"), "pnpm couldn't start");
  assert.equal(whyStopped({ code: 1, tail: "Internal Error: no such version\n    at fetch (/n/lib/node_modules/corepack/dist/lib/corepack.cjs:22058:11)\n" }, "pnpm"), "pnpm couldn't start");
  assert.equal(whyStopped({ code: 1, tail: "npm error Error: Cannot find module 'x'\nnpm error   code: 'MODULE_NOT_FOUND'\n" }, "npm"), "npm exited with 1", "an install script's own failure, under npm's prefix, is npm running");
  assert.doesNotMatch(lastLines(shim), /^\s+at /m, "Node's stack lines are left out");
  assert.equal(stillInstalling(20), "Still installing… 20 s");
  // cmd.exe reads ^ as its own: a range goes in quotes on Windows
  assert.equal(windowsQuote("vibegarden@^0.6.0"), '"vibegarden@^0.6.0"');
  assert.equal(windowsQuote("--save-dev"), "--save-dev");
});

test("Chromium: only its headless shell where Playwright has one, else, or when that fails, the whole of it", async () => {
  assert.equal(shellOnly("1.49.0"), true);
  assert.equal(shellOnly("1.57.2"), true);
  assert.equal(shellOnly("1.48.2"), false);
  assert.equal(shellOnly(null), false);
  const dir = await mkdtemp(join(tmpdir(), "vibegarden-pw-"));
  try {
    const runs = [];
    const run = (answers) => async (command, args) => { runs.push(args.slice(1).join(" ")); return answers.shift(); };
    await writeFile(join(dir, "package.json"), JSON.stringify({ version: "1.57.0" }));
    assert.equal((await runInstaller({ dir, run: run([{ code: 0, tail: "" }]) })).code, 0);
    assert.deepEqual(runs, ["install --only-shell chromium"]);
    runs.length = 0;
    await runInstaller({ dir, run: run([{ code: 1, tail: "" }, { code: 0, tail: "" }]) });
    assert.deepEqual(runs, ["install --only-shell chromium", "install chromium"]);
    runs.length = 0;
    await writeFile(join(dir, "package.json"), JSON.stringify({ version: "1.45.0" }));
    await runInstaller({ dir, run: run([{ code: 0, tail: "" }]) });
    assert.deepEqual(runs, ["install chromium"]);
  } finally { await rm(dir, { recursive: true, force: true }); }
});
