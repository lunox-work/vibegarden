// The viewer in a real browser: the sitemap drawn as a tree, a page opened
// on its picture, the journeys, search, night mode, a live garden
// growing, and when each page's code last changed. (The viewer's tests of
// leaves, the replay player, the end-on view and the tube map are set aside
// in stash/test/render.test.mjs)
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import zlib from "node:zlib";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { launchBrowser as launch } from "../src/browser.mjs";
import { renderHtml } from "../src/render.mjs";
import { sampleGraph, withBackendChanges, withChanges, withNursery } from "./fixtures/sample-graph.mjs";

// The ordinary tree whatever the date: Christmas has its own tests (festive.test.mjs)
process.env.VIBEGARDEN_CHRISTMAS ??= "0";
process.env.VIBEGARDEN_LUNAR_NEW_YEAR ??= "0";

// ---------- Helpers -----------------------------------------------------------------------------
const pagesOf = (graph, role) => graph.nodes.filter((n) => n.type === "page" && (!role || n.role === role));
const pageCount = (graph) => new Set(pagesOf(graph).map((n) => n.path)).size;

async function newPage(t, options = {}) {
  const browser = await launch();
  t.after(() => browser.close());
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, ...options });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  return { context, page, errors };
}
// The tree has grown and its page points are shown.
const grown = (page) => page.waitForFunction(() => document.querySelectorAll(".pt").length && [...document.querySelectorAll(".pt")].every((b) => b.style.opacity === ""), null, { timeout: 30000 });
const heading = (page, text) => page.waitForFunction((t) => document.getElementById("replayTitle").textContent === t, text, { timeout: 3000 });
// Past a phone the users are in the app's menu, in the bar, a row each and
// under the one in front a row for each of their states (shell.js); on a
// phone, the Person and State pickers in the trail (selection.js)
const personPick = (page) => page.getByRole("combobox", { name: "Person", exact: true });
const statePick = (page) => page.getByRole("combobox", { name: "State", exact: true });
async function inMenu(page, read) {
  await page.evaluate(() => document.getElementById("appMenu").showPopover());
  try { return await read(page.locator("#appMenu")); }
  finally { await page.evaluate(() => document.getElementById("appMenu").hidePopover()); }
}
// Who is chosen and who can be, from whichever the screen shows: the person
// (by their first journey) with the people's names, and the state with the
// person's states (null and [] for one with a single journey)
async function journeyChoice(page) {
  if (await personPick(page).isVisible()) {
    const state = statePick(page), states = await state.count();
    return {
      person: await personPick(page).inputValue(), people: await personPick(page).locator("option").allTextContents(),
      state: states ? await state.inputValue() : null, states: states ? await state.locator("option").allTextContents() : [],
    };
  }
  return inMenu(page, async (menu) => {
    const at = await menu.locator(".app-menu-user").evaluateAll((rows) => rows.findIndex((r) => r.hasAttribute("aria-current")));
    const states = await menu.locator(".app-menu-state .app-menu-who").allTextContents();
    return {
      // Without the test hooks (a saved file), the journey the person's row opens
      person: await page.evaluate((i) => (typeof vibegardenTest === "undefined" ? null : vibegardenTest.garden?.people[i]?.roles[0] ?? null), at)
        ?? await menu.locator(".app-menu-user[aria-current]").getAttribute("data-role"),
      people: await menu.locator(".app-menu-user .app-menu-who").allTextContents(),
      state: states.length ? await menu.locator(".app-menu-state[aria-current]").getAttribute("data-role") : null, states,
    };
  });
}
async function pickJourney(page, name) {
  if (await personPick(page).isVisible()) {
    const state = statePick(page);
    const selector = await state.locator(`option[value="${name}"]`).count() ? state : personPick(page);
    await selector.selectOption(name);
    await selector.blur();
  } else {
    // The row that opens it; else its person's first, whose states then show
    for (let tries = 0; tries < 2 && !(await page.evaluate((n) => vibegardenTest.role === n, name)); tries++) {
      const was = await page.evaluate(() => vibegardenTest.role);
      await page.locator("#appMenuToggle").click();
      const row = page.locator(`#appMenu button[data-role="${name}"]`);
      if (await row.count()) await row.click();
      else await page.locator("#appMenu .app-menu-user").nth(await page.evaluate((n) => vibegardenTest.garden.people.findIndex((p) => p.roles.includes(n)), name)).click();
      await page.waitForFunction((w) => vibegardenTest.role !== w, was, { timeout: 10000 });
    }
  }
  // With a group of pages open its plot closes first (2 s), then the tree
  // changes shape (0.5 s); a busy machine's slow frames come on top
  await page.waitForFunction((n) => vibegardenTest.role === n && !vibegardenTest.reshaping, name, { timeout: 10000 });
}
// Back to the sitemap from an open page or group of pages: the arrow at the
// far left, on every size
const toSitemap = (page) => page.getByRole("button", { name: "Back to the sitemap" }).click();
async function fillSearch(page, value) {
  const trigger = page.locator("#searchTrigger");
  if (await trigger.isVisible()) await trigger.click();
  await page.locator("#search").fill(value);
}

const modeIs = (page, m) => page.waitForFunction((m) => document.querySelector(".app").dataset.mode === m, m, { timeout: 3000 });
// A page on the tree: one press opens it
async function openPage(page, label) {
  await page.locator(`.pt[aria-label^="${label},"]`).dispatchEvent("click");
  await heading(page, label);
  await modeIs(page, "replay");
}
// A page picked by its exact name through search, the way a person finds
// one, from the tree or beside an open page; the viewer empties the field
// after, so nothing stays set back
async function pick(page, label) {
  await fillSearch(page, label);
  // A result's name is its first span, the letters found marked inside it
  const exact = new RegExp(`^${label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`);
  const row = page.locator("#results [role=option]").filter({ has: page.locator("span", { hasText: exact }) }).first();
  await row.waitFor({ state: "attached", timeout: 3000 });
  await row.dispatchEvent("pointerdown");
}
// A page's node, in page coordinates
const nodeOf = (page, label) => page.evaluate((label) => {
  const n = vibegardenTest.model.branches.find((b) => b.page.label === label);
  const p = vibegardenTest.nodeOnScreen(n), r = document.getElementById("stage").getBoundingClientRect();
  return { x: p.x + r.left, y: p.y + r.top, id: n.page.id, shot: n.page.evidence.find((e) => e.screenshot)?.screenshot ?? null };
}, label);

// Each test has a browser and folders of its own, so a few run at once: the
// file is the suite's longest by far. More at once starve each other's
// animations past their waits. The tests below stay at the file's margin
describe("the viewer", { concurrency: 4 }, () => {

// ---------- The page ----------------------------------------------------------------------------
test("rendered page inlines its viewer and escapes the data", () => {
  const graph = sampleGraph();
  graph.nodes[0].label = "</script><script>alert(1)</script>";
  const html = renderHtml(graph);
  assert.match(html, /Sitemap of the app, drawn as a tree/);
  assert.equal((html.match(/<\/script>/g) || []).length, 3, "only the theme, data and viewer tags close");
  assert.ok(!html.includes("<script>alert(1)"));
  assert.equal((html.match(/@font-face\{font-family:"Overpass";[^}]*src:url\(data:font\/woff2;base64,/g) || []).length, 2, "Overpass, upright and italic, inlined");
  assert.doesNotMatch(html, /Georgia/, "one typeface");
});

// The viewer is joined from parts, and another session may be editing them:
// the joined script, test hooks or not, must still parse
test("the joined viewer script parses", () => {
  for (const testHooks of [false, true]) {
    const script = renderHtml(sampleGraph(), { testHooks }).match(/<script>((?:(?!<script>)[\s\S])*)<\/script>\s*<\/body>/)[1];
    assert.doesNotThrow(() => new Function(script), `the viewer script parses${testHooks ? " with test hooks" : ""}`);
  }
});
test("the tree draws; a page opens from the tree and search; journeys switch", async (t) => {
  const graph = sampleGraph();
  const { page, errors } = await newPage(t, { reducedMotion: "reduce" });
  await page.setContent(renderHtml(graph, { testHooks: true }));
  await grown(page);
  // Every page of the opening journey is a point on the tree, and the tree
  // is all there is: no Sitemap drawer, no list beside it
  const member = pagesOf(graph, "member");
  assert.equal(await page.locator(".pt").count(), member.length);
  assert.equal(await page.locator("#pagesPanel, #outline").count(), 0);
  assert.equal(await page.getByRole("button", { name: "Sitemap", exact: true }).count(), 0);
  assert.equal(await page.locator("#headLine").textContent(), "", "no count of pages");
  // A page the browser opened is named by its label and address; a pending one says why
  assert.equal(await page.locator('.pt[aria-label^="Pricing,"]').getAttribute("aria-label"), "Pricing, /pricing");
  assert.equal(await page.locator('.pt[aria-label^="Enterprise,"]').getAttribute("aria-label"), "Enterprise, /pricing/enterprise, Pending, found in the code, never opened");
  assert.equal(await page.locator('.pt[aria-label^="Billing,"]').getAttribute("aria-label"), "Billing, /dashboard/billing, Pending, couldn’t get in");

  // Picked in search: the page opens over the tree, named in the title bar, with its address
  await pick(page, "Pricing");
  await modeIs(page, "replay");
  assert.equal(await page.locator("#search").inputValue(), "", "the search is done with: the tree isn't left dimmed for it");
  assert.equal(await page.locator("#replayTitle").textContent(), "Pricing");
  // The address bar shows the page's path, its whole address in its tooltip
  assert.equal(await page.locator("#url").textContent(), "/pricing");
  assert.equal(await page.locator("#url").getAttribute("title"), "localhost:5175/pricing");
  assert.equal(await page.locator("#stage").evaluate((s) => s.inert), true, "the tree is out of reach under an open page");
  assert.equal(await page.locator("#replayPending").isVisible(), false, "nothing said of a page that opened");
  // Nothing beside it: no Details, and the page takes the window to its edge
  assert.equal(await page.getByRole("button", { name: "Details" }).count(), 0);
  assert.ok(await page.locator("#replay").evaluate((r) => innerWidth - r.getBoundingClientRect().right <= 16), "the page takes the width");
  // A pending page says why and what to do next
  await pick(page, "Enterprise");
  await heading(page, "Enterprise");
  assert.equal(await page.locator("#view .noshot .next").textContent(), "Next: Sign in once with vibegarden signin member: the garden then pictures this journey's pages.");
  assert.equal(await page.locator("#view .noshot p").first().textContent(), "Pending: found in the code, never opened.");
  await pick(page, "Billing");
  await heading(page, "Billing");
  assert.equal(await page.locator("#replayPending").textContent(), "Pending, couldn’t get in");
  assert.equal(await page.locator("#view .noshot .next").textContent(), "Next: Ask your agent which account can open it, or sign in again with vibegarden signin member.");
  // Back to the sitemap: the arrow, then the tree button
  await toSitemap(page);
  await modeIs(page, "tree");
  await page.waitForFunction(() => !document.getElementById("stage").inert, null, { timeout: 3000 });

  // From the tree: a press on a page's point
  await openPage(page, "Dashboard");
  assert.equal(await page.locator("#replayTitle").textContent(), "Dashboard");
  await page.locator("#back").click();
  await modeIs(page, "tree");

  // Search finds pages by name and by address, and opens the one picked
  await fillSearch(page, "invoic");
  await page.locator("#results li").first().waitFor();
  assert.deepEqual(await page.locator("#results li").evaluateAll((ls) => ls.map((l) => l.textContent.includes("Invoices"))), [true]);
  await fillSearch(page, "/docs");
  await page.waitForFunction(() => document.querySelectorAll("#results li").length === 3, null, { timeout: 3000 });
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await modeIs(page, "replay");
  assert.match(await page.locator("#replayTitle").textContent(), /^(Docs|Quickstart|API reference)$/);
  await toSitemap(page);
  await modeIs(page, "tree");
  await fillSearch(page, "");

  // Visitor's tree, from the garden: a visitor is sent to sign in on the signed-in pages
  await pickJourney(page, "guest");
  await page.waitForFunction(() => vibegardenTest.model.pages.every((p) => p.role === "guest"), null, { timeout: 3000 });
  assert.equal(await page.locator('.pt[aria-label^="Dashboard,"]').getAttribute("aria-label"), "Dashboard, /dashboard, Pending, couldn’t get in");
  await pick(page, "Dashboard");
  await heading(page, "Dashboard");
  assert.equal(await page.locator("#view .noshot .next").textContent(), "Next: Visitors are sent to sign in here. Switch to a signed-in journey to see it.");
  assert.equal(await page.locator("#headLine").textContent(), "", "no count of pages");
  assert.deepEqual(errors, []);
});

// Decision: docs/architecture.md (one tree with a person round it for each user)
test("the viewer opens on an interactive journey and switches directly between journeys", async (t) => {
  const graph = sampleGraph({ roles: ["guest", "member", "owner", "admin"] });
  graph.nodes = graph.nodes.filter((n) => !(n.role === "guest" && n.path === "/dashboard/team"));
  for (const width of [1440, 1000, 390]) {
    const { page, errors } = await newPage(t, { viewport: { width, height: 900 }, reducedMotion: "reduce" });
    await page.setContent(renderHtml(graph, { testHooks: true }));
    await grown(page);
    // The users and their states: in the app's menu past a phone, in the trail's pickers on one
    const picker = await personPick(page).isVisible();
    let chosen = await journeyChoice(page);
    assert.equal(chosen.person, "guest");
    assert.deepEqual(chosen.people, ["Visitor", "Member", "Admin"]);
    assert.deepEqual(chosen.states, []);
    assert.equal(await page.locator("#points").evaluate((p) => getComputedStyle(p).visibility), "visible");
    const start = await page.evaluate(() => {
      const T = vibegardenTest, n = T.model.root, at = T.nodeOnScreen(n);
      return { fit: T.cam.k === T.fitView().k, node: T.nodeAt(at.x, at.y)?.page.id, home: n.page.id, whole: T.model.whole };
    });
    assert.deepEqual(start, { fit: true, node: start.home, home: start.home, whole: true });
    assert.equal(await page.locator('.pt[aria-label^="Team,"]:visible').count(), 0);
    await pickJourney(page, "member");
    assert.equal(await page.locator('.pt[aria-label^="Team,"]').count(), 1);
    assert.deepEqual((await journeyChoice(page)).states, ["Signed in", "Owner"]);
    await pickJourney(page, "owner");
    await page.keyboard.press("Escape");
    await page.keyboard.press("f");
    chosen = await journeyChoice(page);
    assert.equal(chosen.person, "member");
    assert.equal(chosen.state, "owner");
    await pickJourney(page, "admin");
    assert.deepEqual((await journeyChoice(page)).states, []);
    // Member again, by the person: their last state comes back
    if (picker) {
      await personPick(page).focus();
      await personPick(page).selectOption("member");
    } else {
      await page.locator("#appMenuToggle").click();
      await page.locator("#appMenu .app-menu-user").nth(1).click();
    }
    await page.waitForFunction(() => vibegardenTest.role === "owner", null, { timeout: 10000 });
    assert.equal((await journeyChoice(page)).state, "owner", "a person remembers their last state");
    if (picker) assert.equal(await personPick(page).evaluate((p) => document.activeElement === p), true);
    assert.equal(await page.locator(".sign.person").count(), 3);
    assert.deepEqual(errors, []);
  }
});

// Someone who needs a sign-in stands greyed out under a padlock: their plank
// asks for the sign-in, a click on them shakes the padlock and asks, and
// once the sign-in gets in their colour comes back
test("a person who needs a sign-in is locked: greyed, a padlock, a plank and a click that ask for the sign-in, unlocked once it gets in", async (t) => {
  const { page, errors } = await newPage(t, { reducedMotion: "reduce" });
  const asked = [];
  await page.route("http://garden.test/vibegarden/mend/*", async (route) => {
    const r = route.request(), cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "content-type, x-vibegarden-mend" };
    if (r.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    asked.push({ action: r.url().split("/").pop(), body: JSON.parse(r.postData()) });
    await route.fulfill({ status: 202, contentType: "application/json", headers: cors, body: '{"ok":true}' });
  });
  const live = { mend: { url: "http://garden.test/vibegarden/mend/", token: "tok", header: "x-vibegarden-mend" } };
  const graph = sampleGraph({ roles: ["guest", "member", "admin"], needs: { admin: "none" } });
  await page.setContent(renderHtml(graph, { testHooks: true, live }));
  await grown(page);
  const admin = page.locator('.sign.person[data-user="Admin"]');
  assert.deepEqual(await admin.evaluate((b) => [b.classList.contains("locked"), b.querySelector(".sign-state").textContent, b.getAttribute("aria-label"), b.title]), [true, "Sign in", "Admin: sign in to see the app as Admin", "Sign in to see the app as Admin"]);
  assert.deepEqual(await page.evaluate(() => vibegardenTest.garden.people.map((p) => [p.user, p.locked])), [["Visitor", false], ["Member", false], ["Admin", true]]);
  // Its sign-in prompt is shown when its journey opens.
  assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll(".tape")].map((b) => [b.dataset.role, b.hidden])), [["admin", true]]);
  // A click on the person opens the journey and asks for sign-in.
  const at = await page.evaluate(() => {
    const T = vibegardenTest, g = T.garden, admin = g.people.find((p) => p.user === "Admin");
    const foot = T.ringAt(admin.a, admin.r), point = T.toScreen(foot.x, foot.y + g.h * 0.5);
    const stage = document.getElementById("stage").getBoundingClientRect();
    return { x: point.x + stage.left, y: point.y + stage.top, user: T.personAt(point.x, point.y)?.user };
  });
  assert.equal(at.user, "Admin");
  await page.mouse.click(at.x, at.y);
  for (let i = 0; i < 50 && !asked.length; i++) await page.waitForTimeout(20);
  assert.equal(asked[0]?.action, "signin");
  assert.equal(asked[0]?.body.who, "admin");
  const asked0 = asked[0].body.path;
  assert.deepEqual(await page.evaluate(() => [vibegardenTest.role, vibegardenTest.garden.people.find((p) => p.user === "Admin").shakeT0 > 0]), ["admin", true], "the padlock shakes in the active journey");
  // Signed in: the person unlocks and, having been asked, their view opens
  await page.evaluate(({ g, path }) => vibegardenTest.receive({ graph: g, mend: { who: "admin", path, state: "done", opens: true, message: null } }), { g: sampleGraph({ roles: ["guest", "member", "admin"] }), path: asked0 });
  await page.waitForFunction(() => !vibegardenTest.garden.people.find((p) => p.user === "Admin").locked, null, { timeout: 3000 });
  assert.equal(await admin.evaluate((b) => b.classList.contains("locked")), false);
  assert.equal(await page.locator(".tape").count(), 0, "no ask once it is signed in");
  await page.waitForFunction(() => vibegardenTest.role === "admin", null, { timeout: 3000 });
  assert.deepEqual(errors, []);
});

test("a page opened or searched for while the tree still moves into a live garden's new shape draws without an error", async (t) => {
  for (const how of ["open", "search"]) {
    const { page, errors } = await newPage(t);
    const graph = sampleGraph();
    await page.setContent(renderHtml(graph, { testHooks: true }));
    await grown(page);
    // Grown in full (GROW_MS): a tree still growing carries on as the next
    await page.waitForTimeout(1600);
    // A snapshot without the Post page under Blog, which keeps the labels,
    // and at once, before the tree has landed
    const next = { ...graph, nodes: graph.nodes.filter((n) => n.path !== "/blog/:slug") };
    const during = await page.evaluate(async ({ how, next }) => {
      const T = vibegardenTest, frame = () => new Promise(requestAnimationFrame);
      T.applyGraph(next);
      await frame();
      if (how === "open") document.querySelector('.pt[aria-label^="Blog,"]').click();
      else { const s = document.getElementById("search"); s.value = "blog"; s.dispatchEvent(new Event("input")); }
      let frames = 0;
      while (T.reshaping && frames < 5) { await frame(); frames++; }
      return frames;
    }, { how, next });
    assert.ok(during >= 2, `the tree was still moving (${how}, ${during} frames)`);
    await page.waitForFunction(() => !vibegardenTest.reshaping, null, { timeout: 5000 });
    await page.waitForTimeout(100);
    assert.deepEqual(errors, [], how);
  }
});

