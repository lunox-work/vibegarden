// One app's whole run (test/apps/apps.test.mjs): its code written and
// committed, the command's summary, the app served and its live garden,
// the pictures, each sign-in through the same request the garden's Sign in
// button sends (the window headless, typed into as a person would), and
// then each journey's pages sorted by what the tree draws: opened, pending,
// fallen to the ground, or growing as a sapling by the trunk. The sorting is read from the viewer's
// own model, so the report says what a person sees.
//
// The run also times what a person waits for, from the moment the garden is
// started (report.timings, in milliseconds): the first page answering, the
// first tree with pages on the stream, the first changes listed, Visitor's
// pictures done, and the garden settled after every sign-in.
//
// Every check is a rule in the app's report (report.json in its folder under
// out/apps, or VIBEGARDEN_APPS_OUT), written whether the run passes or not;
// scripts/apps-report.mjs turns the reports into a table for CI.
// Spec: docs/specs/2026-12-13-apps-ci-design.md
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { launchBrowser } from "../../src/browser.mjs";
import { startProxy } from "../../src/host/proxy.mjs";
import { renderHtml } from "../../src/render.mjs";
import { openSignin } from "../../src/signin.mjs";
import { PICTURES_FILE, retryable, withParts } from "../../src/pictures.mjs";
import { roleLabel, roleUser } from "../../src/journeys.mjs";
import { tempFolder } from "../fixtures/folder.mjs";
import { typeSignin } from "./site.mjs";
import { oldShape } from "../fixtures/old-shape.mjs";

const BIN = fileURLToPath(new URL("../../bin/vibegarden.mjs", import.meta.url));
export const REPORTS = resolve(process.env.VIBEGARDEN_APPS_OUT ?? fileURLToPath(new URL("../../out/apps", import.meta.url)));
const QUIET_MS = 2500;
// A pass of pictures takes a few seconds a page, more on a busy machine
const passMs = (pages) => 60000 + pages * 10000;
// The sign-in window's wait, and the run's for the garden to say how it went
const SIGNIN_MS = 120000;

async function until(what, check, ms) {
  const end = Date.now() + ms;
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() > end) throw new Error(`Timed out waiting for ${what}`);
    await new Promise((done) => setTimeout(done, 200));
  }
}

// A journey's pictures have ended, however they went (role.filling.state):
// queued and taking are still on their way
const ENDED = ["done", "stopped", "needs-signin"];
const fillingOf = (graph, name) => graph?.roles?.find((r) => r.name === name)?.filling ?? null;
// The journeys still on their way, as "Member taking"
const underWay = (graph) => (graph?.roles ?? []).filter((r) => r.filling && !ENDED.includes(r.filling.state)).map((r) => `${roleLabel(r)} ${r.filling.state}`);

// The garden's snapshots as they come: the latest graph, stage, pictures
// under way, changes and sign-in, and when the last one came. times says
// how long after `began` each first came: the tree (a graph with pages; the
// shell has none), the changes (a list with something in it) and Visitor's
// pictures done
function watchGarden(garden, began = Date.now()) {
  const state = { graph: null, stage: undefined, picturing: null, changes: null, mend: null, at: Date.now(), times: { tree: null, changes: null, visitor: null } };
  const first = (key) => { state.times[key] ??= Date.now() - began; };
  const stop = new AbortController();
  (async () => {
    const response = await fetch(`${garden}/events`, { signal: stop.signal });
    const decoder = new TextDecoder();
    let buffer = "";
    for await (const chunk of response.body) {
      buffer += decoder.decode(chunk, { stream: true });
      let at;
      while ((at = buffer.indexOf("\n\n")) >= 0) {
        const event = buffer.slice(0, at);
        buffer = buffer.slice(at + 2);
        const data = event.split("\n").filter((l) => l.startsWith("data: ")).map((l) => l.slice(6)).join("\n");
        if (!data) continue;
        const s = JSON.parse(data);
        if (s.graph) state.graph = s.graph;
        if (s.changes) state.changes = s.changes;
        if (oldShape(s.graph).nodes?.some((n) => n.type === "page")) first("tree");
        if (s.changes?.list?.length) first("changes");
        if (fillingOf(s.graph, "guest")?.state === "done") first("visitor");
        if ("stage" in s) state.stage = s.stage;
        if ("picturing" in s) state.picturing = s.picturing;
        if (s.mend) state.mend = s.mend;
        // (the host's beat every few seconds says nothing new: it carries
        // the stage and the notice again, and its count)
        if (!("beat" in s)) state.at = Date.now();
      }
    }
  })().catch(() => {});
  return { state, close: () => stop.abort() };
}

