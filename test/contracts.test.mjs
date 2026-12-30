// What one part of Vibegarden hands another, checked with both ends real:
// the engine's own object or answer goes to the viewer as it is, never one
// written by hand to look like it. Each test names the two files it joins
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { join } from "node:path";
import { test } from "node:test";
import { launchBrowser as launch } from "../src/browser.mjs";
import { OTHER_PACKAGES } from "../src/change-fit.mjs";
import { LOOSE_PACKAGES, createPackages } from "../src/change-packages.mjs";
import { createGarden } from "../src/garden.mjs";
import { buildGraph } from "../src/graph.mjs";
import { startProxy } from "../src/host/proxy.mjs";
import { applyPictures, pictureKey } from "../src/pictures.mjs";
import { renderHtml } from "../src/render.mjs";
import { main, site, VITE } from "./fixtures/change-site.mjs";
import { tempFolder } from "./fixtures/folder.mjs";
import { sampleGraph, withChanges } from "./fixtures/sample-graph.mjs";
import { pageById } from "../src/pages.mjs";

async function newPage(t) {
  const browser = await launch();
  t.after(() => browser.close());
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
  const page = await context.newPage(), errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  return { page, errors };
}
const grown = (page) => page.waitForFunction(() => document.querySelectorAll(".pt").length && [...document.querySelectorAll(".pt")].every((b) => b.style.opacity === ""), null, { timeout: 30000 });
const opened = (page) => page.waitForFunction(() => document.getElementById("changesPanel").classList.contains("open"), null, { timeout: 3000 });
const said = (list) => ({ key: "k0", list, more: false, reading: false, failed: null });
const VISUAL = { url: "http://garden.test/vibegarden/visual", token: "tok" };
// The host's answer to a comparison, whatever is asked
const answers = (page, body) => page.route("http://garden.test/vibegarden/visual?*", (route) => {
  const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
  if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
  return route.fulfill({ status: 200, headers, contentType: "application/json", body: JSON.stringify(body) });
});
const asWire = (value) => JSON.parse(JSON.stringify(value));
const withVite = (vite, lock = vite) => ({ "package.json": JSON.stringify({ scripts: { dev: "vite" }, devDependencies: { vite } }), "package-lock.json": JSON.stringify({ vite: lock }) });

// A manager whose lockfile install says the lockfile is out of step; the one
// from package.json then installs a dev server, or stops with words (fails)
function manager(fails = false) {
  const ran = [];
  const start = (command, args, { cwd }) => {
    ran.push(args[0] === "ci" ? "ci" : args.includes("--no-save") ? "loose" : args.join(" "));
    const child = { stdout: new EventEmitter(), stderr: new EventEmitter() };
    const exited = (async () => {
      await new Promise(setImmediate);
      if (args[0] === "ci") { child.stderr.emit("data", "npm error code EUSAGE\n"); return { code: 1 }; }
      if (fails) { child.stderr.emit("data", "npm error code E404\nnpm error 404 Not Found - GET https://registry.example/vite\n"); return { code: 1 }; }
      await mkdir(join(cwd, "node_modules", ".bin"), { recursive: true });
      await writeFile(join(cwd, "node_modules", ".bin", "vite"), VITE, { mode: 0o755 });
      return { code: 0 };
    })();
    return { child, exited, end() {} };
  };
  return { ran, options: { has: () => true, start } };
}

