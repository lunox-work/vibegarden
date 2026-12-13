// A whole run, end to end, on a small app (test/fixtures/e2e-app.mjs): the
// command's summary, then the live garden through the proxy a bare
// `vibegarden` keeps live, its pictures, the tree as the Visitor sees it,
// the garden in a browser, and a sign-in from Admin's card, with the real
// sign-in window, headless, where the test types as a person would. Then
// the pictures are taken again and Admin is back on the tree.
// Spec: docs/specs/2026-12-13-e2e-ci-design.md
import assert from "node:assert/strict";
import { test } from "node:test";
import { execFile } from "node:child_process";
import { stat } from "node:fs/promises";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { launchBrowser } from "../src/browser.mjs";
import { startProxy } from "../src/host/proxy.mjs";
import { openSignin } from "../src/signin.mjs";
import { tempFolder } from "./fixtures/folder.mjs";
import { E2E_PAGES, serveE2eApp, typeSignin, writeE2eApp } from "./fixtures/e2e-app.mjs";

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
const pagesOf = (graph, role) => new Map(graph.nodes.filter((n) => n.type === "page" && n.role === role).map((n) => [n.path, n]));
const pictured = (p) => p?.status === "observed" && !!p.evidence?.some((e) => e.screenshot);

test("a whole run: the command, the live garden's tree, and a sign-in from Admin's card that brings Admin back", { timeout: 240000 }, async (t) => {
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
    return pages && pages.size === Object.keys(E2E_PAGES).length && [...pages.values()].every((p) => pictured(p) || p.broken) && garden.stage === null ? pages : null;
  });
  for (const path of ["/", "/pricing", "/blog", "/login"]) {
    assert.ok(pictured(guest.get(path)), `${path} is opened and pictured`);
    assert.ok(guest.get(path).reach, `${path} is reached by links`);
  }
  assert.deepEqual(guest.get("/admin").broken, { why: "signin", reason: "Went to /login instead" }, "Admin couldn't get in: it falls");
  assert.equal(guest.get("/admin/users").broken?.why, "signin", "and Admin users with it");
  assert.equal(guest.get("/broken").broken?.why, "failed", "Broken has no picture: it falls");
  assert.ok(pictured(guest.get("/changelog")) && !guest.get("/changelog").reach && !guest.get("/changelog").broken, "Changelog opens, but nothing links to it: a pot");

  // The garden in a browser: the pages, and Admin's card with Sign in
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${proxy.address}/vibegarden/`);
  const admin = page.locator('.pt[aria-label^="Admin,"]');
  await admin.waitFor({ timeout: 30000 });
  assert.equal(await page.locator(".pt").count(), Object.keys(E2E_PAGES).length, "a label for every page");
  await page.keyboard.press("Shift");
  await admin.focus();
  const card = page.locator(".mend.on");
  await card.waitFor({ timeout: 5000 });
  assert.equal(await card.getAttribute("aria-label"), "Admin: couldn’t get in");

  // Sign in: the window opens on /admin, the test types, the garden saves
  // the sign-in, takes the pictures again, and Who moves to Member
  await card.getByRole("button", { name: "Sign in", exact: true }).click();
  const member = await until("Admin opened as Member", () => {
    const pages = garden.graph && pagesOf(garden.graph, "member");
    return pages?.size && pictured(pages.get("/admin")) && pictured(pages.get("/admin/users")) && garden.stage === null ? pages : null;
  }, 150000);
  assert.equal(member.get("/admin").broken, null, "Admin is back on the tree");
  const saved = await stat(join(sessions, basename(root), "member.json"));
  assert.equal(saved.mode & 0o777, 0o600, "the sign-in is readable only by its owner");
  await page.waitForFunction(() => document.querySelector("#journey-user")?.value === "Member", null, { timeout: 15000 });
  await page.waitForFunction(() => !document.querySelector('.pt[aria-label^="Admin,"]')?.getAttribute("aria-label")?.includes("Pending"), null, { timeout: 15000 });
  assert.deepEqual(errors, []);
});
