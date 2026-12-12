import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { KINDS, requiredKinds, validateTest, validateBehavior, validateSettings, readMatcher, loadTests, writesAllowed, notRunReason } from "../src/tests/index.mjs";

const valid = (over = {}) => ({
  id: "items-new.invalid.empty",
  page: "/items/new",
  role: "guest",
  kind: "invalid",
  title: "Empty name is rejected",
  writes: false,
  steps: [{ goto: "/items/new" }, { click: { role: "button", name: "Save" } }],
  expect: [{ visible: { text: "Name is required" } }],
  ...over,
});

test("kinds run from the happy path outward and end with custom", () => {
  assert.deepEqual(KINDS, ["happy", "empty", "boundary", "invalid", "failure", "access", "recovery", "custom"]);
});

test("each page type requires its own kinds, in leaf order", () => {
  assert.deepEqual(requiredKinds({ type: "form" }).kinds, ["happy", "boundary", "invalid", "failure", "recovery"]);
  assert.deepEqual(requiredKinds({ type: "list" }).kinds, ["happy", "empty", "boundary", "failure"]);
  assert.deepEqual(requiredKinds({ type: "detail" }).kinds, ["happy", "failure", "access"]);
  assert.deepEqual(requiredKinds({ type: "static" }).kinds, ["happy"]);
});

test("someone turned away from a page needs only its access leaf", () => {
  assert.deepEqual(requiredKinds({ type: "form", outsider: true }).kinds, ["access"]);
  assert.deepEqual(requiredKinds({ type: "form", outsider: true, waive: { access: "public preview" } }).kinds, []);
});

test("those who can enter a gated page need its type's kinds; access is the outsiders' leaf", () => {
  assert.deepEqual(requiredKinds({ type: "static", gated: true }).kinds, ["happy"]);
  assert.deepEqual(requiredKinds({ type: "detail", gated: true }).kinds, ["happy", "failure", "access"]);
});

test("waived kinds are no longer required and keep their reason", () => {
  const r = requiredKinds({ type: "form", waive: { boundary: "no limits on this form" } });
  assert.deepEqual(r.kinds, ["happy", "invalid", "failure", "recovery"]);
  assert.deepEqual(r.waived, { boundary: "no limits on this form" });
});

test("a waiver for a kind the page does not need is ignored", () => {
  const r = requiredKinds({ type: "static", waive: { boundary: "n/a" } });
  assert.deepEqual(r.kinds, ["happy"]);
  assert.deepEqual(r.waived, {});
});

test("an unknown page type falls back to static and says so", () => {
  const r = requiredKinds({ type: "wizard" });
  assert.deepEqual(r.kinds, ["happy"]);
  assert.equal(r.type, "static");
  assert.match(r.problem, /wizard/);
});

test("a well-formed test has no problems", () => {
  assert.deepEqual(validateTest(valid()), []);
  assert.deepEqual(validateTest(valid({
    kind: "custom", label: "Paste from Word", writes: true,
    steps: [
      { goto: "/items/new" },
      { fill: { label: "Name" }, value: { repeat: "a", times: 41 } },
      { select: { label: "Colour" }, value: "Red" },
      { press: "Enter", on: { placeholder: "Search" } },
      { press: "Escape" },
      { wait: { text: "Saved" } },
      { wait: 500 },
      { fail: { url: "**/api/items", method: "POST", status: 500 } },
      { fail: { url: "**/api/items", status: "abort" } },
      { unfail: "**/api/items" },
      { click: { text: "Retry", nth: 1 } },
    ],
    expect: [
      { visible: { role: "alert" } }, { hidden: { text: "Saving" } }, { url: "/items/:id" },
      { enabled: { role: "button", name: "Save" } }, { disabled: { label: "Name" } },
      { count: { role: "listitem" }, equals: 3 }, { count: { role: "listitem" }, min: 1, max: 5 },
    ],
  })), []);
});

