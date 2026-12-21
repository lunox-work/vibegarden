#!/usr/bin/env node
// The sign-in matrix: whether this browser's sign-in is taken with no click
// on the ways most sites keep one (test/fixtures/signin-matrix.mjs), and
// whether every control is refused. For each cell: the app runs, the
// person signs in to it in their own browser, opens the garden beside it
// and does nothing else. Recorded: taken with no click, the pages Member
// opened, any page counted in that shows what a visitor is shown, and
// whether the copy is still kept when the garden starts again.
//
//   node test/signin-matrix.mjs [--src <a vibegarden checkout>] [--cells id,id]
//                               [--at-once 3] [--json <file>]
//
// --src runs another checkout's garden (an older commit, in a worktree of
// its own) against the same apps, so the two can be compared. Not part of
// any suite: it opens a browser for each cell (a minute or so each).
// Spec: docs/specs/2026-12-18-sign-in-that-holds-design.md (F6)
import { mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import { CELLS, KINDS, GATES, WELCOME, behindOf, pagesOf, personSignsIn, serveCell, writeCellApp } from "./fixtures/signin-matrix.mjs";

const args = process.argv.slice(2);
const opt = (name, fallback = null) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : fallback; };
const src = resolve(opt("src", fileURLToPath(new URL("..", import.meta.url))));
const wanted = opt("cells")?.split(",") ?? null;
const atOnce = Number(opt("at-once", "3"));
const CELL_MS = Number(opt("cell-ms", "150000"));
const cells = CELLS.filter((c) => !wanted || wanted.some((w) => c.id === w || c.id.startsWith(`${w}/`) || c.kind === w || c.gate === w));

const sessions = await realpath(await mkdtemp(join(tmpdir(), "vibegarden-matrix-sessions-")));
process.env.VIBEGARDEN_SESSIONS = sessions;
// Sketches (a demo login) aside: the matrix measures this browser's sign-in
process.env.VIBEGARDEN_SKETCH = "0";
const { startProxy } = await import(pathToFileURL(join(src, "src/host/proxy.mjs")).href);
const { savedState } = await import(pathToFileURL(join(src, "src/signin.mjs")).href);
const { chromium } = await import(pathToFileURL(join(src, "node_modules/playwright/index.mjs")).href);
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

const picturesOf = (garden, role) => [...(garden.pictures?.values?.() ?? [])].filter((p) => p.role === role);
const memberOf = (garden) => garden.graph?.roles?.find((r) => r.kind !== "context" && r.name !== "guest") ?? null;
// A picture of a page behind the check that counts as opened, and whether
// it shows what only a signed-in browser is shown
const openedOf = (p) => p.status === "captured" && !p.waiting && !p.renewal;
const welcomed = (p) => `${p.heading ?? ""} ${p.summary ?? ""}`.includes(WELCOME);

