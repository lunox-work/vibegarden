// A whole run, end to end, on a small app (test/fixtures/e2e-app.mjs): the
// command's summary, then the live garden through the proxy a bare
// `vibegarden` keeps live, its pictures, the tree as the Visitor sees it,
// the garden in a browser with tape round Member's tree, and a sign-in from
// the tape's button, with the real sign-in window, headless, where the test
// types as a person would. Then Member's pictures are taken, Dashboard is in
// leaf on Member's tree, and the tape is gone.
// A second run: a browser already signed in to the app opens the garden, and
// Member's pages are pictured with no click, from the sign-in it holds. A
// third: a browser that isn't signed in signs in from the tape, in the
// sheet over the garden, with no window and no tab.
// Spec: docs/specs/2026-12-13-e2e-ci-design.md
import assert from "node:assert/strict";
import { test } from "node:test";
import { execFile } from "node:child_process";
import { readdir, stat } from "node:fs/promises";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { launchBrowser } from "../src/browser.mjs";
import { startProxy } from "../src/host/proxy.mjs";
import { openSignin } from "../src/signin.mjs";
import { TAKE_HEADER } from "../src/host/take.mjs";
import { tempFolder } from "./fixtures/folder.mjs";
import { E2E_PAGES, E2E_PASSWORD, serveE2eApp, typeSignin, writeE2eApp } from "./fixtures/e2e-app.mjs";
import { oldShape } from "./fixtures/old-shape.mjs";

// The garden's users are in the app's menu, in the bar (src/viewer/shell.js):
// its row for a journey, once the garden has that journey, opens it
async function seeAs(page, name, timeout) {
  const row = page.locator(`#appMenu button[data-role="${name}"]`), end = Date.now() + timeout;
  for (;;) {
    await page.evaluate(() => document.getElementById("appMenu")?.showPopover());
    if (await row.count()) return row.click();
    await page.evaluate(() => document.getElementById("appMenu")?.hidePopover());
    if (Date.now() > end) throw new Error(`No ${name} in the app's menu after ${timeout} ms`);
    await page.waitForTimeout(500);
  }
}

const BIN = fileURLToPath(new URL("../bin/vibegarden.mjs", import.meta.url));

async function until(what, check, ms = 90000) {
  const end = Date.now() + ms;
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() > end) throw new Error(`Timed out waiting for ${what}`);
    await new Promise((done) => setTimeout(done, 250));
  }
}
const pagesOf = (graph, role) => new Map(oldShape(graph).nodes.filter((n) => n.type === "page" && n.role === role).map((n) => [n.path, n]));
const pictured = (p) => p?.status === "observed" && !!p.evidence?.some((e) => e.screenshot);

