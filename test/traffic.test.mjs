// No background pictures here: pictures.test.mjs covers them
process.env.VIBEGARDEN_PICTURES ??= "0";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { launchBrowser } from "../src/browser.mjs";
import { createHost } from "../src/host/core.mjs";
import { trafficPath } from "../src/traffic/cache.mjs";
import { importTraffic } from "../src/traffic/cli.mjs";
import { summarizeTraffic } from "../src/traffic/import.mjs";
import { removeFolder } from "./fixtures/folder.mjs";

const fixture = (name) => fileURLToPath(new URL(`fixtures/traffic/${name}.json`, import.meta.url));
const input = async (name) => JSON.parse(await readFile(fixture(name), "utf8"));
const articles = ["Malaysia", "Indonesia", "Singapura", "Johor", "Kuala_Lumpur"].map((name) => `/wiki/${name}`);

test("search-session events yield recorded search-to-result links", async () => {
  const sample = await input("search-sessions");
  const routes = ["/search", "/result/:rank"];
  const summary = summarizeTraffic(sample, routes);
  assert.deepEqual(summary.pages, [{ path: "/result/:rank", count: 2 }, { path: "/search", count: 20 }]);
  assert.deepEqual(summary.transitions, [{ from: "/search", to: "/result/:rank", count: 2 }]);
  assert.deepEqual(summary.sources, []);
  assert.deepEqual(summarizeTraffic({ ...sample, events: [...sample.events].reverse() }, routes), summary);
  assert.doesNotMatch(JSON.stringify(summary), /session-\d|event-\d|\/result\/\d/);
});

test("clickstream aggregates retain opposite directions and measured sources", async () => {
  const sample = await input("clickstream");
  const summary = summarizeTraffic(sample, articles);
  const malaysia = "/wiki/Malaysia", indonesia = "/wiki/Indonesia";
  assert.equal(summary.pages.find((item) => item.path === malaysia).count, 6898);
  assert.deepEqual(summary.sources.find((item) => item.path === malaysia && item.source === "Search engines"),
    { path: malaysia, source: "Search engines", count: 2919 });
  assert.equal(summary.transitions.find((item) => item.from === malaysia && item.to === indonesia).count, 51);
  assert.equal(summary.transitions.find((item) => item.from === indonesia && item.to === malaysia).count, 32);
});

test("unknown paths, excluded domains and tied events break sequences and protect raw input", () => {
  const from = "2025-02-01T00:00:00Z", to = "2025-02-02T00:00:00Z";
  const manifest = { provider: "Fixture", domain: "demo.test", from, to, timezone: "UTC", kind: "events", metric: "pageViews" };
  const event = (sec, path, overrides) => ({
    path, sessionId: "raw-session-id", timestamp: `2025-02-01T00:00:${String(sec).padStart(2, "0")}Z`, ...overrides,
  });
  const first = event(0, "/pricing?private=token", { entry: true, source: "Direct", eventId: "raw-event-id" });
  const events = [
    first, first, event(1, "/unknown"), event(2, "/checkout"),
    event(3, "https://different.test/pricing"), event(4, "/pricing"),
    event(5, "/items/1"), event(5, "/items/2"), event(6, "/checkout"),
    event(7, "/items/1", { sequence: 1 }), event(7, "/items/2", { sequence: 2 }),
    event(8, "/items/special"), event(8, "/checkout", { timestamp: to }),
    event(9, "/ambiguous/1"),
  ];
  const summary = summarizeTraffic({ version: 1, manifest, events },
    ["/pricing", "/checkout", "/items/:id", "/items/special", "/ambiguous/:id", "/ambiguous/:other"]);
  assert.deepEqual(summary.excluded, {
    unmatched: 1, ambiguous: 1, otherDomain: 1, outsideWindow: 1, duplicates: 1, ambiguousOrder: 2,
  });
  assert.deepEqual(summary.transitions, [{ from: "/checkout", to: "/items/:id", count: 1 }, { from: "/items/:id", to: "/items/special", count: 1 }]);
  assert.deepEqual(summary.sources, [{ source: "Direct", path: "/pricing", count: 1 }]);
  assert.deepEqual(summary.sameRoute, [{ path: "/items/:id", count: 1 }]);
  assert.doesNotMatch(JSON.stringify(summary), /raw-session|raw-event|private=|different\.test|\/unknown|\/items\/1/);

  const unique = { ...manifest, kind: "aggregates", metric: "visitors" };
  const rows = ["/items/1", "/items/2"].map((path) => ({ type: "page", path, count: 1 }));
  assert.throws(() => summarizeTraffic({ version: 1, manifest: unique, rows }, ["/items/:id"]), /cannot be added/);
  assert.throws(() => summarizeTraffic({ version: 1, manifest: { ...manifest, to: from }, events }, []), /increasing window/);
});

test("a live garden picks up a public import and exposes the counts by keyboard", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "vibegarden-traffic-"));
  const repo = join(root, "app"), out = join(root, "out");
  await mkdir(join(repo, "src"), { recursive: true });
  await writeFile(join(repo, "package.json"), JSON.stringify({ dependencies: { "react-router-dom": "6" } }));
  await writeFile(join(repo, "src", "App.jsx"), [
    'import {Routes, Route} from "react-router-dom";',
    `export default function App() { return <Routes>${articles.map((path) => `<Route path="${path}" element={<main />} />`).join("")}</Routes>; }`,
  ].join("\n"));
  const host = createHost({ repo, out });
  const server = createServer((req, res) => { if (!host.handleNode(req, res)) res.writeHead(404).end(); });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => { host.close(); server.closeAllConnections(); server.close(); });
  const browser = await launchBrowser();
  t.after(() => browser.close());
  t.after(() => removeFolder(root));
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(`http://127.0.0.1:${server.address().port}/vibegarden/`);
  const before = await host.garden.start();
  const toggle = page.getByRole("button", { name: "Traffic", exact: true });
  assert.equal(await toggle.isVisible(), false);
  const args = [fixture("clickstream"), "--out", out];
  const summary = await importTraffic(args, () => {}, { dir: repo });
  await toggle.waitFor({ timeout: 6000 });
  await toggle.focus();
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Traffic counts" }).focus();
  await page.keyboard.press("Enter");
  const panel = page.getByRole("region", { name: "Traffic counts" });
  await panel.getByRole("heading", { name: "Clickstream sample" }).waitFor({ timeout: 3000 });
  const links = panel.locator("details").filter({ hasText: "Links" });
  await links.locator("summary").click();
  await links.getByText("51 requests", { exact: true }).waitFor({ timeout: 3000 });
  await links.getByText("32 requests", { exact: true }).waitFor({ timeout: 3000 });
  // A page is opened from search
  await page.locator("#search").fill("Malaysia");
  await page.locator("#results li").filter({ hasText: "Malaysia" }).first().dispatchEvent("pointerdown");
  // A page's counts are in Details, which waits behind its button in a replay
  await page.locator("#detailsToggle").click();
  await page.locator("#trafficPage").getByText("6,898 requests").waitFor({ timeout: 3000 });
  assert.equal(host.garden.graph, before);

  const file = await trafficPath(out, repo, host.garden.state.scan.app);
  const cache = await readFile(file, "utf8");
  assert.deepEqual(await importTraffic(args, () => {}, { dir: repo }), summary);
  const invalid = join(root, "invalid.json");
  await writeFile(invalid, '{"version":2}');
  await assert.rejects(importTraffic([invalid, "--out", out], () => {}, { dir: repo }), /version 1/);
  assert.equal(await readFile(file, "utf8"), cache);
  assert.deepEqual(errors, []);
});