// One page of a change before and after, on its own: past the list, whose card opens them all
const openChanged = (page, id, path = null) => page.evaluate(([id, path]) => vibegardenTest.openChanged(id, path ?? undefined), [id, path]);
test("packages installed from package.json (change-packages) are said on the side that ran with them (change-copy, visual-history) and by the page (viewer/visual.js); an install that failed says the installer's last line", async (t) => {
  const npm = manager(), out = await tempFolder(t, "contract-loose", {});
  const made = await site(t, { "src/main.js": main("Old", false), ...withVite("4", "3") }, { "src/main.js": main("New", false), ...withVite("5") }, () => ({ out, packages: createPackages(out, npm.options) }));
  const body = await made.open("/", "guest");
  assert.deepEqual(npm.ran, ["ci", "loose"], "the lockfile first, then package.json");
  assert.match(body.before.html ?? body.before.reason, /Old/);
  assert.equal(body.before.loose, true, "the side opened with them says so");
  assert.equal(body.after.loose, undefined, "the other ran with what is installed now");
  assert.ok((await readFile(new URL("../src/viewer/visual.js", import.meta.url), "utf8")).includes(`loose: "${LOOSE_PACKAGES}"`), "the page's sentence is the packages' own");
  await made.api.close();

  // The page, given that answer as it came
  const { page, errors } = await newPage(t);
  const { changes, ...graph } = withChanges(sampleGraph());
  await answers(page, asWire(body));
  await page.setContent(renderHtml(graph, { testHooks: true, live: { changes: said(changes), visual: VISUAL } }));
  await grown(page);
  await opened(page);
  await openChanged(page, changes[0].id);
  await page.locator(".changed-page .changed-loose").waitFor({ timeout: 5000 });
  assert.equal(await page.locator(".changed-page .changed-loose").innerText(), `Before: ${LOOSE_PACKAGES}`);
  assert.deepEqual(errors, []);

  // Neither install takes: the sentence, then what the installer said last
  const broken = manager(true), out2 = await tempFolder(t, "contract-failed", {});
  const shut = await site(t, { "src/main.js": main("Old", false), ...withVite("4", "3") }, { "src/main.js": main("New", false), ...withVite("5") }, () => ({ out: out2, packages: createPackages(out2, broken.options) }));
  const { before } = await shut.open("/", "guest");
  assert.equal(before.html, undefined);
  assert.equal(before.reason, "This version’s packages couldn’t be installed. It said: “npm error 404 Not Found - GET https://registry.example/vite”");
  assert.equal(before.retry, true, "it may pass another time: the page keeps Try again");
  await shut.api.close();
});

test("a version that can't be opened is told once for its change (visual-history comparisons.whole) and the list shows none of its pages in any journey (viewer/ready.js, changes.js)", async (t) => {
  const { changes, ...graph } = withChanges(sampleGraph()), newest = changes[0];
  // Other packages, and none may be installed: true of the version, whoever looks
  const made = await site(t, { "src/main.js": main("Old", false), ...withVite("4") }, { "src/main.js": main("New", false), ...withVite("5") }, () => ({ packages: null }));
  made.entry.id = newest.id;
  await made.api.compare({ header: made.api.token, search: new URLSearchParams({ id: newest.id, path: "/", role: "guest" }), graph: { nodes: [], roles: [{ name: "guest" }] } });
  const comparisons = asWire(made.api.comparisons);
  assert.deepEqual(comparisons.whole, { [newest.id]: OTHER_PACKAGES });
  assert.deepEqual(comparisons.why, {}, "and not once more for each journey's page");
  await made.api.close();

  const { page, errors } = await newPage(t);
  await page.setContent(renderHtml(graph, { testHooks: true, live: { changes: said(changes), visual: { ...VISUAL, comparisons } } }));
  await grown(page);
  await opened(page);
  const row = page.locator(`#changesList .change[data-id="${newest.id}"]`);
  assert.equal(await row.locator(".change-count").count(), 0, "no count of what can't be seen");
  assert.equal(await row.locator(".change-chip").count(), 0, "nor a name with nowhere to go");
  assert.doesNotMatch(await row.innerText(), /No before and after|No visible changes/, "and nothing said of it");
  await page.evaluate(() => vibegardenTest.setRole("guest"));
  assert.equal(await row.locator(".change-count").count(), 0, "in another journey too");
  assert.deepEqual(errors, []);
});

