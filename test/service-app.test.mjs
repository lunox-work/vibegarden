import assert from "node:assert/strict";
import { test } from "node:test";
import { createApi } from "../service/app/server/api.mjs";
import { manifestOf } from "../service/register.mjs";

const SITE = "https://app.test", HEAD = "a".repeat(40);
// Ada may push to o/shop and only read o/docs; o/secret is private, and x/other isn't served yet
const REPOS = [{ full_name: "o/shop", private: false, permissions: { push: true } }, { full_name: "o/docs", private: false, permissions: { push: false } }, { full_name: "o/secret", private: true, permissions: { push: true } }, { full_name: "x/other", private: false, permissions: { push: true } }];
function set({ user = { id: "ada", name: "Ada", email: "ada@app.test", email_verified: true }, token = "t", github = {} } = {}) {
  const files = new Map(), queue = [], asked = [], left = [], at = { now: 1_800_000_000_000 };
  const answers = { "/user": { login: "ada" }, "/user/installations": { installations: [{ id: 5 }] }, "/user/installations/5/repositories": { repositories: REPOS }, "/repos/o/shop/pulls": [{ number: 7, title: "A change", user: { login: "sam" }, updated_at: "2027-01-01T00:00:00Z", draft: false }, { number: 8, title: "Not ready", user: null, updated_at: "2027-01-01T00:00:00Z", draft: true }], "/repos/o/shop/pulls/7": { title: "A change", head: { sha: HEAD } }, ...github };
  const cloud = { get: async (key) => files.get(key) ?? null, put: async (key, value) => { files.set(key, value); }, later: async (message, seconds) => { queue.push([message, seconds]); }, newest: async (prefix, most) => [...files].filter(([key]) => key.startsWith(prefix)).map(([key, v]) => ({ key, at: v.at })).sort((a, b) => b.at - a.at).slice(0, most) };
  const api = createApi({ session: async () => user && { user }, tokenOf: async () => token, disconnect: async () => { left.push("ada"); token = null; }, files: cloud, site: SITE, slug: "the-app", allowed: ["o"], now: () => at.now, fetch: async (url, { headers }) => {
    const { pathname } = new URL(url); asked.push(pathname);
    assert.equal(headers.authorization, `Bearer ${token}`);
    const answer = answers[pathname];
    return answer instanceof Response ? answer.clone() : answer ? Response.json(answer) : new Response("{}", { status: 404 });
  } });
  const ask = async (method, path, body, origin = SITE) => { const answer = await api(new Request(`${SITE}/api${path}`, { method, headers: { ...(origin ? { origin } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) })); return [answer.status, await answer.json()]; };
  return { files, left, queue, asked, at, ask, api };
}
const job = (repo, pr, at, more = {}) => ({ repo, pr, head: HEAD, title: "A change", by: "sam", at, done: true, ended: at, installation: 5, check: 9, task: "arn:task", id: "secret-id", shown: [], result: { kind: "same", title: "No page looks different", summary: "", pages: [], also: [] }, ...more });

test("nobody is told anything before they sign in, nor of repositories before GitHub is connected", async () => {
  assert.deepEqual(await set({ user: null }).ask("GET", "/me"), [401, { message: "Sign in first" }]);
  const { ask } = set({ token: null }), [status, me] = await ask("GET", "/me");
  assert.equal(status, 200); assert.equal(me.github, null); assert.equal(me.repositories, 0);
  assert.equal((await ask("GET", "/repositories"))[0], 409);
  // A connection taken back on GitHub is none
  assert.equal((await set({ github: { "/user": new Response("{}", { status: 401 }) } }).ask("GET", "/me"))[1].github, null);
  assert.equal((await set({ github: { "/user": new Response("{}", { status: 503 }) } }).ask("GET", "/me"))[0], 502);
});

test("each connection says whose it is, how far it reaches, and where somebody who may can change it", async () => {
  const org = { id: 5, account: { login: "o", type: "Organization" }, repository_selection: "all", suspended_at: null, html_url: "https://github.com/organizations/o/settings/installations/5" };
  const own = { id: 6, account: { login: "ada", type: "User" }, repository_selection: "selected", suspended_at: null, html_url: "https://github.com/settings/installations/6" };
  const of = async (installations, more = {}) => { const all = set({ github: { "/user/installations": { installations }, "/user/installations/6/repositories": { repositories: [{ full_name: "ada/site", private: false, permissions: { push: true, admin: true } }] }, ...more } }); return [(await all.ask("GET", "/me"))[1], all]; };
  const [me] = await of([own, org]);
  assert.deepEqual(me.connections, [
    // Ada only pushes to o's repositories: its owners change it
    { name: "o", kind: "organization", mine: false, all: true, paused: false, repositories: 4, manage: null },
    { name: "ada", kind: "account", mine: true, all: false, paused: false, repositories: 1, manage: own.html_url }]);
  const [runs] = await of([org], { "/user/installations/5/repositories": { repositories: [{ full_name: "o/shop", private: false, permissions: { push: true, admin: true } }] } });
  assert.equal(runs.connections[0].manage, org.html_url);
  // Of a paused one GitHub shows nothing, and the others are there all the same
  const [paused, all] = await of([{ ...org, suspended_at: "2027-01-01T00:00:00Z" }, own], { "/user/installations/5/repositories": new Response("{}", { status: 403 }) });
  assert.deepEqual(paused.connections.map((c) => [c.name, c.paused, c.repositories]), [["o", true, 0], ["ada", false, 1]]);
  assert.deepEqual((await all.ask("GET", "/repositories"))[1].map((r) => r.name), ["ada/site"]);
  // No link but GitHub's own
  assert.equal((await of([{ ...own, html_url: "javascript:alert(1)" }]))[0].connections[0].manage, null);
});

test("a person sees the repositories GitHub shows them, each with its last pull request and nothing of our bookkeeping", async () => {
  const { files, ask } = set();
  files.set("open/o/shop/7.json", job("o/shop", 7, 10)); files.set("open/o/shop/6.json", job("o/shop", 6, 5)); files.set("open/o/hidden/1.json", job("o/hidden", 1, 99)); files.set("settings/o/docs.json", { off: true });
  const [, list] = await ask("GET", "/repositories");
  assert.deepEqual(list.map((r) => [r.name, r.state, r.on, r.canChange, r.last?.pr ?? null]), [["o/docs", "shown", false, false, null], ["o/secret", "private", true, true, null], ["o/shop", "shown", true, true, 7], ["x/other", "closed", true, true, null]]);
  const [, pulls] = await ask("GET", "/pulls");
  assert.deepEqual(pulls.map((p) => p.pr), [7, 6]);
  assert.deepEqual(Object.keys(pulls[0]).sort(), ["at", "by", "done", "ended", "head", "pr", "repo", "result", "title"]);
});

test("a repository is switched only by somebody who can push to it, from our own page", async () => {
  const { files, ask } = set();
  assert.deepEqual(await ask("PUT", "/repositories/o/shop", { on: false }), [200, { on: false }]);
  assert.deepEqual(files.get("settings/o/shop.json"), { off: true });
  assert.equal((await ask("PUT", "/repositories/o/docs", { on: false }))[0], 403);
  assert.equal((await ask("PUT", "/repositories/o/hidden", { on: false }))[0], 404);
  assert.equal((await ask("PUT", "/repositories/o/shop", { on: "no" }))[0], 400);
  for (const origin of ["https://elsewhere.test", null]) assert.equal((await ask("PUT", "/repositories/o/shop", { on: true }, origin))[0], 403);
  assert.equal(files.size, 1);
});

test("an open pull request is asked for by its number, and drafts aren't offered", async () => {
  const { queue, ask } = set();
  assert.deepEqual((await ask("GET", "/repositories/o/shop/open"))[1].map((p) => p.pr), [7]);
  assert.equal((await ask("POST", "/show", { repo: "o/shop", pr: 7 }))[0], 200);
  assert.deepEqual(queue, [[{ type: "start", installation: 5, repo: "o/shop", pr: 7, head: HEAD, asked: true }, 0]]);
  for (const [body, status] of [[{ repo: "o/docs", pr: 7 }, 403], [{ repo: "o/secret", pr: 7 }, 403], [{ repo: "x/other", pr: 7 }, 403], [{ repo: "o/shop", pr: "7/../8" }, 400], [{ repo: "no/such", pr: 1 }, 404]]) assert.equal((await ask("POST", "/show", body))[0], status, JSON.stringify(body));
  assert.equal(queue.length, 1);
});

test("GitHub is asked again after a minute, or at once where the page wants it fresh", async () => {
  const { asked, at, ask } = set(), times = () => asked.filter((p) => p === "/user").length;
  await ask("GET", "/me"); await ask("GET", "/me"); assert.equal(times(), 1);
  await ask("GET", "/me?fresh"); assert.equal(times(), 2);
  at.now += 61_000; await ask("GET", "/me"); assert.equal(times(), 3);
});

test("GitHub is asked once for all a page asks at the same time, and again for what wants it fresh", async () => {
  const { asked, ask } = set(), lists = () => asked.filter((path) => path === "/user/installations").length;
  await Promise.all([ask("GET", "/me"), ask("GET", "/pulls")]);
  assert.equal(lists(), 1);
  await Promise.all([ask("GET", "/me?fresh"), ask("GET", "/repositories?fresh"), ask("GET", "/pulls")]);
  assert.equal(lists(), 2);
  const other = set();
  await Promise.all([other.ask("GET", "/me"), other.ask("GET", "/repositories?fresh")]);
  assert.equal(other.asked.filter((path) => path === "/user/installations").length, 2);
});

test("GitHub is disconnected at once, whatever was remembered", async () => {
  const { left, ask } = set();
  assert.equal((await ask("GET", "/me"))[1].github, "ada");
  assert.equal((await ask("DELETE", "/github", undefined, "https://elsewhere.test"))[0], 403); assert.deepEqual(left, []);
  assert.equal((await ask("DELETE", "/github"))[0], 200); assert.deepEqual(left, ["ada"]);
  assert.equal((await ask("GET", "/me"))[1].github, null);
});

test("the app is registered with its own address to come back to", () => {
  const { callback_urls, setup_url, setup_on_update, default_permissions } = manifestOf("the-app", "http://127.0.0.1/done", SITE);
  assert.deepEqual(callback_urls, [`${SITE}/api/auth/callback/github`]); assert.equal(setup_url, `${SITE}/start`); assert.equal(setup_on_update, true);
  assert.deepEqual(default_permissions, { pull_requests: "write", checks: "write" });
});
