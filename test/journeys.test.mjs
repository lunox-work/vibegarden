// The small rules everything else leans on: how a journey is named, the
// settings the picture browser runs with, which requests count as reads,
// and when a screen counts as its page opened
import assert from "node:assert/strict";
import { test } from "node:test";
import { journeyOrder, roleLabel, roleState, roleUser } from "../src/journeys.mjs";
import { loadSettings } from "../src/settings.mjs";
import { readMatcher } from "../src/guard.mjs";
import { failureOf } from "../src/screen.mjs";
import { tempFolder } from "./fixtures/folder.mjs";

test("journeys are named by who is using the app and the state they are in", () => {
  assert.equal(roleLabel({ name: "guest" }), "Visitor");
  assert.equal(roleLabel({ name: "member" }), "Member · Signed in");
  assert.equal(roleLabel({ name: "admin" }), "Admin · Signed in");
  assert.equal(roleLabel({ name: "owner", kind: "context" }), "Member · Owner");
  assert.equal(roleLabel({ name: "collaborator" }), "Member · Collaborator");
  assert.equal(roleLabel({ name: "member", label: "Team admin" }), "Member · Team admin");
  assert.equal(roleLabel({ name: "newcomer", user: "New account" }), "New account · Signed in");
  assert.equal(roleLabel({ name: "editor", kind: "context", user: "Admin" }), "Admin · Editor");
  // Who and state apart, for the viewer's two dropdowns
  assert.deepEqual(["guest", "member", "owner"].map((name) => [roleUser({ name }), roleState({ name })]), [["Visitor", "Signed out"], ["Member", "Signed in"], ["Member", "Owner"]]);
  // Reading order: signed out, signed in, then a member's relations to a record
  assert.deepEqual(journeyOrder([{ name: "owner" }, { name: "admin" }, { name: "guest" }, { name: "collaborator" }, { name: "member" }]).map((r) => r.name), ["guest", "admin", "member", "owner", "collaborator"]);
});

test("settings merge with the person's file winning field by field; a bad value is reported and dropped", async (t) => {
  const dir = await tempFolder(t, "settings", {
    "tests.generated.json": { version: 1, settings: { timezone: "Asia/Jakarta", locale: "id-ID", reads: ["POST /graphql"], writeHosts: ["https://abc.supabase.co"] }, tests: [{ id: "left alone" }] },
    "tests.json": { version: 1, settings: { locale: "en-GB", reads: ["/api/**"], colour: "dark" } },
    "broken.json": "{ not json",
    "string.json": { settings: "UTC" },
  });
  const at = (name) => `${dir}/${name}`;
  const { settings, problems } = await loadSettings({ generated: at("tests.generated.json"), user: at("tests.json") });
  assert.deepEqual(settings, { timezone: "Asia/Jakarta", locale: "en-GB", reads: ["/api/**"] });
  assert.deepEqual(problems, ["tests.generated.json: settings.writeHosts must be a list of host names, like abc.supabase.co, without https://, a port or a path"], "a key the picture browser doesn't read is left alone");
  assert.deepEqual(await loadSettings({ generated: at("none.json"), user: null }), { settings: {}, problems: [] }, "no file, no settings");
  assert.match((await loadSettings({ generated: at("broken.json") })).problems[0], /^broken\.json: /);
  assert.deepEqual(await loadSettings({ user: at("string.json") }), { settings: {}, problems: ["string.json: settings must be an object"] });
  const bad = async (value) => { const d = await tempFolder(t, "settings", { "tests.json": { settings: value } }); return (await loadSettings({ user: `${d}/tests.json` })).problems; };
  assert.deepEqual(await bad({ timezone: "Mars/Olympus" }), ["tests.json: settings.timezone must be an IANA time zone name, like Asia/Jakarta"]);
  assert.deepEqual(await bad({ locale: "en_US" }), ["tests.json: settings.locale must be a language tag, like id-ID"]);
  for (const reads of ["POST /graphql", ["post /graphql"], ["POST graphql"], ["FETCH /x"], ["POST  /x"], [42]]) assert.match((await bad({ reads })).join(), /reads must be a list/, JSON.stringify(reads));
  for (const writeHosts of ["abc.supabase.co", ["abc.supabase.co:443"], ["abc.supabase.co/rest"], ["*.supabase.co"], [""], [7]]) assert.match((await bad({ writeHosts })).join(), /writeHosts must be a list of host names/, JSON.stringify(writeHosts));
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

test("a screen counts as its page opened unless the server refused it or the app drew its not-found page", () => {
  const screen = (over = {}) => ({ path: "/pricing", heading: "Pricing", text: "Pricing Choose a plan", key: "abc", ...over });
  const notFound = screen({ path: "/__nope", heading: "Page not found", text: "Page not found Go home", key: "nf1" });
  assert.equal(failureOf(screen(), 200, notFound), null);
  assert.equal(failureOf(screen(), 500, null), "Answered HTTP 500");
  assert.equal(failureOf({ ...screen(), overlay: true }, 200, null), "Showed an error from the dev server", "Vite's error over the page");
  assert.equal(failureOf(screen({ key: "nf1" }), 200, notFound), "Showed the app's not-found page");
  assert.equal(failureOf(screen({ heading: "Page not found", text: "Page not found Go home [dev badge]", key: "nf2" }), 200, notFound), "Showed the app's not-found page", "the same heading under a dev overlay");
  assert.equal(failureOf(screen({ path: "/404", key: "nf1" }), 200, notFound), null, "a route named for the not-found page keeps it");
  assert.equal(failureOf(screen({ key: "nf1" }), 200, null), null, "no probe: only HTTP errors count");
});