test("#open=<node id> opens that page, in its own journey, from a saved file and on a hash change; an unknown id changes nothing; the open page stays in the address", async (t) => {
  const graph = sampleGraph();
  const dir = await mkdtemp(join(tmpdir(), "vibegarden-open-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, "index.html");
  await writeFile(file, renderHtml(graph));
  const url = pathToFileURL(file).href;
  const { page, errors } = await newPage(t);
  // A page in a journey the viewer doesn't open on
  await page.goto(`${url}#open=${encodeURIComponent("p:guest:/pricing")}`);
  await modeIs(page, "replay");
  assert.equal(await page.locator("#replayTitle").textContent(), "Pricing");
  assert.equal((await journeyChoice(page)).person, "guest");
  // An id the graph doesn't have leaves the tree as it is (a fresh load,
  // not a hash change on the same page)
  await page.goto("about:blank");
  await page.goto(`${url}#open=${encodeURIComponent("p:guest:/no-such-page")}`);
  await grown(page);
  assert.equal(await page.locator(".app").getAttribute("data-mode"), "tree");
  // A hash set while the page is open opens it too
  await page.evaluate((id) => { location.hash = "open=" + encodeURIComponent(id); }, "p:member:/blog");
  await modeIs(page, "replay");
  assert.equal(await page.locator("#replayTitle").textContent(), "Blog");
  // The open page stays in the address, so a reload opens it again; back on
  // the tree, the address names its journey
  await toSitemap(page);
  await modeIs(page, "tree");
  assert.equal(await page.evaluate(() => location.hash), "#tree=member");
  await pick(page, "Blog");
  await modeIs(page, "replay");
  assert.equal(await page.evaluate(() => decodeURIComponent(location.hash)), "#open=p:member:/blog");
  await page.reload();
  await modeIs(page, "replay");
  assert.equal(await page.locator("#replayTitle").textContent(), "Blog");
  // A page in another journey opens without the address ever losing it:
  // the switch of journey on the way doesn't clear it for a moment, where a
  // reload or a copied address would land on the bare tree
  await page.evaluate(() => {
    window.__addresses = [];
    for (const how of ["replaceState", "pushState"]) {
      const was = history[how];
      history[how] = function (...a) { window.__addresses.push(String(a[2])); return was.apply(this, a); };
    }
  });
  await page.evaluate((id) => { location.hash = "open=" + encodeURIComponent(id); }, "p:guest:/pricing");
  await modeIs(page, "replay");
  assert.equal(await page.locator("#replayTitle").textContent(), "Pricing");
  await page.waitForTimeout(50);
  assert.deepEqual((await page.evaluate(() => window.__addresses)).filter((a) => !a.includes("#open=")), []);
  assert.deepEqual(errors, []);
});

test("search shows the way up from the ground to each page it finds, in the current journey", async (t) => {
  const graph = sampleGraph({ roles: ["guest", "member", "owner"] });
  const { page, errors } = await newPage(t, { reducedMotion: "reduce" });
  await page.setContent(renderHtml(graph, { testHooks: true }));
  await grown(page);
  // The pages the one tree, as drawn, finds a way up to, by the view open
  const found = () => page.evaluate(() => {
    const T = vibegardenTest;
    return { [T.role]: T.model.branches.filter((n) => T.findOf(n.page)?.a > 0).map((n) => n.page.path).sort() };
  });
  // Worked out as each tree is drawn: given a few frames, on a slow machine too
  const settle = async (want, pick = (f) => f) => {
    for (let i = 0; i < 40 && JSON.stringify(pick(await found())) !== JSON.stringify(want); i++) await page.waitForTimeout(50);
    assert.deepEqual(pick(await found()), want);
  };
  await fillSearch(page, "pric");
  const want = ["/pricing", "/pricing/enterprise"];
  await settle(want, (f) => Object.values(f)[0]);
  // Inside a tree, its own found pages show theirs
  await page.locator("#search").fill("");
  await page.evaluate(() => vibegardenTest.enterTree("member"));
  await page.waitForFunction(() => vibegardenTest.role === "member", null, { timeout: 3000 });
  await fillSearch(page, "enterprise");
  await settle(["/pricing/enterprise"], (f) => f.member);
  // An empty field takes every way away
  await page.locator("#search").fill("");
  await settle([], (f) => f.member);
  assert.deepEqual(errors, []);
});

test("person and state switching work on the sitemap and open pages", async (t) => {
  const graph = withChanges(sampleGraph({ roles: ["guest", "member"] }));
  graph.nodes = graph.nodes.filter((n) => n.id !== "p:guest:/blog");
  const { page, errors } = await newPage(t, { reducedMotion: "reduce" });
  await page.setContent(renderHtml(graph, { testHooks: true }));
  await grown(page);
  await pickJourney(page, "member");
  const trail = page.locator("#trail");
  assert.equal(await trail.getAttribute("aria-label"), "Where you are");
  // Past a phone the users are in the app's menu in the bar: the trail has no pickers
  assert.equal(await trail.evaluate((x) => x.classList.contains("on")), false);
  assert.equal(await personPick(page).count(), 0);
  // On an open page: the same page in the journey picked
  await openPage(page, "Pricing");
  assert.equal((await journeyChoice(page)).person, "member");
  await pickJourney(page, "guest");
  await modeIs(page, "replay");
  assert.equal(await page.locator("#view .frame").getAttribute("data-node"), "p:/pricing");
  await toSitemap(page);
  await modeIs(page, "tree");
  assert.equal((await journeyChoice(page)).person, "guest");
  // One the journey picked doesn't have: its tree
  await pickJourney(page, "member");
  await openPage(page, "Blog");
  await pickJourney(page, "guest");
  await modeIs(page, "tree");
  assert.equal((await journeyChoice(page)).person, "guest");
  await page.setContent(renderHtml(sampleGraph({ roles: ["member"] }), { testHooks: true }));
  await grown(page);
  assert.equal(await trail.isVisible(), false);
  await openPage(page, "Pricing");
  assert.equal(await page.locator("#backArrow").getAttribute("aria-label"), "Back to the sitemap");
  await toSitemap(page);
  await modeIs(page, "tree");
  assert.deepEqual(errors, []);
});

test("Back and Forward move between journeys, a page and its sitemap; a copied address opens the same place", async (t) => {
  const graph = sampleGraph({ roles: ["guest", "member", "owner"] });
  const dir = await mkdtemp(join(tmpdir(), "vibegarden-back-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, "index.html");
  await writeFile(file, renderHtml(graph, { testHooks: true }));
  const url = pathToFileURL(file).href;
  const { page, errors } = await newPage(t, { reducedMotion: "reduce" });
  await page.goto(url);
  await grown(page);
  const where = () => page.evaluate(() => ({ hash: decodeURIComponent(location.hash), mode: document.querySelector(".app").dataset.mode, role: vibegardenTest.role }));
  const at = (want) => page.waitForFunction((w) => {
    const a = document.querySelector(".app").dataset;
    return decodeURIComponent(location.hash) === w.hash && a.mode === w.mode && (!w.role || vibegardenTest.role === w.role);
  }, want, { timeout: 3000 }).catch(async () => assert.deepEqual(await where(), want));
  const guestTree = { hash: "#tree=guest", mode: "tree", role: "guest" };
  const memberTree = { hash: "#tree=member", mode: "tree", role: "member" };
  const blog = { hash: "#open=p:member:/blog", mode: "replay", role: "member" };
  const steps = () => page.evaluate(() => history.length);
  await at(guestTree);
  const first = await steps();
  // Into Member's tree, a page on it, back to the tree, then Visitor.
  await pickJourney(page, "member");
  await at(memberTree);
  await pick(page, "Blog");
  await at(blog);
  await toSitemap(page);
  await at(memberTree);
  await pickJourney(page, "guest");
  await at(guestTree);
  assert.equal(await steps(), first + 4);
  // Back retraces them, Forward goes again
  await page.goBack();
  await at(memberTree);
  await page.goBack();
  await at(blog);
  assert.equal(await page.locator("#replayTitle").textContent(), "Blog");
  await page.goBack();
  await at(memberTree);
  await page.goBack();
  await at(guestTree);
  await page.goForward();
  await at(memberTree);
  await page.goForward();
  await at(blog);
  // Another journey's page from an open page, and Back to the first
  await page.evaluate(() => { location.hash = "open=" + encodeURIComponent("p:guest:/pricing"); });
  await at({ hash: "#open=p:guest:/pricing", mode: "replay", role: "guest" });
  await page.goBack();
  await at(blog);
  // A copied address opens the same place, a tree as a page
  for (const [hash, place] of [["#tree=member", memberTree], [`#open=${encodeURIComponent("p:member:/blog")}`, blog]]) {
    await page.goto("about:blank");
    await page.goto(url + hash);
    await at(place);
  }
  // A journey the garden doesn't have leaves the garden as it opened
  await page.goto("about:blank");
  await page.goto(`${url}#tree=nobody`);
  await grown(page);
  assert.equal(await page.evaluate(() => vibegardenTest.role), "member", "the last chosen journey is open");
  assert.deepEqual(errors, []);
});

// The words of what is set aside in stash/: nothing a person reads names a
// test, a leaf, a result or a recording while the garden has none
const STASHED_WORDS = /\b(tests?|lea(?:f|ves)|works|broken|behaviours?|clips?|replay|steps?|before and after|changes recorded)\b/i;
test("nothing a person reads names a test, a leaf, a result or a recording", async (t) => {
  const graph = withBackendChanges(sampleGraph());
  const { page, errors } = await newPage(t, { reducedMotion: "reduce" });
  await page.setContent(renderHtml(graph, { testHooks: true }));
  await grown(page);
  const read = () => page.evaluate(() => [document.body.innerText, ...[...document.querySelectorAll("[aria-label],[title],[placeholder],[alt]")].flatMap((e) => [e.getAttribute("aria-label"), e.getAttribute("title"), e.getAttribute("placeholder"), e.getAttribute("alt")])].filter(Boolean));
  const check = async (where) => { for (const text of await read()) assert.doesNotMatch(text, STASHED_WORDS, `${where}: ${text.slice(0, 120)}`); };
  await check("the tree");
  for (const label of ["Sign up", "Enterprise", "Billing", "Project"]) {
    await pick(page, label);
    await heading(page, label);
    await check(label);
  }
  assert.deepEqual(errors, []);
});

test("a phone keeps search above the tree and the summary above the dock", async (t) => {
  const graph = sampleGraph();
  const { page, errors } = await newPage(t, { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, reducedMotion: "reduce" });
  await page.setContent(renderHtml(graph, { testHooks: true }));
  await grown(page);
  const search = page.getByRole("combobox", { name: "Search the sitemap" });
  const summary = page.locator("footer#summary");
  const searchBounds = await search.boundingBox();
  const summaryBounds = await summary.boundingBox();
  const dockBounds = await page.locator(".toggles").boundingBox();
  assert.equal(searchBounds.x * 2 + searchBounds.width, 390, "search is centered");
  assert.equal(summaryBounds.y + summaryBounds.height, dockBounds.y, "summary sits above the dock");
  assert.equal(await page.locator("#headLine").innerText(), "");
  assert.ok(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight && document.documentElement.scrollWidth <= innerWidth));

  // The dock holds the journey selector. Search opens a page over the tree.
  await page.locator(".toggles").getByRole("combobox", { name: "Person" }).waitFor();
  await search.tap();
  await search.fill("blog");
  await page.locator("#results").getByRole("option").filter({ hasText: "Blog" }).first().tap();
  await modeIs(page, "replay");

  const trigger = page.getByRole("button", { name: "Search the sitemap" });
  await search.waitFor({ state: "hidden" });
  await page.waitForFunction(() => document.getElementById("searchTrigger").getBoundingClientRect().left > 320);
  assert.ok((await trigger.boundingBox()).x > 320, "the search icon moves to the right");
  await trigger.tap();
  await page.waitForFunction(() => document.getElementById("search").getBoundingClientRect().width >= 370);
  assert.ok((await search.boundingBox()).width >= 370, "search uses the top space over an open page");
  assert.ok(await search.evaluate((input) => input === document.activeElement));
  await page.keyboard.press("Escape");
  assert.ok(await trigger.evaluate((button) => button === document.activeElement));
  assert.ok(await search.isHidden());
  await modeIs(page, "replay");

  // Edit page is its icon alone on a phone, still named
  const point = page.locator("#pointAsk");
  assert.equal(await point.getAttribute("aria-label"), "Edit page");

  await modeIs(page, "replay");
  await page.getByRole("button", { name: "Back to the sitemap" }).tap();
  await modeIs(page, "tree");
  assert.deepEqual(errors, []);
});

// ---------- Nodes -------------------------------------------------------------------------------
// Spec: docs/specs/2026-12-13-tree-nodes-design.md
test("a page is found by its node: hovered, clicked and focused there, never on the bare wood", async (t) => {
  const browser = await launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const grounded = sampleGraph();
  for (const n of grounded.nodes) n.broken = null;
  await page.setContent(renderHtml(grounded, { testHooks: true }));
  await grown(page);
  // A page's node, and a point on its own wood, in stage and page coordinates
  await page.evaluate(() => {
    const r = document.getElementById("stage").getBoundingClientRect();
    window.nodeAtPage = (n) => { const p = vibegardenTest.nodeOnScreen(n); return { x: p.x, y: p.y, px: p.x + r.left, py: p.y + r.top }; };
    window.woodAt = (s, t) => {
      const u = 1 - t, x = u ** 3 * s.from.x + 3 * u * u * t * s.c1.x + 3 * u * t * t * s.c2.x + t ** 3 * s.to.x, y = u ** 3 * s.from.y + 3 * u * u * t * s.c1.y + 3 * u * t * t * s.c2.y + t ** 3 * s.to.y;
      const p = vibegardenTest.toScreen(x, y);
      return { x: p.x, y: p.y, px: p.x + r.left, py: p.y + r.top };
    };
  });

  // Every piece of wood belongs to exactly one page; a limb to the page it grows out of
  const own = await page.evaluate(() => {
    const m = vibegardenTest.model, count = new Map();
    for (const n of m.branches) for (const w of n.wood) count.set(w, (count.get(w) ?? 0) + 1);
    return {
      once: count.size === m.segments.length && m.segments.every((w) => count.get(w) === 1),
      limbsToParent: m.branches.every((n) => n.limbs.every((l) => l.owner.page.id === n.parent?.id)),
      limbs: m.branches.reduce((s, n) => s + n.limbs.length, 0),
    };
  });
  assert.ok(own.once, "every piece of wood has one page");
  assert.ok(own.limbs > 0, "the sample tree has limbs");
  assert.ok(own.limbsToParent, "a limb belongs to the page it grows out of");

  // Each node is its page's, at its centre and a little off it; the bare
  // wood well clear of every node, and the sky, are no page
  const hits = await page.evaluate(() => {
    const T = vibegardenTest, B = T.model.branches.filter((n) => !n.el.hidden), bad = [];
    const nearest = (x, y, but) => Math.min(...B.filter((o) => o !== but).map((o) => { const q = nodeAtPage(o); return Math.hypot(q.x - x, q.y - y); }));
    let off = 0, bare = 0;
    for (const n of B) {
      const p = nodeAtPage(n);
      if (T.nodeAt(p.x, p.y) !== n) bad.push(`${n.page.label} at its centre`);
      // 10 px off, on the side away from its nearest neighbour
      for (const [dx, dy] of [[10, 0], [-10, 0], [0, 10], [0, -10]]) {
        if (nearest(p.x + dx, p.y + dy, n) < 14) continue;
        off++;
        if (T.nodeAt(p.x + dx, p.y + dy) !== n) bad.push(`${n.page.label} 10 px off`);
      }
      const w = woodAt(n.segment, 0.5);
      if (nearest(w.x, w.y, null) > 24) { bare++; if (T.nodeAt(w.x, w.y) !== null) bad.push(`${n.page.label}'s bare wood`); }
    }
    return { bad, off, bare, sky: T.nodeAt(4, 4) };
  });
  assert.deepEqual(hits.bad, [], "each node is its own page's");
  assert.ok(hits.off > 0 && hits.bare > 0, `nodes were tried off centre (${hits.off}) and bare wood away from them (${hits.bare})`);
  assert.equal(hits.sky, null, "empty sky is no page");

  // Hovering a node lights its page and shows its label
  const dash = await page.evaluate(() => { const n = vibegardenTest.model.branches.find((b) => b.page.label === "Dashboard"); return { ...nodeAtPage(n), wood: woodAt(n.segment, 0.5), id: n.page.id }; });
  await page.mouse.move(dash.px + 3, dash.py - 2);
  await page.waitForFunction((id) => document.getElementById("stage").dataset.section === id, dash.id, { timeout: 2000 });
  assert.equal(await page.locator("#stage").evaluate((s) => getComputedStyle(s).cursor), "pointer");
  assert.ok(await page.locator('.pt[aria-label^="Dashboard,"]').evaluate((b) => b.classList.contains("hot")));
  // The rest of the tree mutes: other pages' shown labels fade, its own stays
  const labelOpacity = (sel) => page.locator(sel).evaluateAll((els) => els.map((e) => +getComputedStyle(e.querySelector(".tag")).opacity));
  await page.waitForTimeout(300);
  const others = await labelOpacity(".pt:not(.quiet):not(.hot)");
  assert.ok(others.length > 0 && others.every((o) => o < 0.5), `other labels mute (${others})`);
  assert.deepEqual(await labelOpacity(".pt.hot"), [1]);
  // A drag that starts on a node pans and opens nothing
  const before = await page.evaluate(() => ({ ...vibegardenTest.cam }));
  await page.mouse.down();
  await page.mouse.move(dash.px + 80, dash.py + 30, { steps: 6 });
  await page.mouse.up();
  const after = await page.evaluate(() => ({ ...vibegardenTest.cam }));
  assert.ok(after.x !== before.x || after.y !== before.y, "the drag moved the camera");
  assert.equal(await page.locator(".app").getAttribute("data-mode"), "tree", "the drag opened no page");
  // At the fitted tree, scrolling out stays in this journey.
  await page.keyboard.press("f");
  await page.waitForFunction(() => { const { cam, fitView } = vibegardenTest, fit = fitView(); return cam.x === fit.x && cam.y === fit.y && cam.k === fit.k; }, null, { timeout: 3000 });
  const fitted = await page.evaluate(() => ({ role: vibegardenTest.role, ...vibegardenTest.cam }));
  await page.mouse.wheel(0, 300);
  await page.waitForTimeout(200);
  assert.deepEqual(await page.evaluate(() => ({ role: vibegardenTest.role, ...vibegardenTest.cam })), fitted);
  // A sideways swipe is the browser's, to go back: the tree neither moves nor
  // takes it, nor zooms by the little up and down along its way. After a
  // rest, an up and down scroll zooms
  await page.evaluate(() => { window.taken = []; addEventListener("wheel", (e) => taken.push(e.defaultPrevented)); });
  // In one go: a pause of 150 ms between two of them ends the swipe (SWIPE_REST_MS, input.js)
  await page.evaluate(() => { for (const [deltaX, deltaY] of [[-40, 4], [-90, -12], [-6, -14], [60, 0]]) document.getElementById("tree").dispatchEvent(new WheelEvent("wheel", { deltaX, deltaY, bubbles: true, cancelable: true })); });
  assert.deepEqual(await page.evaluate(() => ({ role: vibegardenTest.role, ...vibegardenTest.cam })), fitted);
  assert.deepEqual(await page.evaluate(() => taken), [false, false, false, false]);
  assert.deepEqual(await page.evaluate(() => [document.documentElement, document.body].map((el) => getComputedStyle(el).overscrollBehaviorX)), ["auto", "auto"]);
  await page.waitForTimeout(250);
  await page.mouse.wheel(0, -120);
  await page.waitForFunction((k) => vibegardenTest.cam.k > k, fitted.k);
  assert.equal(await page.evaluate(() => taken.at(-1)), true);
  await page.keyboard.press("f");
  await page.waitForFunction((k) => vibegardenTest.cam.k === k, fitted.k);

  // Leaving the node unmutes the labels
  await page.mouse.move(4, 4);
  await page.waitForTimeout(300);
  assert.ok((await labelOpacity(".pt:not(.quiet)")).every((o) => o === 1), "labels unmute off the node");

  // Of the two nodes nearest each other, each still opens its own page from
  // a click on it; the lit one holds between them, short of the other's
  // centre
  const pair = await page.evaluate(() => {
    const T = vibegardenTest, B = T.model.branches, free = (p) => document.elementFromPoint(p.px, p.py)?.id === "tree";
    // The two nearest each other for the hold, which is geometry alone; the
    // two nearest with no label over them for the clicks
    let best = null, near = null;
    for (const a of B) for (const b of B) {
      if (a === b) continue;
      const p = nodeAtPage(a), q = nodeAtPage(b), d = Math.hypot(p.x - q.x, p.y - q.y);
      if (!near || d < near.d) near = { a, b, p, q, d };
      if (free(p) && free(q) && (!best || d < best.d)) best = { a, b, p, q, d };
    }
    const m = { x: (near.p.x + near.q.x) / 2, y: (near.p.y + near.q.y) / 2 };
    return { ...best.p, label: best.a.page.label, d: Math.round(best.d), near: Math.round(near.d), heldA: T.nodeAt(m.x, m.y, near.a) === near.a, heldB: T.nodeAt(m.x, m.y, near.b) === near.b, deep: T.nodeAt(best.q.x, best.q.y, best.a) === best.b };
  });
  assert.ok(pair.d < 40, `two close nodes were found (${pair.near} px, ${pair.d} px with no label over them)`);
  // Halfway is in reach of both only for nodes under twice NODE_HIT apart
  if (pair.near <= 26) assert.ok(pair.heldA && pair.heldB, "the lit node holds halfway to its neighbour");
  assert.ok(pair.deep, "on another node's centre, that node wins");
  await page.mouse.click(pair.px, pair.py);
  await page.waitForFunction((t) => document.getElementById("replayTitle").textContent === t, pair.label, { timeout: 3000 });
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => document.querySelector(".app").dataset.mode === "tree" && !document.getElementById("stage").inert, null, { timeout: 3000 });
  // A click on the bare wood opens nothing (a sapling by the trunk, a button
  // as a whole, aside)
  if (hits.bare) {
    const wood = await page.evaluate(() => {
      const B = vibegardenTest.model.branches;
      for (const n of B) {
        const w = woodAt(n.segment, 0.5);
        if (Math.min(...B.map((o) => { const q = nodeAtPage(o); return Math.hypot(q.x - w.x, q.y - w.y); })) > 24 && document.elementFromPoint(w.px, w.py)?.id === "tree" && !vibegardenTest.bedHit(w.x, w.y) && !vibegardenTest.routeAt(w.x, w.y)) return w;
      }
      return null;
    });
    if (wood) {
      await page.mouse.click(wood.px, wood.py);
      await page.waitForTimeout(400);
      assert.equal(await page.locator(".app").getAttribute("data-mode"), "tree", "a click on bare wood opens nothing");
    }
  }

  // Tab walks the pages; the focused one is named for screen readers
  await page.locator(".pt").first().focus();
  await page.keyboard.press("Tab");
  const focused = await page.evaluate(() => ({ pt: document.activeElement.classList.contains("pt"), label: document.activeElement.getAttribute("aria-label") }));
  assert.ok(focused.pt, "Tab moves to the next page");
  assert.match(focused.label, /^[^,]+, \/\S*/);
  // On a small window every node is still its page's at its centre
  await page.setViewportSize({ width: 720, height: 480 });
  await page.keyboard.press("f");
  await page.waitForTimeout(1000);
  const small = await page.evaluate(() => vibegardenTest.model.branches.filter((n) => { const p = nodeAtPage(n); return !n.el.hidden && vibegardenTest.nodeAt(p.x, p.y) !== n; }).map((n) => n.page.label));
  assert.deepEqual(small, [], "each node is its own page's on a small window");
  assert.deepEqual(errors, []);
});

test("hovering an edge highlights its endpoints and clicking opens its source", async (t) => {
  const { page, errors } = await newPage(t, { reducedMotion: "reduce" });
  await page.setContent(renderHtml(sampleGraph({ roles: ["member"] }), { testHooks: true }));
  await grown(page);
  const edgePoint = (name, shared = false) => page.evaluate(({ name, shared }) => {
    const T = vibegardenTest, n = T.model.branches.find((b) => b.page.label === name);
    const wood = shared ? n.limbs[0] : n.segment;
    const stage = document.getElementById("stage").getBoundingClientRect();
    for (const p of wood.samples.slice(3, -3)) {
      const { x, y } = T.toScreen(p.x, p.y), sx = x + stage.left, sy = y + stage.top;
      if (T.nodeAt(x, y) || document.elementFromPoint(sx, sy)?.id !== "tree") continue;
      const hit = T.routeAt(x, y);
      if (hit?.wood === wood) return { x: sx, y: sy, source: hit.source.page.label };
    }
    return null;
  }, { name, shared });
  const preview = () => page.locator(".pt.route-preview").evaluateAll((buttons) => buttons.map((b) => b.getAttribute("aria-label").split(", ")[0]).sort());

  // This stem grows out of Settings, but Dashboard is the page that links here.
  const entry = await edgePoint("Notifications");
  assert.equal(entry?.source, "Dashboard");
  await page.mouse.move(entry.x, entry.y);
  await page.locator("#stage.on-route").waitFor();
  assert.deepEqual(await preview(), ["Dashboard", "Notifications"]);
  assert.equal(await page.locator("#stage").evaluate((s) => getComputedStyle(s).cursor), "pointer");
  const sibling = await edgePoint("Projects");
  assert.equal(sibling?.source, "Dashboard");
  await page.mouse.move(sibling.x, sibling.y);
  assert.deepEqual(await preview(), ["Dashboard", "Projects"], "another edge with the same source replaces the preview");
  await page.mouse.move(entry.x, entry.y);
  await page.mouse.down();
  await page.mouse.move(entry.x + 60, entry.y + 25);
  await page.mouse.move(entry.x, entry.y);
  await page.mouse.up();
  await modeIs(page, "tree");
  await page.mouse.click(entry.x, entry.y);
  await heading(page, "Dashboard");
  assert.deepEqual(await preview(), []);
  await page.keyboard.press("Escape");
  await modeIs(page, "tree");

  const pending = await edgePoint("Enterprise");
  assert.equal(pending?.source, "Pricing");
  await page.mouse.move(pending.x, pending.y);
  await page.locator("#stage.on-route").waitFor();
  assert.deepEqual(await preview(), ["Enterprise", "Pricing"]);
  const redirect = await edgePoint("Onboarding");
  assert.equal(redirect?.source, "Dashboard", "a pending destination can have a linking page on another branch");
  await page.mouse.move(redirect.x, redirect.y);
  assert.deepEqual(await preview(), ["Dashboard", "Onboarding"]);

  const limb = await edgePoint("Pricing", true);
  assert.equal(limb?.source, "Home");
  await page.mouse.move(limb.x, limb.y);
  assert.deepEqual(await preview(), ["Blog", "Home", "Pricing", "Settings"], "a shared limb highlights only the routes it carries");
  const notification = await nodeOf(page, "Notifications");
  await page.mouse.click(notification.x, notification.y);
  await heading(page, "Notifications");
  assert.deepEqual(errors, []);
});

// Every label sits in the same place against its node: level with it, its
// box a fixed way from the node's centre, to the right or the left, and
// covers no other page's node
test("each label sits level with its node, beside it, over no other node", async (t) => {
  const { page, errors } = await newPage(t);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.setContent(renderHtml(sampleGraph(), { testHooks: true }));
  await grown(page);
  await page.waitForTimeout(500);
  const labels = await page.evaluate(() => {
    const T = vibegardenTest, s = document.getElementById("stage").getBoundingClientRect();
    const nodes = T.model.branches.map((n) => { const p = T.nodeOnScreen(n); return { n, x: p.x + s.left, y: p.y + s.top }; });
    return nodes.filter(({ n }) => !n.el.classList.contains("quiet")).map(({ n, x, y }) => {
      const r = n.el.querySelector(".tag").getBoundingClientRect(), left = n.el.classList.contains("left");
      return {
        label: n.page.label,
        level: Math.abs((r.top + r.bottom) / 2 - y),
        gap: left ? x - r.right : r.left - x,
        covers: nodes.filter((o) => o.n !== n && o.x > r.left - 2 && o.x < r.right + 2 && o.y > r.top - 2 && o.y < r.bottom + 2).map((o) => o.n.page.label),
      };
    });
  });
  const total = await page.locator(".pt").count();
  assert.ok(labels.length >= total * 0.75, `most labels show at rest (${labels.length} of ${total})`);
  for (const l of labels) {
    assert.ok(l.level < 1.5, `${l.label} is level with its node (${l.level.toFixed(1)} px off)`);
    assert.ok(Math.abs(l.gap - 10) < 1.5, `${l.label} starts 10 px from its node (${l.gap.toFixed(1)})`);
    assert.deepEqual(l.covers, [], `${l.label} covers no other node`);
  }
  assert.deepEqual(errors, []);
});

test("an empty journey says so instead of drawing", async (t) => {
  const graph = { ...sampleGraph({ roles: ["member"] }), nodes: [], edges: [] };
  const browser = await launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.setContent(renderHtml(graph));
  assert.equal(await page.locator("#headLine").textContent(), "");
  assert.deepEqual(errors, []);
});

test("each line has one colour: a page's line carries on into one child it links to, and the lines leaving a page spread over the palette", async (t) => {
  const { page, errors } = await newPage(t);
  await page.setContent(renderHtml(sampleGraph(), { testHooks: true }));
  await grown(page);
  const lines = () => page.evaluate(() => vibegardenTest.model.branches.map((n) => ({ path: n.page.path, root: n === vibegardenTest.model.root, own: n.routeColor, reached: n.reached, entry: n.entry, kids: n.kids.filter((k) => k.routeColor && !k.entry).map((k) => k.routeColor) })));
  for (const p of await lines()) {
    assert.equal(!!p.own, p.reached, `${p.path}: a line only where a person can click their way`);
    if (p.root) assert.equal(p.own, "var(--tube-home)", "Home's line is its own");
    if (!p.kids.length) continue;
    const carried = p.kids.filter((c) => c === p.own).length;
    assert.equal(carried, p.root ? 0 : 1, `${p.path}: its line carries on into exactly one child`);
  }
  // Home linking to more pages than there are colours
  const many = sampleGraph({ roles: ["member"] });
  const home = many.nodes.find((n) => n.path === "/");
  const kids = Array.from({ length: 12 }, (_, i) => ({ ...home, id: `p:member:/k${i}`, path: `/k${i}`, label: `K${i}`, reach: { from: home.id } }));
  const wide = { ...many, nodes: [home, ...kids], edges: kids.map((k) => ({ from: home.id, to: k.id, role: "member", status: "observed", action: "link" })) };
  await page.setContent(renderHtml(wide, { testHooks: true }));
  await grown(page);
  const root = (await lines()).find((p) => p.root), palette = 8, counts = new Map();
  for (const c of root.kids) counts.set(c, (counts.get(c) ?? 0) + 1);
  assert.equal(root.kids.length, 12);
  assert.ok(Math.max(...counts.values()) <= Math.ceil(root.kids.length / palette), `new lines share a colour only once the palette is used up: ${root.kids}`);
  assert.deepEqual(errors, []);
});

test("a shared limb extends the longest uninterrupted route colour", async (t) => {
  const { page, errors } = await newPage(t, { reducedMotion: "reduce" });
  await page.setContent(renderHtml(sampleGraph({ roles: ["member"] }), { testHooks: true }));
  await grown(page);
  const colors = await page.evaluate(() => {
    const byPath = (path) => vibegardenTest.model.branches.find((n) => n.page.path === path);
    const docs = byPath("/docs"), dashboard = byPath("/dashboard");
    const shared = docs.limbs.find((w) => w.pages.includes(dashboard));
    return {
      shared: shared.routeColor,
      docs: docs.routeColor,
      quickstart: byPath("/docs/quickstart").routeColor,
      dashboard: dashboard.routeColor,
    };
  });
  assert.equal(colors.shared, colors.docs);
  assert.equal(colors.shared, colors.quickstart);
  assert.notEqual(colors.shared, colors.dashboard, "the heavier Dashboard branch splits off in its own colour");
  assert.deepEqual(errors, []);
});

test("a continuing route keeps its colour through a fork", async (t) => {
  const { page, errors } = await newPage(t, { reducedMotion: "reduce", deviceScaleFactor: 2 });
  await page.setContent(renderHtml(sampleGraph({ roles: ["member"] }), { testHooks: true }));
  await grown(page);
  const { incoming, through } = await page.evaluate(() => {
    const T = vibegardenTest;
    const signup = T.model.branches.find((n) => n.page.path === "/signup");
    const shared = signup.limbs.at(-1);
    const canvas = document.getElementById("tree");
    const ctx = canvas.getContext("2d");
    const scale = canvas.width / canvas.clientWidth;
    function colourAt(point) {
      const p = T.toScreen(point.x, point.y);
      const pixel = ctx.getImageData(Math.floor(p.x * scale), Math.floor(p.y * scale), 1, 1);
      return [...pixel.data].slice(0, 3);
    }
    return { incoming: colourAt(shared.samples.at(-2)), through: signup.segment.samples.slice(1, 3).map(colourAt) };
  });
  for (const pixel of through) {
    assert.ok(pixel.every((channel, i) => Math.abs(channel - incoming[i]) <= 2),
      `the route stays amber through the fork, from ${incoming} to ${pixel}`);
  }
  assert.deepEqual(errors, []);
});

// Decision: docs/architecture.md (one tree with a person round it for each user)
test("changing view keeps the leaves: a page in leaf stays in leaf, with no outlines", async (t) => {
  const { page, errors } = await newPage(t);
  await page.setContent(renderHtml(sampleGraph(), { testHooks: true }));
  await grown(page);
  // Once the leaves have swept up the tree
  await page.waitForFunction(() => vibegardenTest.model.branches.filter((n) => !n.page.absent && n.page.evidence?.some((e) => e.screenshot)).every((n) => vibegardenTest.leafGrowth(n.page.id) === 1), null, { timeout: 8000 });
  // Into a person's view for the first time: the same pages, none starting
  // bare or growing in behind outlines
  const seen = await page.evaluate(async () => {
    const T = vibegardenTest;
    const before = new Set(T.model.branches.filter((n) => T.leafGrowth(n.page.id) === 1).map((n) => n.page.path));
    T.choosePerson(T.garden.people.find((p) => !p.roles.includes(T.role) && !p.locked));
    const pictured = (n) => before.has(n.page.path) && n.page.evidence?.some((e) => e.screenshot);
    let bare = 0, lead = 0;
    const t0 = performance.now();
    await new Promise((done) => { const f = () => {
      for (const n of T.model.branches) if (pictured(n)) { if (T.leafGrowth(n.page.id) < 1) bare++; if (T.leafLead(n.page.id)) lead++; }
      performance.now() - t0 < 1500 ? requestAnimationFrame(f) : done(); }; requestAnimationFrame(f); });
    return { bare, lead, kept: T.model.branches.filter(pictured).length };
  });
  assert.ok(seen.kept > 3, `pages in leaf in both views: ${seen.kept}`);
  assert.equal(seen.bare, 0, "a page pictured in both views keeps its leaves");
  assert.equal(seen.lead, 0, "no outlines ahead of the green on a change of view");
  assert.deepEqual(errors, []);
});

// Spec: docs/specs/2026-12-12-tree-marks-design.md
test("each mark means one thing: wood for a page in the code, leaves for a picture, a vein for a page a person can click to", async (t) => {
  const { page, errors } = await newPage(t);
  const graph = sampleGraph({ roles: ["member"] });
  await page.setContent(renderHtml(graph, { testHooks: true }));
  await grown(page);
  const marks = await page.evaluate(() => Object.fromEntries(vibegardenTest.model.branches.map((n) => [n.page.path, { line: !!n.routeColor, entry: n.entry }])));
  // Once the leaves have swept up the tree
  await page.waitForFunction(() => vibegardenTest.model.pages.filter((p) => p.evidence.some((e) => e.screenshot)).every((p) => vibegardenTest.leafGrowth(p.id) === 1), null, { timeout: 8000 });
  const leafy = (path) => page.evaluate((path) => vibegardenTest.leafGrowth(vibegardenTest.model.pages.find((p) => p.path === path).id), path);
  for (const n of graph.nodes) {
    const picture = n.evidence.some((e) => e.screenshot);
    assert.equal(await leafy(n.path) === 1, picture, `${n.path}: in leaf exactly when its picture is saved`);
    assert.equal(marks[n.path].line, !!n.reach, `${n.path}: a vein exactly when it is reached`);
    if (n.reach) assert.ok(picture, `${n.path}: a vein implies leaves`);
  }
  assert.equal(marks["/changelog"].line, false, "pictured, but nothing links to it");
  assert.equal(marks["/onboarding"].line, false, "a redirect has neither leaves nor a vein");
  assert.equal(marks["/settings/notifications"].entry, true, "reached from Dashboard, not its parent Settings");
  assert.equal(marks["/settings/security"].entry, false);
  // Its frame says why a page is pending, whatever else it has to say
  await openPage(page, "Onboarding");
  assert.equal(await page.locator("#view .noshot .mend-lead").textContent(), "Note: Went to /dashboard instead");
  assert.equal(await page.locator("#view .noshot .next").count(), 0, "no sign-in hint under a redirect");
  assert.deepEqual(errors, []);
});

test("fallen pages and the pages on an open plot have cards", async (t) => {
  const { page, errors } = await newPage(t);
  const graph = sampleGraph({ roles: ["member"] });
  await page.setContent(renderHtml(graph, { testHooks: true }));
  await grown(page);
  const ground = await page.evaluate(() => {
    const m = vibegardenTest.model, under = (f) => { const q = [f]; for (let i = 0; i < q.length; i++) q.push(...q[i].kids); return q; };
    const fallen = m.ground.filter((f) => f.lie.kind === "fallen"), young = m.ground.filter((f) => f.lie.kind === "sapling");
    const down = fallen.flatMap(under), fork = m.root.pos.y, near = Math.min(...fallen.map((f) => Math.abs(f.lie.foot.x)));
    return {
      fallen: fallen.map((f) => f.page.path).sort(), down: down.map((n) => n.page.path).sort(), young: young.map((f) => f.page.path),
      low: down.every((n) => n.pos.y < fork && n.from.y < fork), clear: down.every((n) => Math.abs(n.pos.x) > m.root.r * 2),
      // Upright on the bed round the trunk, nearer it than anything fallen, under the crown
      standing: young.every((f) => { const d = Math.hypot(f.lie.foot.x, f.lie.foot.y * 2); return f.pos.y > f.from.y && d > m.bed.centre && d < m.bed.outer && m.bed.outer < near && f.lie.box.y1 < fork * 1.4; }),
      // Its own young tree drawn small: every page where that tree has it
      small: young.every((f) => { const S = f.lie.tree, k = f.lie.scale; return S.root.page.id === f.page.id && k < 1 && [...S.info].every(([id, s]) => { const n = m.info.get(id); return Math.abs(n.pos.x - (f.lie.foot.x + s.pos.x * k)) < 1e-6 && Math.abs(n.pos.y - (f.lie.foot.y + s.pos.y * k)) < 1e-6 && Math.abs(n.r - s.r * k) < 1e-6; }); }),
      tied: m.ground.every((f) => f.lie.at && f.lie.foot === f.from),
      // The way from the ground to each page on it, by first page
      ways: m.ground.flatMap(under).map((n) => vibegardenTest.chainOf(n.page).map((k) => k.page.path)),
      redirect: m.pages.some((p) => p.path === "/onboarding") && !down.some((n) => n.page.path === "/onboarding") && !young.flatMap(under).some((n) => n.page.path === "/onboarding"),
    };
  });
  assert.deepEqual(ground.fallen, ["/dashboard/billing", "/dashboard/projects/:id/runs/:run", "/legal/terms"], "each branch that broke off, by its first page");
  assert.deepEqual(ground.down, ["/dashboard/billing", "/dashboard/billing/invoices", "/dashboard/projects/:id/runs/:run", "/legal/terms"], "with everything under it");
  assert.ok(ground.redirect, "a redirect anywhere but a sign-in is the app as built: it stays on the tree");
  assert.ok(ground.ways.every((w) => w[0] !== "/" && ["/dashboard/billing", "/dashboard/projects/:id/runs/:run", "/legal/terms", "/changelog"].includes(w[0])), "a page on the ground is reached from its own foot, never up the trunk");
  assert.deepEqual(ground.ways.find((w) => w.at(-1) === "/dashboard/billing/invoices"), ["/dashboard/billing", "/dashboard/billing/invoices"]);
  assert.ok(ground.low, "lying on the ground, below the crown");
  assert.ok(ground.clear, "beside the trunk, not in it");
  assert.deepEqual(ground.young, ["/changelog"], "pictured, but nothing links to it");
  assert.ok(ground.standing, "a sapling stands upright on the bed round the trunk, nearer than anything fallen, under the crown");
  assert.ok(ground.small, "drawn as its own young tree, smaller");
  assert.ok(ground.tied, "each knows the page it left");

  // The card: on keyboard focus, after the label in the tab order; a saved
  // file gives the command to copy
  await page.keyboard.press("Shift");
  await page.locator('.pt[aria-label^="Billing,"]').focus();
  const card = page.locator(".mend.on");
  await card.waitFor({ timeout: 3000 });
  assert.equal(await card.getAttribute("aria-label"), "Billing: stuck page");
  assert.deepEqual(await card.locator(".mend-note").allTextContents(), ["This page is in your app, but it wouldn’t let us in. It may need someone else to sign in. Once it opens, it grows back on the tree.", "Sign-in gate"]);
  assert.equal(await card.locator(".mend-command").textContent(), "vibegarden signin member");
  await page.keyboard.press("Tab");
  assert.ok(await page.evaluate(() => document.activeElement?.closest(".mend") !== null), "Tab goes from the label into its card");
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => !document.querySelector(".mend.on"), null, { timeout: 2000 });
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("aria-label")?.split(",")[0]), "Billing", "Escape goes back to the label");
  // A page that errored: no picture, and nothing to run from a saved file
  await page.locator('.pt[aria-label^="Terms,"]').focus();
  await card.waitFor({ timeout: 3000 });
  assert.equal(await card.getAttribute("aria-label"), "Terms: stuck page");
  assert.equal(await card.locator("button").count(), 0);
  // A page on an open plot: a helper page; without agents, what to ask for
  await page.locator('.stone[data-key="path:changelog"]').press("Enter");
  await bedIs(page, "path:changelog");
  await page.locator('.pt[aria-label^="Changelog,"]').focus();
  await page.waitForFunction(() => document.querySelector(".mend.on")?.getAttribute("aria-label") === "Changelog: helper page", null, { timeout: 3000 });
  assert.equal(await card.locator(".mend-note").textContent(), "This page is in your app, but you can’t click your way to it. It only shows up when it’s needed.");
  assert.equal(await card.locator(".mend-next").textContent(), "Want people to find it? Ask your agent to add a link to it.");
  assert.deepEqual(errors, []);
});