const pagesOf = (graph, role) => oldShape(graph).nodes.filter((n) => n.type === "page" && n.role === role);
// Opened with the journey's own sign-in: a demo login's pages are drawn as
// observed too, but its evidence says demo, and it is never a sign-in
// (docs/sign-in-rules.md), so it opens nothing here
const realOpen = (p) => p.status === "observed" && !p.evidence?.some((e) => e.demo);
const shotOf = (p) => p.evidence?.find((e) => e.screenshot)?.screenshot ?? null;
// The garden has finished growing: no stage, no picture under way, every
// journey's pictures ended (done, stopped, or waiting for a sign-in),
// nothing new for a while, and what the caller waits for is there
const settled = (watch, ready) => () => {
  const s = watch.state;
  return s.graph && s.stage === null && !s.picturing && !underWay(s.graph).length && Date.now() - s.at > QUIET_MS && ready(s.graph) ? s.graph : null;
};

// Each journey's pages as the tree draws them, read from the viewer's
// model: on the ground (fallen, or a sapling, with everything under it), or
// on the tree, opened or pending
async function sortPages(browser, graph) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
  try {
    await page.setContent(renderHtml(graph, { testHooks: true }));
    await page.waitForFunction(() => !!window.vibegardenTest?.model);
    const journeys = {};
    for (const role of graph.roles) {
      journeys[role.name] = await page.evaluate((name) => {
        const T = window.vibegardenTest;
        T.setRole(name);
        const m = T.model;
        const groundOf = (n) => { for (let k = n; k; k = k.parent ? m.info.get(k.parent.id) : null) if (k.lie) return k; return null; };
        // A page only another journey has is pale wood in this view, not one of its pages
        return m.branches.filter((n) => !n.page.absent).map((n) => {
          const g = groundOf(n), p = n.page;
          return { path: p.path, label: p.label, place: g ? g.lie.kind : "tree", opened: p.status === "observed" && !p.evidence?.some((e) => e.demo), why: p.broken?.why ?? (g && g !== n ? "under" : null), reason: p.broken?.reason ?? p.reason ?? null, for: p.for ?? null };
        });
      }, role.name);
    }
    return journeys;
  } finally {
    await page.close();
  }
}

// A journey's pages in the expectation's shape, and with what the report
// says of each
function outcomeOf(pages, graph) {
  const by = (f) => pages.filter(f).sort((a, b) => a.path.localeCompare(b.path));
  const nameOf = (role) => roleUser(graph.roles.find((r) => r.name === role) ?? { name: role });
  const pending = by((p) => p.place === "tree" && !p.opened);
  const fallen = by((p) => p.place === "fallen");
  return {
    outcome: {
      opened: by((p) => p.place === "tree" && p.opened).map((p) => p.path),
      pending: pending.map((p) => p.path),
      fallen: Object.fromEntries(fallen.map((p) => [p.path, p.why ?? "under"])),
      sapling: by((p) => p.place === "sapling").map((p) => p.path),
    },
    pending: pending.map((p) => ({ path: p.path, why: p.for ? `For ${nameOf(p.for)} only` : p.reason ?? "Found in the code, never opened" })),
    fallen: fallen.map((p) => ({ path: p.path, why: p.why ?? "under", reason: p.reason })),
  };
}

const sortedOutcome = (o) => ({ opened: [...o.opened].sort(), pending: [...o.pending].sort(), fallen: Object.fromEntries(Object.entries(o.fallen).sort()), sapling: [...o.sapling].sort() });
// What differs between two outcomes, in words
function differences(want, got) {
  const lines = [];
  for (const key of ["opened", "pending", "sapling"]) {
    const missing = want[key].filter((p) => !got[key].includes(p)), extra = got[key].filter((p) => !want[key].includes(p));
    if (missing.length) lines.push(`${key}: expected ${missing.join(", ")}`);
    if (extra.length) lines.push(`${key}: also ${extra.join(", ")}`);
  }
  for (const path of new Set([...Object.keys(want.fallen), ...Object.keys(got.fallen)])) {
    if (want.fallen[path] !== got.fallen[path]) lines.push(`fallen ${path}: expected ${want.fallen[path] ?? "not fallen"}, got ${got.fallen[path] ?? "not fallen"}`);
  }
  return lines;
}