test("malformed tests are described, never thrown", () => {
  const problems = (over) => validateTest(valid(over)).join("\n");
  assert.match(problems({ id: "" }), /id/);
  assert.match(problems({ kind: "smoke" }), /kind/);
  assert.match(problems({ kind: "custom" }), /label/);
  assert.match(problems({ writes: "yes" }), /writes/);
  assert.match(problems({ steps: [] }), /steps/);
  assert.match(problems({ steps: [{ goto: "/a", click: { text: "b" } }] }), /one action/);
  assert.match(problems({ steps: [{ click: { css: ".save" } }] }), /target/);
  assert.match(problems({ steps: [{ click: { text: "a", label: "b" } }] }), /target/);
  assert.match(problems({ steps: [{ wait: 6000 }] }), /5000/);
  assert.match(problems({ steps: [{ fill: { label: "Name" }, value: { repeat: "a", times: 20000 } }] }), /10000/);
  assert.match(problems({ steps: [{ fill: { label: "Name" } }] }), /value/);
  assert.match(problems({ steps: [{ evaluate: "document.body" }] }), /unknown step/);
  assert.match(problems({ expect: [] }), /expect/);
  assert.match(problems({ expect: [{ visible: { text: "a" }, url: "/b" }] }), /one check/);
  assert.match(problems({ expect: [{ count: { role: "row" } }] }), /equals|min|max/);
  assert.deepEqual(validateTest(null), ["test is not an object"]);
});