test("in a garden the pieces on the ground are round the trunk, to its sides and in front of it, not in a row", async (t) => {
  const { page, errors } = await newPage(t, { reducedMotion: "reduce" });
  // Member's two states, so the gates a visitor meets don't hold Billing up
  await page.setContent(renderHtml(sampleGraph({ roles: ["member", "owner"] }), { testHooks: true }));
  await grown(page);
  await page.evaluate(() => vibegardenTest.enterTree("member"));
  await page.waitForFunction(() => vibegardenTest.role === "member", null, { timeout: 3000 });
  const ground = await page.evaluate(() => {
    const m = vibegardenTest.model, under = (f) => { const q = [f]; for (let i = 0; i < q.length; i++) q.push(...q[i].kids); return q; };
    const fallen = m.ground.filter((f) => f.lie.kind === "fallen"), young = m.ground.filter((f) => f.lie.kind === "sapling");
    // How far from the trunk a place on the lawn is: its depth is drawn at half its width
    const rests = m.ground.map((f) => f.lie.rest), far = (p) => Math.hypot(p.x, p.y * 2);
    return {
      fallen: fallen.length, young: young.length, rested: rests.every(Boolean),
      feet: m.ground.every((f) => Math.abs(f.from.x - f.lie.rest.x) < 0.01),
      clear: rests.every((p) => far(p) > m.root.r * 2),
      front: rests.filter((p) => p.y < 0).length,
      apart: new Set(rests.map((p) => `${Math.sign(p.x)}:${Math.round(p.y)}`)).size,
      sides: [rests.some((p) => p.x < 0), rests.some((p) => p.x > 0)],
      outwards: fallen.every((f) => under(f).every((n) => far({ x: n.pos.x, y: n.pos.y - f.r * 0.5 }) > far(f.lie.rest))),
      // In front of the trunk, upright, nearer it than anything fallen
      standing: young.every((f) => f.lie.rest.y < 0 && f.pos.y > f.from.y && fallen.every((g) => far(f.lie.rest) < far(g.lie.rest))),
      low: m.low <= Math.min(...rests.map((p) => p.y)) && m.low < 0,
    };
  });
  assert.deepEqual([ground.fallen, ground.young], [3, 1]);
  assert.ok(ground.rested && ground.feet, "each piece rests at a place of its own on the lawn, its foot there");
  assert.ok(ground.clear, "clear of the trunk");
  assert.ok(ground.front >= 2, "some in front of the trunk's foot");
  assert.equal(ground.apart, 4, "no two on one side at one depth: not a row");
  assert.deepEqual(ground.sides, [true, true], "on both sides of the trunk");
  assert.ok(ground.outwards, "a fallen piece points away from the trunk");
  assert.ok(ground.standing, "a sapling grows upright in front of the trunk, nearer it than anything fallen");
  assert.ok(ground.low, "the tree knows how far in front of its foot they reach, so its sign stands in front of them");
  // One tree alone stands on a horizon seen from the side: its fallen
  // pieces in a row along it, its saplings on the bed
  const alone = await newPage(t);
  await alone.page.setContent(renderHtml(sampleGraph({ roles: ["member"] }), { testHooks: true }));
  await grown(alone.page);
  assert.ok(await alone.page.evaluate(() => vibegardenTest.model.ground.every((f) => (f.lie.kind === "sapling") === !!f.lie.rest)), "one tree alone keeps its fallen pieces in a row");
  assert.deepEqual([...errors, ...alone.errors], []);
});

// Spec: docs/specs/2026-12-15-paved-nursery-design.md
// An exposed point on a stone, clear of page buttons and tree marks.
const stoneAt = (page, key) => page.evaluate((key) => {
  const T = vibegardenTest, bed = T.model.bed;
  for (const ring of bed.rings) for (const st of ring.stones) if (st.key === key) {
    for (let i = 1; i < 12; i++) for (const f of [0.5, 0.3, 0.7]) {
      const a = st.a0 + ((st.a1 - st.a0) * i) / 12 - T.bedA, r = ring.r0 + (ring.r1 - ring.r0) * f, p = T.toScreen(Math.sin(a) * r, -Math.cos(a) * r * 0.5);
      if (T.bedHit(p.x, p.y) === key && !T.nodeAt(p.x, p.y) && !T.routeAt(p.x, p.y) && !document.elementFromPoint(p.x, p.y)?.closest("button")) return p;
    }
  }
  return null;
}, key);
// What the card beside the bed says, line by line, once it shows
const turfNote = async (page) => {
  await page.waitForSelector(".turf-note.on", { timeout: 3000 });
  return page.evaluate(() => [...document.querySelector(".turf-note").children].map((e) => e.textContent));
};
// The stone open (key) or none (null), with the move over
const bedIs = (page, key) => page.waitForFunction((key) => (vibegardenTest.bedOpen?.key ?? null) === key && !vibegardenTest.bedMoving, key, { timeout: 5000 });

test("a stone lights under the pointer along its whole arc, also one that takes most of its ring", async (t) => {
  const { page, errors } = await newPage(t);
  await page.setContent(renderHtml(sampleGraph({ roles: ["member"] }), { testHooks: true }));
  await grown(page);
  const missed = await page.evaluate(() => {
    const T = vibegardenTest, ring = T.model.bed.rings[0], was = ring.stones, TAU = Math.PI * 2;
    // A big stone of three quarters of the ring and a small one for the rest
    ring.stones = [{ a0: -0.4, a1: -0.4 + TAU * 0.75, key: "big" }, { a0: -0.4 + TAU * 0.75, a1: -0.4 + TAU, key: "small" }];
    const out = [];
    try {
      for (const st of ring.stones) for (let i = 1; i < 40; i++) {
        const a = st.a0 + ((st.a1 - st.a0) * i) / 40, w = a - T.bedA, r = (ring.r0 + ring.r1) / 2, p = T.toScreen(Math.sin(w) * r, -Math.cos(w) * r * 0.5);
        if (T.trunkHit(p.x, p.y)) continue;
        const hit = T.bedHit(p.x, p.y);
        if (hit !== st.key) out.push(`${st.key} at ${(a % TAU).toFixed(2)}: ${hit}`);
      }
    } finally { ring.stones = was; }
    return out;
  });
  assert.deepEqual(missed, [], "every point of a stone, away from the trunk, is that stone");
  assert.deepEqual(errors, []);
});

test("hovering a page on the tree leaves the seedlings on the bed as they were", async (t) => {
  const { page, errors } = await newPage(t, { reducedMotion: "reduce" });
  const graph = sampleGraph({ roles: ["member"] });
  // A sapling with pages under it: its young tree, not drawn at rest, has
  // wood of its own over the seedling
  const log = graph.nodes.find((n) => n.path === "/changelog" && n.role === "member");
  for (const p of ["/changelog/2024", "/changelog/2024/december", "/changelog/archive"]) graph.nodes.push({ ...log, id: log.id.replace("/changelog", p), path: p, label: p.split("/").pop(), reach: null });
  await page.setContent(renderHtml(graph, { testHooks: true }));
  await grown(page);
  await page.waitForTimeout(500);
  // The bed's plots, where the seedlings stand, off the trunk, in pixels
  const shot = () => page.evaluate(() => {
    const T = vibegardenTest, c = document.getElementById("tree"), g = c.getContext("2d"), k = c.width / c.getBoundingClientRect().width, out = [];
    for (let x = 0; x < innerWidth; x += 3) for (let y = 0; y < innerHeight; y += 3) {
      if (!T.bedHit(x, y) || T.trunkHit(x, y) || T.nodeAt(x, y)) continue;
      const d = g.getImageData(Math.round(x * k), Math.round(y * k), 1, 1).data;
      out.push(d[0] + d[1] + d[2]);
    }
    return out;
  });
  const before = await shot();
  const at = await page.evaluate(() => {
    const T = vibegardenTest, n = T.model.branches.find((b) => b.parent && T.nodeAt(T.nodeOnScreen(b).x, T.nodeOnScreen(b).y) === b && !T.trunkHit(T.nodeOnScreen(b).x, T.nodeOnScreen(b).y));
    const p = T.nodeOnScreen(n), r = document.getElementById("stage").getBoundingClientRect();
    return { x: p.x + r.left, y: p.y + r.top };
  });
  await page.mouse.move(at.x, at.y);
  await page.waitForFunction(() => document.getElementById("stage").classList.contains("on-section"), null, { timeout: 3000 });
  await page.waitForTimeout(500);
  const during = await shot();
  assert.ok(before.length > 20, "the seedlings are sampled");
  const veiled = before.filter((v, i) => Math.abs(v - during[i]) > 30).length;
  assert.ok(veiled <= 2, `no seedling goes under the veil (${veiled} of ${before.length} points changed)`);
  assert.deepEqual(errors, []);
});

test("saplings are grouped by kind: sign-in pages together, legal ones together, then by the first part of the path, never more than eight", async (t) => {
  const { page, errors } = await newPage(t);
  await page.setContent(renderHtml(sampleGraph({ roles: ["member"] }), { testHooks: true }));
  const groups = await page.evaluate(() => {
    const G = vibegardenTest.nurseryGroups;
    return {
      kinds: G(["/forgot-password", "/account/reset-password", "/privacy", "/terms", "/changelog", "/changelog-2024", "/faq", "/auth/callback", "/404", "/status"]),
      again: JSON.stringify(G(["/status", "/faq", "/privacy", "/login"])) === JSON.stringify(G(["/login", "/privacy", "/faq", "/status"])),
      many: G(["/login", "/terms", ...Array.from({ length: 9 }, (_, i) => `/p${i}`), "/p3/more", "/p5/a", "/p5/b"]),
    };
  });
  assert.deepEqual(groups.kinds.map((g) => [g.name, g.paths]), [
    ["Sign-in", ["/account/reset-password", "/auth/callback", "/forgot-password"]],
    ["Legal", ["/privacy", "/terms"]],
    ["Help", ["/faq"]],
    ["Errors", ["/404"]],
    ["Changelog", ["/changelog"]],
    ["Changelog 2024", ["/changelog-2024"]],
    ["Status", ["/status"]],
  ], "a kind by any part of the path, whole or before a dash, the first kind winning; the rest by their first part, named as that page is");
  assert.ok(groups.again, "the same pages, the same groups in the same order");
  assert.equal(groups.many.length, 8, "never more than eight");
  assert.deepEqual(groups.many.slice(0, 2).map((g) => g.name), ["Sign-in", "Legal"], "kinds are kept before a path's group of the same size");
  assert.equal(groups.many.at(-1).name, "Other pages");
  assert.deepEqual(groups.many.filter((g) => /^P\d/.test(g.name)).map((g) => g.name), ["P0", "P1", "P2", "P3", "P5"], "the bigger of the rest keep a stone of their own");
  assert.deepEqual(groups.many.at(-1).paths, ["/p4", "/p6", "/p7", "/p8"], "the smallest go to the stone of other pages");
  assert.deepEqual(errors, []);
});