test("a whole run: the command, the live garden's trees, and a sign-in from the tape round Member's tree that opens Dashboard", { timeout: 240000 }, async (t) => {
  const root = await tempFolder(t, "e2e-app");
  const out = await tempFolder(t, "e2e-out");
  const sessions = await tempFolder(t, "e2e-sessions");
  await writeE2eApp(root);
  const appOrigin = await serveE2eApp(t);
  const env = { ...process.env, VIBEGARDEN_SESSIONS: sessions, VIBEGARDEN_PICTURES: "0", NO_COLOR: "1" };
  const was = process.env.VIBEGARDEN_SESSIONS;
  process.env.VIBEGARDEN_SESSIONS = sessions;
  t.after(() => { if (was === undefined) delete process.env.VIBEGARDEN_SESSIONS; else process.env.VIBEGARDEN_SESSIONS = was; });

  // The command: every page of the app, from the code, and its one journey
  const { stdout } = await promisify(execFile)(process.execPath, [BIN, "--json", "--out", join(out, "cli")], { cwd: root, env, timeout: 60000 });
  const summary = JSON.parse(stdout);
  assert.equal(summary.guessed, false, "React Router's routes are read, not guessed");
  assert.deepEqual(summary.pages.map((p) => p.path ?? p).sort(), Object.keys(E2E_PAGES).sort(), "every route is a page");

  // The live garden, with a sign-in window the test types into
  const proxy = await startProxy({
    dir: root, url: appOrigin, port: 0, out: join(out, "live"),
    openSignin: (options) => openSignin({ ...options, headless: true, waitMs: 60000, onPage: (page) => { typeSignin(page).catch(() => {}); } }),
  });
  t.after(() => proxy.close());
  const garden = proxy.host.garden;

  // The pictures, as the Visitor: every page tried
  const guest = await until("the Visitor's pictures", () => {
    const pages = garden.graph && pagesOf(garden.graph, "guest");
    return pages && pages.size === Object.keys(E2E_PAGES).length && [...pages.values()].every((p) => pictured(p) || p.broken || p.status === "blocked") && garden.stage === null ? pages : null;
  });
  for (const path of ["/", "/pricing", "/blog", "/login"]) {
    assert.ok(pictured(guest.get(path)), `${path} is opened and pictured`);
    assert.ok(guest.get(path).reach, `${path} is reached by links`);
  }
  assert.deepEqual([guest.get("/dashboard").status, guest.get("/dashboard").reason, guest.get("/dashboard").broken], ["blocked", "Went to /login instead", null], "a visitor is sent to sign in at Dashboard: the app as built, so it stays on the tree");
  assert.deepEqual([guest.get("/dashboard/team").status, guest.get("/dashboard/team").broken], ["blocked", null], "and Team with it");
  assert.equal(garden.graph.roles.find((r) => r.name === "member")?.signin, "none", "someone signs in to this app: Member's journey needs a sign-in");
  assert.equal(guest.get("/broken").broken?.why, "failed", "Broken has no picture: it falls");
  assert.ok(pictured(guest.get("/changelog")) && !guest.get("/changelog").reach && !guest.get("/changelog").broken, "Changelog opens, but nothing links to it: a sapling");
  // Each picture a JPEG, its parts a file beside it that the snapshots never carry
  const home = guest.get("/").evidence.find((e) => e.screenshot);
  assert.match(home.screenshot, /^shots\/live-guest-.*\.jpg$/);
  assert.ok(!JSON.stringify(garden.graph).includes('"elements"'), "no page's parts in the live graph");
  const parts = await fetch(`${proxy.address}/vibegarden/media/${home.parts.desktop}`);
  assert.equal(parts.headers.get("content-type"), "application/json; charset=utf-8");
  assert.ok((await parts.json()).items.length > 0, "Home's parts, fetched when Edit page opens");

  // The garden in a browser: the pages, and tape round Member's tree with Sign in
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${proxy.address}/vibegarden/`);
  // The viewer opens on one journey with a label for each of its pages.
  const dashboard = page.locator('.pt[aria-label^="Dashboard,"]');
  await dashboard.waitFor({ state: "attached", timeout: 30000 });
  assert.equal(await page.locator(".pt").count(), Object.keys(E2E_PAGES).length, "a label for every page");
  await seeAs(page, "member", 90000);
  const tape = page.locator('.tape[data-role="member"]');
  await tape.locator(".tape-go").waitFor({ timeout: 5000 });
  assert.equal(await tape.getAttribute("aria-label"), "Member · Signed in: needs a sign-in");

  // Sign in: the window opens on /dashboard, the test types, the garden saves
  // the sign-in and takes Member's pictures
  // (the sheet first, since this garden can take the browser's own; its
  // quiet button is the window)
  await tape.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.locator(".sheet").getByRole("button", { name: "Use a separate window" }).click();
  const member = await until("Dashboard opened as Member", () => {
    const pages = garden.graph && pagesOf(garden.graph, "member");
    return pages?.size && pictured(pages.get("/dashboard")) && pictured(pages.get("/dashboard/team")) && garden.stage === null ? pages : null;
  }, 150000);
  assert.equal(member.get("/dashboard").broken, null);
  assert.equal(garden.graph.roles.find((r) => r.name === "member").signin, "ok");
  const saved = await stat(join(sessions, basename(root), "member.json"));
  assert.equal(saved.mode & 0o777, 0o600, "the sign-in is readable only by its owner");
  // The tape goes, and on Member's tree Dashboard is opened
  await page.waitForFunction(() => !document.querySelector(".tape"), null, { timeout: 15000 });
  // Member's, named in the bar beside the app's name (src/viewer/shell.js)
  await page.waitForFunction(() => { const label = document.querySelector('.pt[aria-label^="Dashboard,"]')?.getAttribute("aria-label"); return document.getElementById("topbarWho")?.textContent.startsWith("Member") && !!label && !label.includes("Pending"); }, null, { timeout: 15000 });
  assert.deepEqual(errors, []);
});

test("a browser already signed in to the app: the garden takes its sign-in with no click and no words, and lets go of it when asked", { timeout: 240000 }, async (t) => {
  const root = await tempFolder(t, "e2e-app");
  const out = await tempFolder(t, "e2e-out");
  const sessions = await tempFolder(t, "e2e-sessions");
  await writeE2eApp(root);
  const appOrigin = await serveE2eApp(t);
  const was = process.env.VIBEGARDEN_SESSIONS;
  process.env.VIBEGARDEN_SESSIONS = sessions;
  t.after(() => { if (was === undefined) delete process.env.VIBEGARDEN_SESSIONS; else process.env.VIBEGARDEN_SESSIONS = was; });
  // No window is ever asked for
  const windows = [];
  const proxy = await startProxy({ dir: root, url: appOrigin, port: 0, out: join(out, "live"), openSignin: async (options) => { windows.push(options); throw new Error("no window in this run"); } });
  t.after(() => proxy.close());
  const garden = proxy.host.garden;

  // The person, signed in to their app in their own browser (its session is an HttpOnly cookie)
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${proxy.address}/login?redirect=%2Fdashboard`);
  await typeSignin(page);
  await page.waitForURL(`${proxy.address}/dashboard`);

  // They open the garden, and do nothing else
  await page.goto(`${proxy.address}/vibegarden/`);
  const member = await until("Member's pages pictured from the browser's own sign-in", () => {
    const pages = garden.graph && pagesOf(garden.graph, "member");
    return pages?.size && pictured(pages.get("/dashboard")) && pictured(pages.get("/dashboard/team")) && garden.stage === null ? pages : null;
  }, 150000);
  assert.equal(member.get("/dashboard").broken, null);
  const role = () => garden.graph.roles.find((r) => r.name === "member");
  assert.deepEqual([role().signin, role().borrowed], ["ok", true]);
  assert.deepEqual(windows, [], "no window, no button");
  assert.deepEqual((await readdir(join(sessions, basename(root)))).sort(), ["member.borrowed", "member.json"]);
  assert.equal((await stat(join(sessions, basename(root), "member.json"))).mode & 0o777, 0o600, "kept as privately as any sign-in");
  await page.waitForFunction(() => !document.querySelector(".tape"), null, { timeout: 15000 });

  // Taking turned off (the host's drop, which the garden no longer offers
  // a button for): the copy goes and the tape asks, with this browser's
  // sign-in one press away
  const dropped = await fetch(`${proxy.address}/vibegarden/signin/drop`, { method: "POST", headers: { "content-type": "application/json", [TAKE_HEADER]: proxy.host.take.token }, body: JSON.stringify({ who: "member" }) });
  assert.equal(dropped.status, 200);
  await until("the copy dropped", async () => role().signin === "none" && !(await readdir(join(sessions, basename(root)))).includes("member.json"));
  await seeAs(page, "member", 90000);
  const tape = page.locator('.tape[data-role="member"]');
  await tape.locator(".tape-go").waitFor({ timeout: 15000 });
  await page.reload();
  await tape.locator(".tape-go").waitFor({ timeout: 15000 });
  await page.waitForTimeout(1500);
  assert.equal(role().signin, "none", "and a reload takes nothing while it is off");
  // The tape has both buttons in Member's journey.
  await tape.locator(".tape-use").waitFor({ timeout: 15000 });
  await tape.locator(".tape-use").click();
  await until("taken again when asked for", () => role().signin === "ok" && role().borrowed === true);
  await page.waitForFunction(() => !document.querySelector(".tape"), null, { timeout: 15000 });
  assert.deepEqual(errors, []);
});