async function files(t, generated, user) {
  const dir = await mkdtemp(join(tmpdir(), "flow-scn-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const generatedPath = join(dir, "tests.generated.json"), userPath = join(dir, "user.json");
  if (generated !== undefined) await writeFile(generatedPath, typeof generated === "string" ? generated : JSON.stringify(generated));
  if (user !== undefined) await writeFile(userPath, typeof user === "string" ? user : JSON.stringify(user));
  return { dir, generatedPath, userPath };
}

test("user tests win by id, keep their source, and add to the generated ones", async (t) => {
  const { generatedPath, userPath } = await files(t,
    { version: 1, pages: { "/items/new": { type: "form" } }, tests: [valid(), valid({ id: "items-new.happy", kind: "happy", title: "Saves" })] },
    { version: 1, tests: [valid({ title: "Blank name is refused" }), valid({ id: "mine", kind: "custom", label: "Paste" })] });
  const { tests, problems } = await loadTests({ generatedPath, userPath });
  assert.deepEqual(problems, []);
  assert.deepEqual(tests.map((s) => [s.id, s.source, s.title]), [
    ["items-new.invalid.empty", "user", "Blank name is refused"],
    ["items-new.happy", "generated", "Saves"],
    ["mine", "user", "Empty name is rejected"],
  ]);
});

test("a file written before the rename lists its tests under \"scenarios\"", async (t) => {
  const { generatedPath, userPath } = await files(t,
    { version: 1, scenarios: [valid()] },
    { version: 1, scenarios: [valid({ id: "mine", kind: "custom", label: "Paste" })] });
  const { tests, problems } = await loadTests({ generatedPath, userPath });
  assert.deepEqual(problems, []);
  assert.deepEqual(tests.map((s) => [s.id, s.source]), [["items-new.invalid.empty", "generated"], ["mine", "user"]]);
});

test("page settings merge with the user's winning, and waivers come only from the user", async (t) => {
  const { generatedPath, userPath } = await files(t,
    { version: 1, pages: { "/items/new": { type: "form", waive: { boundary: "agent says so" } }, "/items": { type: "list" } } },
    { version: 1, pages: { "/items/new": { gated: true, waive: { recovery: "no retry here" } } } });
  const { pages, problems } = await loadTests({ generatedPath, userPath });
  assert.deepEqual(pages["/items/new"], { type: "form", gated: true, waive: { recovery: "no retry here" } });
  assert.deepEqual(pages["/items"], { type: "list", gated: false, waive: {} });
  assert.match(problems.join("\n"), /^generated: .*waive ignored/m);
});

test("suite settings name a time zone, a language, a start time and requests that only read", () => {
  assert.deepEqual(validateSettings({}), []);
  assert.deepEqual(validateSettings({ timezone: "Asia/Jakarta", locale: "id-ID", now: "2026-01-15T09:00:00Z", reads: ["POST /graphql", "/api/session/**", "DELETE /tmp/*"] }), []);
  assert.deepEqual(validateSettings([]), ["settings must be an object"]);
  assert.deepEqual(validateSettings({ timezone: "Mars/Olympus" }), ["timezone must be an IANA time zone name, like Asia/Jakarta"]);
  assert.deepEqual(validateSettings({ locale: "en_US" }), ["locale must be a language tag, like id-ID"]);
  assert.deepEqual(validateSettings({ now: "soon" }), ["now must be a date and time, like 2026-01-15T09:00:00Z"]);
  assert.deepEqual(validateSettings({ now: 1700000000000 }), ["now must be a date and time, like 2026-01-15T09:00:00Z"]);
  for (const reads of ["POST /graphql", ["post /graphql"], ["POST graphql"], ["FETCH /x"], ["POST  /x"], [42]]) {
    assert.match(validateSettings({ reads }).join(), /reads must be a list/, JSON.stringify(reads));
  }
  assert.deepEqual(validateSettings({ viewport: { width: 800 } }), ["viewport is not a setting"]);
  assert.deepEqual(validateSettings({ writeHosts: ["abc.supabase.co", "api.example.com", "localhost"] }), []);
  for (const writeHosts of ["abc.supabase.co", ["https://abc.supabase.co"], ["abc.supabase.co:443"], ["abc.supabase.co/rest"], ["*.supabase.co"], [""], [7]]) {
    assert.deepEqual(validateSettings({ writeHosts }), ["writeHosts must be a list of host names, like abc.supabase.co, without https://, a port or a path"], JSON.stringify(writeHosts));
  }
});

test("a read pattern matches by method and path; * stays in a segment, ** crosses them", () => {
  const isRead = readMatcher(["POST /graphql", "/api/*/refresh", "PUT /drafts/**"]);
  assert.equal(isRead("POST", "/graphql"), true);
  assert.equal(isRead("PUT", "/graphql"), false, "a method names only itself");
  assert.equal(isRead("POST", "/graphql/x"), false, "a path matches whole");
  assert.equal(isRead("DELETE", "/api/session/refresh"), true, "no method means any");
  assert.equal(isRead("POST", "/api/a/b/refresh"), false);
  assert.equal(isRead("PUT", "/drafts/1/autosave"), true);
  assert.equal(isRead("PUT", "/drafts"), false);
  assert.equal(readMatcher([])("POST", "/graphql"), false);
  assert.equal(readMatcher(["POST /a.b"])("POST", "/aXb"), false, "other characters are literal");
});

test("suite settings merge with the user's winning field by field; bad values are reported and dropped", async (t) => {
  const { generatedPath, userPath } = await files(t,
    { version: 1, settings: { timezone: "Asia/Jakarta", locale: "id-ID", reads: ["POST /graphql"], now: "never" } },
    { version: 1, settings: { locale: "en-GB", reads: ["/api/**"], colour: "dark" } });
  const { settings, problems } = await loadTests({ generatedPath, userPath });
  assert.deepEqual(settings, { timezone: "Asia/Jakarta", locale: "en-GB", reads: ["/api/**"] });
  assert.deepEqual(problems, ["generated: settings.now must be a date and time, like 2026-01-15T09:00:00Z", "user: settings.colour is not a setting"]);
  const broken = await files(t, { version: 1, settings: "UTC" });
  const loaded = await loadTests({ generatedPath: broken.generatedPath });
  assert.deepEqual([loaded.settings, loaded.problems], [{}, ["generated: settings must be an object"]]);
});

test("a malformed test is skipped with its id; the rest load", async (t) => {
  const { generatedPath } = await files(t, { version: 1, tests: [valid({ kind: "smoke" }), valid({ id: "ok" })] });
  const { tests, problems } = await loadTests({ generatedPath });
  assert.deepEqual(tests.map((s) => s.id), ["ok"]);
  assert.match(problems.join("\n"), /items-new\.invalid\.empty.*kind/);
});

test("duplicate ids inside one file are reported and the first is kept", async (t) => {
  const { generatedPath } = await files(t, { version: 1, tests: [valid({ title: "first" }), valid({ title: "second" })] });
  const { tests, problems } = await loadTests({ generatedPath });
  assert.deepEqual(tests.map((s) => s.title), ["first"]);
  assert.match(problems.join("\n"), /duplicate/);
});

test("no generated file means no generated tests", async (t) => {
  const { generatedPath } = await files(t);
  const { tests, pages, settings, problems } = await loadTests({ generatedPath });
  assert.deepEqual([tests, pages, settings, problems], [[], {}, {}, []]);
});

test("an unreadable generated file is a problem, not a crash", async (t) => {
  const { generatedPath } = await files(t, "{ not json");
  const { tests, problems } = await loadTests({ generatedPath });
  assert.deepEqual(tests, []);
  assert.match(problems.join("\n"), /tests\.generated\.json/);
});

test("a missing or unreadable user file stops the run", async (t) => {
  const { generatedPath, userPath, dir } = await files(t, undefined, "{ not json");
  await assert.rejects(loadTests({ generatedPath, userPath }), /user\.json/);
  await assert.rejects(loadTests({ generatedPath, userPath: join(dir, "nope.json") }), /nope\.json/);
});

const behavior = (over = {}) => ({ id: "items-new.local-drafts", page: "/items/new", title: "Keeps a draft while offline", trigger: "Typing while the network is down", unseen: true, evidence: [{ file: "src/items/useDraft.ts", line: 31 }], ...over });

test("a behavior needs a page, title, trigger and a source location", () => {
  assert.deepEqual(validateBehavior(behavior()), []);
  assert.deepEqual(validateBehavior(behavior({ unseen: undefined })), []);
  const p = validateBehavior({ id: "x", page: "items", unseen: "yes", evidence: [] }).join("\n");
  for (const want of [/page needs a route/, /title is required/, /trigger is required/, /unseen must be true or false/, /evidence needs at least one source location/]) assert.match(p, want);
  assert.match(validateTest(valid({ behaviors: "items-new.local-drafts" })).join("\n"), /behaviors must be a list/);
});

test("behaviors merge by id, the user's winning in place; tests link only to their own page's", async (t) => {
  const { generatedPath, userPath } = await files(t,
    { version: 1, behaviors: [behavior(), behavior({ id: "items.poll", page: "/items", title: "Polls", trigger: "Every 10 s" }), behavior({ id: "bad", trigger: "" })],
      tests: [valid({ behaviors: ["items-new.local-drafts", "items.poll", "nope", "items-new.local-drafts"] })] },
    { version: 1, behaviors: [behavior({ title: "Saves drafts locally" }), behavior({ id: "mine", title: "Mine", unseen: undefined })] });
  const { behaviors, tests, problems } = await loadTests({ generatedPath, userPath });
  assert.deepEqual(behaviors.map((b) => [b.id, b.title, b.source, b.unseen]), [
    ["items-new.local-drafts", "Saves drafts locally", "user", true],
    ["items.poll", "Polls", "generated", true],
    ["mine", "Mine", "user", false],
  ]);
  assert.deepEqual(tests[0].behaviors, ["items-new.local-drafts"]);
  const p = problems.join("\n");
  assert.match(p, /generated behavior bad: trigger is required/);
  assert.match(p, /test items-new\.invalid\.empty: unknown behavior nope/);
  assert.match(p, /behavior items\.poll is on \/items, not \/items\/new/);
});

test("writes run only against a local host, and only with the flag", () => {
  for (const url of ["http://localhost:5173", "http://127.0.0.1:3000/app", "http://[::1]:8080"]) {
    assert.equal(writesAllowed(url, true), true, url);
    assert.equal(writesAllowed(url, false), false, url);
  }
  for (const url of ["http://192.168.1.4:5173", "https://app.example.com", "http://localhost.example.com", null, "not a url"]) assert.equal(writesAllowed(url, true), false, String(url));
});

test("a test that cannot run says why, as a code and a plain sentence", () => {
  const roles = [{ name: "guest" }, { name: "member", storageState: "/x.json" }, { name: "owner", kind: "context" }, { name: "admin", label: "Admin" }];
  const ctx = { baseUrl: "http://localhost:5173", roles, allowWrites: false };
  const why = (s, c = ctx) => notRunReason(s, c);
  assert.equal(why(valid()), null);
  assert.equal(why(valid({ role: "member" })), null);
  assert.deepEqual(why(valid(), { ...ctx, baseUrl: null }), { why: "no-url", text: "Didn't run: the app wasn't running" });
  for (const role of ["owner", "admin", "editor"]) assert.deepEqual(why(valid({ role })), { why: "session", text: "Didn't run: no saved sign-in for this journey" });
  assert.deepEqual(why(valid({ writes: true })), { why: "writes", text: "Didn't run: it saves data, and saving was off" });
  assert.equal(why(valid({ writes: true }), { ...ctx, allowWrites: true }), null);
  assert.equal(why(valid({ writes: true }), { ...ctx, allowWrites: true, baseUrl: "https://app.example.com" }).why, "writes");
  assert.deepEqual(why(valid({ page: "/items/:id", steps: [{ goto: "/items/:id" }] })), { why: "pattern", text: "Didn't run: needs a real item to open" });
});

test("settings take IANA zones only, and reads without a query", () => {
  for (const zone of ["UTC", "Asia/Jakarta", "America/New_York"]) assert.deepEqual(validateSettings({ timezone: zone }), [], zone);
  // Node takes these; Chromium refuses them and every test would fail
  for (const zone of ["+07:00", "asia/jakarta", "Mars/Olympus"]) assert.equal(validateSettings({ timezone: zone }).length, 1, zone);
  assert.equal(validateSettings({ reads: ["POST /graphql?op=Q"] }).length, 1);
  assert.deepEqual(validateSettings({ reads: ["POST /graphql", "/api/**"] }), []);
});