test("saplings stand on a paved bed round the trunk, a stone for each kind; a click on one turns it to the front, grows its saplings in a fenced grid and labels them; Esc, f, a wheel and the arrow go back", async (t) => {
  const { page, errors } = await newPage(t);
  await page.setContent(renderHtml(withNursery(sampleGraph({ roles: ["member", "owner"] })), { testHooks: true }));
  await grown(page);
  const bed = await page.evaluate(() => {
    const m = vibegardenTest.model, young = m.ground.filter((f) => f.lie.kind === "sapling"), far = (p) => Math.hypot(p.x, p.y * 2);
    const stones = m.bed.rings.flatMap((r) => r.stones.map((s) => ({ ...s, r0: r.r0, r1: r.r1 })));
    // Every stone holds saplings, and none overlaps another round its ring
    const held = stones.every((s) => s.key && young.some((f) => f.lie.bed.group === s.key));
    const apart = m.bed.rings.every((r) => r.stones.reduce((s, st) => s + st.a1 - st.a0, 0) <= Math.PI * 2 + 1e-6) && m.bed.pad > 0;
    return {
      groups: m.bed.groups.map((g) => [g.name, g.ids.map((id) => m.info.get(id).page.path).sort()]),
      wide: stones.every((s) => s.a1 - s.a0 >= (40 * Math.PI) / 180 - 1e-9), held, apart,
      onStone: young.every((f) => { const s = stones.find((x) => x.key === f.lie.bed.group), d = far(f.lie.foot); return d >= s.r0 && d <= s.r1; }),
      upright: young.every((f) => f.pos.y > f.from.y),
      short: young.every((f) => f.pos.y - f.from.y < m.root.pos.y / 3),
      inside: m.bed.outer < vibegardenTest.garden.R,
      fallen: m.ground.filter((f) => f.lie.kind === "fallen").every((f) => far(f.lie.rest) > m.bed.outer),
      first: [...stones].filter((s) => s.key).sort((a, b) => Math.abs(a.a0 + a.a1) - Math.abs(b.a0 + b.a1))[0].key,
    };
  });
  assert.deepEqual(bed.groups, [["Sign-in", ["/forgot-password", "/reset-password", "/verify-email"]], ["Legal", ["/cookies", "/privacy"]], ["Help", ["/faq"]], ["Changelog", ["/changelog"]], ["Status", ["/status"]]]);
  assert.ok(bed.wide, "every stone at least 40° round the trunk");
  assert.ok(bed.held && bed.apart, "a stone only where saplings stand, with grass round it");
  assert.ok(bed.onStone && bed.upright, "each sapling upright on its own stone");
  assert.ok(bed.short, "the resting seedlings are less than a third of the trunk's height");
  assert.ok(bed.inside, "the bed inside the people's ring");
  assert.ok(bed.fallen, "fallen pieces beyond the bed");
  assert.equal(bed.first, "kind:Sign-in", "the first group's stone in front");
  const seedling = page.locator('.pt[aria-label^="Status,"]');
  const seedlingNode = await page.evaluate(() => {
    const T = vibegardenTest, n = T.model.ground.find((f) => f.page.path === "/status");
    const p = T.nodeOnScreen(n);
    return { ...p, hitsPage: T.nodeAt(p.x, p.y, n) === n };
  });
  assert.equal(seedlingNode.hitsPage, false, "the seedling's node cannot take the pointer");
  await page.mouse.move(seedlingNode.x, seedlingNode.y);
  await seedling.waitFor({ state: "hidden" });
  assert.equal(await page.locator(".pt.hot[aria-label^='Status,'], .mend.on, .peek.on").count(), 0);
  // A stone is a button, after the pages
  const stone = page.locator('.stone[data-key="kind:Legal"]');
  assert.equal(await stone.getAttribute("aria-label"), "Legal, 2 helper pages: see them up close");
  assert.equal(await stone.getAttribute("title"), "See them up close");
  // The pointer on a stone lights it, and a card says what its pages are
  const legal = await stoneAt(page, "kind:Legal");
  await page.mouse.move(legal.x, legal.y);
  await page.waitForFunction(() => document.querySelector('.stone[data-key="kind:Legal"]').classList.contains("hot"), null, { timeout: 2000 });
  assert.deepEqual(await turfNote(page), ["Helper pages", "Legal · 2 pages", "These pages are in your app, but you can’t click your way to them. They only show up when they’re needed, like when someone wants to read the rules."]);
  // A click: the bed and the lens turn it to the front, then its saplings grow
  const lens0 = await page.evaluate(() => vibegardenTest.lensA);
  await page.mouse.click(legal.x, legal.y);
  assert.equal(await page.evaluate(() => vibegardenTest.bedMoving), true, "on the way in nothing takes a click");
  await bedIs(page, "kind:Legal");
  const open = await page.evaluate((lens0) => {
    const T = vibegardenTest, m = T.model, o = T.bedOpen, young = m.ground.filter((f) => f.lie.kind === "sapling");
    const mine = young.filter((f) => f.lie.bed.group === o.key);
    const canvas = document.getElementById("tree"), ctx = canvas.getContext("2d");
    const clearAround = [[0.04, 0.65], [0.96, 0.65], [0.5, 0.95], [0.5, 0.05]].every(([x, y]) =>
      ctx.getImageData(Math.floor(canvas.width * x), Math.floor(canvas.height * y), 1, 1).data[3] === 0);
    const { x, y, rx, ry, turf } = o.plot, dpr = canvas.width / canvas.clientWidth;
    const dx = (rx + turf.rx) / 2, dy = (ry + turf.ry) / 2;
    const hasGrass = [[-dx, 0], [dx, 0], [0, -dy], [0, dy]].every(([gx, gy]) => {
      const p = T.toScreen(x + gx, y + gy);
      const [r, g, b, a] = ctx.getImageData(Math.floor(p.x * dpr), Math.floor(p.y * dpr), 1, 1).data;
      return a > 240 && g > r && g > b;
    });
    return {
      front: Math.abs(o.a - T.bedA) < 1e-6, lens: Math.abs(T.lensA - lens0 - T.bedA) < 1e-6,
      grown: mine.every((f) => f.lie.scale > f.lie.bed.k * 1.5), others: young.filter((f) => f.lie.bed.group !== o.key).every((f) => Math.abs(f.lie.scale - f.lie.bed.k) < 1e-9),
      labels: [...document.querySelectorAll(".pt:not([hidden])")].map((b) => b.getAttribute("aria-label").split(",")[0]).sort(),
      shown: document.getElementById("points").classList.contains("shown"),
      label: document.getElementById("tree").getAttribute("aria-label"),
      // Past a phone the person and state are in the bar's menu, not the trail
      trail: [...document.querySelectorAll("#trail .crumb-person, #trail select")].map((e) => (e.tagName === "SELECT" ? e.selectedOptions[0].textContent : e.textContent)).concat(document.querySelector("#trail [aria-current]").textContent),
      apart: mine.every((a) => mine.every((b) => a === b || a.lie.box.x1 <= b.lie.box.x0 || b.lie.box.x1 <= a.lie.box.x0 || a.lie.box.y1 <= b.lie.box.y0 || b.lie.box.y1 <= a.lie.box.y0)),
      grid: [o.grid.cols, o.grid.rows, o.grid.cells.map((c) => [c.r, c.c, c.path])],
      fenced: o.grid.sides.fences.length === 6 && o.grid.sides.joins.length === 1,
      clearAround,
      hasGrass,
      peopleHidden: getComputedStyle(document.getElementById("signs")).display === "none",
      onOpenPlot: mine.every((f) => { const p = T.toScreen(f.lie.foot.x, f.lie.foot.y); return T.bedHit(p.x, p.y) === o.key; }),
    };
  }, lens0);
  assert.ok(open.front, "the stone turned to the front");
  assert.ok(open.lens, "the lens turned with it");
  assert.ok(open.grown, "its saplings grown");
  assert.ok(open.others, "the rest stay small");
  assert.ok(open.apart, "in their cells, none over another");
  assert.deepEqual(open.grid, [2, 1, [[0, 0, "/cookies"], [0, 1, "/privacy"]]], "a cell for each, in the order they stood on the stone");
  assert.ok(open.fenced, "a fence round the cells and stepping stones between them");
  assert.ok(open.clearAround && open.peopleHidden, "the open plot appears without the surrounding garden");
  assert.ok(open.hasGrass, "grass surrounds the open plot on all sides");
  assert.ok(open.onOpenPlot, "the expanded plot reaches every tree and takes the pointer there");
  assert.ok(open.shown, "their labels come once they have grown");
  assert.deepEqual(open.labels, ["Cookies", "Privacy"], "only its pages have labels; the tree's go");
  assert.equal(open.label, "Legal: 2 helper pages: each page is a button");
  assert.deepEqual(open.trail, ["Legal"]);
  assert.deepEqual((await turfNote(page))[0], "2 helper pages", "what they are stands under the open stone");
  // Its page opens as any page does; back from it is the open stone
  await page.locator('.pt[aria-label^="Privacy,"]').dispatchEvent("click");
  await heading(page, "Privacy");
  await modeIs(page, "replay");
  await page.keyboard.press("Escape");
  await modeIs(page, "tree");
  assert.equal(await page.evaluate(() => vibegardenTest.bedOpen?.key), "kind:Legal", "back from an open page is the open stone");
  // Esc goes back: the saplings shrink, the bed and the lens turn back
  await page.evaluate(() => document.activeElement?.blur());
  await page.keyboard.press("Escape");
  await bedIs(page, null);
  const back = await page.evaluate((lens0) => { const T = vibegardenTest, m = T.model; return { bedA: T.bedA, lens: Math.abs(T.lensA - lens0) < 1e-9, small: m.ground.filter((f) => f.lie.kind === "sapling").every((f) => Math.abs(f.lie.scale - f.lie.bed.k) < 1e-9), fits: Math.abs(T.cam.k - T.fitView().k) < 1e-3 }; }, lens0);
  assert.deepEqual(back, { bedA: 0, lens: true, small: true, fits: true });
  // Another plot opens from its soil; f goes back
  const status = await stoneAt(page, "path:status");
  await page.mouse.click(status.x, status.y);
  await bedIs(page, "path:status");
  await seedling.waitFor({ state: "visible" });
  await page.keyboard.press("f");
  await bedIs(page, null);
  await seedling.waitFor({ state: "hidden" });
  // The keyboard: the stone's button; a wheel out goes back
  await stone.focus();
  await page.keyboard.press("Enter");
  await bedIs(page, "kind:Legal");
  await page.mouse.move(720, 450);
  await page.mouse.wheel(0, 300);
  await bedIs(page, null);
  // The arrow goes back a step at a time: from a page to its open stone, from there to the tree
  await stone.dispatchEvent("click");
  await bedIs(page, "kind:Legal");
  const spot = () => page.locator("#backArrow").evaluate((b) => { const r = b.getBoundingClientRect(); return [r.x, r.y, r.width]; });
  const inGroup = await spot();
  await page.locator('.pt[aria-label^="Privacy,"]').dispatchEvent("click");
  await modeIs(page, "replay");
  // Over a group of pages it is in the bar; over a page, on the line under it that names the page
  assert.equal(inGroup[1], 10);
  const line = await page.locator("#pageHere").evaluate((p) => { const r = p.getBoundingClientRect(); return [r.top, r.bottom]; }), [, top] = await spot();
  assert.ok(top >= line[0] && top < line[1], `on the page's line (${top} in ${line})`);
  await toSitemap(page);
  await modeIs(page, "tree");
  assert.equal(await page.evaluate(() => vibegardenTest.bedOpen?.key), "kind:Legal");
  await page.waitForFunction(() => !document.getElementById("stage").inert);
  await toSitemap(page);
  await bedIs(page, null);
  await page.locator("#backArrow").waitFor({ state: "hidden" });
  // Another journey ends it at once
  await page.evaluate(() => vibegardenTest.enterTree("member"));
  await page.waitForFunction(() => vibegardenTest.role === "member", null, { timeout: 4000 });
  await page.waitForTimeout(1200);
  await page.evaluate(() => vibegardenTest.openBed("kind:Legal"));
  await bedIs(page, "kind:Legal");
  await pickJourney(page, "owner");
  assert.deepEqual(await page.evaluate(() => [vibegardenTest.bedOpen, vibegardenTest.bedA]), [null, 0]);
  assert.deepEqual(errors, []);
});

test("things say what they are only while in hand: a plot names the helper pages on the grass, a stuck branch has its card, and the trunk lights the whole app", async (t) => {
  for (const [roles, viewport, hasTouch] of [[["member", "owner", "guest"], { width: 1440, height: 900 }, false], [["member"], { width: 1000, height: 760 }, false], [["member", "owner", "guest"], { width: 390, height: 800 }, true]]) {
    const { page, errors } = await newPage(t, { viewport, hasTouch });
    await page.setContent(renderHtml(withNursery(sampleGraph({ roles })), { testHooks: true }));
    await grown(page);
    const where = `${roles.length} journeys at ${viewport.width} px`;
    const shows = (grass, light) => page.waitForFunction(([g, l]) => vibegardenTest.turf.a === g && vibegardenTest.sap.a === l, [grass, light], { timeout: 4000 });
    // A bare point of the canvas where the viewer finds what is wanted
    const point = async (find) => {
      const p = await page.evaluate((find) => {
        const T = vibegardenTest, r = document.getElementById("stage").getBoundingClientRect();
        const on = { trunk: (x, y) => T.trunkHit(x, y) && !T.nodeAt(x, y), billing: (x, y) => T.fallenHit(x, y)?.page.label === "Billing" && !T.nodeAt(x, y), terms: (x, y) => T.fallenHit(x, y)?.page.label === "Terms", legal: (x, y) => T.bedHit(x, y) === "kind:Legal" && !T.nodeAt(x, y) }[find];
        const all = [];
        for (let y = 0; y < r.height; y += 2) for (let x = 0; x < r.width; x += 2) if (on(x, y) && document.elementFromPoint(x + r.left, y + r.top)?.id === "tree") all.push({ x: x + r.left, y: y + r.top });
        return all[Math.floor(all.length / 2)];
      }, find);
      assert.ok(p, `${find}, ${where}`);
      if (hasTouch) await page.touchscreen.tap(p.x, p.y); else await page.mouse.move(p.x, p.y);
    };
    const away = async () => { if (hasTouch) await page.touchscreen.tap(6, 130); else await page.mouse.move(6, 130); await shows(0, 0); };
    await shows(0, 0);
    // The trunk: the whole app, as the journey's person sees it
    await point("trunk");
    await shows(0, 1);
    const words = `This tree is your whole app, seen through the eyes of Member · Signed in. Every branch leads to pages they can visit.${roles.length > 1 ? " Pick someone else on the grass to see theirs." : ""}`;
    // A phone's tap lands on the app's tag, whose card says the same
    if (hasTouch) assert.equal(await page.locator("#appTagWhy").textContent(), words);
    else assert.deepEqual(await turfNote(page), ["Your whole app", "sample-app", words], where);
    if (roles.length > 1) assert.equal(await page.locator(".sign.person.hot").count(), hasTouch ? 0 : 1, "their plank shows");
    if (hasTouch) await page.locator(".app-tag-close").tap();
    await away();
    // A fallen branch, from anywhere on its wood: its card, nothing on the grass
    for (const [find, label] of [["billing", "Billing"], ["terms", "Terms"]]) {
      await point(find);
      await page.waitForFunction((l) => document.querySelector(".mend.on")?.getAttribute("aria-label") === `${l}: stuck page`, label, { timeout: 3000 });
      await shows(0, 0);
      assert.equal(await page.evaluate(() => document.querySelector(".app").dataset.mode), "tree", "only shown, not opened");
      await away();
      await page.waitForFunction(() => !document.querySelector(".mend.on"), null, { timeout: 3000 });
    }
    // A plot: the helper pages' name, clear of the people. A tap opens it
    // instead, with the words under it
    if (!hasTouch) {
      await point("legal");
      await shows(1, 0);
      assert.equal(await page.evaluate(() => vibegardenTest.turfLetters.filter((p) => vibegardenTest.personAt(p.x, p.y)).length), 0, `clear of the people, ${where}`);
      const box = await page.locator(".turf-note").boundingBox();
      assert.ok(box.x >= 0 && box.x + box.width <= viewport.width && box.y + box.height <= viewport.height, `the card in view, ${where}`);
      await away();
      assert.equal(await page.locator(".pt.under-name").count(), 0, "the labels come back");
    }
    assert.deepEqual(errors, []);
  }
});

