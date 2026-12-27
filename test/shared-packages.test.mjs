// The packages beside an app in a monorepo: what a package's name leads to,
// which files join the app's, and what the changes, the dates, the page
// histories and the code behind say of them.
// docs/specs/2026-12-27-shared-packages-design.md
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { inApp, inRepo, shownAs } from "../src/app-paths.mjs";
import { besideContext } from "../src/beside-app.mjs";
import { createRules } from "../src/change-code.mjs";
import { buildChanges, rulesOf } from "../src/changes.mjs";
import { createGarden } from "../src/garden.mjs";
import { readChanges } from "../src/last-change.mjs";
import { buildPageHistories } from "../src/page-history.mjs";
import { resolveImport } from "../src/routes/imports.mjs";
import { isTracked, leadsTo } from "../src/routes/packages.mjs";
import { scanRepository } from "../src/scan.mjs";
import { meaningOf } from "../src/turn-meaning.mjs";
import { saveWorking } from "../src/working-tree.mjs";

const exec = promisify(execFile);
const json = (value) => JSON.stringify(value);
const WEB = { "apps/web/package.json": json({ name: "web", dependencies: { next: "^16.0.0" } }) };
const TOP = { "package.json": json({ private: true, workspaces: ["apps/*", "packages/*"] }) };
const page = (body, ...lines) => `${lines.map((line) => `${line}\n`).join("")}export default function Page() { return ${body}; }\n`;

async function setup(t, files) {
  const root = await realpath(await mkdtemp(join(tmpdir(), "vibegarden-packages-")));
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 3 }));
  const repo = join(root, "shop"), out = join(root, "out");
  const git = async (...args) => (await exec("git", ["-C", repo, ...args], { env: { ...process.env, GIT_CONFIG_NOSYSTEM: "1", HOME: root } })).stdout.trim();
  const write = async (all) => { for (const [path, text] of Object.entries(all)) { if (text === null) { await rm(join(repo, path)); continue; } await mkdir(dirname(join(repo, path)), { recursive: true }); await writeFile(join(repo, path), text); } };
  let hour = 9;
  const commit = async (subject, all = {}) => {
    await write(all);
    await git("add", "-A");
    const at = `2026-12-01T${String(hour++).padStart(2, "0")}:00:00Z`;
    await exec("git", ["-C", repo, "commit", "-q", "-m", subject], { env: { ...process.env, GIT_CONFIG_NOSYSTEM: "1", HOME: root, GIT_AUTHOR_DATE: at, GIT_COMMITTER_DATE: at } });
    return git("rev-parse", "HEAD");
  };
  await mkdir(repo);
  await git("init", "-q", "-b", "main");
  await git("config", "user.name", "Sam Lee");
  await git("config", "user.email", "sam@example.com");
  const first = await commit("Start", { ...TOP, ...WEB, ...files });
  return { root, repo, out, git, write, commit, first, scan: () => scanRepository(repo, { app: "apps/web" }) };
}
const joined = (scan) => scan.ctx.joined.map((file) => inRepo("apps/web", file));
const pagesOf = async (scan, file) => [...(await rulesOf(scan)).owned.reach].filter(([, { seen }]) => seen.has(inApp("apps/web", file))).map(([path]) => path);

test("a file's name from the app's folder and from the repository's top lead to each other", () => {
  for (const [app, file, path] of [["apps/web", "app/page.tsx", "apps/web/app/page.tsx"], ["apps/web", "../../packages/ui/src/a.tsx", "packages/ui/src/a.tsx"], ["apps/web", "../api/index.ts", "apps/api/index.ts"], ["apps/web", "../webshop/a.ts", "apps/webshop/a.ts"], ["web", "../shared/a.ts", "shared/a.ts"], ["", "app/page.tsx", "app/page.tsx"], [null, "app/page.tsx", "app/page.tsx"]]) {
    assert.equal(inRepo(app, file), path);
    assert.equal(inApp(app, path), file);
  }
  assert.equal(shownAs("apps/web", "app/page.tsx"), "app/page.tsx");
  assert.equal(shownAs("apps/web", "../../packages/ui/a.tsx"), "packages/ui/a.tsx");
});