test("signing in without leaving the garden: the tape's Sign in opens the app's sign-in in a sheet, and Member's pages follow", { timeout: 240000 }, async (t) => {
  const root = await tempFolder(t, "e2e-app");
  const out = await tempFolder(t, "e2e-out");
  const sessions = await tempFolder(t, "e2e-sessions");
  await writeE2eApp(root);
  const appOrigin = await serveE2eApp(t);
  const was = process.env.VIBEGARDEN_SESSIONS;
  process.env.VIBEGARDEN_SESSIONS = sessions;
  t.after(() => { if (was === undefined) delete process.env.VIBEGARDEN_SESSIONS; else process.env.VIBEGARDEN_SESSIONS = was; });
  const windows = [];
  const proxy = await startProxy({ dir: root, url: appOrigin, port: 0, out: join(out, "live"), openSignin: async (options) => { windows.push(options); throw new Error("no window in this run"); } });
  t.after(() => proxy.close());
  const garden = proxy.host.garden;
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${proxy.address}/vibegarden/`);
  await seeAs(page, "member", 90000);
  const tape = page.locator('.tape[data-role="member"]');
  await tape.locator(".tape-go").waitFor({ timeout: 90000 });
  await tape.locator(".tape-go").click();
  // The app's own sign-in page, where a visitor to Dashboard is sent
  const sheet = page.locator(".sheet"), frame = page.frameLocator(".sheet-frame");
  await frame.locator("input[type=password]").waitFor({ timeout: 15000 });
  assert.equal(await sheet.locator("h2").textContent(), "Sign in to see Member’s pages");
  await frame.locator("input[type=email]").fill("member@example.com");
  await frame.locator("input[type=password]").fill(E2E_PASSWORD);
  await frame.locator("button[type=submit]").click();
  // Signed in there: the sheet goes, and the garden pictures Member's pages
  await sheet.waitFor({ state: "detached", timeout: 30000 });
  const member = await until("Dashboard opened as Member", () => {
    const pages = garden.graph && pagesOf(garden.graph, "member");
    return pages?.size && pictured(pages.get("/dashboard")) && pictured(pages.get("/dashboard/team")) && garden.stage === null ? pages : null;
  }, 150000);
  assert.equal(member.get("/dashboard").broken, null);
  assert.deepEqual(windows, [], "no window");
  assert.equal(page.context().pages().length, 1, "and no tab");
  await page.waitForFunction(() => !document.querySelector(".tape"), null, { timeout: 15000 });
  assert.deepEqual(errors, []);
});
