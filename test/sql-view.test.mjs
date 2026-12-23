// What a change's migrations do, as the viewer shows it: under "From the
// migrations" over the pages, "Database, from the migrations" in the card.
// docs/specs/2026-12-18-sql-changes-design.md
import assert from "node:assert/strict";
import { test } from "node:test";
import { launchBrowser } from "../src/browser.mjs";
import { renderHtml } from "../src/render.mjs";
import { sampleGraph, withChanges } from "./fixtures/sample-graph.mjs";

const FILE = "supabase/migrations/20260201_next.sql";
const at = (line, text) => ({ file: FILE, line, text });
const POLICY = { kind: "sql", file: FILE, name: "Projects: who can read", before: "signed-in people: their own", after: "signed-in people: their own and admins", code: { before: { file: "supabase/migrations/20260101_init.sql", line: 9, text: 'create policy "Owners" on projects for select to authenticated using (auth.uid() = owner_id);' }, after: at(3, 'create policy "Owners and admins" on projects for select to authenticated using (auth.uid() = owner_id or has_role(auth.uid(), \'admin\'));') } };
const REQUIRED = { kind: "sql", file: FILE, name: "Projects: “name”", before: "optional", after: "required", code: { after: at(5, "alter table projects alter column name set not null;") } };
const NEW_POLICY = { kind: "sql", file: FILE, name: "Tags: who can read", before: null, after: "everyone: all of them", code: { after: at(6, 'create policy "Anyone" on tags for select using (true);') } };
const REMOVED = { kind: "sql", file: FILE, name: "Notes: who can delete", before: "signed-in people: their own", after: null, code: { after: at(7, 'drop policy "Owners delete" on notes;') } };
const TABLE = { kind: "sql", file: FILE, name: "Tags: new table", before: null, after: null, code: { after: at(8, "create table tags (id uuid);") } };
const FUNCTION = { kind: "sql", file: FILE, name: "Function has_role: changed", before: null, after: null, plain: false, code: { before: at(2, "create function has_role() …"), after: at(9, "create or replace function has_role() …") } };
const UNREAD = [{ kind: "sql-unread", file: FILE, name: "Statement not read", code: { after: at(10, "grant select on projects to anon;") } }, { kind: "sql-unread", file: FILE, name: "Statement not read", code: { after: at(11, "do $$ begin perform 1; end $$;") } }];
const MISSING = { kind: "sql-missing", file: FILE, name: "The database setup changed. It couldn’t be read here." };

async function viewer(t, answers, comparisons, changes) {
  const graph = { ...withChanges(sampleGraph()), changes };
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.route("http://garden.test/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.searchParams.has("first")) return route.fulfill({ json: {} });
    if (url.pathname === "/visual") return route.fulfill({ json: answers() });
    return url.pathname === "/" ? route.fulfill({ contentType: "text/html", body: renderHtml(graph, { testHooks: true, live: { visual: { url: "/visual", token: "c", comparisons } } }) }) : route.fulfill({ status: 404 });
  });
  await page.goto("http://garden.test/");
  await page.evaluate(() => vibegardenTest.setRole("guest"));
  if (!(await page.locator("#changesPanel").evaluate((p) => p.classList.contains("open")))) await page.locator("#changesToggle").click();
  return page;
}

test("a change's migrations are said from the migrations, in its card and over the pages that use what they changed", async (t) => {
  const { changes, roles } = withChanges(sampleGraph()), [a, b, c] = changes.filter((x) => x.pages?.length);
  const bare = (x, id) => ({ ...x, id, kind: "commit", label: `Change ${id}`, by: "Sam", pages: [], pagesBehind: [], logic: undefined, byPage: {} });
  const lines = [POLICY, REQUIRED, NEW_POLICY, REMOVED, TABLE, FUNCTION, ...UNREAD];
  const comparisons = {
    going: false, words: {},
    pages: { one: Object.fromEntries(roles.map((r) => [r.name, { "/pricing": "rule" }])) },
    rules: { one: lines.map((l) => ({ ...l, pages: l === POLICY ? ["/pricing"] : [] })), two: [{ ...MISSING, pages: [] }], three: UNREAD.map((l) => ({ ...l, pages: [] })) },
  };
  const side = { as: "demo", html: "<p>Page", height: 800 };
  const page = await viewer(t, () => ({ viewport: { width: 1280, height: 800 }, before: side, after: side, boxes: [], alike: "same", kind: "rule", rules: [POLICY] }), comparisons, [bare(a, "one"), bare(b, "two"), bare(c, "three")]);
  const card = (id) => page.locator(`#changesList .change[data-id="${id}"]`);

  // At rest, the first line, where it comes from and how many more
  assert.equal(await card("one").locator(".rule-line").innerText(), "Projects: who can read: signed-in people: their own → signed-in people: their own and admins, from the migrations and 7 more");
  assert.equal(await card("two").locator(".rule-line").innerText(), "The database setup changed. It couldn’t be read here.");
  assert.equal(await card("three").locator(".rule-line").innerText(), "2 statements not read, from the migrations");

  // Opened: each line with the cards it has, the SQL folded, those not read in one fold
  await card("one").locator(".change-head").click();
  const box = card("one").locator(".change-said-all").filter({ hasText: "Database, from the migrations" });
  assert.equal(await box.locator(".eyebrow").last().textContent(), "Database, from the migrations");
  const items = box.locator(".rule-item");
  assert.equal(await items.count(), 5, "a few of a long list");
  await box.getByRole("button", { name: "2 more" }).click();
  assert.equal(await items.count(), 7, "and the rest when asked for");
  assert.deepEqual(await items.nth(1).locator(".rule-switch").evaluateAll((s) => s.map((x) => x.dataset.on)), ["false", "true"], "optional → required as a switch");
  assert.deepEqual(await items.nth(2).locator(".rule-card figcaption").allInnerTexts(), ["Now"]);
  assert.equal(await items.nth(2).locator(".rule-line").innerText(), "Tags: who can read: everyone: all of them");
  assert.deepEqual(await items.nth(3).locator(".rule-card figcaption").allInnerTexts(), ["Before"]);
  assert.equal(await items.nth(3).locator(".rule-line").innerText(), "Notes: who can delete: removed");
  assert.equal(await items.nth(4).locator(".rule-card").count(), 0, "a new table is its name alone");
  assert.equal(await items.nth(4).locator(".rule-code-side").count(), 1, "no Before for a new thing");
  assert.equal(await items.nth(5).locator(".rule-code").evaluate((d) => d.open), true, "a function opens on its SQL");
  assert.equal(await items.nth(5).locator(".rule-code summary").innerText(), "The SQL");
  const unread = items.nth(6);
  assert.equal(await unread.locator("summary").innerText(), "2 statements not read");
  await unread.locator("summary").click();
  assert.deepEqual(await unread.locator(".rule-code-at").allInnerTexts(), [`${FILE}, line 10`, `${FILE}, line 11`]);

  // Over the page: its own group, nothing outlined, no tags
  await card("one").locator("button.change-chip").click();
  const frame = page.locator(".changed-page");
  await frame.getByText("This page looks the same. The change is in a rule it follows.").waitFor();
  const group = frame.locator(".changed-rules");
  assert.deepEqual(await group.locator("h3").allInnerTexts(), ["From the migrations"]);
  assert.deepEqual(await group.locator(".rule-value").allInnerTexts(), ["signed-in people: their own", "signed-in people: their own and admins"]);
  assert.equal(await frame.locator(".rule-pin, .changed-mark, .changed-around").count(), 0);
});