test("the heading a picture showed (pictures.mjs page.heading) is beside the page's name in the card under the pointer (viewer/peek.js), and never its name", async (t) => {
  const graph = sampleGraph(), pricing = graph.nodes.find((n) => n.type === "page" && n.path === "/pricing");
  const pictures = new Map([[pictureKey(pricing.role, "/pricing"), { role: pricing.role, path: "/pricing", status: "captured", at: new Date().toISOString(), url: "http://localhost:5210/pricing", screenshot: "shots/live-pricing-desktop.png", heading: "Plans for every team", summary: "", profiles: {}, outcomes: {}, links: [] }]]);
  const name = pricing.label, shown = pageById(applyPictures(graph, pictures), pricing.id).page;
  assert.deepEqual([shown.label, shown.heading], [name, "Plans for every team"]);
  const { page, errors } = await newPage(t);
  await page.setContent(renderHtml(asWire(graph), { testHooks: true }));
  await grown(page);
  await page.locator(`.pt[aria-label^="${name},"] .tag`).hover();
  await page.locator(".peek.on").waitFor({ timeout: 5000 });
  assert.equal(await page.locator(".peek .peek-heading").innerText(), "Plans for every team");
  assert.deepEqual(errors, []);
});

test("a garden hears the app go and come back by the names its hosts call (garden.mjs, host/proxy.mjs), and the page shows where the app is now (host/core.mjs `app`, viewer/page.js)", async (t) => {
  // The engine's own garden has what a host asks of it
  const root = await tempFolder(t, "contract-garden", { "package.json": { name: "garden-app" } });
  const real = createGarden({ repo: root, out: join(root, "..", `out-${Math.random().toString(36).slice(2)}`), pictures: false, history: false });
  t.after(() => real.close());
  for (const name of ["appGone", "appBack", "appAt"]) assert.equal(typeof real[name], "function", `garden.${name}`);
  for (const name of ["picturing", "firstLeafed", "leafed"]) assert.ok(name in real, `garden.${name}`);
  assert.doesNotThrow(() => { real.appGone("http://localhost:1"); real.appBack("http://localhost:1"); });
  const proxySource = await readFile(new URL("../src/host/proxy.mjs", import.meta.url), "utf8"), hostSource = await readFile(new URL("../src/host/core.mjs", import.meta.url), "utf8");
  assert.match(proxySource, /told\("appGone"/);
  assert.match(proxySource, /told\("appBack"\)/);
  assert.match(hostSource, /busy: \(\) => !!\(garden\.lanesPending \?\? garden\.picturing\), away: \(\) => !!garden\.appAway/, "the newest changes wait while a journey's pictures are taken or owed, and while the app is away");
  for (const name of ["lanesPending", "appAway"]) assert.equal(typeof real[name], "boolean", `garden.${name}`);

  // A proxy in front of an app: its page, in a browser, names the app's address
  const app = createServer((req, res) => res.end("app"));
  await new Promise((done) => app.listen(0, "127.0.0.1", done));
  const origin = `http://localhost:${app.address().port}`, subscribers = new Set();
  const graph = { ...sampleGraph(), baseUrl: "http://localhost:1" };
  const garden = {
    graph, stage: null, failure: null, state: {},
    shell: { ...buildGraph({ repoName: "garden-app", scan: { routes: [], roles: [{ name: "guest", kind: "account" }] } }), shell: true },
    start: async () => graph, changed: async () => graph, close() {},
    subscribe(fn) { subscribers.add(fn); fn({ seq: 1, stage: null, graph, picturing: null }); return () => subscribers.delete(fn); },
  };
  const proxy = await startProxy({ dir: root, url: origin, port: 0, out: join(root, "..", "out-contract-proxy"), garden, healthMs: 3600000 });
  t.after(async () => { await proxy.close(); app.closeAllConnections(); await new Promise((done) => app.close(done)); });
  const { page } = await newPage(t);
  await page.goto(`${proxy.address}/vibegarden/`);
  await grown(page);
  assert.ok((await page.content()).includes(`"app":"${origin}"`), "on the page from its first paint");
  // The address bar of an open page shows its path, and its whole address,
  // in its tooltip, is the host's word, not where the graph was read from
  await page.locator('.pt[aria-label^="Pricing,"] .tag').click();
  await page.waitForFunction((want) => document.getElementById("url").title.startsWith(want), origin.replace("http://", ""), { timeout: 5000 });
  assert.equal(await page.locator("#url").textContent(), "/pricing");
});