test("what a package's name leads to, by each shape of package.json", () => {
  const files = ["src/index.ts", "src/button.tsx", "src/components/card.tsx", "src/forms/index.ts", "src/theme.css", "tokens.ts", "src/lib/cn.ts"].map((file) => `packages/ui/${file}`);
  const to = (of, asked = "", all = files) => leadsTo({ dir: "packages/ui", json: of }, asked, (path) => all.includes(path))?.replace("packages/ui/", "") ?? null;
  assert.equal(to({ exports: "./src/index.ts" }), "src/index.ts");
  assert.equal(to({ exports: { import: "./dist/index.mjs", types: "./dist/index.d.ts" } }), "src/index.ts", "conditions alone, and a built file that isn't there");
  assert.equal(to({ exports: { ".": { types: "./dist/index.d.ts", default: "./dist/index.js" }, "./button": { import: "./dist/button.js" } } }, "button"), "src/button.tsx");
  assert.equal(to({ exports: { "./*": "./src/components/*.tsx", "./lib/*": "./src/lib/*.ts" } }, "card"), "src/components/card.tsx");
  assert.equal(to({ exports: { "./*": "./src/components/*.tsx", "./lib/*": "./src/lib/*.ts" } }, "lib/cn"), "src/lib/cn.ts", "the longest beginning");
  assert.equal(to({ exports: { "./theme.css": "./src/theme.css" } }, "theme.css"), "src/theme.css");
  assert.equal(to({ source: "src/index.ts", main: "dist/index.js" }), "src/index.ts");
  assert.equal(to({ main: "./dist/index.js" }), "src/index.ts");
  assert.equal(to({ module: "tokens.ts" }), "tokens.ts");
  assert.equal(to({}), "src/index.ts", "nothing said");
  assert.equal(to({}, "forms"), "src/forms/index.ts");
  assert.equal(to({}, "tokens"), "tokens.ts");
  assert.equal(to({}, "nothing"), null);
  assert.equal(to({ main: "index.js" }, "", []), null);
});

test("a file joins by a package's name, by a path of the app's config and by a relative import, through any number of packages", async (t) => {
  const { scan, repo } = await setup(t, {
    "apps/web/tsconfig.json": json({ compilerOptions: { paths: { "@forms/*": ["../../packages/forms/src/*"] } } }),
    "apps/web/app/page.tsx": page("<Button />", 'import { Button } from "@acme/ui";', 'import "./globals.css";'),
    "apps/web/app/globals.css": '@import "@acme/ui/theme.css";\n',
    "apps/web/app/join/page.tsx": page("<Field />", 'import { Field } from "@forms/field";'),
    "apps/web/app/plans/page.tsx": page("<p>{plans}</p>", 'import { plans } from "../../../../shared/plans";'),
    "packages/ui/package.json": json({ name: "@acme/ui", exports: { ".": "./src/", "./theme.css": "./src/theme.css" } }),
    "packages/ui/src/index.ts": 'export * from "./button";\n',
    "packages/ui/src/button.tsx": 'import { cn } from "@acme/util";\nimport { icon } from "~/icon";\nexport const Button = () => <button className={cn("a")}>{icon}</button>;\n',
    "packages/ui/src/icon.tsx": "export const icon = <i />;\n",
    "packages/ui/src/theme.css": ":root { --ink: black }\n",
    "packages/ui/src/unused.tsx": "export const Unused = () => <p>never</p>;\n",
    "packages/ui/tsconfig.json": json({ compilerOptions: { paths: { "~/*": ["./src/*"] } } }),
    "packages/util/package.json": json({ name: "@acme/util", main: "./dist/index.js" }),
    "packages/util/src/index.ts": "export const cn = (a) => a;\n",
    "packages/forms/package.json": json({ name: "forms" }),
    "packages/forms/src/field.tsx": "export const Field = () => <input />;\n",
    "packages/never/package.json": json({ name: "@acme/never" }),
    "packages/never/index.ts": "export const never = 1;\n",
    "shared/plans.ts": 'export const plans = ["Free"];\n',
    // Made by a build, and out of git
    ".gitignore": "dist\n",
  });
  await mkdir(join(repo, "packages/util/dist"));
  await writeFile(join(repo, "packages/util/dist/index.js"), "exports.cn = 1;\n");
  const found = await scan();
  assert.deepEqual(joined(found), ["packages/forms/src/field.tsx", "packages/ui/src/button.tsx", "packages/ui/src/icon.tsx", "packages/ui/src/index.ts", "packages/ui/src/theme.css", "packages/util/src/index.ts", "shared/plans.ts"]);
  assert.deepEqual(found.ctx.packages, ["packages/forms", "packages/ui", "packages/util", "shared"]);
  assert.ok(found.ctx.files.every((file) => !file.startsWith("..")), "the app's own list is its own");
  assert.deepEqual(await pagesOf(found, "packages/ui/src/icon.tsx"), ["/"], "by the package's own short name");
  assert.deepEqual(await pagesOf(found, "packages/util/src/index.ts"), ["/"]);
  assert.deepEqual(await pagesOf(found, "packages/forms/src/field.tsx"), ["/join"]);
  assert.deepEqual(await pagesOf(found, "shared/plans.ts"), ["/plans"]);
});