test("the first visit says what the garden is, then shows where to find it again", async (t) => {
  const { context, page, errors } = await newPage(t);
  const dir = await mkdtemp(join(tmpdir(), "vibegarden-welcome-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const url = pathToFileURL(join(dir, "garden.html")).href;
  await writeFile(join(dir, "garden.html"), renderHtml(sampleGraph({ roles: ["member"] }), { testHooks: true }));
  const card = page.locator(".turf-note"), kept = () => page.evaluate(() => localStorage.getItem("vibegarden:sample-app:welcomed"));
  // A browser driven by a program is told nothing
  await page.goto(url);
  await grown(page);
  await page.waitForTimeout(1500);
  assert.equal(await page.locator(".turf-note.on").count(), 0);
  // A person's: the card opens to the middle of the view, larger than at rest
  await context.addInitScript(() => Object.defineProperty(navigator, "webdriver", { get: () => false }));
  await page.reload();
  await page.waitForFunction(() => { const n = document.querySelector(".turf-note.on.welcome"); return n && n.getBoundingClientRect().width > n.offsetWidth * 1.5; }, null, { timeout: 8000 });
  assert.equal(await card.textContent(), "Your whole appsample-appThis tree is your whole app, seen through the eyes of Member · Signed in. Every branch leads to pages they can visit.You’ll find this again on the trunk.");
  assert.equal(await page.evaluate(() => vibegardenTest.sap.a), 1, "light climbs the tree with it");
  assert.equal(await kept(), null);
  // A key sends it home to the tag on the trunk, which glints
  // (its clock goes 64 ms a frame at most, so a slow machine takes longer)
  await page.keyboard.press("a");
  await page.waitForSelector(".app-tag.found", { timeout: 8000 });
  const [at, tag] = await page.evaluate(() => [".turf-note", ".app-tag"].map((s) => { const b = document.querySelector(s).getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; }));
  assert.ok(Math.hypot(at.x - tag.x, at.y - tag.y) < 12, `home at the tag: ${JSON.stringify([at, tag])}`);
  assert.equal(await kept(), "1");
  await page.waitForFunction(() => !document.querySelector(".turf-note.on, .app-tag.found"), null, { timeout: 4000 });
  // Pointing there has it again; the next visit doesn't say it by itself
  await page.mouse.move(tag.x, tag.y);
  assert.equal((await turfNote(page))[0], "Your whole app");
  await page.mouse.move(6, 130);
  await page.reload();
  await grown(page);
  await page.waitForTimeout(1500);
  assert.equal(await page.locator(".turf-note.on").count(), 0);
  assert.deepEqual(errors, []);
});

test("the camera and seedling move together on the way in and out", async (t) => {
  const { page, errors } = await newPage(t);
  await page.clock.install({ time: 0 });
  await page.clock.pauseAt(1000);
  await page.setContent(renderHtml(withNursery(sampleGraph({ roles: ["member"] })), { testHooks: true }));
  await page.clock.fastForward(3000);
  const pose = () => page.evaluate(() => {
    const T = vibegardenTest, seedling = T.model.ground.find((f) => f.page.path === "/changelog");
    let rooted = null;
    if (T.bedOpen) {
      const ctx = document.getElementById("tree").getContext("2d"), foot = seedling.lie.foot;
      ctx.save();
      ctx.resetTransform();
      rooted = ctx.isPointInPath(T.model.bed.openPath, foot.x, foot.y);
      ctx.restore();
    }
    return { zoom: T.cam.k, size: seedling.lie.scale, moving: T.bedMoving, rooted };
  });
  const rest = await pose();
  // The move takes 0.88 s; under the ground, between sinking and pushing up,
  // the seedling moves to its cell and takes its size there (bedSeat)
  await page.locator('.stone[data-key="path:changelog"]').dispatchEvent("click");
  await page.clock.fastForward(365);
  const comingIn = await pose();
  await page.clock.fastForward(515);
  const open = await pose();
  assert.ok(comingIn.moving && !open.moving, "opens in under 0.9 s");
  assert.ok(rest.zoom < comingIn.zoom && comingIn.zoom < open.zoom, "the camera is moving in");
  assert.ok(rest.size < comingIn.size && comingIn.size < open.size, "the seedling grows during the zoom");
  assert.ok(comingIn.rooted, "its foot stays inside the soil as it turns and rounds out");

  await page.keyboard.press("Escape");
  await page.clock.fastForward(510);
  const comingOut = await pose();
  assert.ok(comingOut.moving);
  assert.ok(rest.zoom < comingOut.zoom && comingOut.zoom < open.zoom, "the camera is moving out");
  assert.ok(rest.size < comingOut.size && comingOut.size < open.size, "the seedling shrinks during the zoom");
  assert.ok(comingOut.rooted, "its foot stays inside the same soil as the move reverses");
  await page.clock.fastForward(400);
  assert.deepEqual(await pose(), rest, "back at rest in under 0.9 s");
  assert.deepEqual(errors, []);
});

test("dozens of saplings fit under the crown in eight interactive plots", async (t) => {
  // The sample's pages, and 30 more that no page links to
  const crowd = (roles) => {
    const graph = sampleGraph({ roles });
    for (const log of graph.nodes.filter((n) => n.path === "/changelog")) for (let i = 0; i < 30; i++) {
      const path = `/extra-${i}`;
      graph.nodes.push({ ...log, id: log.id.replace("/changelog", path), path, label: `Extra ${i}`, reach: null });
      if (i % 6 === 0) graph.nodes.push({ ...log, id: log.id.replace("/changelog", `${path}/more`), path: `${path}/more`, label: `More ${i}`, reach: null });
    }
    return graph;
  };
  const look = () => {
    const m = vibegardenTest.model, young = m.ground.filter((f) => f.lie.kind === "sapling");
    const tips = m.branches.filter((n) => n.parent && !n.lie && !young.some((f) => { for (let k = n; k; k = k.parent ? m.info.get(k.parent.id) : null) if (k === f) return true; return false; }));
    const spread = Math.max(...tips.map((n) => Math.abs(n.pos.x)));
    // Along its stone, no two saplings' young trees over each other
    const along = m.bed.groups.every((g) => {
      const fs = young.filter((f) => f.lie.bed.group === g.key).sort((a, b) => a.lie.bed.a - b.lie.bed.a);
      return fs.every((f, i) => !i || (f.lie.bed.a - fs[i - 1].lie.bed.a) * f.lie.bed.r >= ((f.lie.box.x1 - f.lie.box.x0) + (fs[i - 1].lie.box.x1 - fs[i - 1].lie.box.x0)) / 2 - 1e-6);
    });
    return {
      count: young.length, groups: m.bed.groups.length, other: m.bed.groups.at(-1).name, along,
      inside: m.bed.outer <= spread, smaller: young.map((f) => f.lie.scale), width: m.bounds.maxX - m.bounds.minX, tipsWidth: spread * 2,
      labels: young.filter((f) => !f.el.hidden).length,
    };
  };
  for (const [roles, garden] of [[["member", "owner"], true], [["member"], false]]) {
    const { page, errors } = await newPage(t, { reducedMotion: "reduce" });
    await page.setContent(renderHtml(crowd(roles), { testHooks: true }));
    await grown(page);
    const got = await page.evaluate(look);
    const where = garden ? "on a garden's lawn" : "on one tree";
    assert.equal(got.count, 31, where);
    assert.equal(got.groups, 8, `eight stones ${where}`);
    assert.equal(got.other, "Other pages", where);
    assert.ok(got.along, `no two saplings over each other along a stone ${where}`);
    assert.ok(got.inside, `under the crown's spread ${where}`);
    assert.ok(got.smaller.every((k) => k < 0.25), `each drawn smaller ${where}`);
    assert.ok(got.width < got.tipsWidth * 1.6, `the tree keeps its size ${where} (${Math.round(got.width)} for a crown ${Math.round(got.tipsWidth)} wide)`);
    assert.equal(got.labels, 0, `no sapling's label at rest ${where}`);
    const { path, key } = await page.evaluate(() => {
      const front = vibegardenTest.model.ground.filter((g) => g.lie.kind === "sapling").sort((a, b) => a.lie.foot.y - b.lie.foot.y)[0];
      return { path: front.page.path, key: front.lie.bed.group };
    });
    const at = await stoneAt(page, key);
    await page.mouse.move(at.x, at.y);
    await page.locator(`.stone[data-key="${key}"].hot`).waitFor({ timeout: 2000 });
    await page.mouse.click(at.x, at.y);
    await bedIs(page, key);
    assert.ok(await page.evaluate((p) => { const f = vibegardenTest.model.ground.find((g) => g.page.path === p); return f.lie.scale > f.lie.bed.k; }, path), "grown at once");
    assert.deepEqual(errors, []);
  }
});

test("a page still lit on the tree when a stone opens is let go", async (t) => {
  const { page, errors } = await newPage(t);
  await page.setContent(renderHtml(withNursery(sampleGraph({ roles: ["member"] })), { testHooks: true }));
  await grown(page);
  const home = await page.evaluate(() => { const p = vibegardenTest.nodeOnScreen(vibegardenTest.model.root), r = document.getElementById("stage").getBoundingClientRect(); return { x: p.x + r.left, y: p.y + r.top }; });
  await page.mouse.move(home.x, home.y);
  await page.waitForFunction(() => (vibegardenTest.model.root.hov ?? 0) > 0.5, null, { timeout: 2000 });
  // Open while Home's light is still fading
  await page.evaluate(() => vibegardenTest.openBed("kind:Sign-in"));
  await bedIs(page, "kind:Sign-in");
  await page.evaluate(() => vibegardenTest.closeBed());
  await bedIs(page, null);
  assert.deepEqual(errors, []);
});

test("with one journey the bed lies round the trunk too, no furrows; a sapling with pages under it grows its branches, and a click off its saplings goes back", async (t) => {
  const { page, errors } = await newPage(t, { reducedMotion: "reduce" });
  const graph = sampleGraph({ roles: ["member"] });
  // A sapling with pages under it grows as a young tree with branches of its own
  const log = graph.nodes.find((n) => n.path === "/changelog" && n.role === "member");
  for (const p of ["/changelog/2024", "/changelog/2024/december", "/changelog/archive"]) graph.nodes.push({ ...log, id: log.id.replace("/changelog", p), path: p, label: p.split("/").pop(), reach: null });
  await page.setContent(renderHtml(graph, { testHooks: true }));
  await grown(page);
  const before = await page.evaluate(() => { const m = vibegardenTest.model, f = m.ground.find((g) => g.lie.kind === "sapling"); return { pages: f.lie.tree.branches.length, hidden: [...document.querySelectorAll(".pt")].filter((b) => b.hidden).length, bed: !!m.bed, rest: !!f.lie.rest, fallen: m.ground.filter((g) => g.lie.kind === "fallen").every((g) => !g.lie.rest && Math.abs(g.lie.foot.x) > m.bed.outer) }; });
  assert.deepEqual(before, { pages: 4, hidden: 4, bed: true, rest: true, fallen: true }, "the sapling carries every page under its first, on the bed; the fallen lie on the horizon beyond it");
  const at = await stoneAt(page, "path:changelog");
  await page.mouse.click(at.x, at.y);
  await bedIs(page, "path:changelog");
  const near = await page.evaluate(() => ({ labels: [...document.querySelectorAll(".pt")].filter((b) => !b.hidden).length, trail: document.getElementById("trail").classList.contains("on"), back: !document.getElementById("backArrow").inert, here: document.querySelector("#trail .crumb.here")?.textContent }));
  assert.deepEqual(near, { labels: 4, trail: true, back: true, here: "Changelog" });
  // A click off the isolated plot goes back to the garden.
  const off = await page.evaluate(() => { for (let x = 20; x < innerWidth; x += 16) for (let y = 80; y < innerHeight - 80; y += 16) if (!vibegardenTest.onGrown(x, y) && !vibegardenTest.bedHit(x, y) && document.elementFromPoint(x, y)?.id === "tree") return { x, y }; return null; });
  await page.mouse.move(off.x, off.y);
  await page.waitForFunction(() => document.getElementById("stage").classList.contains("on-back"), null, { timeout: 2000 });
  await page.mouse.click(off.x, off.y);
  await bedIs(page, null);
  assert.equal(await page.evaluate(() => document.getElementById("trail").classList.contains("on")), false, "one journey's tree has no trail");
  // A live snapshot in which a page links to the open stone's sapling ends
  // it at once: planted on the tree
  await page.evaluate(() => vibegardenTest.openBed("path:changelog"));
  await bedIs(page, "path:changelog");
  const linked = structuredClone(graph);
  for (const n of linked.nodes) if (n.path?.startsWith("/changelog")) n.reach = { from: "/", via: "link" };
  await page.evaluate((g) => vibegardenTest.applyGraph(g), linked);
  await page.waitForFunction(() => !vibegardenTest.bedOpen && !vibegardenTest.model.bed, null, { timeout: 3000 });
  assert.deepEqual(errors, []);
});

test("the app tag sits flush on the trunk and leaves the exposed route vein clickable", async (t) => {
  for (const width of [1440, 1000, 390]) {
    const { page, errors } = await newPage(t, { viewport: { width, height: 900 }, reducedMotion: "reduce", hasTouch: width === 390 });
    const graph = sampleGraph({ roles: width === 390 ? ["member"] : ["member", "guest"] });
    const matted = width === 1440;
    if (matted) graph.icon = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" fill="#fff"/><circle cx="16" cy="16" r="10" fill="#dc451d"/></svg>')}`;
    await page.setContent(renderHtml(graph, { testHooks: true }));
    await grown(page);
    const tag = page.getByRole("button", { name: "About sample-app" });
    const card = page.locator("#appTagInfo");
    const glint = tag.locator(".app-tag-glint");
    const icon = tag.locator("#appTagIcon");
    const animations = () => glint.evaluate((el) => Array.from(el.children, (spark) => getComputedStyle(spark).animationName));
    await glint.waitFor({ state: "visible" });
    // At the whole tree's view the glints alone mark the tag: the favicon shows once zoomed in
    await icon.waitFor({ state: "hidden" });
    assert.deepEqual(await animations(), ["none", "none", "none"], "only the still point shows with reduced motion");
    await page.emulateMedia({ reducedMotion: "no-preference" });
    assert.deepEqual(await animations(), ["app-tag-shine", "app-tag-shine", "app-tag-shine"]);
    if (width === 390) {
      const cycle = await glint.evaluate((el) => {
        const animations = el.getAnimations({ subtree: true });
        animations.forEach((animation) => animation.pause());
        return Array.from({ length: 25 }, (_, step) => {
          animations.forEach((animation) => { animation.currentTime = step * 300; });
          return Array.from(el.children, (spark) => Number(getComputedStyle(spark).opacity));
        });
      });
      assert.ok([12, 4, 20].every((step, spark) => cycle[step][spark] === 0.85), "each sparkle peaks in turn");
      assert.ok(cycle.every((opacities) => Math.max(...opacities) > 0.5), "a sparkle stays visible throughout the cycle");
    }
    await page.emulateMedia({ reducedMotion: "reduce" });
    await tag.hover();
    await page.mouse.wheel(0, width === 1440 ? -180 : -600);
    await icon.waitFor({ state: "visible" });
    await glint.waitFor({ state: "hidden" });
    const iconShare = await icon.evaluate((img) => parseFloat(getComputedStyle(img).width) / img.parentElement.clientWidth);
    assert.ok(iconShare > 0.55 && iconShare < 0.7, "the favicon sits in the carving with wood round it");

    const finish = await tag.evaluate((el) => ({
      blend: getComputedStyle(el.querySelector("img")).mixBlendMode,
      tint: el.style.getPropertyValue("--tag-tint").match(/\d+/g)?.map(Number),
      bark: getComputedStyle(el.querySelector(".app-tag-carving")).getPropertyValue("--tag-bark"),
      trunk: vibegardenTest.model.root.segment.colour,
    }));
    assert.equal(finish.blend, "multiply", "pale pixels blend into the exposed wood");
    assert.ok(matted ? finish.tint?.[0] > finish.tint?.[2] : finish.tint?.[2] > finish.tint?.[0], "the carving takes its tint from the mark");
    assert.equal(finish.bark, finish.trunk, "the carving draws its tones from the bark");
    if (width === 1440) {
      const size = () => tag.evaluate(el => ({
        pixels: parseFloat(el.style.getPropertyValue("--tag-width")),
        zoom: vibegardenTest.cam.k,
      }));
      const before = await size();
      await tag.hover();
      await page.mouse.wheel(0, -900);
      await page.waitForFunction(k => vibegardenTest.cam.k > k, before.zoom);
      const after = await size();
      assert.ok(after.pixels > before.pixels, "the carving grows as the camera zooms in");
      assert.ok(Math.abs(after.pixels / after.zoom - before.pixels / before.zoom) < 0.02, "the carving keeps its size relative to the trunk");
    }
    await page.mouse.wheel(0, width === 1440 ? 1200 : 700);
    await glint.waitFor({ state: "visible" });
    assert.equal(await icon.isVisible(), false, "zooming back out hides the favicon again: the glimmer alone marks the tag");
    if (width === 390) await tag.tap();
    else await tag.click();
    await card.waitFor({ state: "visible" });
    await page.locator("#appTagInfo[data-positioned]").waitFor();
    assert.equal(await card.getByRole("heading").textContent(), "sample-app");
    assert.equal(await card.locator("time").textContent(), "Nov 20, 2026");
    assert.equal(await tag.getAttribute("aria-expanded"), "true");
    const bounds = await card.boundingBox();
    const tagBounds = await tag.boundingBox();
    assert.ok(bounds.x >= 10 && bounds.x + bounds.width <= width - 10 &&
      bounds.y + bounds.height <= 900 && Math.abs(bounds.y - tagBounds.y) <= bounds.height + 10);
    await page.keyboard.press("Escape");
    await card.waitFor({ state: "hidden" });
    assert.equal(await tag.getAttribute("aria-expanded"), "false");
    await tag.press("Enter");
    await card.waitFor({ state: "visible" });
    await card.getByRole("button", { name: "Close app information" }).click();
    await card.waitFor({ state: "hidden" });

    const placement = await page.evaluate(() => {
      const T = vibegardenTest, stem = T.model.root.segment;
      const tag = document.getElementById("appTag").getBoundingClientRect();
      const marker = document.querySelector("#appTag").matches("[data-glint]") ? ".app-tag-glint" : ".app-tag-carving";
      const plate = document.querySelector(marker).getBoundingClientRect();
      const points = stem.samples.map((p) => T.toScreen(p.x, p.y));
      const cy = plate.y + plate.height / 2, cx = plate.x + plate.width / 2;
      const trunk = points.reduce((a, b) => Math.abs(a.y - cy) < Math.abs(b.y - cy) ? a : b);
      const exposedVein = points.find((p) => (p.y < tag.top || p.y > tag.bottom) &&
        document.elementFromPoint(p.x, p.y)?.id === "tree" && !T.nodeAt(p.x, p.y) &&
        T.routeAt(p.x, p.y)?.source.page.path === "/");
      return { offset: Math.abs(cx - trunk.x), exposedVein };
    });
    assert.ok(placement.offset < 2, `the marker sits on the trunk at ${width} px`);
    assert.ok(placement.exposedVein, `the vein still takes clicks outside the tag at ${width} px`);
    await page.mouse.click(placement.exposedVein.x, placement.exposedVein.y);
    await modeIs(page, "replay");
    await tag.waitFor({ state: "hidden" });
    assert.deepEqual(errors, []);
  }

  const { page, errors } = await newPage(t, { reducedMotion: "reduce" });
  const graph = sampleGraph({ roles: ["member"] });
  delete graph.firstCommitDate;
  delete graph.icon;
  graph.title = "Sample"; // the name its code gives it, over its folder's
  await page.setContent(renderHtml(graph));
  const tag = page.getByRole("button", { name: "About Sample", exact: true });
  await tag.hover();
  await page.mouse.wheel(0, -600);
  await tag.locator(".app-tag-symbol").waitFor({ state: "visible" });
  await tag.click();
  const card = page.locator("#appTagInfo");
  await card.getByText("Unavailable").waitFor({ state: "visible" });
  await page.mouse.click(8, 180);
  await card.waitFor({ state: "hidden" });
  assert.deepEqual(errors, []);
});

// Its patch reaches a little past --tag-width (viewer.css)
test("the carving stays within the trunk, on a tree of one page as on a grown one", async (t) => {
  const full = sampleGraph({ roles: ["member"] });
  full.icon = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><circle cx="16" cy="16" r="16" fill="#dc451d"/></svg>')}`;
  for (const graph of [full, { ...full, nodes: full.nodes.filter((n) => n.path === "/") }]) for (const ago of [undefined, "2y", "11m"]) {
    const { page, errors } = await newPage(t, { reducedMotion: "reduce" });
    await page.setContent(renderHtml(graph, { testHooks: true }));
    await grown(page);
    await page.evaluate((ago) => { vibegardenTest.ago = ago; }, ago);
    await page.waitForFunction((ago) => { const el = document.getElementById("appTag"); return !el.hidden && el.dataset.ago === ago; }, ago);
    const { patch, trunk, letters } = await page.evaluate(() => {
      const T = vibegardenTest, stem = T.model.root.segment, el = document.querySelector("#appTag .app-tag-carving"), cut = document.getElementById("appTagCut");
      return { patch: parseFloat(getComputedStyle(el, "::before").width), letters: parseFloat(getComputedStyle(cut).width) || 0, trunk: 2 * T.radAt(stem, 0.5) * T.cam.k };
    });
    assert.ok(patch > 5 && patch < trunk * 0.93, `bark shows on both sides of ${ago ?? "the favicon"} (${patch} of ${trunk})`);
    if (ago) assert.ok(letters < patch * 0.8, `${ago} has bare wood round it`);
    assert.deepEqual(errors, []);
    await page.close();
  }
});

// Spec: docs/specs/2026-12-18-one-node-per-page-design.md
test("every page stands in the same place whoever looks", async (t) => {
  const base = sampleGraph({ roles: ["guest", "member"] });
  // Visitor lacks most of the dashboard, so its branches weigh otherwise
  const graph = { ...base, nodes: base.nodes.filter((n) => !(n.role === "guest" && n.path.startsWith("/dashboard/"))) };
  const { page, errors } = await newPage(t, { reducedMotion: "reduce" });
  await page.setContent(renderHtml(graph, { testHooks: true }));
  await grown(page);
  // Each page's place on the tree, and which lie on the ground (a fallen
  // piece lies as its leaves let it, and those are the journey's)
  const places = () => page.evaluate(() => {
    const info = vibegardenTest.model.info, lies = (n) => { for (let k = n; k; k = k.parent && info.get(k.parent.id)) if (k.off) return k.off; return null; };
    return Object.fromEntries([...info.values()].map((n) => [n.page.path, lies(n) ?? [Math.round(n.pos.x * 10), Math.round(n.pos.y * 10)]]));
  });
  const absent = () => page.evaluate(() => vibegardenTest.model.pages.filter((p) => p.absent).map((p) => p.path).sort());
  const guest = await places(), guestAbsent = await absent();
  const camera = await page.evaluate(() => ({ ...vibegardenTest.cam }));
  await pickJourney(page, "member");
  assert.deepEqual(await places(), guest, "the same tree");
  // (it fits the tree again, whose fallen pieces lie a little otherwise)
  const now = await page.evaluate(() => ({ ...vibegardenTest.cam }));
  assert.ok(Math.abs(now.k / camera.k - 1) < 0.01 && Math.hypot(now.x - camera.x, now.y - camera.y) < 2, "the camera stays");
  assert.ok(guestAbsent.length > 2 && guestAbsent.every((p) => p.startsWith("/dashboard/")), "Visitor's tree keeps the dashboard's places");
  assert.deepEqual(await absent(), [], "Member has them all");
  assert.deepEqual(errors, []);
});

test("a journey change leaves the seedlings and their plots where they are", async (t) => {
  const { page, errors } = await newPage(t);
  const graph = withNursery(sampleGraph({ roles: ["member", "guest", "admin"] }));
  const absent = { guest: new Set(["/status", "/verify-email", "/forgot-password"]), member: new Set(["/privacy"]) };
  graph.nodes = graph.nodes.filter((n) => !absent[n.role]?.has(n.path));
  await page.setContent(renderHtml(graph, { testHooks: true }));
  await grown(page);
  const ground = () => page.evaluate(() => {
    const m = vibegardenTest.model;
    const plots = m.bed.rings.flatMap((ring) => ring.stones.filter((s) => s.key).map((s) => [s.key, Math.round(s.a0 * 1000), Math.round(ring.r0)]));
    const seeds = Object.fromEntries(m.ground.filter((f) => f.lie.kind === "sapling").map((f) => [f.page.path, [Math.round(f.lie.foot.x * 10), Math.round(f.lie.foot.y * 10)]]));
    return { plots, seeds };
  });
  const member = await ground();
  assert.ok(Object.keys(member.seeds).length > 3, "the fixture has seedlings");
  await page.evaluate(() => vibegardenTest.enterTree("guest"));
  assert.equal(await page.evaluate(() => vibegardenTest.reshaping), false, "nothing moves");
  assert.deepEqual(await ground(), member, "the same seedlings in the same plots");

  await page.waitForFunction(() => !vibegardenTest.reshaping);
  await page.locator('.stone[data-key="kind:Sign-in"]').dispatchEvent("click");
  await bedIs(page, "kind:Sign-in");
  // Admin, from the app's menu
  await page.locator("#appMenuToggle").click();
  // Pressed and read at one moment: from out here, a busy computer may already be past it
  const admin = page.locator('#appMenu button[data-role="admin"]');
  await admin.waitFor();
  assert.equal(await admin.evaluate((b) => { b.click(); return vibegardenTest.role; }), "guest", "the open plot closes before the lens turns");
  await page.waitForFunction(() => vibegardenTest.role === "admin" && !vibegardenTest.bedOpen && !vibegardenTest.reshaping, null, { timeout: 30000 });
  assert.deepEqual(errors, []);
});

test("an account's area is in its own journey's tree alone: Admin's pages aren't on Member's tree", async (t) => {
  const { page, errors } = await newPage(t);
  const base = sampleGraph({ roles: ["member", "admin"] });
  // As the engine builds it: Roles is an Admin's page, so Member's journey hasn't it
  const graph = { ...base, nodes: base.nodes.filter((n) => !(n.role === "member" && n.path === "/dashboard/team/roles")) };
  await page.setContent(renderHtml(graph, { testHooks: true }));
  await grown(page);
  // On Member's tree Roles only keeps its place: not Member's page, no label
  const labels = () => page.evaluate(() => vibegardenTest.model.branches.filter((b) => !b.page.absent).map((b) => b.page.path));
  assert.equal(await page.evaluate(() => vibegardenTest.model.root.page.role), "member");
  assert.ok(!(await labels()).includes("/dashboard/team/roles"), "not on Member's tree");
  assert.equal(await page.locator('.pt[aria-label^="Roles,"]:visible').count(), 0, "no label for it");
  // Not drawn: its wood is hidden, though it keeps its place
  assert.deepEqual(await page.evaluate(() => vibegardenTest.model.segments.filter((s) => s.node?.page.path === "/dashboard/team/roles").map((s) => s.hidden)), [true], "its wood isn't drawn");
  assert.equal(await page.evaluate(() => vibegardenTest.model.segments.find((s) => s.node?.page.path === "/dashboard/team").hidden), false, "Member's own page above it is");
  // Search finds it, says whose it is, and goes to them
  await fillSearch(page, "roles");
  const result = page.locator("#results [role=option]").filter({ hasText: "Roles" });
  assert.equal(await result.locator("small").textContent(), "Admin’s page", "search says whose it is");
  await result.dispatchEvent("pointerdown");
  await page.waitForFunction(() => vibegardenTest.role === "admin" && vibegardenTest.model.byId.get(vibegardenTest.selected)?.path === "/dashboard/team/roles", null, { timeout: 3000 });
  assert.ok((await labels()).includes("/dashboard/team/roles"), "on Admin's tree");
  assert.deepEqual(errors, []);
});

test("this browser's own sign-in is handed over with no click for a journey that needs one, with no words, and turned back on from the tape", async (t) => {
  const { page, errors } = await newPage(t);
  const live = { mend: { url: "/vibegarden/mend/", token: "tok", header: "x-vibegarden-mend" }, take: { url: "/vibegarden/signin/", token: "tk", header: "x-vibegarden-take" } };
  const waiting = sampleGraph({ needs: { member: "none" } });
  const asked = [];
  // The garden at the app's own address, as after vibegarden init
  await page.route("http://garden.test/**", async (route) => {
    const r = route.request(), url = new URL(r.url());
    if (url.pathname === "/vibegarden/") return route.fulfill({ contentType: "text/html; charset=utf-8", body: renderHtml(waiting, { testHooks: true, live }) });
    if (!url.pathname.startsWith("/vibegarden/signin/")) return route.fulfill({ status: 404, body: "" });
    if (url.pathname === "/vibegarden/signin/heard") return route.fulfill({ status: 204, body: "" });
    const action = url.pathname.split("/").pop();
    asked.push({ action, token: r.headers()["x-vibegarden-take"], type: r.headers()["content-type"], body: JSON.parse(r.postData()) });
    await route.fulfill({ contentType: "application/json", body: JSON.stringify(action === "take" ? { ok: true, took: false, who: "member" } : { ok: true }) });
  });
  // The person is signed in to their app in this browser
  await page.addInitScript(() => { try { if (!localStorage.getItem("sb-app-auth-token")) localStorage.setItem("sb-app-auth-token", "t1"); localStorage.setItem("vibegarden:theme", "day"); document.cookie = "seen=1"; } catch {} });
  await page.goto("http://garden.test/vibegarden/");
  await grown(page);
  const until = async (n) => { for (let i = 0; i < 100 && asked.length < n; i++) await page.waitForTimeout(20); assert.equal(asked.length, n); };
  await until(1);
  assert.deepEqual(asked[0], { action: "take", token: "tk", type: "application/json", body: { storage: { "sb-app-auth-token": "t1" }, seen: ["seen"] } }, "what the app keeps here, and none of the garden's own");
  assert.equal(await page.locator(".tape").count(), 1, "one that doesn't get in leaves the tape");
  assert.equal(await page.locator(".tape .tape-use").count(), 0);

  // The person signs in to the app in another tab: the new one follows
  await page.evaluate(() => { localStorage.setItem("sb-app-auth-token", "t2"); dispatchEvent(new StorageEvent("storage", { key: "sb-app-auth-token", storageArea: localStorage })); });
  await until(2);
  assert.deepEqual(asked[1].body.storage, { "sb-app-auth-token": "t2" });
  // The garden's own keys changing is nothing to hand over
  await page.evaluate(() => dispatchEvent(new StorageEvent("storage", { key: "vibegarden:theme", storageArea: localStorage })));
  await page.waitForTimeout(600);
  assert.equal(asked.length, 2);

  // It got in: the tape goes, and nothing more is said
  const got = sampleGraph();
  Object.assign(got.roles.find((r) => r.name === "member"), { signin: "ok", borrowed: true });
  await page.evaluate((g) => vibegardenTest.receive({ graph: g }), got);
  await page.waitForFunction(() => !document.querySelector(".tape"), null, { timeout: 3000 });
  assert.equal(await page.getByText("this browser’s sign-in", { exact: false }).count(), 0, "no line about it");
  await page.evaluate(() => vibegardenTest.enterTree("member"));
  assert.equal(await page.getByText("this browser’s sign-in", { exact: false }).count(), 0, "nor in its tree");
  // The copy ran out with no tab to renew it: the app, out of sight at its
  // own address, renews its own, once
  const ranOut = sampleGraph();
  Object.assign(ranOut.roles.find((r) => r.name === "member"), { signin: "out", borrowed: true });
  await page.evaluate((g) => vibegardenTest.receive({ graph: g }), ranOut);
  await page.waitForFunction(() => document.querySelectorAll("iframe[hidden][sandbox]").length === 1, null, { timeout: 3000 });
  assert.deepEqual(await page.evaluate(() => { const f = document.querySelector("iframe[hidden][sandbox]"); return [f.src, f.getAttribute("sandbox")]; }), ["http://garden.test/", "allow-scripts allow-same-origin"]);
  assert.equal(await page.locator(".tape .tape-lead").textContent(), "Member’s sign-in ran out.");
  await page.evaluate((g) => vibegardenTest.receive({ graph: g }), got);
  await page.waitForFunction(() => !document.querySelector(".tape"), null, { timeout: 4000 });
  const before = asked.length;

  // Taking turned off (an earlier "Don’t use it"): the tape is back, and
  // nothing is handed over until the person says so
  const off = sampleGraph({ needs: { member: "none" } });
  off.borrowing = "off";
  await page.evaluate((g) => vibegardenTest.receive({ graph: g }), off);
  await page.locator(".tape .tape-use").waitFor({ timeout: 3000 });
  await page.evaluate(() => { localStorage.setItem("sb-app-auth-token", "t3"); dispatchEvent(new StorageEvent("storage", { key: "sb-app-auth-token", storageArea: localStorage })); });
  await page.waitForTimeout(600);
  assert.equal(asked.length, before, "nothing taken while it is off");
  assert.equal(await page.locator(".tape .tape-use").textContent(), "Use this browser’s sign-in");
  await page.locator(".tape .tape-use").click();
  await until(before + 1);
  assert.deepEqual(asked.at(-1).body, { storage: { "sb-app-auth-token": "t3" }, seen: ["seen"], use: true, again: true });
  await page.waitForFunction(() => document.querySelector(".tape .tape-say")?.textContent === "This browser’s sign-in doesn’t open Member’s pages.", null, { timeout: 2000 });
  assert.deepEqual(errors, []);

  // A saved file has no host to hand anything to
  const saved = await newPage(t);
  await saved.page.setContent(renderHtml(got, { testHooks: true }));
  await grown(saved.page);
  assert.equal(await saved.page.evaluate(() => vibegardenTest.borrowOffer()), null);
});

// A second account's tape: the person says whose this browser's sign-in
// is, or signs in as someone else in the window. Spec:
// docs/specs/2026-12-18-sign-in-that-holds-design.md, D1
test("a second account's tape offers this browser's sign-in by name and a sign-in as someone else; once it is said to be theirs, the first user's tape asks", async (t) => {
  const { page, errors } = await newPage(t);
  const live = { mend: { url: "/vibegarden/mend/", token: "tok", header: "x-vibegarden-mend" }, take: { url: "/vibegarden/signin/", token: "tk", header: "x-vibegarden-take" } };
  const two = sampleGraph({ roles: ["member", "guest", "admin"], needs: { admin: "none" } });
  const asked = [], windows = [];
  await page.route("http://garden.test/**", async (route) => {
    const r = route.request(), url = new URL(r.url());
    if (url.pathname === "/vibegarden/") return route.fulfill({ contentType: "text/html; charset=utf-8", body: renderHtml(two, { testHooks: true, live }) });
    // The page asks heard every few seconds, with nothing in it: no offer
    if (url.pathname === "/vibegarden/signin/heard") return route.fulfill({ status: 204, body: "" });
    if (url.pathname.startsWith("/vibegarden/signin/")) { asked.push(JSON.parse(r.postData())); return route.fulfill({ contentType: "application/json", body: JSON.stringify({ ok: true, took: false, who: "admin" }) }); }
    if (url.pathname.startsWith("/vibegarden/mend/")) { windows.push(JSON.parse(r.postData())); return route.fulfill({ status: 202, contentType: "application/json", body: '{"ok":true}' }); }
    return route.fulfill({ status: 404, body: "" });
  });
  await page.addInitScript(() => { try { localStorage.setItem("sb-app-auth-token", "t1"); } catch {} });
  await page.goto("http://garden.test/vibegarden/");
  await grown(page);
  await pickJourney(page, "admin");
  const tape = page.locator('.tape[data-role="admin"]');
  await tape.locator("button").first().waitFor({ timeout: 4000 });
  assert.deepEqual(await tape.locator("button").allTextContents(), ["Use this browser’s sign-in", "Sign in as someone else"]);
  assert.match(await tape.locator(".tape-use").getAttribute("class"), /primary/, "the first thing to press");
  assert.equal(asked.length, 0, "nothing handed over for a second account with no word");
  await tape.locator(".tape-use").click();
  for (let i = 0; i < 50 && !asked.length; i++) await page.waitForTimeout(20);
  assert.deepEqual(asked[0], { storage: { "sb-app-auth-token": "t1" }, seen: [], use: true, again: true, who: "admin" });
  await page.waitForFunction(() => document.querySelector('.tape[data-role="admin"] .tape-say')?.textContent === "This browser’s sign-in doesn’t open Admin’s pages.", null, { timeout: 2000 });
  await tape.locator(".tape-go").click();
  for (let i = 0; i < 50 && !windows.length; i++) await page.waitForTimeout(20);
  assert.equal(windows[0].who, "admin", "as someone else: the window");

  // Said to be Admin's: Member's tape asks for it by name, and nothing is
  // handed to Member with no click
  const said = sampleGraph({ roles: ["member", "guest", "admin"], needs: { member: "none" } });
  Object.assign(said.roles.find((r) => r.name === "admin"), { signin: "ok", borrowed: true });
  said.browserIs = "admin";
  const before = asked.length;
  await page.evaluate((g) => vibegardenTest.receive({ graph: g }), said);
  await pickJourney(page, "member");
  const mine = page.locator('.tape[data-role="member"]');
  await mine.locator(".tape-use").waitFor({ timeout: 4000 });
  assert.deepEqual(await mine.locator("button").allTextContents(), ["Sign in", "Use this browser’s sign-in"]);
  await page.waitForTimeout(500);
  assert.ok(asked.slice(before).every((b) => b.who === "admin"), "only Admin's copy is followed");
  assert.deepEqual(errors, []);
});

test("Sign in opens the app's own sign-in in a sheet over the garden: taken once it is signed in, a tab when it can't be shown, the window on request", async (t) => {
  const { page, errors } = await newPage(t);
  const live = { mend: { url: "/vibegarden/mend/", token: "tok", header: "x-vibegarden-mend" }, take: { url: "/vibegarden/signin/", token: "tk", header: "x-vibegarden-take" } };
  const waiting = sampleGraph({ needs: { member: "none" } });
  const asked = [], windows = [];
  let signedIn = false;
  const html = (body) => `<!doctype html><html><head><title>App</title></head><body>${body}</body></html>`;
  await page.context().route("http://garden.test/**", async (route) => {
    const r = route.request(), url = new URL(r.url());
    if (url.pathname === "/vibegarden/") return route.fulfill({ contentType: "text/html; charset=utf-8", body: renderHtml(waiting, { testHooks: true, live }) });
    // The page asks heard every few seconds, with nothing in it: no offer
    if (url.pathname === "/vibegarden/signin/heard") return route.fulfill({ status: 204, body: "" });
    if (url.pathname.startsWith("/vibegarden/signin/")) { asked.push(JSON.parse(r.postData())); return route.fulfill({ contentType: "application/json", body: JSON.stringify({ ok: true, took: signedIn, who: "member" }) }); }
    if (url.pathname.startsWith("/vibegarden/mend/")) { windows.push(JSON.parse(r.postData())); return route.fulfill({ status: 202, contentType: "application/json", body: '{"ok":true}' }); }
    // The app: a visitor is sent to sign in, and back once signed in
    if (url.pathname === "/login") return route.fulfill({ contentType: "text/html", body: html('<h1>Log in</h1><form><input type="email"><input type="password"><a id="google" href="http://accounts.test/">Continue with Google</a></form>') });
    if (url.pathname === "/onboarding") return route.fulfill({ contentType: "text/html", body: html(signedIn ? "<h1>Welcome</h1>" : '<script>location.replace("/login")</script>') });
    return route.fulfill({ status: 404, body: "" });
  });
  await page.context().route("http://accounts.test/**", (route) => route.fulfill({ contentType: "text/html", headers: { "x-frame-options": "DENY" }, body: html('<h1>Choose an account</h1><a id="back" href="http://garden.test/onboarding">Continue</a>') }));
  await page.goto("http://garden.test/vibegarden/");
  await grown(page);
  // The viewer opens on Visitor, the journey with pages to show: Member's is chosen
  await pickJourney(page, "member");
  for (let i = 0; i < 50 && !asked.length; i++) await page.waitForTimeout(20);
  const offers = () => asked.length;
  const start = offers();

  // Sign in: the sheet, on a page a visitor is stopped at, which the app sends to its sign-in
  const sheet = page.locator(".sheet");
  await page.locator('.tape[data-role="member"] .tape-go').click();
  await sheet.waitFor({ timeout: 3000 });
  assert.equal(await sheet.getAttribute("aria-label"), "Sign in to see Member’s pages");
  assert.equal(await sheet.locator("h2").textContent(), "Sign in to see Member’s pages");
  assert.equal(await sheet.locator(".sheet-words p").textContent(), "This is your app, live: sign in as you usually do.");
  assert.equal(await sheet.locator(".close").getAttribute("aria-label"), "Close sign-in");
  assert.equal(await sheet.locator(".sheet-frame").getAttribute("src"), "http://garden.test/onboarding");
  const frame = page.frameLocator(".sheet-frame");
  await frame.locator("input[type=password]").waitFor({ timeout: 3000 });
  await page.waitForTimeout(1500);
  assert.equal(offers(), start, "nothing is handed over while a password is asked for");
  assert.deepEqual(windows, [], "and no window was opened");
  assert.equal(await page.evaluate(() => vibegardenTest.role), "member", "the garden stays as it was behind it");

  // The person signs in there: back on the app, what the browser holds is taken, and the sheet goes
  signedIn = true;
  await frame.locator("body").evaluate(() => { location.href = "/onboarding"; });
  await sheet.waitFor({ state: "detached", timeout: 6000 });
  assert.deepEqual(asked.at(-1), { storage: {}, seen: [], use: true });

  // A sign-in that leaves the app can't be shown in a frame: a tab of this browser, by the person's press
  signedIn = false;
  await page.locator('.tape[data-role="member"] .tape-go').click();
  await frame.locator("#google").click();
  await sheet.locator(".sheet-away").waitFor({ timeout: 6000 });
  assert.equal(await sheet.locator(".sheet-away p").textContent(), "This sign-in can’t be shown here.");
  assert.equal(await sheet.locator(".sheet-frame").count(), 0);
  const [tab] = await Promise.all([page.context().waitForEvent("page"), sheet.getByRole("button", { name: "Sign in in a new tab" }).click()]);
  await page.waitForFunction(() => document.querySelector(".sheet .sheet-say")?.textContent === "Sign in in the tab that just opened…", null, { timeout: 3000 });
  await tab.waitForLoadState();
  assert.equal(tab.url(), "http://garden.test/login", "the app's own sign-in, in a tab");
  await tab.locator("#google").click();
  await tab.locator("#back").waitFor();
  signedIn = true;
  await tab.locator("#back").click();
  await sheet.waitFor({ state: "detached", timeout: 8000 });
  for (let i = 0; i < 50 && !tab.isClosed(); i++) await page.waitForTimeout(40);
  assert.equal(tab.isClosed(), true, "the tab closes by itself once it is signed in");

  // Use a separate window: the Chrome window, as before; Esc and × close the sheet alone
  signedIn = false;
  await page.locator('.tape[data-role="member"] .tape-go').click();
  await sheet.waitFor({ timeout: 3000 });
  await page.keyboard.press("Escape");
  await sheet.waitFor({ state: "detached", timeout: 3000 });
  assert.equal(await page.evaluate(() => vibegardenTest.role), "member", "Esc closed the sheet, not the view");
  await page.locator('.tape[data-role="member"] .tape-go').click();
  await sheet.getByRole("button", { name: "Use a separate window" }).click();
  await sheet.waitFor({ state: "detached", timeout: 3000 });
  for (let i = 0; i < 50 && !windows.length; i++) await page.waitForTimeout(20);
  assert.deepEqual(windows, [{ who: "member", path: "/onboarding", paths: ["/dashboard", "/settings", "/dashboard/projects"] }]);
  await page.waitForFunction(() => document.querySelector(".tape .tape-say")?.textContent === "Sign in in the Chrome window that just opened…", null, { timeout: 2000 });

  // Another account signs in in its own window: its tape's button opens no sheet
  const two = sampleGraph({ roles: ["member", "guest", "admin"], needs: { admin: "none" } });
  await page.evaluate((g) => vibegardenTest.receive({ graph: g }), two);
  await pickJourney(page, "admin");
  await page.locator('.tape[data-role="admin"] .tape-go').waitFor({ timeout: 4000 });
  await page.locator('.tape[data-role="admin"] .tape-go').click();
  for (let i = 0; i < 50 && windows.length < 2; i++) await page.waitForTimeout(20);
  assert.equal(windows.at(-1).who, "admin");
  assert.equal(await sheet.count(), 0);
  assert.deepEqual(errors, []);
});

test("a journey that needs a sign-in is taped: one Sign in for its whole tree, its pages' names behind it and a press on one leading to it, gone once it is signed in; a visitor's gated pages stay on the tree", async (t) => {
  const { page, errors } = await newPage(t);
  const asked = [];
  await page.route("http://garden.test/vibegarden/mend/*", async (route) => {
    // The page here is a set content, so its requests are cross-origin
    const r = route.request(), cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "content-type, x-vibegarden-mend" };
    if (r.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    asked.push({ action: r.url().split("/").pop(), token: r.headers()["x-vibegarden-mend"], body: JSON.parse(r.postData()) });
    await route.fulfill({ status: 202, contentType: "application/json", headers: cors, body: '{"ok":true}' });
  });
  const live = { mend: { url: "http://garden.test/vibegarden/mend/", token: "tok", header: "x-vibegarden-mend" } };
  // Member has no sign-in yet: nothing of its tree was opened
  const waiting = sampleGraph({ needs: { member: "none" } });
  assert.deepEqual(waiting.roles.map((r) => [r.name, r.signin]), [["member", "none"], ["guest", undefined]]);
  await page.setContent(renderHtml(waiting, { testHooks: true, live }));
  await grown(page);
  // The viewer opens on the journey that has pages to show, with no ask over it
  assert.deepEqual(await page.evaluate(() => [vibegardenTest.role, document.querySelector(".app").hasAttribute("data-taped")]), ["guest", false]);
  await pickJourney(page, "member");
  // In the garden: tape on Member's tree alone, with its one button
  const tapes = () => page.evaluate(() => [...document.querySelectorAll(".tape")].map((b) => [b.dataset.role, b.hidden, b.getAttribute("aria-label")]));
  assert.deepEqual(await tapes(), [["member", false, "Member · Signed in: needs a sign-in"]]);
  assert.equal(await page.locator(".tape .tape-lead").textContent(), "Member’s pages need a sign-in.");
  assert.equal(await page.locator(".tape-band").count(), 0, "the tape is on the ground alone: nothing printed across the tree");
  assert.deepEqual(await page.evaluate(() => [vibegardenTest.taped("member"), vibegardenTest.taped("guest")]), [true, false]);
  await page.locator('.tape[data-role="member"] .tape-go').click();
  await page.waitForFunction(() => document.querySelector(".tape .tape-say")?.textContent === "Sign in in the Chrome window that just opened…", null, { timeout: 2000 });
  // The window opens on a page a visitor is kept out of, and the sign-in is judged by a few of them
  // (the words come before the request reaches the host)
  for (let i = 0; i < 50 && !asked.length; i++) await page.waitForTimeout(20);
  assert.deepEqual(asked, [{ action: "signin", token: "tok", body: { who: "member", path: "/onboarding", paths: ["/dashboard", "/settings", "/dashboard/projects"] } }]);
  assert.equal(await page.evaluate(() => vibegardenTest.role), "member", "the button doesn't fly into the tree");
  await page.evaluate(() => vibegardenTest.receive({ mend: { who: "member", path: "/onboarding", state: "failed", opens: null, message: "No signed-in local session was detected within five minutes" } }));
  assert.equal(await page.locator(".tape .tape-say").textContent(), "No signed-in local session was detected within five minutes");
  // Somebody else's account: said by their names, and whose it is now
  await page.evaluate(() => vibegardenTest.receive({ mend: { who: "member", path: "/onboarding", state: "done", opens: false, is: "recruiter", message: null } }));
  assert.equal(await page.locator(".tape .tape-say").textContent(), "That’s Recruiter’s sign-in, so it’s kept for Recruiter. Sign in again as Member.");

  // Inside the taped tree: the tape stays, and behind it every page keeps its name
  assert.deepEqual(await tapes(), [["member", false, "Member · Signed in: needs a sign-in"]]);
  assert.deepEqual(await page.evaluate(() => [document.getElementById("points").inert, document.querySelector(".app").hasAttribute("data-taped")]), [false, true]);
  const names = await page.evaluate(() => vibegardenTest.model.branches.filter((n) => !n.el.hidden).map((n) => [n.page.label, n.el.querySelector(".tag").firstChild.textContent, n.el.disabled, n.el.closest("[inert], [aria-hidden=true]") !== null]));
  assert.ok(names.length > 8, "the tree's pages are there");
  assert.deepEqual(names.filter(([label, said, off, hid]) => said !== label || off || hid), [], "each with its name from the code, there to be read");
  assert.ok(Number(await page.locator('.pt[aria-label^="Pricing,"] .tag').evaluate((tag) => getComputedStyle(tag).color.match(/[\d.]+/g)?.[3] ?? 1)) > 0, "in ink, not a grey bar");
  // The ask stands clear of every name and node
  assert.deepEqual(await page.evaluate(() => {
    const ask = document.querySelector('.tape[data-role="member"] .tape-ask').getBoundingClientRect();
    return [...document.querySelectorAll(".pt:not(.quiet):not([hidden]) .tag")].filter((tag) => { const r = tag.getBoundingClientRect(); return r.right > ask.left && r.left < ask.right && r.bottom > ask.top && r.top < ask.bottom; }).map((tag) => tag.firstChild.textContent);
  }), [], "no name under it");
  // A press on a name opens its page, pending, with what the ask has to press
  await page.locator('.pt[aria-label^="Pricing,"]').dispatchEvent("click");
  await page.waitForFunction(() => document.querySelector(".app").dataset.mode === "replay", null, { timeout: 3000 });
  assert.equal(await page.locator("#replayPending").innerText(), "Pending, found in the code, never opened");
  assert.deepEqual(await page.locator("#view .noshot .mend-do button").evaluateAll((all) => all.map((b) => b.textContent)), await page.locator('.tape[data-role="member"] .tape-ask button').evaluateAll((all) => all.map((b) => b.textContent)), "the same buttons");
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => document.querySelector(".app").dataset.mode === "tree", null, { timeout: 3000 });
  // Once the tree is back at its size
  await page.waitForFunction(() => { const at = JSON.stringify(vibegardenTest.cam), still = window.camWas === at; window.camWas = at; return still && !document.querySelector(".app").hasAttribute("data-tree-moving"); }, null, { polling: 250, timeout: 5000 });
  // The tree still pans behind the ask
  // Past the column of changes, which stands over the stage's left past a phone
  const held = await page.evaluate(() => {
    const s = document.getElementById("stage").getBoundingClientRect(), col = document.getElementById("changesPanel");
    const left = col?.checkVisibility() ? Math.max(s.left, col.getBoundingClientRect().right) : s.left;
    return { x: left + 70, y: s.top + s.height * 0.3, cam: { ...vibegardenTest.cam } };
  });
  await page.mouse.move(held.x, held.y);
  await page.mouse.down();
  await page.mouse.move(held.x + 90, held.y + 40, { steps: 5 });
  await page.mouse.up();
  const panned = await page.evaluate(() => ({ ...vibegardenTest.cam }));
  assert.ok(Math.abs(panned.x - held.cam.x) > 20 && panned.k === held.cam.k, `the drag moves the tree, from ${JSON.stringify(held.cam)} to ${JSON.stringify(panned)}`);
  assert.equal(await page.evaluate(() => vibegardenTest.role), "member");
  const node = await page.evaluate(() => { const n = vibegardenTest.model.branches.find((b) => b.page.path === "/pricing"), p = vibegardenTest.nodeOnScreen(n), s = document.getElementById("stage").getBoundingClientRect(); return { x: s.left + p.x, y: s.top + p.y, found: !!vibegardenTest.nodeAt(p.x, p.y, null) }; });
  assert.ok(node.found, "the node is there");
  await page.mouse.move(node.x, node.y, { steps: 3 });
  await page.waitForTimeout(120);
  assert.equal(await page.evaluate(() => document.getElementById("stage").dataset.section ?? null), null, "but lights nothing");
  // The Sitemap still opens its pages, and a pending one has the button and says to sign in
  await pick(page, "Pricing");
  await page.waitForFunction(() => document.querySelector("#view .noshot .next")?.textContent === "Next: Sign in once: the garden then pictures this journey's pages.", null, { timeout: 3000 });
  assert.equal(await page.locator("#view .noshot .mend-do button").textContent(), "Sign in");
  await page.locator("#view .noshot .mend-do").getByRole("button", { name: "Sign in", exact: true }).click();
  for (let i = 0; i < 50 && asked.length < 2; i++) await page.waitForTimeout(20);
  assert.deepEqual(asked[1], { action: "signin", token: "tok", body: { who: "member", path: "/pricing" } });
  await toSitemap(page);
  await modeIs(page, "tree");

  // A visitor's pages behind the sign-in are the app as built: on the tree, pending, no card
  await page.evaluate(() => vibegardenTest.enterTree("guest"));
  await page.waitForFunction(() => vibegardenTest.model.root.page.role === "guest", null, { timeout: 3000 });
  assert.deepEqual(await page.evaluate(() => [vibegardenTest.model.ground.filter((f) => f.lie.kind === "fallen").map((f) => f.page.path), document.getElementById("points").inert]), [["/legal/terms"], false], "only the page that errored is on the ground");
  assert.deepEqual(await tapes(), [["member", true, "Member · Signed in: needs a sign-in"]], "inside another tree its bands are put away");
  await pick(page, "Billing");
  await page.waitForFunction(() => document.querySelector("#view .noshot .next")?.textContent === "Next: Visitors are sent to sign in here. Switch to a signed-in journey to see it.", null, { timeout: 3000 });
  assert.equal(await page.locator("#view .noshot .mend-do").count(), 0);
  await toSitemap(page);
  await modeIs(page, "tree");

  // Signed in: the journey's pictures come in and the tape goes
  await page.evaluate((g) => vibegardenTest.receive({ graph: g, mend: { who: "member", path: "/onboarding", state: "done", opens: true, message: null } }), sampleGraph());
  await page.waitForFunction(() => !document.querySelector(".tape"), null, { timeout: 3000 });
  assert.equal(await page.evaluate(() => vibegardenTest.taped("member")), false);

  // A sign-in that ran out: taped again, and its pages stay on the tree
  await page.evaluate((g) => vibegardenTest.receive({ graph: g }), sampleGraph({ needs: { member: "out" } }));
  await page.waitForFunction(() => document.querySelector(".tape .tape-lead")?.textContent === "Member’s sign-in ran out.", null, { timeout: 3000 });
  await page.evaluate(() => vibegardenTest.enterTree("member"));
  await page.waitForFunction(() => vibegardenTest.model.root.page.role === "member", null, { timeout: 3000 });
  assert.deepEqual(await page.evaluate(() => vibegardenTest.model.ground.filter((f) => f.lie.kind === "fallen").map((f) => f.page.path)), ["/legal/terms"]);
  assert.deepEqual(errors, []);
});

// The garden pictures Visitor first and then each journey by itself, and
// says on the graph where each one is (role.filling, src/garden.mjs). A
// journey that waits, stopped or needs a sign-in says so and always leaves
// something to press
const filled = (graph, states, more = {}) => ({ ...graph, roles: graph.roles.map((r) => ({ ...r, ...(states[r.name] ? { filling: { state: states[r.name], done: 0, of: 5, ...(states[r.name] === "stopped" ? { why: "It took too long, so the garden stopped." } : {}) } } : {}), ...(more[r.name] ?? {}) })) });
test("a journey shown with a demo login still leads to a real sign-in: the count, the page it couldn't open, the sheet that stays while the person types, and a second account's two ways", async (t) => {
  const { page, errors } = await newPage(t, { reducedMotion: "reduce" });
  const live = { frame: "/vibegarden/frame", mend: { url: "/vibegarden/mend/", token: "tok", header: "x-vibegarden-mend" }, take: { url: "/vibegarden/signin/", token: "tk", header: "x-vibegarden-take" } };
  const reasons = { "/onboarding": "Went to /dashboard instead", "/settings": "Went to /settings/profile instead", "/dashboard/projects": "Went to / instead" };
  const base = sampleGraph({ roles: ["guest", "member", "admin"] });
  const demo = (opened) => ({ ...base,
    roles: base.roles.map((r) => (r.name === "guest" ? r : { ...r, signin: "demo", demo: { state: "ready", opened, of: 12 } })),
    nodes: base.nodes.map((n) => {
      if (n.role === "guest") return n;
      if (reasons[n.path]) return { ...n, status: "blocked", reason: reasons[n.path], ...(n.path === "/dashboard/projects" ? { door: true } : {}) };
      return { ...n, status: "observed", reason: null };
    }) });
  let checkMs = 0;
  const asked = [];
  await page.context().route("http://garden.test/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/vibegarden/") return route.fulfill({ contentType: "text/html; charset=utf-8", body: renderHtml(demo(10), { testHooks: true, live }) });
    // Its old sign-in is still kept, so the host would show it live
    if (url.pathname === "/vibegarden/frame") return route.fulfill({ contentType: "application/json", body: JSON.stringify({ port: 9, journeys: [{ name: "member", usable: true }, { name: "guest", usable: true }] }) });
    if (url.pathname === "/vibegarden/signin/heard") return route.fulfill({ status: 204, body: "" });
    if (url.pathname.startsWith("/vibegarden/signin/")) { asked.push(JSON.parse(route.request().postData())); await new Promise((done) => setTimeout(done, checkMs)); return route.fulfill({ contentType: "application/json", body: '{"ok":true,"took":false,"who":"member"}' }); }
    if (url.pathname === "/in") return route.fulfill({ contentType: "text/html", body: "<!doctype html><h1>Hello</h1>" });
    return route.fulfill({ contentType: "text/html", body: '<!doctype html><h1>Log in</h1><form><input type="email"><input type="password"></form>' });
  });
  await page.goto("http://garden.test/vibegarden/");
  await grown(page);
  await pickJourney(page, "member");

  // One page: not the one sent on to a page below it, nor a way in itself (door)
  const count = page.locator("#wallLine .wall-count");
  assert.equal(await count.textContent(), "1 page needs a sign-in");
  // One line in the bar at a time: what the garden is doing first
  await page.evaluate(() => vibegardenTest.receive({ stage: "Taking pictures of Member’s pages… 3 of 13" }));
  await page.waitForFunction(() => document.getElementById("wallLine").hidden, null, { timeout: 3000 });
  await page.evaluate(() => vibegardenTest.receive({ stage: null }));
  await count.waitFor({ timeout: 3000 });
  await count.click();
  const go = page.locator(".noshot .mend-choices .tape-go");
  await go.waitFor({ timeout: 4000 });
  assert.deepEqual(await page.locator(".noshot .mend-choices button").allTextContents(), ["Sign in"], "something to press, and no demo login on offer: it is shown with one");

  // Nor the app's own sign-in form over them, in a live frame
  await page.waitForTimeout(500);
  assert.deepEqual([await page.locator("#view .frame iframe, #view iframe").count(), await go.isVisible()], [0, true]);

  // The sheet stays when the demo login opens more meanwhile
  await go.click();
  const sheet = page.locator(".sheet"), email = page.frameLocator(".sheet-frame").locator("input[type=email]");
  await email.fill("sam@");
  await page.evaluate((g) => vibegardenTest.receive({ graph: g }), demo(11));
  await page.waitForTimeout(500);
  assert.equal(await sheet.count(), 1, "still open");
  assert.equal(await email.inputValue(), "sam@", "with what was typed");
  // Past the form: the check takes a moment, and says so until it is judged
  checkMs = 1500;
  await page.evaluate(() => { document.querySelector(".sheet-frame").src = "/in"; });
  await page.waitForFunction(() => document.querySelector(".sheet-say").textContent === "Opening Member’s pages…", null, { timeout: 4000 });
  await page.waitForFunction(() => document.querySelector(".sheet-say").textContent === "", null, { timeout: 4000 });
  // And goes once a real sign-in got in some other way
  const signed = demo(11);
  signed.roles.find((r) => r.name === "member").signin = "ok";
  await page.evaluate((g) => vibegardenTest.receive({ graph: g }), signed);
  await sheet.waitFor({ state: "detached", timeout: 3000 });

  // `vibegarden signin member`'s address opens it too
  await page.evaluate((g) => vibegardenTest.receive({ graph: g }), demo(11));
  await page.evaluate(() => { location.hash = "#signin=member"; });
  await sheet.waitFor({ timeout: 4000 });
  await sheet.locator(".close").click();

  // A second account: this browser's own by name first, on the bar over its tree
  checkMs = 0;
  await page.goto("http://garden.test/vibegarden/");
  await grown(page);
  await pickJourney(page, "admin");
  assert.deepEqual(await page.locator("#demoBar .demo-do button").allTextContents(), ["Use this browser’s sign-in", "Sign in as someone else", "Stop using it"]);
  assert.ok(await page.evaluate(() => { const b = document.getElementById("demoBar"); return vibegardenTest.free.y0 >= b.offsetTop + b.offsetHeight; }), "the tree stands under the bar, its top in view");
  await page.locator("#demoBar .tape-use").click();
  await page.waitForFunction(() => document.querySelector("#demoBar .tape-say").textContent === "This browser’s sign-in doesn’t open Admin’s pages.", null, { timeout: 4000 });
  assert.ok(asked.some((b) => b.who === "admin" && b.use), "asked for Admin, by the person's press");
  assert.deepEqual(errors, []);
});