// Starts the app and its live garden: through the proxy a bare
// `vibegarden` keeps live, or inside the app's own Vite dev server
// Takes the garden's copy of a sign-in away from its own page, with the
// token the page carries: the garden has no button for it
function dropBorrowed(page, who) {
  return page.evaluate(async (who) => {
    const live = JSON.parse(/const LIVE = (.*);$/m.exec([...document.scripts].map((s) => s.textContent).join("\n"))[1]);
    await fetch(live.take.url + "drop", { method: "POST", headers: { "content-type": "application/json", [live.take.header]: live.take.token }, body: JSON.stringify({ who }) });
  }, who);
}

async function startGarden(t, app, root, out, hook) {
  if (app.host === "vite") {
    const { createServer } = await import("vite");
    const { default: vibegarden } = await import("../../src/host/vite.mjs");
    const server = await createServer({ root, configFile: false, logLevel: "silent", ...app.vite?.(root), plugins: [vibegarden({ out, openSignin: hook }), ...(app.vite?.(root).plugins ?? [])], server: { port: 0, host: "127.0.0.1", strictPort: false } });
    const began = Date.now();
    await server.listen();
    t.after(() => server.close());
    const origin = server.resolvedUrls.local[0].replace(/\/$/, "");
    return { origin, garden: `${origin}/vibegarden`, began };
  }
  const origin = await app.serve(t, root);
  // The garden starts here: the app is already answering
  const began = Date.now();
  const proxy = await startProxy({ dir: root, url: origin, port: 0, out, openSignin: hook });
  t.after(() => proxy.close());
  return { origin, garden: `${proxy.address}/vibegarden`, began };
}

