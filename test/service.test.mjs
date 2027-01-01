import assert from "node:assert/strict";
import { createVerify, generateKeyPairSync } from "node:crypto";
import { test } from "node:test";
import { appFolder } from "../scripts/showcase/app-folder.mjs";
import { appToken, createGitHub } from "../service/github.mjs";
import { createKeep } from "../service/pictures.mjs";
import { A_DAY, SETTLES, createMemory, due } from "../service/plan.mjs";
import { createRegistrar, manifestOf } from "../service/register.mjs";
import { checkOf, commentOn } from "../service/say.mjs";
import { round } from "../service/serve.mjs";
import { foundIn, show } from "../service/show.mjs";
import { putFiles, tempFolder } from "./fixtures/folder.mjs";

const A = "a".repeat(40), B = "b".repeat(40), APP = 42;
const pullOf = (more = {}) => ({ number: 7, state: "open", draft: false, title: "A change", user: { type: "User" }, head: { sha: A }, base: { ref: "main", repo: { full_name: "o/r", private: false } }, ...more });
const page = { path: "/prices", kind: "changed", lines: [{ text: "a" }], opened: {} }, PAGES = { found: { kind: "pages", pages: [page], differ: ["/prices"] }, pictures: [["before-and-after.png", Buffer.from("png")]] };

// A GitHub with one repository and one pull request, that remembers what is written
function made({ pull = pullOf(), comments = [], checks = [] } = {}) {
  const hub = { pull, comments, checks, calls: [] };
  const ask = async (path, { method = "GET", body } = {}) => {
    hub.calls.push(`${method} ${path}`);
    if (method === "GET" && path === "repos/o/r/pulls/7") return structuredClone(hub.pull);
    if (path.endsWith("/check-runs") && method === "POST") { const check = { id: hub.checks.length + 1, ...body }; hub.checks.push(check); return check; }
    const check = /check-runs\/(\d+)$/.exec(path), comment = /issues\/comments\/(\d+)$/.exec(path);
    if (check && method === "PATCH") return Object.assign(hub.checks.find((c) => c.id === Number(check[1])), body);
    if (comment && method === "PATCH") return Object.assign(hub.comments.find((c) => c.id === Number(comment[1])), body);
    if (path === "repos/o/r/issues/7/comments" && method === "POST") { hub.comments.push({ id: 100 + hub.comments.length, performed_via_github_app: { id: APP }, ...body }); return hub.comments.at(-1); }
    throw new Error(`not made up: ${method} ${path}`);
  };
  ask.all = async (path) => {
    hub.calls.push(`ALL ${path}`);
    if (path === "installation/repositories") return [{ full_name: "o/r", archived: false, open_issues_count: 1 }];
    if (path.startsWith("repos/o/r/pulls")) return [structuredClone(hub.pull)];
    if (path.includes("/check-runs")) return hub.checks.filter((c) => path.includes(c.head_sha));
    if (path.endsWith("/comments")) return hub.comments;
    throw new Error(`not made up: ${path}`);
  };
  return Object.assign(hub, { ask, github: { app: { all: async () => [{ id: 1, suspended_at: null }] }, at: () => ask } });
}
const job = { repo: "o/r", pr: 7, head: A, full: false, private: false }, keep = async (_, name) => `https://pictures.test/${name}`;

test("the app signs in with its key, and keeps an installation's token until it is nearly over", async () => {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048, privateKeyEncoding: { type: "pkcs1", format: "pem" }, publicKeyEncoding: { type: "spki", format: "pem" } });
  let now = 1_800_000_000_000, tokens = 0;
  const [head, body, sign] = appToken({ id: APP, key: privateKey }, now).split("."), said = JSON.parse(Buffer.from(body, "base64url"));
  assert.ok(createVerify("RSA-SHA256").update(`${head}.${body}`).verify(publicKey, sign, "base64url"));
  assert.equal(said.iss, "42");
  assert.ok(said.exp - now / 1000 <= 600 && said.iat < now / 1000);
  const used = [], fetch = async (url, { headers }) => {
    if (url.endsWith("/access_tokens")) return Response.json({ token: `t${++tokens}`, expires_at: new Date(now + 3_600_000).toISOString() });
    used.push(headers.authorization);
    return url.includes("page=2") ? Response.json([2]) : Response.json([1], { headers: { link: '<https://api.github.com/things?page=2>; rel="next"' } });
  };
  const ask = createGitHub({ id: APP, key: privateKey }, { fetch, now: () => now }).at(1);
  assert.deepEqual(await ask.all("things"), [1, 2]);
  now += 58 * 60_000;
  await ask("things");
  assert.deepEqual(used, ["Bearer t1", "Bearer t1", "Bearer t2"]);
});