test("each journey says where its pictures are, on its plank and its tape: waiting its turn, stopped with Try again and Sign in, or as before", async (t) => {
  const { page, errors } = await newPage(t, { reducedMotion: "reduce" });
  const asked = [];
  await page.route("http://garden.test/vibegarden/mend/*", async (route) => {
    const r = route.request(), cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "content-type, x-vibegarden-mend" };
    if (r.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    asked.push({ action: r.url().split("/").pop(), body: JSON.parse(r.postData()) });
    await route.fulfill({ status: 200, contentType: "application/json", headers: cors, body: '{"ok":true}' });
  });
  const live = { mend: { url: "http://garden.test/vibegarden/mend/", token: "tok", header: "x-vibegarden-mend" } };
  const base = sampleGraph({ roles: ["guest", "member", "admin"], needs: { admin: "none" } });
  const send = (graph, picturing = null) => page.evaluate(({ graph, picturing }) => vibegardenTest.receive({ stage: picturing ? "Taking pictures of the pages… 1 of 5" : null, picturing, graph }), { graph, picturing });
  const plank = (user) => page.locator(`.sign.person[data-user="${user}"]`).evaluate((b) => [b.querySelector(".sign-state").textContent, b.getAttribute("aria-label"), b.title, b.classList.contains("filling")]);
  const tape = () => page.evaluate(() => { const b = document.querySelector('.tape:not(.going)[data-role="admin"]'); return b && { quiet: b.classList.contains("quiet"), lead: b.querySelector(".tape-lead")?.textContent ?? null, fill: b.querySelector(".tape-fill")?.textContent ?? null, why: [...b.querySelectorAll(".tape-why")].map((p) => p.textContent), buttons: [...b.querySelectorAll("button")].map((x) => [x.textContent, x.disabled]) }; });
  const bar = () => page.evaluate(() => { const b = document.getElementById("demoBar"); return b.hidden ? null : { said: [...b.querySelectorAll("p:not(.tape-say)")].map((p) => p.textContent), buttons: [...b.querySelectorAll("button")].map((x) => x.textContent) }; });

  // A graph that says nothing of it: as it always was
  await page.setContent(renderHtml(base, { testHooks: true, live }));
  await grown(page);
  assert.deepEqual(await plank("Member"), ["Signed in", "Member · Signed in: see the app as Member", "See the app as Member", false]);
  assert.equal(await bar(), null);

  // Visitor's pictures first: the others wait their turn, and say so
  const picturing = { role: "guest", pages: [], done: 1, total: 5, nos: 0 };
  await send(filled(base, { guest: "taking", member: "queued", admin: "queued" }, { admin: { demo: { state: "trying", opened: 0, of: 6 } } }), picturing);
  await page.waitForFunction(() => document.querySelector('.sign.person[data-user="Member"] .sign-state').textContent === "Waiting its turn", null, { timeout: 3000 });
  assert.deepEqual(await plank("Member"), ["Waiting its turn", "Member · Waiting its turn: see the app as Member", "Waiting its turn", true]);
  assert.deepEqual(await plank("Visitor"), ["Signed out", "Visitor · Signed out: see the app as Visitor", "See the app as Visitor", false], "the journey being pictured says nothing new");
  assert.deepEqual((await plank("Admin")).slice(0, 2), ["Sign in", "Admin: sign in to see the app as Admin"], "one who needs a sign-in keeps the ask");
  // Its tape offers Sign in while it waits, with no busy demo login and nothing it can't press
  await pickJourney(page, "admin");
  assert.deepEqual(await tape(), { quiet: false, lead: "Admin’s pages need a sign-in.", fill: "Waiting its turn", why: ["Waiting its turn"], buttons: [["Sign in", false]] });
  assert.equal(await page.evaluate(() => document.querySelector(".app").hasAttribute("data-taped")), true);

  // Its turn: the garden is finding a way in by itself, as before
  await send(filled(base, { guest: "done", member: "done", admin: "taking" }, { admin: { demo: { state: "trying", opened: 0, of: 6 } } }), { ...picturing, role: "admin" });
  await page.waitForFunction(() => document.querySelector('.tape:not(.going)[data-role="admin"]')?.classList.contains("quiet"), null, { timeout: 3000 });
  assert.deepEqual(await tape(), { quiet: true, lead: null, fill: null, why: ["Opening Admin’s pages…"], buttons: [] });

  // Stopped, and still in need of a sign-in: why, Try again and Sign in, never a dead end
  await send(filled(base, { guest: "done", member: "done", admin: "stopped" }, { admin: { demo: { state: "trying", opened: 0, of: 6 } } }));
  await page.waitForFunction(() => !!document.querySelector('.tape:not(.going)[data-role="admin"] .fill-again'), null, { timeout: 3000 });
  assert.deepEqual(await tape(), { quiet: false, lead: "Admin’s pages need a sign-in.", fill: "Stopped: It took too long, so the garden stopped.", why: ["Stopped: It took too long, so the garden stopped."], buttons: [["Sign in", false], ["Try again", false]] });
  assert.equal(await bar(), null, "said on its tape, not twice");
  await page.locator('.tape:not(.going)[data-role="admin"] .fill-again').click();
  for (let i = 0; i < 50 && !asked.length; i++) await page.waitForTimeout(20);
  assert.deepEqual(asked, [{ action: "retry", body: { role: "admin" } }]);
  await page.waitForFunction(() => !document.querySelector('.tape:not(.going)[data-role="admin"] .fill-again').disabled, null, { timeout: 3000 });
  // The garden found it needs a sign-in: the ask as it was
  await send(filled(base, { guest: "done", member: "done", admin: "needs-signin" }, { admin: { demo: { state: "stuck", opened: 0, of: 6 } } }));
  await page.waitForFunction(() => !document.querySelector('.tape:not(.going)[data-role="admin"] .tape-fill'), null, { timeout: 3000 });
  assert.deepEqual(await tape(), { quiet: false, lead: "Admin’s pages need a sign-in.", fill: null, why: ["A demo login couldn’t get into Admin’s pages, so they need a real one."], buttons: [["Sign in", false]] });

  // A journey with its sign-in whose pictures stopped: said over its tree, with Try again
  asked.length = 0;
  await send(filled(base, { guest: "done", member: "stopped", admin: "queued" }));
  await pickJourney(page, "member");
  assert.deepEqual(await bar(), { said: ["Stopped: It took too long, so the garden stopped."], buttons: ["Try again"] });
  assert.equal(await page.evaluate(() => document.querySelector(".app").hasAttribute("data-taped")), false, "its tree stays open");
  assert.deepEqual(await plank("Member"), ["Stopped", "Member · Stopped: see the app as Member", "Stopped: It took too long, so the garden stopped.", true]);
  await page.locator("#demoBar .fill-again").click();
  for (let i = 0; i < 50 && !asked.length; i++) await page.waitForTimeout(20);
  assert.deepEqual(asked, [{ action: "retry", body: { role: "member" } }]);
  // Done: nothing said
  await send(filled(base, { guest: "done", member: "done", admin: "queued" }));
  await page.waitForFunction(() => document.getElementById("demoBar").hidden, null, { timeout: 3000 });
  assert.deepEqual(await plank("Member"), ["Signed in", "Member · Signed in: see the app as Member", "See the app as Member", false]);
  assert.deepEqual(errors, []);
});