test("an alias of one folder's own is for its files alone, and a folder asked for with a slash is its index", () => {
  const has = (file) => ["src/x.ts", "../ui/src/x.ts", "src/ui/index.ts"].includes(file);
  const aliases = [{ prefix: "@/", exact: false, targets: ["../ui/src/"], under: "../ui/" }, { prefix: "@/", exact: false, targets: ["src/"] }];
  assert.equal(resolveImport("src/a.ts", "@/x", has, aliases), "src/x.ts");
  assert.equal(resolveImport("../ui/src/a.ts", "@/x", has, aliases), "../ui/src/x.ts");
  assert.equal(resolveImport("src/a.ts", "./ui/", has), "src/ui/index.ts");
});

test("a package adds no page, no user and no sign-in, and an app that takes in none reads as it did", async (t) => {
  const apart = { "apps/web/app/page.tsx": page("<p>Hi</p>") };
  const { repo, scan, commit } = await setup(t, { ...apart, "packages/ui/package.json": json({ name: "@acme/ui" }), "packages/ui/src/index.tsx": 'export const useSession = () => ({ isAdmin: true, role: "admin", ownerId: 1 });\nexport const Link = () => <a href="/secret">x</a>;\n', "packages/ui/src/app/hidden/page.tsx": page("<p>no</p>") });
  const before = await scan();
  assert.deepEqual([before.ctx.joined, before.ctx.packages], [[], []]);
  await commit("Use it", { "apps/web/app/page.tsx": page("<Link />", 'import { Link } from "@acme/ui";') });
  const after = await scan();
  assert.deepEqual(joined(after), ["packages/ui/src/index.tsx"]);
  assert.deepEqual(after.routes.map((r) => r.path), ["/"]);
  assert.deepEqual(after.roles.map((r) => r.name), before.roles.map((r) => r.name));
  assert.equal(await isTracked(repo, "apps/web"), true);
  assert.equal(await isTracked(repo, "apps/nothing"), false, "a repository that holds none of a folder isn't looked through for it");
});

const SHOP = {
  "apps/web/app/page.tsx": page("<Button />", 'import { Button } from "@acme/ui";'),
  "apps/web/app/about/page.tsx": page("<p>About</p>"),
  "packages/ui/package.json": json({ name: "@acme/ui", exports: "./src/index.ts" }),
  "packages/ui/src/index.ts": 'export * from "./button";\n',
  "packages/ui/src/button.tsx": "export const Button = () => <button>Go</button>;\n",
  "apps/admin/package.json": json({ name: "admin", dependencies: { next: "^16.0.0" } }),
  "apps/admin/app/page.tsx": page("<p>Admin</p>"),
  "docs/guide.md": "Guide\n",
};
const button = (word) => `export const Button = () => <button>${word}</button>;\n`;