// One garden, until Member's pages behind the check are pictured, or it has
// had nothing to do for a while with no copy taken
async function grow({ root, out, origin, page = null, cell }) {
  const proxy = await startProxy({ dir: root, url: origin, port: 0, out, openSignin: async () => { throw new Error("no window in the matrix"); } });
  const garden = proxy.host.garden, answers = [];
  const before = await readFile(join(out, "signin", "log.jsonl"), "utf8").then((t) => t.trim().split("\n").filter(Boolean).length, () => 0);
  let lastTake = Date.now();
  try {
    if (page) {
      page.on("response", async (r) => { if (!r.url().includes("/vibegarden/signin/take")) return; lastTake = Date.now(); answers.push(await r.json().catch(() => ({ status: r.status() }))); });
      await personSignsIn(page, cell, proxy.address);
      // The app's own tab, open beside the garden, where a session is made anew
      if (KINDS[cell.kind].short) { const tab = await page.context().newPage(); await tab.goto(`${proxy.address}/dashboard`); }
      await page.goto(`${proxy.address}/vibegarden/`);
    }
    const behind = behindOf(cell.gate), started = Date.now();
    for (;;) {
      await sleep(500);
      const member = memberOf(garden), mine = picturesOf(garden, member?.name);
      // Visitor's pictures all in, and the garden at rest
      const guestDone = pagesOf(cell.gate).every((path) => picturesOf(garden, "guest").some((p) => p.path === path)) && garden.stage === null;
      const allIn = behind.every((path) => mine.some((p) => p.path === path));
      if (guestDone && allIn && member?.signin !== "none") break;
      // Nothing taken: once the page has had its say and some time after
      if (guestDone && (answers.length || !page) && Date.now() - lastTake > 20000 && Date.now() - started > 45000 && member?.signin !== "ok") break;
      if (Date.now() - started > CELL_MS) break;
    }
    // Held: the person's tab stays open while the copy ages, then a browser of
    // its own opens a page with the copy the garden keeps now
    let held = null;
    if (cell.hold && page) {
      if (cell.closed) for (const open of page.context().pages()) await open.close().catch(() => {});
      await sleep(cell.hold);
      const now = memberOf(garden), kept = await savedState(root, now?.name ?? "member");
      let ok = false;
      if (kept) { const c = await page.context().browser().newContext({ storageState: kept }); const p = await c.newPage(); await p.goto(`${origin}/dashboard`, { waitUntil: "domcontentloaded" }).catch(() => {}); ok = await p.getByText(WELCOME).first().waitFor({ timeout: 8000 }).then(() => true, () => false); await c.close(); }
      const dated = (kept?.cookies ?? []).filter((x) => x.expires > 0).map((x) => x.expires * 1000), jwt = (kept?.cookies ?? []).find((x) => x.name === "__session")?.value?.split(".")[1];
      held = { signin: now?.signin ?? null, copyOpens: ok, ends: dated.length ? Math.min(...dated) - Date.now() : jwt ? JSON.parse(Buffer.from(jwt, "base64url").toString()).exp * 1000 - Date.now() : null };
    }
    const member = memberOf(garden), mine = picturesOf(garden, member?.name);
    const opened = mine.filter((p) => behind.includes(p.path) && openedOf(p) && welcomed(p)).map((p) => p.path).sort();
    // Counted in, but showing what a visitor is shown
    const falseIn = mine.filter((p) => behind.includes(p.path) && openedOf(p) && !welcomed(p)).map((p) => p.path).sort();
    let log = [];
    try { log = (await readFile(join(out, "signin", "log.jsonl"), "utf8")).trim().split("\n").filter(Boolean).slice(before).map((l) => JSON.parse(l)); } catch {}
    const visitor = picturesOf(garden, "guest").filter((p) => behind.includes(p.path) || p.path === "/401").map((p) => `${p.path} ${p.status}${p.landed ? ` to ${p.landed}` : ""}${p.waiting ? " waiting" : ""}`).sort();
    return { held, visitor, member: member?.name ?? null, signin: member?.signin ?? null, borrowed: !!member?.borrowed, opened, falseIn, answers, log: log.filter((l) => l.way === "browser" || l.way === "saved").map((l) => `${l.way} ${l.state} ${l.outcome}: ${l.why ?? ""}${l.pages?.length ? ` [${l.pages.map((p) => `${p.path}: ${p.why ?? "opened"}`).join("; ")}]` : ""}`.slice(0, 400)) };
  } finally { await proxy.close().catch(() => {}); }
}