export async function runApp(t, app) {
  const folder = join(REPORTS, app.name), out = join(folder, "garden");
  await rm(folder, { recursive: true, force: true });
  await mkdir(folder, { recursive: true });
  const started = Date.now();
  const report = { name: app.name, title: app.title, stack: app.stack, host: app.host, pages: 0, rules: [], journeys: {}, timings: { shell: null, shellPage: null, tree: null, changes: null, visitor: null, settled: null }, seconds: 0 };
  const rule = (name, ok, detail = null) => { report.rules.push({ name, ok: !!ok, detail }); return !!ok; };
  // Every page of every journey: an account's area is on its own journey alone
  const expectedPaths = [...new Set(Object.values(app.expected).flatMap((j) => Object.values(j).flatMap((v) => (Array.isArray(v) ? v : Object.keys(v)))))].sort();
  const sessions = await tempFolder(t, `${app.name}-sessions`);
  const was = process.env.VIBEGARDEN_SESSIONS;
  process.env.VIBEGARDEN_SESSIONS = sessions;
  t.after(() => { if (was === undefined) delete process.env.VIBEGARDEN_SESSIONS; else process.env.VIBEGARDEN_SESSIONS = was; });
  let browser = null, watch = null;
  try {
    // The app's code, committed
    const root = await tempFolder(t, app.name);
    await app.write(root);

    // The command: every page, from the code, and the journeys
    const { stdout } = await promisify(execFile)(process.execPath, [BIN, "--json", "--out", join(folder, "cli")], { cwd: root, env: { ...process.env, VIBEGARDEN_PICTURES: "0", NO_COLOR: "1" }, timeout: 60000 });
    const summary = JSON.parse(stdout);
    // A page in two journeys is one page
    const listed = [...new Set(summary.pages.map((p) => p.path ?? p))].sort();
    rule("The command reads the routes, not a guess", summary.guessed === false, summary.guessed ? "Pages guessed from paths in the code" : null);
    const missing = expectedPaths.filter((p) => !listed.includes(p)), extra = listed.filter((p) => !expectedPaths.includes(p));
    rule("The command lists every page", !missing.length && !extra.length, [missing.length && `missing ${missing.join(", ")}`, extra.length && `also ${extra.join(", ")}`].filter(Boolean).join("; ") || null);
    // The journeys from the code; a sign-in adds its own later
    const roles = summary.journeys.map((j) => j.name), fromCode = app.journeys ?? Object.keys(app.expected);
    rule("The command finds the journeys in the code", JSON.stringify(roles) === JSON.stringify(fromCode), roles.join(", "));
    report.pages = listed.length;
    const pass = passMs(listed.length);

    // The live garden, with sign-in windows the run types into
    const type = app.type ?? typeSignin;
    let windows = 0, typed = null;
    const hook = (options) => { windows++; return openSignin({ ...options, headless: true, waitMs: SIGNIN_MS, onPage: (page) => { type(page, typed ?? options.who).catch(() => {}); } }); };
    const { garden, began } = await startGarden(t, app, root, out, hook);
    watch = watchGarden(garden, began);
    t.after(() => watch.close());
    // The first page, asked for at once: it answers before the code is
    // read (the shell, a graph with no pages), or with the tree where the
    // scan was already over
    const firstPage = fetch(`${garden}/`).then(async (answer) => {
      const text = await answer.text();
      if (!answer.ok) return;
      report.timings.shell = Date.now() - began;
      report.timings.shellPage = /"shell":true/.test(text) ? "shell" : "tree";
    }, () => {});

    // The Visitor's pictures
    let graph = await until("the Visitor's pictures", settled(watch, (g) => pagesOf(g, "guest").some((p) => realOpen(p))), pass);
    rule("Pictures are taken as the Visitor", pagesOf(graph, "guest").some((p) => shotOf(p)));
    await firstPage;

    // The tree in a browser: drawn, a label for every page, no errors
    browser = await launchBrowser();
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(`${garden}/`);
    // A page's button, whether its label shows on the tree or, for a page
    // on a sapling past its first, once the sapling is up close. Not one
    // for someone else's page, which keeps its place unseen
    const own = '.pt:not([data-id^="absent:"])';
    const labels = await page.waitForFunction(([n, own]) => document.querySelectorAll(own).length === n && document.querySelectorAll(own).length, [pagesOf(graph, "guest").length, own], { timeout: 30000 }).then((h) => h.jsonValue(), () => null);
    const drawn = await page.evaluate(() => {
      const c = document.getElementById("tree");
      if (!c?.width || !c?.height) return 0;
      const data = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
      let ink = 0;
      for (let i = 3; i < data.length; i += 64) if (data[i]) ink++;
      return ink;
    }).catch(() => 0);
    rule("The tree is drawn, a label for every page", labels && drawn > 100, labels ? null : `labels ${await page.locator(own).count()} of ${pagesOf(graph, "guest").length}`);

    // Each sign-in, as the card's Sign in button sends it
    const html = await (await fetch(`${garden}/`)).text();
    const token = /"mend":\{"url":"[^"]+","token":"([0-9a-f]+)"/.exec(html)?.[1];
    // An app with the garden at its own address: the person, signed in to
    // it in their own browser, opens the garden and does nothing else
    // (src/host/take.mjs). The sign-in window is then not asked for
    const taken = new Set();
    if (app.borrows) {
      const { who, path } = app.borrows, name = roleLabel({ name: who });
      const own = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      try {
        const mine = await own.newPage();
        await mine.goto(new URL(path, garden).href);
        await type(mine, who);
        await mine.waitForURL((u) => new URL(u).pathname === path, { timeout: 20000 }).catch(() => {});
        await mine.goto(`${garden}/`);
        const journey = (g) => g.roles.find((r) => r.name === who);
        graph = await until(`${name}'s pictures from the browser's own sign-in`, settled(watch, (g) => journey(g)?.borrowed === true && pagesOf(g, who).some((p) => p.path === path && realOpen(p))), pass + 30000).catch(() => watch.state.graph);
        if (rule(`${name}'s sign-in is taken from the browser with no click`, journey(graph)?.borrowed === true && journey(graph).signin === "ok", journey(graph) ? `signin ${journey(graph).signin}` : `no ${name} journey`)) taken.add(who);
        rule(`${path} is pictured as ${name}`, !!shotOf(pagesOf(graph, who).find((p) => p.path === path) ?? {}));
        // The other way in: taking is turned off (the host's drop, as the
        // page would ask it), and a browser that isn't signed in signs in
        // from the tape, in the app's own sign-in over the garden
        // (src/viewer/sheet.js). No window opens
        if (app.sheets && taken.has(who)) {
          await dropBorrowed(mine, who);
          await until(`${name}'s tape back`, () => (journey(watch.state.graph ?? {})?.signin === "none" ? true : null), 30000).catch(() => {});
          await own.close().catch(() => {});
          const fresh = await browser.newContext({ viewport: { width: 1440, height: 900 } });
          try {
            const theirs = await fresh.newPage();
            await theirs.goto(`${garden}/`);
            // Past a phone the journey is chosen from the app's menu in the bar
            // ("See the app as"), once the garden lists it
            for (const end = Date.now() + 30000; ;) {
              await theirs.locator("#appMenuToggle").click();
              const row = theirs.locator(`#appMenu [data-role="${who}"]`);
              if (await row.count()) { await row.first().click(); break; }
              await theirs.keyboard.press("Escape");
              if (Date.now() > end) throw new Error(`${who} never in the app's menu`);
              await theirs.waitForTimeout(500);
            }
            await theirs.locator(`.tape[data-role="${who}"] .tape-go`).click({ timeout: 30000 });
            const sheet = theirs.locator(".sheet");
            const frame = await (await theirs.locator(".sheet-frame").elementHandle({ timeout: 15000 })).contentFrame();
            await type(frame, who);
            const closed = await sheet.waitFor({ state: "detached", timeout: 30000 }).then(() => true, () => false);
            graph = await until(`${name}'s pictures from a sign-in over the garden`, settled(watch, (g) => journey(g)?.borrowed === true && journey(g).signin === "ok"), pass + 30000).catch(() => watch.state.graph);
            if (!rule(`${name} signs in over the garden, with no window and no tab`, closed && journey(graph)?.signin === "ok" && windows === 0 && fresh.pages().length === 1, !closed ? "the sign-in stayed open" : windows ? "a window opened" : `signin ${journey(graph)?.signin}`)) taken.delete(who);
          } finally { await fresh.close().catch(() => {}); }
        }
      } finally { await own.close().catch(() => {}); }
    }
    const kept = () => { try { return JSON.parse(readFileSync(join(out, PICTURES_FILE), "utf8")).pages; } catch { return []; } };
    // Each kind of user's pages drawn before anyone signs in, where the app
    // lets that user see them; still no page is said to have opened
    if (app.sketches) {
      const drawn = () => Object.fromEntries(Object.keys(app.sketches).map((who) => [who, kept().filter((p) => p.role === who && p.status === "sketch" && p.screenshot).map((p) => p.path).sort()]));
      await until("the sketches", settled(watch, () => JSON.stringify(drawn()) === JSON.stringify(app.sketches)), pass).catch(() => {});
      const got = drawn();
      for (const [who, want] of Object.entries(app.sketches)) rule(`${roleUser({ name: who })}'s pages are drawn with nobody signed in`, JSON.stringify(got[who]) === JSON.stringify(want) && !pagesOf(watch.state.graph, who).some((p) => realOpen(p)), `drew ${got[who].join(", ") || "none"}`);
    }
    // as: somebody else's account typed in, which is kept for that user; its
    // pictures are then waited for at opens
    for (const { who: user, as = null, path: from, opens = null } of app.signins) {
      if (taken.has(user)) continue;
      if (as) {
        typed = as;
        await fetch(`${garden}/mend/signin`, { method: "POST", headers: { "content-type": "application/json", "x-vibegarden-mend": token }, body: JSON.stringify({ who: user, path: from }) });
        const ended = await until(`${as}'s sign-in`, () => (watch.state.mend?.who === user && watch.state.mend.state !== "waiting" ? watch.state.mend : null), SIGNIN_MS + 30000).catch((e) => ({ message: e.message }));
        typed = null;
        rule(`${roleUser({ name: as })}'s account in ${roleUser({ name: user })}'s window is kept for ${roleUser({ name: as })}`, ended.is === as, ended.message ?? `said ${ended.is ?? "nothing of whose it is"}`);
        graph = await until(`${as}'s pictures`, settled(watch, (g) => pagesOf(g, as).some((p) => p.path === opens && realOpen(p))), pass).catch(() => watch.state.graph);
        rule(`${opens} is pictured as ${roleUser({ name: as })}, and nothing as ${roleUser({ name: user })}`, !!shotOf(pagesOf(graph, as).find((p) => p.path === opens) ?? {}) && !pagesOf(graph, user).some((p) => realOpen(p)));
        continue;
      }
      const who = user, path = from, name = roleLabel({ name: who });
      // One sign-in at a time: the last one has finished, however it went
      await until("the last sign-in to finish", () => watch.state.mend?.state !== "waiting", SIGNIN_MS + 30000).catch(() => {});
      const before = watch.state.mend;
      const asked = await fetch(`${garden}/mend/signin`, { method: "POST", headers: { "content-type": "application/json", "x-vibegarden-mend": token }, body: JSON.stringify({ who, path }) });
      if (!rule(`Signs in as ${name} from ${path}`, asked.status === 202, asked.status === 202 ? null : `the host answered ${asked.status}`)) continue;
      const mend = await until(`${name}'s sign-in`, () => (watch.state.mend !== before && watch.state.mend?.who === who && watch.state.mend.state !== "waiting" ? watch.state.mend : null), SIGNIN_MS + 30000).catch((e) => ({ state: "failed", message: e.message }));
      if (!rule(`Signed in as ${name}, and ${path} opens with it`, mend.state === "done" && mend.opens === true, mend.message ?? (mend.opens === false ? `${path} didn't open with the sign-in` : null))) continue;
      graph = await until(`${name}'s pictures`, settled(watch, (g) => pagesOf(g, who).some((p) => p.path === path && realOpen(p))), pass).catch(() => watch.state.graph);
      rule(`${path} is pictured as ${name}`, !!shotOf(pagesOf(graph, who).find((p) => p.path === path) ?? {}));
    }
    // Settled once no picture waits for another try (a page that failed for
    // what may pass is tried three times, 15 s apart, before it falls)
    const tryingAgain = () => { try { return JSON.parse(readFileSync(join(out, PICTURES_FILE), "utf8")).pages.some(retryable); } catch { return false; } };
    const rested = await until("the garden to settle", settled(watch, () => !tryingAgain()), 120000).catch(() => null);
    if (rested) report.timings.settled = Date.now() - began;
    graph = rested ?? watch.state.graph;
    const s = watch.state;
    rule("The garden settles, every journey's pictures ended", rested, [s.stage && `stage “${s.stage}”`, s.picturing && "pictures under way", ...underWay(s.graph), tryingAgain() && "a picture waits for another try"].filter(Boolean).join("; ") || null);
    for (const { who, path, text } of app.says ?? []) { const p = kept().find((x) => x.role === who && x.path === path && x.status === "captured"); rule(`${path} as ${roleUser({ name: who })} says “${text}”`, p?.summary?.includes(text), p?.summary ?? "no picture"); }
    rule("No errors in the garden's page", !errors.length, errors.join("; ") || null);

    // Every picture is there to see
    const shots = oldShape(graph).nodes.filter((n) => n.type === "page" && shotOf(n));
    const bad = [];
    for (const p of shots) {
      const answer = await fetch(`${garden}/media/${shotOf(p)}`);
      const size = answer.ok ? (await answer.arrayBuffer()).byteLength : 0;
      if (!answer.ok || !/^image\//.test(answer.headers.get("content-type") ?? "") || size < 2000) bad.push(`${p.role} ${p.path}`);
    }
    rule("Every opened page's picture is served", shots.length && !bad.length, bad.length ? `no picture for ${bad.join(", ")}` : `${shots.length} pictures`);

    // Each journey as the tree draws it, against what the app expects, in a
    // browser of its own
    await browser.close().catch(() => {});
    browser = await launchBrowser();
    const sorted = await sortPages(browser, graph);
    for (const role of graph.roles) {
      const { outcome, pending, fallen } = outcomeOf(sorted[role.name] ?? [], graph);
      const want = app.expected[role.name];
      const diff = want ? differences(sortedOutcome(want), sortedOutcome(outcome)) : ["a journey the app doesn't expect"];
      report.journeys[role.name] = { label: role.label ?? roleLabel(role), ...outcome, pendingWhy: pending, fallenWhy: fallen, as: diff.length ? "differs" : "expected", differences: diff };
      rule(`${role.label ?? roleLabel(role)}: pages as expected`, !diff.length, diff.join("; ") || null);
    }
    for (const name of Object.keys(app.expected)) if (!report.journeys[name]) rule(`${roleLabel({ name })}: pages as expected`, false, "no such journey in the garden");

    // A saved garden to look at, beside its pictures
    await writeFile(join(out, "garden.html"), renderHtml(await withParts(graph, out)));
  } catch (error) {
    rule("The run finishes", false, String(error?.message ?? error).split("\n")[0]);
  } finally {
    if (watch) Object.assign(report.timings, watch.state.times);
    const untimed = Object.entries(report.timings).filter(([, v]) => v === null).map(([k]) => k);
    rule("The first page, the tree, the changes, Visitor's pictures and the settled garden are timed", !untimed.length, untimed.length ? `never came: ${untimed.join(", ")}` : null);
    watch?.close();
    await browser?.close().catch(() => {});
    report.seconds = Math.round((Date.now() - started) / 1000);
    await writeFile(join(folder, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
  }
  const failed = report.rules.filter((r) => !r.ok);
  assert.deepEqual(failed, [], `${app.title}: ${failed.map((r) => `${r.name}${r.detail ? ` (${r.detail})` : ""}`).join("; ")}`);
}