test("a change in a package names the pages that use it: listed, dated, in their histories, committed or not", async (t) => {
  const { repo, out, scan, write, commit } = await setup(t, SHOP), dir = join(out, "changes");
  await commit("Say more about us", { "apps/web/app/about/page.tsx": page("<p>About us</p>") });
  await commit("Another word on the button", { "packages/ui/src/button.tsx": button("Stop") });
  await commit("The other app", { "apps/admin/app/page.tsx": page("<p>Admins</p>") });
  await commit("The guide", { "docs/guide.md": "A guide\n" });
  await write({ "packages/ui/src/button.tsx": button("Wait") });
  await saveWorking(repo, dir);
  const found = await scan(), history = await buildChanges({ app: repo, scan: found, dir });
  assert.deepEqual(history.changes.map((c) => [c.label, c.pages]), [["Not committed yet", ["/"]], ["Another word on the button", ["/"]], ["Say more about us", ["/about"]], ["Start", ["/", "/about"]]]);
  const [working, word, , start] = history.changes;
  for (const c of [working, word]) {
    assert.deepEqual(c.files.map((f) => f.path), ["packages/ui/src/button.tsx"]);
    assert.deepEqual(c.byPage, { "/": { files: ["packages/ui/src/button.tsx"] } }, "its file as git names it");
  }
  assert.ok(start.files.every((f) => /^(?:apps\/web|packages\/ui)\//.test(f.path)), "the app and its packages alone");
  const { pages, shared } = await readChanges(found);
  assert.equal(pages.get("/").file, "packages/ui/src/button.tsx");
  assert.equal(pages.get("/").uncommitted, true);
  assert.equal(pages.get("/about").subject, "Say more about us");
  assert.equal(shared.size, 0);
  const histories = await buildPageHistories({ repo, scan: found, history });
  assert.deepEqual(histories.pages.get("/").ids, [start, word, working].map((c) => c.id));
  assert.deepEqual(histories.pages.get("/about").ids.length, 2);
  await write({ "packages/ui/src/button.tsx": button("Stop") });
  assert.deepEqual([(await readChanges(await scan())).pages.get("/")].map((c) => [c.subject, c.file]), [["Another word on the button", "packages/ui/src/button.tsx"]]);
});

test("a run started in the app's own folder lists what one at the repository's top does, under the folder's name", async (t) => {
  const { root, repo, commit } = await setup(t, SHOP);
  await commit("Another word on the button", { "packages/ui/src/button.tsx": button("Stop") });
  const bin = fileURLToPath(new URL("../bin/vibegarden.mjs", import.meta.url)), env = { ...process.env, HOME: root, VIBEGARDEN_SESSIONS: join(root, "sessions"), VIBEGARDEN_PROMPTS: "0" };
  const [top, folder] = await Promise.all([[repo, "--app", "apps/web"], [join(repo, "apps/web")]].map(async ([cwd, ...args], i) => {
    const out = join(root, `out-${i}`);
    await exec(process.execPath, [bin, ...args, "--json", "--no-init", "--out", out], { cwd, env });
    return JSON.parse(await readFile(join(out, "flow.json"), "utf8"));
  }));
  assert.deepEqual([top.name, folder.name], ["shop", "web"]);
  assert.deepEqual(folder.changes.map((c) => [c.label, c.pages, c.files]), top.changes.map((c) => [c.label, c.pages, c.files]));
  assert.deepEqual(folder.changes[0].pages, ["/"]);
  assert.deepEqual(folder.source, { ...top.source, root: "web" });
});

test("what was the app's before it moved into its folder is listed by the names it had", async (t) => {
  const { repo, out, scan, commit, git } = await setup(t, { "src/app/page.tsx": page("<p>Hi</p>"), "docs/a.md": "a\n" });
  await commit("Say hello", { "src/app/page.tsx": page("<p>Hello</p>") });
  await mkdir(join(repo, "apps/web/src"), { recursive: true });
  await git("mv", "src/app", "apps/web/src/app");
  await commit("Move it");
  await commit("The docs", { "docs/a.md": "b\n" });
  const { changes } = await buildChanges({ app: repo, scan: await scan(), dir: join(out, "changes") });
  assert.deepEqual(changes.map((c) => [c.label, c.pages]), [["Move it", ["/"]], ["Say hello", ["/"]], ["Start", ["/"]]]);
  assert.deepEqual(changes[1].files.map((f) => f.path), ["src/app/page.tsx"]);
});

test("a server in a package the app mounts is said once, on the pages that ask it, and one no page imports by itself", async (t) => {
  const routes = (more = "") => `import { Hono } from "hono";\nimport { db } from "./db";\nexport const api = new Hono().basePath("/api")\n  .get("/notes", async (c) => c.json(await db.note.findMany()))${more};\n`;
  const { repo, out, scan, commit, first } = await setup(t, {
    "apps/web/app/api/[...rest]/route.ts": 'import { api } from "@acme/api";\nexport const GET = api.fetch;\nexport const DELETE = api.fetch;\n',
    "apps/web/app/page.tsx": page("<button onClick={() => fetch('/api/notes')}>Notes</button>"),
    "packages/api/package.json": json({ name: "@acme/api", main: "src/index.ts", dependencies: { hono: "^4.0.0" } }),
    "packages/api/src/index.ts": routes(),
    "packages/api/src/db.ts": "export const db = open();\n",
    "apps/mail/package.json": json({ name: "mail", dependencies: { hono: "^4.0.0" } }),
    "apps/mail/index.ts": 'import { Hono } from "hono";\nexport const mail = new Hono().get("/sent", (c) => c.json({}));\n',
  });
  const second = await commit("Notes go", {
    "packages/api/src/index.ts": routes('\n  .delete("/notes/:id", async (c) => { await db.note.delete({ where: { id: c.req.param("id") } }); return c.json({}); })'),
    "apps/mail/index.ts": 'import { Hono } from "hono";\nimport { db } from "./db";\nexport const mail = new Hono().get("/sent", (c) => c.json({})).delete("/sent", async (c) => { await db.mail.deleteMany(); return c.json({}); });\n',
  });
  const found = await scan(), kept = new Map();
  assert.deepEqual(joined(found), ["packages/api/src/db.ts", "packages/api/src/index.ts"]);
  const store = { key: (...parts) => JSON.stringify(parts), rules: (key) => kept.get(key), setRules: async (key, list) => { kept.set(key, list); } };
  const rules = createRules({ repo, app: "apps/web", out, store, scan: () => found });
  const { changes: [entry] } = await buildChanges({ app: repo, scan: found, dir: join(out, "changes") });
  assert.deepEqual(entry.files.map((f) => f.path), ["apps/mail/index.ts", "packages/api/src/index.ts"]);
  const lines = await rules.between(entry, [{ rev: first, key: first }, { rev: second, key: second }]);
  assert.deepEqual(lines.map((l) => l.file).sort(), ["apps/mail/index.ts", "packages/api/src/index.ts"], "each once, by its place in the repository");
  assert.match(lines.find((l) => l.file.startsWith("packages/")).name, /\/notes\/:id: new, can delete from note/);
  const beside = await besideContext(repo, "apps/web", (file) => found.ctx.has(inApp("apps/web", file)));
  assert.deepEqual([...beside.ctx.files].filter((f) => f.startsWith("packages/api/src")), []);
});

test("a rule kept in a package is said on the pages it decides for", async (t) => {
  const limits = (n) => `export const MAX_NOTES = ${n};\n`;
  const { repo, out, scan, commit, first } = await setup(t, {
    "apps/web/app/page.tsx": page("notes.length >= MAX_NOTES ? <p>Full</p> : <button>Add</button>", 'import { MAX_NOTES } from "@acme/limits";', "const notes = [];"),
    "apps/web/app/about/page.tsx": page("<p>About</p>"),
    "packages/limits/package.json": json({ name: "@acme/limits", main: "index.ts" }),
    "packages/limits/index.ts": limits(3),
  });
  const second = await commit("Ten notes", { "packages/limits/index.ts": limits(10) });
  const found = await scan(), store = { key: (...parts) => JSON.stringify(parts), rules: () => undefined, setRules: async () => {} };
  const lines = await createRules({ repo, app: "apps/web", out, store, scan: () => found }).between({ id: second, files: [{ path: "packages/limits/index.ts" }] }, [{ rev: first, key: first }, { rev: second, key: second }]);
  assert.ok(lines.some((l) => l.before === "3" && l.after === "10" && String(l.pages) === "/"), JSON.stringify(lines));
  assert.ok(lines.every((l) => !l.file.startsWith("..")));
});

test("the turn's words name the page a package's edit shows on", async (t) => {
  const { repo, write, first } = await setup(t, SHOP);
  await write({ "packages/ui/src/button.tsx": button("Stop") });
  const said = await meaningOf({ repo, app: "apps/web", head: first, files: [{ path: "packages/ui/src/button.tsx", before: button("Go"), after: button("Stop") }] });
  assert.deepEqual(said.edited, ["/"]);
  assert.deepEqual([said.added, said.removed], [[], []]);
});

test("an edit in a package is heard, and changes the page's date", async (t) => {
  const { repo, out, write } = await setup(t, SHOP);
  const garden = createGarden({ repo, app: "apps/web", out, pictures: false, sketches: false, prompts: false, versionsAhead: false });
  t.after(() => garden.close());
  await garden.start();
  await garden.historyDone();
  await write({ "packages/ui/src/button.tsx": button("Stop") });
  await garden.changed([join(repo, "packages/ui/src/button.tsx")]);
  const dated = () => garden.graph.nodes.find((n) => n.path === "/")?.lastChange;
  for (let i = 0; i < 100 && !dated()?.uncommitted; i++) await new Promise((done) => { setTimeout(done, 50); });
  assert.equal(dated().file, "packages/ui/src/button.tsx");
  assert.equal(dated().uncommitted, true);
});