// A journey no page asks a sign-in of yet (role.signin "visitor", from
// likeVisitorOf in src/pictures.mjs) sees what Visitor sees: no person, no
// journey of its own to pick, no bare tree and no line about it. A page
// that stops a visitor brings it back.
// Spec: docs/specs/2026-12-20-no-false-signin-design.md
test("a user no page asks a sign-in of is set aside, with nothing said, and comes back once a page asks", async (t) => {
  const { page, errors } = await newPage(t, { reducedMotion: "reduce" });
  const live = { mend: { url: "http://garden.test/vibegarden/mend/", token: "tok", header: "x-vibegarden-mend" } };
  const base = sampleGraph({ roles: ["guest", "member"], needs: { member: "none" } });
  const graph = filled(base, { guest: "done", member: "done" }, { member: { signin: "visitor", state: "Same as Visitor", label: "Member · Same as Visitor" } });
  await page.setContent(renderHtml(graph, { testHooks: true, live }));
  await grown(page);
  assert.equal(await page.evaluate(() => vibegardenTest.garden?.people.length), 0, "Visitor alone on the lawn");
  assert.equal(await page.locator('.sign.person[data-user="Member"]').count(), 0, "no person for Member");
  assert.equal(await page.evaluate(() => vibegardenTest.role), "guest");
  assert.equal(await page.locator("#demoBar").isHidden(), true, "no line over the lawn");
  assert.equal(await page.locator('.tape:not(.going)[data-role="member"]').count(), 0, "no ask");
  // A page stops a visitor: Member needs a sign-in again, and stands on the lawn
  await page.evaluate((g) => vibegardenTest.receive({ graph: g }), base);
  await page.waitForFunction(() => vibegardenTest.garden?.people.length === 2, null, { timeout: 5000 });
  assert.deepEqual(errors, []);
});

test("a retry the garden refuses says so, and the button can be pressed again", async (t) => {
  const { page, errors } = await newPage(t, { reducedMotion: "reduce" });
  await page.route("http://garden.test/vibegarden/mend/*", async (route) => {
    const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "content-type, x-vibegarden-mend" };
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    await route.fulfill({ status: 404, contentType: "application/json", headers: cors, body: "{}" });
  });
  const live = { mend: { url: "http://garden.test/vibegarden/mend/", token: "tok", header: "x-vibegarden-mend" } };
  // With one journey, and no people round the tree, it is said all the same
  await page.setContent(renderHtml(filled(sampleGraph({ roles: ["guest"] }), { guest: "stopped" }), { testHooks: true, live }));
  await grown(page);
  assert.equal(await page.locator("#demoBar .fill-stopped").textContent(), "Stopped: It took too long, so the garden stopped.");
  assert.deepEqual(await page.locator("#demoBar button").allTextContents(), ["Try again"], "a visitor has nothing to sign in to");
  await page.locator("#demoBar .fill-again").click();
  await page.waitForFunction(() => document.querySelector("#demoBar .tape-say").textContent === "Couldn’t start again. Try again.", null, { timeout: 3000 });
  assert.equal(await page.locator("#demoBar .fill-again").isDisabled(), false);
  assert.deepEqual(errors, []);
});

// A sapling is the same whoever looks: planted once every journey's
// pictures are in (docs/specs/2026-12-18-one-node-per-page-design.md)
test("saplings are planted once every journey's pictures are in, whoever looks", async (t) => {
  const { page, errors } = await newPage(t, { reducedMotion: "reduce" });
  const base = sampleGraph({ roles: ["guest", "member"] });
  const off = () => page.evaluate(() => [...vibegardenTest.model.info.values()].find((n) => n.page.path === "/changelog")?.off ?? null);
  // Visitor's pictures being taken: Changelog, which no page links to yet, stays on the tree
  await page.setContent(renderHtml(filled(base, { guest: "taking", member: "queued" }), { testHooks: true, live: {} }));
  await grown(page);
  assert.equal(await page.evaluate(() => vibegardenTest.role), "guest");
  assert.equal(await off(), null, "held back while its own pictures are due");
  await page.evaluate(() => vibegardenTest.receive({ stage: "Taking pictures of the pages… 1 of 5", picturing: { role: "guest", pages: [], done: 1, total: 5, nos: 0 } }));
  assert.equal(await off(), null);
  // Visitor's are in and Member's have begun: held back still, for Visitor
  // as for Member, since Member's pictures may yet reach it
  await page.evaluate((g) => vibegardenTest.receive({ stage: "Taking pictures of Member’s pages… 1 of 5", picturing: { role: "member", pages: [], done: 1, total: 5, nos: 0 }, graph: g }), filled(base, { guest: "done", member: "taking" }));
  await page.waitForTimeout(200);
  assert.equal(await off(), null, "Visitor's tree waits for Member's pictures");
  await pickJourney(page, "member");
  assert.equal(await off(), null, "and so does Member's");
  // Every journey's in: planted, whoever looks
  await page.evaluate((g) => vibegardenTest.receive({ stage: null, picturing: null, graph: g }), filled(base, { guest: "done", member: "done" }));
  await page.waitForFunction(() => [...vibegardenTest.model.info.values()].find((n) => n.page.path === "/changelog")?.off === "sapling", null, { timeout: 5000 });
  await pickJourney(page, "guest");
  assert.equal(await off(), "sapling", "the same on Visitor's tree");
  // A graph that doesn't say goes by the pass: one planted stays planted
  // while it runs
  await page.evaluate((g) => vibegardenTest.receive({ stage: "Taking pictures of the pages… 2 of 5", picturing: { pages: [], done: 2, total: 5 }, graph: { ...g, title: "Same" } }), base);
  await page.waitForTimeout(200);
  assert.equal(await off(), "sapling");
  await page.evaluate(() => vibegardenTest.receive({ stage: null, picturing: null }));
  await page.waitForFunction(() => [...vibegardenTest.model.info.values()].find((n) => n.page.path === "/changelog")?.off === "sapling", null, { timeout: 5000 });
  assert.deepEqual(errors, []);
});

test("a tree still being learnt has only the pages a link is known to lead to, and the rest come once it is", async (t) => {
  const { page, errors } = await newPage(t, { reducedMotion: "reduce" });
  const base = sampleGraph({ roles: ["guest"] });
  const paths = () => page.evaluate(() => [...vibegardenTest.model.info.values()].map((n) => n.page.path));
  // Pictures being taken on a first tree: Changelog, which no page links to yet, is not on it, so
  // the tree is never grown larger than what is known and cut back
  await page.setContent(renderHtml(filled(base, { guest: "taking" }), { testHooks: true, live: {} }));
  await grown(page);
  const during = await paths();
  assert.ok(during.includes("/") && during.length > 1, "what a link leads to is on it");
  assert.ok(!during.includes("/changelog"), "a page no link is known to lead to waits");
  // The pass is over: it is planted, as before
  await page.evaluate((g) => vibegardenTest.receive({ stage: null, picturing: null, graph: g }), filled(base, { guest: "done" }));
  await page.waitForFunction(() => [...vibegardenTest.model.info.values()].find((n) => n.page.path === "/changelog")?.off === "sapling", null, { timeout: 5000 });
  assert.deepEqual(errors, []);
});

test("a new live journey can be selected without changing the active tree", async (t) => {
  const { page, errors } = await newPage(t);
  const live = { mend: { url: "http://garden.test/vibegarden/mend/", token: "tok", header: "x-vibegarden-mend" } };
  await page.setContent(renderHtml(sampleGraph({ roles: ["guest"] }), { testHooks: true, live }));
  await grown(page);
  assert.deepEqual(await page.evaluate(() => vibegardenTest.garden?.people.length), 0, "one journey stands on the lawn, with no people");
  // A visitor was sent to sign in, so Member joined, needing a sign-in
  await page.evaluate((g) => vibegardenTest.receive({ graph: g }), sampleGraph({ roles: ["guest", "member"], needs: { member: "none" } }));
  // Member is among the people round the tree, the app's menu lists them
  await page.waitForFunction(() => vibegardenTest.garden?.people.length === 2, null, { timeout: 5000 });
  assert.deepEqual((await journeyChoice(page)).people, ["Visitor", "Member"]);
  assert.equal(await page.evaluate(() => vibegardenTest.role), "guest", "the open journey stays the one it was");
  await pickJourney(page, "member");
  await page.locator('.tape[data-role="member"] .tape-go').waitFor();
  assert.deepEqual(errors, []);
});

test("a saved garden gives a taped journey's command, with Copy", async (t) => {
  const { page, errors } = await newPage(t);
  await page.setContent(renderHtml(sampleGraph({ roles: ["member", "guest", "admin"], needs: { admin: "none" } }), { testHooks: true }));
  await grown(page);
  const tape = page.locator('.tape[data-role="admin"]');
  assert.equal(await page.locator(".tape").count(), 1, "Member is signed in: no tape there");
  assert.equal(await tape.locator(".tape-ask").isVisible(), false, "in the garden's view the tape on the ground says it");
  // Inside the tree: the command, with Copy
  await page.evaluate(() => vibegardenTest.enterTree("admin"));
  await tape.locator(".mend-command").waitFor({ timeout: 4000 });
  assert.equal(await tape.locator(".mend-command").textContent(), "vibegarden signin admin");
  assert.equal(await tape.locator("button").textContent(), "Copy");
  assert.equal(await tape.locator(".tape-lead").textContent(), "Admin’s pages need a sign-in.");
  assert.deepEqual(errors, []);
});

test("in a live garden, a page a signed-in journey is kept out of has Sign in again, the grass under it shimmers while it waits, and Try again takes a page that errored", async (t) => {
  const { page, errors } = await newPage(t);
  const asked = [];
  await page.route("http://garden.test/vibegarden/mend/*", async (route) => {
    const r = route.request(), cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "content-type, x-vibegarden-mend" };
    if (r.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    asked.push({ action: r.url().split("/").pop(), token: r.headers()["x-vibegarden-mend"], body: JSON.parse(r.postData()) });
    await route.fulfill({ status: 202, contentType: "application/json", headers: cors, body: '{"ok":true}' });
  });
  // Member's journey alone: with Visitor's too, Billing stands on the one
  // tree (a visitor's gate is the app as built) and has no grass under it
  await page.setContent(renderHtml(sampleGraph({ roles: ["member"] }), { testHooks: true, live: { mend: { url: "http://garden.test/vibegarden/mend/", token: "tok", header: "x-vibegarden-mend" } } }));
  await grown(page);
  await page.keyboard.press("Shift");
  await page.locator('.pt[aria-label^="Billing,"]').focus();
  const card = page.locator(".mend.on");
  await card.waitFor({ timeout: 3000 });
  await card.getByRole("button", { name: "Sign in again", exact: true }).click();
  await page.waitForFunction(() => document.querySelector(".mend .mend-say")?.textContent === "Sign in in the Chrome window that just opened…", null, { timeout: 2000 });
  assert.deepEqual(asked, [{ action: "signin", token: "tok", body: { who: "member", path: "/dashboard/billing" } }]);
  // The host says it is waiting: the grass under Billing shimmers
  await page.evaluate(() => vibegardenTest.receive({ mend: { who: "member", path: "/dashboard/billing", state: "waiting", opens: null, message: null } }));
  assert.ok(await page.evaluate(() => vibegardenTest.groundBusy("/dashboard/billing")), "the grass under it shimmers");
  // Try again, for a page that errored: the page and every broken page under it
  await page.locator('.pt[aria-label^="Terms,"]').focus();
  await card.waitFor({ timeout: 3000 });
  await card.getByRole("button", { name: "Try again" }).click();
  for (let i = 0; i < 50 && asked.length < 2; i++) await page.waitForTimeout(20);
  assert.deepEqual(asked[1], { action: "retry", token: "tok", body: { role: "member", paths: ["/legal/terms"] } });
  // A page the journey never opened: Next names no command, and Sign in is
  // a button under it, in the page's empty frame
  await page.keyboard.press("Escape");
  await pick(page, "Enterprise");
  await page.waitForFunction(() => document.querySelector("#view .noshot .next")?.textContent === "Next: Sign in once: the garden then pictures this journey's pages.", null, { timeout: 3000 });
  assert.equal(await page.locator("#view .noshot .mend-do button").textContent(), "Sign in");
  await page.locator("#view .noshot .mend-do").getByRole("button", { name: "Sign in", exact: true }).click();
  for (let i = 0; i < 50 && asked.length < 3; i++) await page.waitForTimeout(20);
  assert.deepEqual(asked[2], { action: "signin", token: "tok", body: { who: "member", path: "/pricing/enterprise" } });
  await page.waitForFunction(() => document.querySelector("#view .noshot .mend-say")?.textContent === "Sign in in the Chrome window that just opened…", null, { timeout: 2000 });
  assert.deepEqual(errors, []);
});

test("a pointer on its way from a fallen page's label to its card keeps the card, across other wood, and its Sign in again takes the click", async (t) => {
  const { page, errors } = await newPage(t);
  const asked = [];
  await page.route("http://garden.test/vibegarden/mend/*", async (route) => {
    const r = route.request(), cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "content-type, x-vibegarden-mend" };
    if (r.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    asked.push({ action: r.url().split("/").pop(), body: JSON.parse(r.postData()) });
    await route.fulfill({ status: 202, contentType: "application/json", headers: cors, body: '{"ok":true}' });
  });
  await page.setContent(renderHtml(sampleGraph({ roles: ["member"] }), { testHooks: true, live: { mend: { url: "http://garden.test/vibegarden/mend/", token: "tok", header: "x-vibegarden-mend" } } }));
  await grown(page);
  // The page lies on the lawn: with the view dragged down, its card opens
  // above it, over the tree's wood
  const on = await page.locator('.pt[aria-label^="Billing,"] .tag').boundingBox();
  await page.mouse.move(on.x + on.width / 2, on.y - 200);
  await page.mouse.down();
  await page.mouse.move(on.x + on.width / 2, on.y + 20, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(700);
  const label = await page.locator('.pt[aria-label^="Billing,"] .tag').boundingBox();
  await page.mouse.move(label.x + label.width / 2, label.y + label.height / 2, { steps: 4 });
  const card = page.locator(".mend.on");
  await card.waitFor({ timeout: 3000 });
  assert.equal(await card.getAttribute("aria-label"), "Billing: stuck page");
  // Wood of another page between the label and the card, or under the card
  const other = await page.evaluate(() => {
    const s = document.getElementById("stage").getBoundingClientRect();
    const a = document.querySelector('.pt[aria-label^="Billing,"] .tag').getBoundingClientRect(), c = document.querySelector(".mend").getBoundingClientRect();
    const x0 = Math.min(a.left, c.left), x1 = Math.max(a.right, c.right), y0 = Math.min(a.top, c.top), y1 = Math.max(a.bottom, c.bottom);
    const inside = (r, x, y) => x >= r.left - 4 && x <= r.right + 4 && y >= r.top - 4 && y <= r.bottom + 4;
    for (let y = y0; y <= y1; y += 3) for (let x = x0; x <= x1; x += 3) {
      if (inside(a, x, y) || document.elementFromPoint(x, y)?.closest("button, input")) continue;
      const n = vibegardenTest.nodeAt(x - s.left, y - s.top, null);
      if (n && n.page.label !== "Billing") return { x, y, label: n.page.label };
    }
    return null;
  });
  assert.ok(other, "the way to the card crosses another page's wood");
  // Lingering there, longer than a card waits before it closes
  await page.mouse.move(other.x, other.y, { steps: 6 });
  await page.waitForTimeout(700);
  assert.equal(await card.getAttribute("aria-label"), "Billing: stuck page", `still Billing's card over ${other.label}'s wood`);
  assert.equal(await page.evaluate(() => document.getElementById("stage").dataset.section), await page.locator('.pt[aria-label^="Billing,"]').getAttribute("data-id"), "and Billing stays lit");
  const button = await card.getByRole("button", { name: "Sign in again", exact: true }).boundingBox();
  await page.mouse.move(button.x + button.width / 2, button.y + button.height / 2, { steps: 6 });
  await page.mouse.down();
  await page.mouse.up();
  for (let i = 0; i < 50 && !asked.length; i++) await page.waitForTimeout(20);
  assert.deepEqual(asked, [{ action: "signin", body: { who: "member", path: "/dashboard/billing" } }]);
  assert.deepEqual(errors, []);
});

test("night mode follows the system until chosen, is remembered, and turns the tree and panels together on a switch", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "vibegarden-theme-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, "index.html");
  await writeFile(file, renderHtml(sampleGraph(), { testHooks: true }));
  const { context, page, errors } = await newPage(t, { colorScheme: "dark" });
  await page.goto(pathToFileURL(file).href);
  await grown(page);
  const theme = () => page.evaluate(() => [document.documentElement.dataset.theme, document.getElementById("theme").getAttribute("aria-pressed")]);
  // No choice yet: the system leads, live
  assert.deepEqual(await theme(), ["night", "true"]);
  await page.emulateMedia({ colorScheme: "light" });
  await page.waitForFunction(() => document.documentElement.dataset.theme === "day", null, { timeout: 2000 });
  assert.equal(await page.locator("#theme").getAttribute("aria-label"), "Night mode");
  assert.equal(await page.locator("#theme").getAttribute("title"), "Switch to night");
  await page.waitForTimeout(700);

  // A pixel of the trunk's bark, beside Home's vein down its middle, and the
  // page's background, by day, mid-switch and at night
  const SAMPLE = String(() => {
    const m = vibegardenTest.model, p = vibegardenTest.toScreen(m.root.pos.x + m.root.r * 0.75, m.root.pos.y * 0.5), c = document.getElementById("tree");
    const k = c.width / c.clientWidth, px = c.getContext("2d").getImageData(Math.round(p.x * k), Math.round(p.y * k), 1, 1).data;
    return { trunk: [px[0], px[1], px[2]], body: getComputedStyle(document.body).backgroundColor };
  }), sample = () => page.evaluate(`(${SAMPLE})()`);
  const lum = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const day = await sample();
  // Sampled on every frame of the switch, and the look asked for as the browser
  // says it begins: at one moment from out here, a busy computer may already be
  // past it. Over a few frames after its end
  await page.evaluate((take) => {
    const one = new Function(`return (${take})()`), { startViewTransition: turn } = document;
    let left = 5, ended = false;
    window.switching = [];
    window.turned = window.over = false;
    document.startViewTransition = (swap) => {
      const fade = turn.call(document, swap), end = () => { ended = true; };
      fade.ready.then(() => { window.turned = document.getAnimations().some((a) => a.animationName === "turn-in"); }, () => {});
      fade.finished.then(end, end);
      return fade;
    };
    const next = () => { window.switching.push(one()); if (ended) left--; if (left) requestAnimationFrame(next); else window.over = true; };
    document.getElementById("theme").addEventListener("click", () => requestAnimationFrame(next), { once: true });
  }, SAMPLE);
  await page.locator("#theme").click();
  await page.waitForFunction(() => window.over, null, { timeout: 30000 });
  const night = await sample(), switching = await page.evaluate(() => window.switching);
  assert.deepEqual(await theme(), ["night", "true"]);
  assert.equal(await page.locator("#theme").getAttribute("title"), "Switch to day");
  // The shell's background (--s-bg in viewer.css), by night and by day
  assert.equal(night.body, "rgb(15, 17, 16)");
  assert.equal(day.body, "rgb(244, 243, 239)");
  const said = (key) => [...new Set(switching.map((s) => String(s[key])))].join(" → ");
  assert.equal(await page.evaluate(() => window.turned), true, "the new look opens over the old one");
  // Each at once, in one step: halfway, words and their ground would meet in one grey
  assert.equal(said("body"), switching[0].body === night.body ? night.body : `${day.body} → ${night.body}`);
  assert.ok(lum(night.trunk) > lum(day.trunk), "the trunk is moonlit at night");
  assert.ok(!switching.some((s) => lum(s.trunk) > lum(day.trunk) + 6 && lum(s.trunk) < lum(night.trunk) - 6), `the trunk with them: ${day.trunk} → ${said("trunk")} → ${night.trunk}`);

  // The choice is kept, and now wins over the system
  await page.reload();
  await grown(page);
  assert.deepEqual(await theme(), ["night", "true"]);
  await page.emulateMedia({ colorScheme: "dark" });
  await page.emulateMedia({ colorScheme: "light" });
  await page.waitForTimeout(200);
  assert.deepEqual(await theme(), ["night", "true"]);
  assert.equal(await page.evaluate(() => localStorage.getItem("vibegarden:theme")), "night");

  await context.close();
  assert.deepEqual(errors, []);
});

test("a live garden grows into each snapshot in place: a new page, the open page and its frame kept, labels and rows kept, the camera fitted until the user moves it", async (t) => {
  const full = sampleGraph({ roles: ["member"] });
  const gone = "/settings/notifications";
  const first = { ...full, nodes: full.nodes.filter((n) => n.path !== gone) };
  const { page, errors } = await newPage(t);
  await page.setContent(renderHtml(first, { testHooks: true }));
  await grown(page);
  const pagesNow = () => page.evaluate(() => vibegardenTest.model.pages.map((p) => p.path));
  assert.ok(!(await pagesNow()).includes(gone));
  assert.equal(await page.locator("#headLine").textContent(), "");

  // An open page stays open as the garden grows, and the footer says what it is doing
  await openPage(page, "Project");
  const chosen = await page.evaluate(() => vibegardenTest.selected);
  await page.evaluate(() => {
    window.kept = { frame: document.querySelector("#view .frame"), modes: [] };
    new MutationObserver(() => window.kept.modes.push(document.querySelector(".app").dataset.mode)).observe(document.querySelector(".app"), { attributeFilter: ["data-mode"] });
  });
  await page.evaluate((g) => vibegardenTest.receive({ stage: "Taking pictures of the pages… 3 of 13", graph: g }), full);
  assert.ok((await pagesNow()).includes(gone), "the new page is in the tree");
  assert.equal(await page.evaluate(() => vibegardenTest.selected), chosen);
  assert.deepEqual(await page.evaluate(() => window.kept.modes), [], "the open page never gives way to the tree");
  assert.ok(await page.evaluate(() => document.querySelector("#view .frame") === window.kept.frame), "its frame is the same one, not drawn again");
  assert.equal(await page.locator("#headLine").textContent(), "Taking pictures of the pages… 3 of 13");
  await heading(page, "Project");
  await toSitemap(page);
  await modeIs(page, "tree");

  // The camera fits each new tree until the user moves it. A page in both
  // trees keeps its label, shown all along
  const settled = () => page.waitForFunction(() => !vibegardenTest.reshaping, null, { timeout: 3000 }).catch(() => {});
  await page.waitForFunction(() => document.querySelector(".points.shown"));
  await page.evaluate(() => { window.kept = { pt: document.querySelector(".pt[data-id]") }; });
  await page.evaluate((g) => vibegardenTest.receive({ stage: null, graph: g }), first);
  const same = await page.evaluate(() => ({ pt: window.kept.pt.isConnected, hidden: [...document.querySelectorAll(".pt")].filter((b) => vibegardenTest.model.info.has(b.dataset.id) && b.style.opacity === "0").length, shown: !!document.querySelector(".points.shown") }));
  assert.deepEqual(same, { pt: true, hidden: 0, shown: true }, "labels are kept, none hidden while the tree moves");
  await page.waitForTimeout(1000);
  await settled();
  // The flight to it may still be landing on a busy machine
  // Fitted, or held where the whole garden still shows (restView, camera.js)
  const off = () => { const f = vibegardenTest.restView(vibegardenTest.cam), c = vibegardenTest.cam; return Math.abs(f.x - c.x) + Math.abs(f.y - c.y) + Math.abs(f.k - c.k) * 100; };
  await page.waitForFunction(`(${off})() < 1`, null, { timeout: 5000 }).catch(() => {});
  const fitted = await page.evaluate(off);
  assert.ok(fitted < 1, `the camera fits the new tree (off by ${fitted})`);
  assert.equal(await page.locator("#headLine").textContent(), "", "the stage line goes when the garden is done");

  const box = await page.locator("#stage").boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(0, -240);
  await page.waitForTimeout(300);
  const before = await page.evaluate(() => ({ ...vibegardenTest.cam }));
  await page.evaluate((g) => vibegardenTest.receive({ stage: null, graph: g }), full);
  await page.waitForTimeout(1000);
  assert.deepEqual(await page.evaluate(() => ({ ...vibegardenTest.cam })), before, "after the user zooms, the camera stays where they put it");
  assert.ok((await pagesNow()).includes(gone));

  // The pages being pictured say so with their leaves in outline alone: no
  // line under a label, no label moves or shows for it, and the footer says
  // how far the pass has got. Nothing floats over the tree
  const pid = await page.evaluate(() => vibegardenTest.model.pages[1].id);
  const pid2 = await page.evaluate(() => vibegardenTest.model.pages[2].id);
  const places = () => page.evaluate(() => [...document.querySelectorAll(".pt")].map((b) => [b.dataset.id, b.classList.contains("quiet"), b.style.getPropertyValue("--lx"), b.style.getPropertyValue("--ly")].join(" ")).join("\n"));
  const stageShown = () => page.evaluate(() => { const n = document.querySelector("#headLine .growing"); return !!n && getComputedStyle(n).display !== "none"; });
  const resting = await places();
  await page.evaluate(([id, id2]) => vibegardenTest.receive({ stage: "Taking pictures of the pages… 4 of 13", picturing: { page: "p:member:/other", pages: [id, id2, "p:member:/other"], done: 4, total: 13 } }), [pid, pid2]);
  assert.equal(await page.locator(".taking-line, .pt.taking").count(), 0, "no line under a label");
  assert.equal(await places(), resting, "no label moves");
  assert.equal(await stageShown(), true, "the footer says it on the tree");
  assert.equal(await page.locator("#headLine").textContent(), "Taking pictures of the pages… 4 of 13");
  assert.equal(await page.locator("#growing, #borrowed, .growing-chip").count(), 0, "no chip over the tree");
  await page.evaluate(() => vibegardenTest.receive({ stage: null, picturing: null }));
  assert.equal(await stageShown(), false);

  // The same graph again changes nothing
  const model = await page.evaluate(() => { window.modelBefore = vibegardenTest.model; return true; });
  await page.evaluate((g) => vibegardenTest.receive({ stage: null, graph: { ...g, generatedAt: "2026-12-09T00:00:00Z" } }), full);
  assert.ok(model && (await page.evaluate(() => vibegardenTest.model === window.modelBefore)));
  // A notice from the host comes first in the footer
  await page.evaluate(() => vibegardenTest.receive({ stage: null, notice: "Your app isn't running at :5173" }));
  assert.equal(await page.locator("#headLine").textContent(), "Your app isn't running at :5173");
  assert.deepEqual(errors, []);
});

