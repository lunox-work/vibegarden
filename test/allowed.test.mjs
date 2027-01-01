// What the garden may use of the person's own: off for somebody who only got
// the repository, on for whoever ran init (src/allowed.mjs)
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { allow, allowedIn, mainCopyOf } from "../src/allowed.mjs";
import { setupPrint, versionEnv } from "../src/change-copy.mjs";
import { createGarden } from "../src/garden.mjs";
import { createAllow } from "../src/host/allow.mjs";
import { allowedLines } from "../src/init.mjs";
import { markSetUp, wasSetUp, wasSetUpByPerson } from "../src/suite-paths.mjs";

// A folder of its own, its sessions beside it, and no variable that decides
async function place(t) {
  const root = await realpath(await mkdtemp(join(tmpdir(), "vibegarden-allowed-"))), was = {};
  for (const [name, value] of Object.entries({ VIBEGARDEN_SESSIONS: join(root, "sessions"), VIBEGARDEN_PROMPTS: undefined, VIBEGARDEN_OLD_ENV: undefined, VIBEGARDEN_CLAUDE_HOMES: undefined, CLAUDE_CONFIG_DIR: join(root, "claude") })) {
    was[name] = process.env[name];
    if (value === undefined) delete process.env[name]; else process.env[name] = value;
  }
  t.after(async () => {
    for (const [name, value] of Object.entries(was)) if (value === undefined) delete process.env[name]; else process.env[name] = value;
    await rm(root, { recursive: true, force: true });
  });
  const app = join(root, "shop");
  await mkdir(app);
  return { root, app };
}
const both = ({ prompts, ownEnv }) => [prompts, ownEnv];

test("somebody who only got the repository has both off, and whoever set it up both on", async (t) => {
  const { app } = await place(t);
  assert.deepEqual(allowedIn(app), { prompts: false, ownEnv: false, fixed: [], answered: false });
  // They run it themselves, where it was already: still not theirs
  markSetUp(app, { found: true });
  assert.equal(wasSetUp(app), true);
  assert.equal(wasSetUpByPerson(app), false);
  assert.deepEqual(both(allowedIn(app)), [false, false]);
  markSetUp(app);
  assert.deepEqual(allowedIn(app), { prompts: true, ownEnv: true, fixed: [], answered: true });
  // Found again later, it stays theirs
  markSetUp(app, { found: true });
  assert.deepEqual(both(allowedIn(app)), [true, true]);
});

test("each is turned on by itself, and off stays off through another init", async (t) => {
  const { app } = await place(t);
  allow(app, { prompts: true });
  assert.deepEqual(both(allowedIn(app)), [true, false]);
  allow(app, { ownEnv: true });
  assert.deepEqual(both(allowedIn(app)), [true, true]);
  allow(app, { prompts: false });
  markSetUp(app);
  assert.deepEqual(both(allowedIn(app)), [false, true]);
});

test("Not now is an answer, and turns nothing on", async (t) => {
  const { app } = await place(t);
  allow(app, {});
  assert.deepEqual(allowedIn(app), { prompts: false, ownEnv: false, fixed: [], answered: true });
});

test("a variable goes over what was said, and isn't kept as an answer", async (t) => {
  const { app } = await place(t);
  assert.deepEqual(allowedIn(app, { env: { VIBEGARDEN_PROMPTS: "1", VIBEGARDEN_OLD_ENV: "0" } }), { prompts: true, ownEnv: false, fixed: ["prompts", "ownEnv"], answered: false });
  process.env.VIBEGARDEN_PROMPTS = "1";
  allow(app, { ownEnv: true });
  assert.deepEqual(both(allowedIn(app, { env: {} })), [false, true]);
});

test("a worktree of a repository has the answer given for it", async (t) => {
  const { root, app } = await place(t), git = (...args) => execFileSync("git", ["-C", app, "-c", "user.name=a", "-c", "user.email=a@example.test", ...args], { stdio: "pipe" });
  await mkdir(join(app, "apps", "web"), { recursive: true });
  await writeFile(join(app, "apps", "web", "a.txt"), "a");
  git("init", "-q"); git("add", "."); git("commit", "-qm", "a"); git("worktree", "add", "-q", join(root, "wt"));
  assert.equal(mainCopyOf(join(app, "apps", "web")), null);
  assert.equal(mainCopyOf(join(root, "wt", "apps", "web")), join(app, "apps", "web"));
  assert.deepEqual(both(allowedIn(join(root, "wt", "apps", "web"))), [false, false]);
  allow(join(app, "apps", "web"), { ownEnv: true });
  assert.deepEqual(both(allowedIn(join(root, "wt", "apps", "web"))), [false, true]);
});