test("a pull request is shown once its newest commit has rested, and once for each", () => {
  const memory = createMemory(), t = 1e12;
  assert.deepEqual(due([pullOf()], memory, t), []);
  // Another push in that time: the newer one alone, from when it came
  const newer = pullOf({ head: { sha: B } });
  assert.deepEqual(due([newer], memory, t + SETTLES), []);
  assert.deepEqual(due([newer], memory, t + 2 * SETTLES).map((j) => j.head), [B]);
  memory.done.set("o/r#7", { head: B });
  assert.deepEqual(due([newer], memory, t + 3 * SETTLES), []);
  for (const left of [pullOf({ draft: true }), pullOf({ user: { type: "Bot" } })]) { const m = createMemory(); due([left], m, t); assert.deepEqual(due([left], m, t + SETTLES), []); }
});

test("past its runs of the day a repository is told once, and goes on when there is room", () => {
  const memory = createMemory(), t = 1e12, day = 24 * 60 * 60_000;
  memory.runs = Array.from({ length: A_DAY }, () => ({ repo: "o/r", at: t }));
  due([pullOf()], memory, t);
  assert.equal(due([pullOf()], memory, t + SETTLES)[0].full, true);
  memory.done.set("o/r#7", { head: A, full: true });
  assert.deepEqual(due([pullOf()], memory, t + 2 * SETTLES), []);
  assert.equal(due([pullOf()], memory, t + day + 1)[0].full, false);
});

test("a changed page gives one comment, brought up to date on the next commit, and a finished check", async () => {
  const hub = made({ comments: [{ id: 1, body: "a person's" }] }), look = async () => PAGES;
  assert.equal(await show(hub.ask, job, { app: APP, keep, look }), "pages");
  assert.match(hub.comments[1].body, /\*\*Prices\*\* looks different.*https:\/\/pictures\.test\/before-and-after\.png.*at aaaaaaa/s);
  assert.deepEqual([hub.checks[0].status, hub.checks[0].conclusion, hub.checks[0].output.title], ["completed", "success", "1 page looks different"]);
  hub.pull.head.sha = B;
  await show(hub.ask, { ...job, head: B }, { app: APP, keep, look });
  assert.equal(hub.comments.length, 2);
  assert.match(hub.comments[1].body, /at bbbbbbb/);
  // Undone since: it isn't left saying what is no longer so
  await show(hub.ask, { ...job, head: B }, { app: APP, keep, look: async () => ({ found: { kind: "same" }, pictures: [] }) });
  assert.match(hub.comments[1].body, /^No page looks different any more\./);
  assert.equal(hub.comments[0].body, "a person's");
});

test("with nothing to show there is a check and no comment", async () => {
  for (const [kind, title] of [["same", "No page looks different"], ["untouched", "No page touched"], ["failed", "Couldn’t open the app"]]) {
    const hub = made();
    await show(hub.ask, job, { app: APP, keep, look: async () => ({ found: { kind, why: "x" }, pictures: [] }) });
    assert.deepEqual([hub.comments.length, hub.checks[0].output.title, hub.checks[0].status], [0, title, "completed"]);
  }
});

test("a private repository, and one past its day, is told so and its code never read", async () => {
  for (const more of [{ private: true }, { full: true }]) {
    const hub = made();
    await show(hub.ask, { ...job, ...more }, { app: APP, keep, look: () => assert.fail("looked") });
    assert.equal(hub.checks[0].conclusion, "neutral");
  }
});

test("a run is stopped when it takes too long or a newer commit comes, and says nothing of pages", async () => {
  const slow = (_, { signal }) => new Promise((_done, fail) => signal.addEventListener("abort", () => fail(signal.reason), { once: true }));
  const late = made();
  assert.equal(await show(late.ask, job, { app: APP, keep, look: slow, longest: 20 }), "late");
  const moved = made(), going = show(moved.ask, job, { app: APP, keep, look: slow, looks: 5 });
  setTimeout(() => { moved.pull.head.sha = B; }, 15);
  assert.equal(await going, "newer");
  assert.equal(late.comments.length + moved.comments.length, 0);
  // It came as the run ended
  const last = made();
  assert.equal(await show(last.ask, job, { app: APP, keep, look: async () => { last.pull.head.sha = B; return PAGES; } }), "newer");
  assert.equal(last.comments.length, 0);
});