// A live garden's new snapshot, or a day picked on the timeline, moves the
// tree with no switch on the way: each frame is near the one before, the
// first is the old tree and the last the new, also for a move cut short
test("a tree moving into a new shape never jumps, from its first frame to its last, also when a move is cut short", async (t) => {
  const full = sampleGraph({ roles: ["member"] }), without = (...paths) => ({ ...full, nodes: full.nodes.filter((n) => !paths.includes(n.path)) });
  const { page, errors } = await newPage(t);
  await page.setContent(renderHtml(full, { testHooks: true }));
  await grown(page);
  await page.waitForTimeout(1600);
  const worst = await page.evaluate((graphs) => {
    // Steps fine enough that a fast move is not taken for a jump: a jump is as far however fine they are
    const T = vibegardenTest, STEPS = 120, out = [];
    // Points along all the wood of a tree wide enough to be seen
    const wood = (m) => m.segments.filter((s) => !s.hidden).flatMap((s) => { const n = Math.max(1, Math.ceil(s.len / 3)); return Array.from({ length: n + 1 }, (_, i) => ({ ...T.bez(s, i / n), r: T.radAt(s, i / n) })); });
    const far = (a, b) => Math.max(0, ...a.filter((p) => p.r > 1).map((p) => Math.min(...b.map((q) => Math.hypot(p.x - q.x, p.y - q.y)))));
    const apart = (a, b) => Math.max(far(a, b), far(b, a));
    let was = wood(T.model);
    graphs.forEach((g, i) => {
      T.applyGraph(g);
      const end = i === graphs.length - 1 ? STEPS : STEPS * 0.4;
      let first = 0, most = 0;
      for (let k = 0; k < end; k++) { const now = wood(T.moveFrame(k / STEPS)), d = apart(was, now); if (k) most = Math.max(most, d); else first = d; was = now; }
      out.push({ first, most, last: end === STEPS ? apart(was, wood(T.model)) : 0 });
    });
    return out;
  }, [without("/blog", "/pricing"), without("/dashboard"), without("/dashboard/billing"), full]);
  for (const [i, w] of worst.entries()) {
    assert.ok(w.first < 3, `move ${i} starts where the tree is (${w.first})`);
    assert.ok(w.most < 14, `move ${i} never jumps (${w.most})`);
    assert.ok(w.last < 3, `move ${i} lands on the new tree (${w.last})`);
  }
  assert.deepEqual(errors, []);
});

// Every branch is solid wood; a page the browser opened comes into leaf
// once the wood has grown, a pending page stays bare, and the page being
// pictured shows its leaves in outline, then fills in when its picture comes in
test("a page the browser opened comes into leaf after the wood grows; a pending page is bare; the page being pictured shows outlines, then leafs", async (t) => {
  const graph = sampleGraph({ roles: ["member"] });
  const { page, errors } = await newPage(t);
  await page.setContent(renderHtml(graph, { testHooks: true }));
  const growth = (path) => page.evaluate((path) => vibegardenTest.leafGrowth(vibegardenTest.model.pages.find((p) => p.path === path).id), path);
  // The wood first: no leaves while it grows
  await page.waitForTimeout(400);
  assert.equal(await growth("/pricing"), 0, "no leaves while the wood grows");
  await grown(page);
  await page.waitForFunction(() => vibegardenTest.leafGrowth(vibegardenTest.model.pages.find((p) => p.path === "/pricing").id) === 1, null, { timeout: 5000 });
  assert.equal(await growth("/pricing/enterprise"), 0, "a page never opened stays bare");
  assert.equal(await growth("/dashboard/billing"), 0, "a page it couldn't get into stays bare");
  // Pictured: its leaves show in outline, then grow in full when its picture comes in
  const id = await page.evaluate(() => vibegardenTest.model.pages.find((p) => p.path === "/pricing/enterprise").id);
  await page.evaluate((id) => vibegardenTest.receive({ stage: "Taking pictures of the pages… 1 of 2", picturing: { page: id, done: 1, total: 2 } }), id);
  await page.waitForFunction((id) => vibegardenTest.leafOutline(id) === 1, id, { timeout: 3000 });
  assert.equal(await growth("/pricing/enterprise"), 0, "outlines only while its picture is taken");
  const next = { ...graph, nodes: graph.nodes.map((n) => (n.path === "/pricing/enterprise" ? { ...n, status: "observed", evidence: [...n.evidence, { kind: "browser", url: "http://localhost:5175/pricing/enterprise", screenshot: "shots/member-pricing-enterprise.png" }] } : n)) };
  await page.evaluate((g) => vibegardenTest.receive({ stage: null, picturing: null, graph: g }), next);
  await page.waitForFunction((id) => vibegardenTest.leafGrowth(id) === 1 && vibegardenTest.leafOutline(id) === 0, id, { timeout: 4000 });
  assert.deepEqual(errors, []);
});

// A page with no picture yet is a page like any other from the first graph:
// its name from the code, a hollow node, and a press that opens it on what a
// page without a picture shows. Nothing says it was opened
test("a page with no picture yet has its name and opens on a click, as pending, and as opened once its picture is in", async (t) => {
  const full = sampleGraph({ roles: ["guest"] }), was = full.nodes.find((n) => n.path === "/pricing").id, id = was.replace(/^([^:]+):[^:]+:/, "$1:");
  const waiting = { ...full, nodes: full.nodes.map((n) => (n.id === was ? { ...n, status: "source-only", reason: null, evidence: n.evidence.filter((e) => e.kind !== "browser"), reach: null } : n)) };
  const { page, errors } = await newPage(t, { reducedMotion: "reduce" });
  await page.setContent(renderHtml(waiting, { testHooks: true }));
  await grown(page);
  const point = page.locator(`.pt[data-id="${id}"]`);
  assert.deepEqual(await point.evaluate((b) => [b.disabled, b.classList.contains("arriving"), b.ariaHidden, b.hidden, b.querySelector(".tag").firstChild.textContent, b.getAttribute("aria-label")]),
    [false, false, null, false, "Pricing", "Pricing, /pricing, Pending, found in the code, never opened"]);
  assert.ok(Number(await point.locator(".tag").evaluate((tag) => getComputedStyle(tag).color.match(/[\d.]+/g)?.[3] ?? 1)) > 0, "its name is in ink");
  assert.equal(await page.evaluate((id) => vibegardenTest.leafGrowth(id), id), 0, "a bare branch: no leaves without a picture");
  // Its node takes the pointer, and search finds it
  const at = await nodeOf(page, "Pricing"), lit = () => page.evaluate(() => document.getElementById("stage").dataset.section ?? null);
  // (the nodes take the pointer once the tree is at rest)
  for (let i = 0; i < 20 && (await lit()) !== id; i++) { await page.mouse.move(at.x - 60, at.y - 60); await page.mouse.move(at.x, at.y, { steps: 3 }); await page.waitForTimeout(150); }
  assert.equal(await lit(), id, "its node lights under the pointer");
  await page.mouse.move(5, 5);
  await fillSearch(page, "Pricing");
  assert.equal(await page.locator("#results [role=option]").filter({ hasText: /^Pricing/ }).count() > 0, true);
  await page.locator("#search").fill("");
  // A click on its name opens it: no picture, and it says it is pending
  const tag = await point.locator(".tag").boundingBox();
  await page.mouse.click(tag.x + tag.width / 2, tag.y + tag.height / 2);
  await modeIs(page, "replay");
  await heading(page, "Pricing");
  await page.locator("#view .frame.source-only .noshot").waitFor({ timeout: 3000 });
  assert.equal(await page.locator("#view .frame img").count(), 0, "no picture is shown for a page the browser never opened");
  assert.match(await page.locator("#view .noshot").innerText(), /Pending/);
  assert.equal(await page.locator("#view .noshot .next").textContent(), "Next: Start your dev server and open /vibegarden: the garden opens this page and takes its picture.");
  await toSitemap(page);
  await modeIs(page, "tree");
  // An address that asks for it opens it too
  await page.evaluate((id) => { location.hash = `#open=${encodeURIComponent(id)}`; }, id);
  await modeIs(page, "replay");
  await heading(page, "Pricing");
  // Its picture in: the same page, opened
  await page.evaluate((g) => vibegardenTest.receive({ stage: null, graph: g }), full);
  await page.locator("#view .frame.observed").waitFor({ state: "attached", timeout: 3000 });
  assert.equal(await point.getAttribute("aria-label"), "Pricing, /pricing");
  assert.deepEqual(errors, []);
});

// In a live garden its journey is being pictured: the line says so, not to
// start a dev server that is running
test("a page never tried says its picture is coming while a live garden takes its journey's pictures", async (t) => {
  const full = sampleGraph({ roles: ["guest"] }), was = full.nodes.find((n) => n.path === "/pricing").id, id = was.replace(/^([^:]+):[^:]+:/, "$1:");
  const waiting = { ...full, nodes: full.nodes.map((n) => (n.id === was ? { ...n, status: "source-only", reason: null, evidence: n.evidence.filter((e) => e.kind !== "browser"), reach: null } : n)) };
  const { page, errors } = await newPage(t, { reducedMotion: "reduce" });
  await page.setContent(renderHtml(filled(waiting, { guest: "taking" }), { testHooks: true, live: { mend: { url: "http://garden.test/vibegarden/mend/", token: "tok", header: "x-vibegarden-mend" } } }));
  await grown(page);
  await page.evaluate((id) => { location.hash = `#open=${encodeURIComponent(id)}`; }, id);
  await modeIs(page, "replay");
  await page.locator("#view .noshot .next").waitFor({ timeout: 3000 });
  assert.equal(await page.locator("#view .noshot .next").textContent(), "Next: The garden is taking this journey’s pictures, this page’s among them.");
  assert.deepEqual(errors, []);
});

// The journey the viewer opens on (openingJourney, core.js). A page served
// from an address, since a set content has no storage to keep a choice in
async function openedAt(t, graph, { kept = null, live = null } = {}) {
  const { page, errors } = await newPage(t, { reducedMotion: "reduce" });
  await page.context().route("http://garden.test/**", (route) => route.fulfill({ contentType: "text/html; charset=utf-8", body: renderHtml(graph, { testHooks: true, live }) }));
  if (kept) await page.addInitScript(({ key, kept }) => { try { if (!sessionStorage.getItem("seeded")) { sessionStorage.setItem("seeded", "1"); localStorage.setItem(key, kept); } } catch {} }, { key: `vibegarden:${graph.name}:journey`, kept });
  await page.goto("http://garden.test/garden/");
  const keptNow = () => page.evaluate((key) => localStorage.getItem(key), `vibegarden:${graph.name}:journey`);
  return { page, errors, keptNow };
}
test("a kept signed-in journey is the one open on the first paint", async (t) => {
  // Visitor first, as the garden lists them: the choice kept is what opens Member's
  const graph = sampleGraph({ roles: ["guest", "member"] });
  const { page, errors, keptNow } = await openedAt(t, graph, { kept: "member" });
  // Before anything grows or arrives: the first tree on screen is Member's
  assert.deepEqual(await page.evaluate(() => [vibegardenTest.role, vibegardenTest.model.root.page.role, document.querySelector(".app").hasAttribute("data-taped")]), ["member", "member", false]);
  await grown(page);
  assert.equal((await journeyChoice(page)).person, "member");
  assert.equal(await keptNow(), "member");
  // With a demo login it has pages to show too
  const demo = { ...graph, roles: graph.roles.map((r) => (r.name === "member" ? { ...r, signin: "demo" } : r)) };
  const second = await openedAt(t, demo, { kept: "member" });
  assert.equal(await second.page.evaluate(() => vibegardenTest.role), "member");
  // Nothing kept: the first journey
  const fresh = await openedAt(t, graph);
  assert.equal(await fresh.page.evaluate(() => vibegardenTest.role), "guest");
  assert.deepEqual([...errors, ...second.errors, ...fresh.errors], []);
});

test("a kept journey that needs a sign-in is not opened on: Visitor is, the choice stays kept, and it opens again once its sign-in is back", async (t) => {
  for (const needs of ["none", "out"]) {
    // Member first in the list and kept, and still not the one opened on
    const graph = sampleGraph({ roles: ["member", "guest"], needs: { member: needs } });
    const { page, errors, keptNow } = await openedAt(t, graph, { kept: "member" });
    assert.deepEqual(await page.evaluate(() => [vibegardenTest.role, document.querySelector(".app").hasAttribute("data-taped"), document.getElementById("points").inert]), ["guest", false, false], needs);
    await grown(page);
    assert.equal(await page.locator(".tape:not([hidden])").count(), 0, "no ask over Visitor's tree");
    await openPage(page, "Pricing");
    await toSitemap(page);
    await modeIs(page, "tree");
    assert.equal(await keptNow(), "member", "what the person chose is not overwritten");
    // Signed in since: the same address opens on Member again
    await page.context().unroute("http://garden.test/**");
    await page.context().route("http://garden.test/**", (route) => route.fulfill({ contentType: "text/html; charset=utf-8", body: renderHtml(sampleGraph({ roles: ["member", "guest"] }), { testHooks: true }) }));
    // (a new address: the one left behind names Visitor's tree)
    await page.goto("http://garden.test/again/");
    assert.equal(await page.evaluate(() => vibegardenTest.role), "member");
    assert.deepEqual(errors, []);
  }
  // No journey has pages to show: the first, with its ask
  const all = sampleGraph({ roles: ["member", "admin"], needs: { member: "none", admin: "none" } });
  const none = await openedAt(t, all, { kept: "admin" });
  assert.equal(await none.page.evaluate(() => vibegardenTest.role), "member");
  assert.deepEqual(none.errors, []);
});

test("a live page that starts with no pages opens on the kept journey when the first tree arrives", async (t) => {
  const graph = sampleGraph({ roles: ["guest", "member"] });
  // What the host serves before the code is read (garden.shell, src/garden.mjs)
  const shell = { ...graph, roles: graph.roles.filter((r) => r.name === "guest"), nodes: [], edges: [], shell: true };
  const live = { mend: { url: "/vibegarden/mend/", token: "tok", header: "x-vibegarden-mend" } };
  const { page, errors, keptNow } = await openedAt(t, shell, { kept: "member", live });
  assert.equal(await page.evaluate(() => vibegardenTest.role), "guest", "the only journey there is yet");
  await page.evaluate((g) => vibegardenTest.receive({ stage: null, graph: g }), graph);
  await page.waitForFunction(() => vibegardenTest.role === "member" && vibegardenTest.model.root?.page.role === "member", null, { timeout: 3000 });
  await grown(page);
  assert.equal(await keptNow(), "member");
  // Chosen once: a later graph leaves the journey the person is on alone
  await pickJourney(page, "guest");
  await page.evaluate((g) => vibegardenTest.receive({ stage: null, graph: g }), { ...graph, generatedAt: "2026-12-05T00:00:00.000Z", firstCommitDate: "2026-11-21" });
  await page.waitForTimeout(200);
  assert.equal(await page.evaluate(() => vibegardenTest.role), "guest");
  // The kept journey needing a sign-in when the tree arrives: Visitor stays open
  const taped = await openedAt(t, shell, { kept: "member", live });
  await taped.page.evaluate((g) => vibegardenTest.receive({ stage: null, graph: g }), sampleGraph({ roles: ["guest", "member"], needs: { member: "none" } }));
  await taped.page.waitForFunction(() => vibegardenTest.garden?.people.length === 2, null, { timeout: 5000 });
  assert.deepEqual(await taped.page.evaluate(() => [vibegardenTest.role, document.querySelector(".app").hasAttribute("data-taped")]), ["guest", false]);
  assert.equal(await taped.keptNow(), "member");
  assert.deepEqual([...errors, ...taped.errors], []);
});

// A plain PNG of w×h pixels in one colour, so a picture really loads
function png(w, h, [r, g, b] = [200, 210, 220]) {
  const { deflateSync, crc32 } = zlib;
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type), data]), crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
    return Buffer.concat([len, body, crc]);
  };
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 2;
  const row = Buffer.concat([Buffer.from([0]), Buffer.from(Array.from({ length: w }, () => [r, g, b]).flat())]);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", head), chunk("IDAT", deflateSync(Buffer.concat(Array(h).fill(row)))), chunk("IEND", Buffer.alloc(0))]);
}

test("a page's last change shows beside its picture, alone without one, and stays current", async (t) => {
  const graph = sampleGraph();
  const dir = await mkdtemp(join(tmpdir(), "vibegarden-when-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  // Pricing's picture exists; every other page's is missing
  const pricingShot = graph.nodes.find((n) => n.id === "p:member:/pricing").evidence.find((e) => e.screenshot).screenshot;
  await mkdir(join(dir, "shots"), { recursive: true });
  await writeFile(join(dir, pricingShot), png(160, 100));
  await writeFile(join(dir, "index.html"), renderHtml(graph, { testHooks: true }));
  const { page, errors } = await newPage(t);
  await page.clock.install();
  await page.goto(pathToFileURL(join(dir, "index.html")).href);
  await grown(page);
  const peek = page.locator(".peek");
  // The peek shows after a short wait and keeps the last page's words while
  // hidden, so wait for it to show rather than for a fixed time: under load
  // the old words were read
  const hover = async (label, { shows = true } = {}) => {
    await page.mouse.move(4, 4);
    await page.waitForFunction(() => !document.querySelector(".peek").classList.contains("on"), null, { timeout: 2000 });
    const p = await nodeOf(page, label);
    await page.mouse.move(p.x, p.y);
    if (shows) await page.waitForFunction(() => document.querySelector(".peek").classList.contains("on"), null, { timeout: 5000 });
    else await page.waitForTimeout(500);
  };

  // A picture and work not committed, minutes old: the dot pulses
  await hover("Pricing");
  assert.equal(await peek.evaluate((e) => e.classList.contains("on")), true);
  assert.equal(await peek.locator("img").getAttribute("src"), pricingShot);
  assert.equal(await peek.locator(".peek-ago").textContent(), "Changed 4 min ago");
  assert.equal(await peek.locator(".peek-ago").getAttribute("data-fresh"), "hour");
  assert.equal(await peek.locator(".peek-who").textContent(), "Not committed yet");
  // No picture, a commit by an agent: the change alone, never green or red
  await hover("Sign up");
  assert.equal(await peek.evaluate((e) => e.classList.contains("on") && e.classList.contains("bare")), true, "a page without a picture still says when");
  assert.equal(await peek.locator("img").isVisible(), false);
  assert.equal(await peek.locator(".peek-ago").textContent(), "Changed 1 hour ago");
  assert.equal(await peek.locator(".peek-who").textContent(), "by Claude Code");
  const dot = await peek.locator(".when-dot").evaluate((e) => getComputedStyle(e).backgroundColor);
  const accent = await page.evaluate(() => { const e = document.createElement("i"); e.style.color = "var(--accent)"; document.body.append(e); const c = getComputedStyle(e).color; e.remove(); return c; });
  assert.equal(dot, accent, "a change in the last day is marked in the accent");
  // Two weeks old: grey
  await hover("Home");
  assert.equal(await peek.locator(".peek-ago").textContent(), "Changed 2 weeks ago");
  assert.equal(await peek.locator(".peek-ago").getAttribute("data-fresh"), "older");
  // Neither a change nor a picture: nothing
  await hover("Enterprise", { shows: false });
  assert.equal(await peek.evaluate((e) => e.classList.contains("on")), false);

  // Two hours on, the words move with the clock
  await hover("Sign up");
  await page.clock.fastForward("02:00:00");
  await page.waitForFunction(() => document.querySelector(".peek .peek-ago .ago")?.textContent === "Changed 3 hours ago", null, { timeout: 3000 });
  assert.deepEqual(errors, []);
});

test("the code behind a page shows as a vein inside its wood for a day, and in the peek", async (t) => {
  const graph = withBackendChanges(sampleGraph());
  const dir = await mkdtemp(join(tmpdir(), "vibegarden-behind-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await writeFile(join(dir, "index.html"), renderHtml(graph, { testHooks: true }));
  await writeFile(join(dir, "plain.html"), renderHtml(sampleGraph(), { testHooks: true }));
  const { page, errors } = await newPage(t, { reducedMotion: "reduce" });
  // The wood along a page's own stretch: a few pixels round its centre
  // line, where its route's vein and the vein behind it run
  const wood = (label) => page.evaluate((label) => {
    const n = vibegardenTest.model.branches.find((b) => b.page.label === label), s = n.segment, c = document.getElementById("tree"), k = c.width / c.clientWidth, g = c.getContext("2d");
    const out = [];
    for (const t of [0.62, 0.7, 0.78]) {
      const u = 1 - t;
      const x = u ** 3 * s.from.x + 3 * u * u * t * s.c1.x + 3 * u * t * t * s.c2.x + t ** 3 * s.to.x, y = u ** 3 * s.from.y + 3 * u * u * t * s.c1.y + 3 * u * t * t * s.c2.y + t ** 3 * s.to.y;
      const q = vibegardenTest.toScreen(x, y), d = g.getImageData(Math.round(q.x * k) - 3, Math.round(q.y * k) - 3, 7, 7).data;
      for (let i = 0; i < d.length; i += 4) out.push(d[i], d[i + 1], d[i + 2]);
    }
    return out;
  }, label);
  const LABELS = ["Sign up", "Settings", "Blog", "Billing", "Docs"];
  const measure = async (file) => {
    await page.goto(pathToFileURL(join(dir, file)).href);
    await grown(page);
    await page.waitForTimeout(300);
    return Object.fromEntries(await Promise.all(LABELS.map(async (l) => [l, await wood(l)])));
  };
  const plain = await measure("plain.html");
  await page.clock.install();
  const veined = await measure("index.html");
  // How far its pixels moved, on average per channel: the route's vein is the
  // same in both, so this is the vein behind it alone
  const more = (l) => veined[l].reduce((s, v, i) => s + Math.abs(v - plain[l][i]), 0) / veined[l].length;
  assert.ok(more("Sign up") > 6, `a change 38 minutes old shows its vein at rest (${more("Sign up")})`);
  assert.ok(more("Settings") > 6, `work not committed yet too (${more("Settings")})`);
  for (const [l, why] of [["Blog", "a change from yesterday stays off the tree at rest"], ["Billing", "a pending page keeps its dotted heart, with no vein"], ["Docs", "a page with nothing behind it"]]) {
    assert.ok(Math.abs(more(l)) < 1, `${why} (${more(l)})`);
  }

  // The peek, from its node: the page's own change, then the code behind it
  const p = await nodeOf(page, "Sign up");
  await page.mouse.move(p.x, p.y);
  await page.waitForTimeout(500);
  const peek = page.locator(".peek");
  assert.equal(await peek.evaluate((e) => e.classList.contains("on")), true);
  assert.equal(await peek.locator(".peek-behind").textContent(), "Code behind it");
  assert.equal(await peek.locator(".peek-behind").getAttribute("data-fresh"), "hour");
  assert.deepEqual(await peek.locator(".peek-behind ~ .peek-who").allTextContents(), ["Changed 38 min ago", "by Claude Code"]);

  // The words move with the clock
  await page.clock.fastForward("02:00:00");
  await page.waitForFunction(() => document.querySelector(".peek .peek-behind ~ .peek-who .ago")?.textContent === "Changed 2 hours ago", null, { timeout: 3000 });
  assert.deepEqual(errors, []);
});

test("hovering a page on the tree shows a small picture of what a click opens", async (t) => {
  const graph = sampleGraph();
  const dir = await mkdtemp(join(tmpdir(), "vibegarden-peek-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  // Every picture the graph names, 16:10 like the garden's
  const shots = new Set(graph.nodes.flatMap((n) => (n.evidence ?? []).map((e) => e.screenshot)).filter(Boolean));
  await mkdir(join(dir, "shots"), { recursive: true });
  await Promise.all([...shots].map((s) => writeFile(join(dir, s), png(160, 100))));
  await writeFile(join(dir, "index.html"), renderHtml(graph, { testHooks: true }));
  const { page, errors } = await newPage(t);
  await page.goto(pathToFileURL(join(dir, "index.html")).href);
  await grown(page);
  const peek = page.locator(".peek");
  assert.equal(await peek.getAttribute("aria-hidden"), "true", "the picture is a hint, not read out");
  const shown = () => page.waitForFunction(() => document.querySelector(".peek").classList.contains("on"), null, { timeout: 2000 });

  // A page the browser opened: its own picture, beside its label, inside the stage
  const pricing = await nodeOf(page, "Pricing");
  assert.ok(pricing.shot, "the sample's Pricing page has a picture");
  await page.mouse.move(pricing.x, pricing.y);
  await shown();
  // Measured once it and the hovered label have come to rest: the peek slides
  // and grows in for a quarter of a second
  await page.evaluate(() => Promise.all([".peek", ".pt.hot"].flatMap((s) => document.querySelector(s)?.getAnimations({ subtree: true }) ?? [])
    .filter((a) => Number.isFinite(a.effect?.getComputedTiming().endTime)).map((a) => a.finished.catch(() => {}))));
  assert.equal(await peek.locator("img").getAttribute("src"), pricing.shot);
  const box = await peek.boundingBox(), tag = await page.locator(".pt.hot .tag").boundingBox(), more = await page.locator(".pt.hot .tag .more").boundingBox();
  assert.ok(box.width <= 140 && box.height <= 180, `the picture stays small (${Math.round(box.width)}×${Math.round(box.height)})`);
  // Under the status and address that hang below the name, never over them
  const under = Math.max(tag.y + tag.height, more.y + more.height);
  assert.ok((box.y >= under - 1 && box.y - under < 12) || Math.abs(box.y + box.height - tag.y) < 12, "it sits right under or over the label");
  assert.equal(await peek.evaluate((e) => getComputedStyle(e).pointerEvents), "none", "it never takes the pointer");

  // A page never opened has no picture, so nothing shows
  const enterprise = await nodeOf(page, "Enterprise");
  assert.equal(enterprise.shot, null);
  await page.mouse.move(4, 4);
  await page.waitForFunction(() => !document.querySelector(".peek").classList.contains("on"), null, { timeout: 2000 });
  await page.mouse.move(enterprise.x, enterprise.y);
  await page.waitForTimeout(500);
  assert.equal(await peek.evaluate((e) => e.classList.contains("on")), false, "a pending page shows no picture");

  // Opening the page puts it away
  await page.mouse.move(pricing.x, pricing.y);
  await shown();
  await page.mouse.click(pricing.x, pricing.y);
  await modeIs(page, "replay");
  assert.equal(await peek.evaluate((e) => e.classList.contains("on")), false, "no picture over the open page");
  assert.equal(await page.locator("#view .frame img").getAttribute("src"), pricing.shot);
  assert.deepEqual(errors, []);
});

}); // the viewer