test("without the files, a version has nothing they set, from this process either", async (t) => {
  const { app } = await place(t);
  await mkdir(join(app, "web"));
  await writeFile(join(app, ".env"), "DATABASE_URL=postgres://me@db/live\nexport STRIPE_KEY = sk_live\n# NOT_SET=1\nPATH=/mine\n");
  await writeFile(join(app, "web", ".env.local"), 'NEXT_PUBLIC_URL="http://localhost:3000"\n');
  const env = { PATH: "/bin", DATABASE_URL: "postgres://me@db/live", STRIPE_KEY: "sk_live", NEXT_PUBLIC_URL: "http://localhost:3000", OTHER: "1", NOT_SET: "1", TURBOPACK: "auto" };
  assert.deepEqual(await versionEnv(app, "web", false, env), { PATH: "/bin", OTHER: "1", NOT_SET: "1" });
  const { TURBOPACK: _, ...all } = env;
  assert.deepEqual(await versionEnv(app, "web", true, env), all);
  assert.notEqual(await setupPrint(app, "web", null, true), await setupPrint(app, "web", null, false));
});

test("the garden asks only of what there is, and keeps the answer for its app", async (t) => {
  const { root, app } = await place(t);
  const garden = createGarden({ repo: app, out: join(root, "out"), pictures: false });
  t.after(() => garden.close());
  assert.deepEqual(both(garden.allowed), [false, false]);
  assert.deepEqual(await garden.allowable(), { prompts: false, ownEnv: false });
  await writeFile(join(app, ".env.example"), "A=\n");
  assert.equal((await garden.allowable()).ownEnv, false);
  await writeFile(join(app, ".env"), "A=1\n");
  const projects = join(root, "claude", "projects", app.replace(/[^a-zA-Z0-9]/g, "-"));
  await mkdir(projects, { recursive: true });
  await writeFile(join(projects, "s.jsonl"), "{}\n");
  assert.deepEqual(await garden.allowable(), { prompts: true, ownEnv: true });
  await garden.allow({ ownEnv: true });
  assert.deepEqual(both(garden.allowed), [false, true]);
  assert.deepEqual(both(allowedIn(app)), [false, true]);
});

test("the host takes an answer only from its own page, and stops what runs before .env changes", async () => {
  let now = { prompts: false, ownEnv: false, fixed: [], answered: false };
  const did = [], garden = { get allowed() { return now; }, allowable: async () => ({ prompts: true, ownEnv: true }), allow: async (next) => { did.push(["allow", next]); now = { ...now, ...next, answered: true }; } };
  const host = createAllow({ garden, again: async (run) => { did.push("stop"); await run(); did.push("begin"); }, push: () => did.push("push") });
  const ask = (body, { token = host.token, origin = "http://localhost:3000", type = "application/json", method = "POST" } = {}) => host.respond({ method, origin: "http://localhost:3000", text: typeof body === "string" ? body : JSON.stringify(body), header: (name) => ({ "x-vibegarden-allow": token, origin, "content-type": type })[name] });
  for (const [body, options, status] of [[{}, { token: "no" }, 403], [{}, { origin: "https://elsewhere.test" }, 403], [{}, { type: "text/plain" }, 415], [{}, { method: "GET" }, 405], ["{", {}, 400], [{ prompts: "yes" }, {}, 400], [{ other: true }, {}, 400]]) assert.equal((await ask(body, options)).status, status);
  assert.deepEqual(did, []);
  const { status, body } = await ask({ prompts: true });
  assert.deepEqual([status, body.prompts, body.ownEnv, body.there], [200, true, false, { prompts: true, ownEnv: true }]);
  assert.deepEqual(did.splice(0), [["allow", { prompts: true }], "push"]);
  await ask({ ownEnv: true });
  assert.deepEqual(did, ["stop", ["allow", { ownEnv: true }], "begin", "push"]);
});

test("init says what it uses, and nothing of what was turned off", () => {
  assert.match(allowedLines({ prompts: true, ownEnv: true })[0], /saves your Claude Code prompts.*, and runs older versions with your \.env files\./);
  assert.doesNotMatch(allowedLines({ prompts: true, ownEnv: false })[0], /\.env/);
  assert.deepEqual(allowedLines({ prompts: false, ownEnv: false }), []);
});