async function runCell(cell, browser) {
  const root = await realpath(await mkdtemp(join(tmpdir(), "vibegarden-matrix-app-")));
  const out = await realpath(await mkdtemp(join(tmpdir(), "vibegarden-matrix-out-")));
  const app = await serveCell(cell);
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const began = Date.now();
  try {
    await writeCellApp(root, cell);
    const page = await context.newPage();
    const first = await grow({ root, out, origin: app.origin, page, cell });
    await context.close();
    // The garden again, with nothing offered: the copy kept from before is
    // judged afresh (A4) and its pages taken again
    const taken = first.borrowed && first.signin === "ok";
    const again = taken ? await grow({ root, out, origin: app.origin, cell }) : null;
    return { id: cell.id, kind: cell.kind, gate: cell.gate, control: cell.control ?? null, held: first.held, taken, opened: first.opened, falseIn: [...first.falseIn, ...(again?.falseIn ?? [])], visitor: first.visitor, signin: first.signin, kept: again ? again.borrowed && again.signin === "ok" && again.opened.length > 0 : null, keptOpened: again?.opened ?? null, answers: first.answers.map((a) => (a.took ? "took" : a.busy ? "busy" : a.retry ? "late" : a.off ? "off" : a.signedOut ? "signed out" : `no${a.status ? ` ${a.status}` : ""}`)), log: [...first.log, ...(again?.log ?? []).map((l) => `again ${l}`)], seconds: Math.round((Date.now() - began) / 1000) };
  } catch (error) {
    return { id: cell.id, kind: cell.kind, gate: cell.gate, control: cell.control ?? null, error: String(error?.message ?? error).split("\n")[0], seconds: Math.round((Date.now() - began) / 1000) };
  } finally {
    await context.close().catch(() => {});
    await app.close();
    await rm(root, { recursive: true, force: true, maxRetries: 10 }).catch(() => {});
    await rm(out, { recursive: true, force: true, maxRetries: 10 }).catch(() => {});
  }
}

// A cell's word: in (taken, no false page), refused (a control refused, as
// it must be), FALSE IN, or out
export const verdict = (r) => (r.error ? `error: ${r.error}` : r.falseIn?.length || (r.control && r.taken) ? "FALSE IN" : r.control ? "refused" : r.taken && r.opened.length && (!r.held || r.held.copyOpens) ? "in" : "out");

const browser = await chromium.launch();
const results = [];
const queue = [...cells];
await Promise.all(Array.from({ length: Math.max(1, atOnce) }, async () => {
  for (let cell = queue.shift(); cell; cell = queue.shift()) {
    const r = await runCell(cell, browser);
    results.push(r);
    console.log(`${verdict(r).padEnd(8)} ${r.id.padEnd(36)} opened ${r.opened?.join(" ") || "-"}; kept ${r.kept ?? "-"}; ${r.seconds} s; ${r.held ? `after the hold: sign-in ${r.held.signin}, the copy ${r.held.copyOpens ? "opens" : "does not open"} a page (its session ends in ${Math.round((r.held.ends ?? 0) / 1000)} s); ` : ""}${r.answers?.join(", ") ?? ""}${verdict(r) === "in" || verdict(r) === "refused" ? "" : `\n         member ${r.signin}; visitor ${r.visitor?.join(", ")}`}${r.log?.length ? `\n         ${r.log.join("\n         ")}` : ""}`);
  }
}));
await browser.close();
await rm(sessions, { recursive: true, force: true }).catch(() => {});
results.sort((a, b) => CELLS.findIndex((c) => c.id === a.id) - CELLS.findIndex((c) => c.id === b.id));
console.log(`\n| Cell | Kind | Gate | Taken | Opened | Kept | Verdict |\n|---|---|---|---|---|---|---|`);
for (const r of results) console.log(`| ${r.id} | ${KINDS[r.kind].stack} | ${r.control ? `control: ${r.control}` : GATES[r.gate]} | ${r.taken ?? "-"} | ${r.opened?.length ?? 0} of ${behindOf(r.gate).length} | ${r.kept ?? "-"} | ${verdict(r)} |`);
if (opt("json")) await writeFile(opt("json"), JSON.stringify({ src, at: new Date().toISOString(), results }, null, 2));
process.exitCode = results.some((r) => verdict(r) === "FALSE IN") ? 1 : 0;
