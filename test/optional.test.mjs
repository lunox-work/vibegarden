import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { OPTIONAL, isMissing, optionalImport, packageOf } from "../src/optional.mjs";
import { launchBrowser } from "../src/browser.mjs";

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

  launches = [{ name: "chromium" }];
  assert.equal((await launchBrowser({ installChromium, say: (l) => said.push(l) })).name, "chromium");

  launches = [missing, { name: "chrome" }];
  const chrome = await launchBrowser({ installChromium, say: (l) => said.push(l) });
  assert.equal(chrome.options.channel, "chrome");
  assert.equal(installs, 0);

  launches = [missing, new Error("browserType.launch: Chromium distribution 'chrome' is not found"), { name: "installed" }];
  assert.equal((await launchBrowser({ installChromium, say: (l) => said.push(l) })).name, "installed");
  assert.equal(installs, 1);
  assert.deepEqual(said, ["Installing Chromium for the browser run (once)…"]);

  // Chromium there but failing for another reason: that error, not an install
  const crashed = new Error("browserType.launch: Target page, context or browser has been closed");
  launches = [crashed, new Error("browserType.launch: Chromium distribution 'chrome' is not found")];
  await assert.rejects(launchBrowser({ installChromium, say: () => {} }), /Chromium distribution 'chrome'/);
  assert.equal(installs, 1);

  launches = [missing, new Error("browserType.launch: Chromium distribution 'chrome' is not found")];
  await assert.rejects(launchBrowser({ installChromium: async () => ({ code: 1, tail: "no space left" }), say: () => {} }), /Couldn't install Chromium: the installer exited with 1\.\n {2}no space left/);
});