test("a round shows what is due, leaves what was shown before it was started, and tries a failure twice", async () => {
  const hub = made(), memory = createMemory();
  let now = 1e12, runs = 0;
  const go = (shown, m = memory) => { now += SETTLES; return round(hub.github, m, { app: APP, now: () => now, shown }); };
  const fails = async () => { runs++; throw new Error("no"); };
  assert.deepEqual(await go(fails), []);
  await go(fails); await go(fails); await go(fails);
  assert.equal(runs, 2);
  hub.checks.push({ id: 1, head_sha: A, status: "completed", output: { title: "No page looks different" } });
  const anew = createMemory();
  await go(() => assert.fail("shown again"), anew);
  assert.deepEqual(await go(() => assert.fail("shown again"), anew), []);
});

test("what the app writes holds nothing a stranger's code could put in it", () => {
  const body = commentOn({ kind: "pages", differ: ["/@all](https://x.test)"], pages: [{ ...page, path: "/@all](https://x.test)" }] }, A, { pictures: ["https://p.test/a.png"] });
  assert.ok(!/@|x\.test\)|https:\/\/x/.test(body), body);
  const check = checkOf({ kind: "failed", why: "<img src=x> @all https://x.test It broke, so the garden can’t run it." });
  assert.equal(check.summary, "all It broke.");
  assert.deepEqual([{ seen: [], failed: [], looked: 0 }, { seen: [], failed: [], looked: 1 }, { seen: [], failed: [{ why: "w" }], looked: 1 }].map((t) => foundIn(t).kind), ["untouched", "same", "failed"]);
});

test("a picture is kept under its pull request and commit, at an address that stays", async () => {
  const sent = [], keeps = await createKeep({ repo: "o/p", login: "l" }, { token: async () => "k", fetch: async (url, { method = "GET", body }) => { sent.push(`${method} ${url}`); return method === "GET" ? new Response("", { status: 404 }) : Response.json({ commit: { sha: B }, body }); } });
  assert.equal(await keeps(job, "x.png", Buffer.from("a")), `https://raw.githubusercontent.com/o/p/${B}/app/o/r/7-${A.slice(0, 12)}-x.png`);
  assert.equal(sent.length, 2);
});

test("the app to open is the one the changed files are in, or that uses a changed package", async (t) => {
  const root = await tempFolder(t, "app-folder-"), app = (name, more = {}) => ({ name, scripts: { dev: "next dev" }, ...more });
  await putFiles(root, { "package.json": { name: "top", scripts: { dev: "turbo dev" } }, "apps/docs/package.json": app("docs"), "apps/web/package.json": app("web", { dependencies: { "@o/ui": "*" } }), "packages/ui/package.json": { name: "@o/ui", dependencies: { "@o/base": "*" } }, "packages/base/package.json": { name: "@o/base" } });
  const of = (...files) => appFolder(root, files);
  assert.equal(await of("apps/web/a.tsx", "apps/web/b.tsx", "apps/docs/a.mdx"), "apps/web");
  assert.equal(await of("packages/base/a.ts"), "apps/web");
  assert.equal(await of("README.md"), null);
  assert.equal(await appFolder(root), "apps/docs");
  const single = await tempFolder(t, "app-folder-one-");
  await putFiles(single, { "package.json": app("one") });
  assert.equal(await appFolder(single, ["src/a.ts"]), "");
  await assert.rejects(appFolder(await tempFolder(t, "app-folder-none-"), ["a"]), /No folder of it/);
});

test("registering asks for comments and checks alone, and takes a key only for its own form", async (t) => {
  assert.deepEqual(manifestOf("n", "b").default_permissions, { pull_requests: "write", checks: "write" });
  assert.equal(manifestOf("n", "b").public, false);
  const saved = [], server = createRegistrar({ org: "o", name: "n", state: "mine", save: async (app) => saved.push(app), fetch: async () => Response.json({ id: 1, slug: "n", pem: "key", html_url: "https://github.com/apps/n" }) }).listen(0, "127.0.0.1");
  t.after(() => server.close());
  await new Promise((done) => server.once("listening", done));
  const at = `http://127.0.0.1:${server.address().port}`;
  assert.match(await (await fetch(at)).text(), /organizations\/o\/settings\/apps\/new\?state=mine/);
  assert.equal((await fetch(`${at}/done?code=c&state=other`)).status, 404);
  assert.equal(saved.length, 0);
  assert.equal((await fetch(`${at}/done?code=c&state=mine`)).status, 200);
  assert.deepEqual(saved, [{ id: 1, slug: "n", key: "key" }]);
});
