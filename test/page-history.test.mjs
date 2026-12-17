// One page's history from git (src/page-history.mjs): where it begins, what is
// on it, and what a merge and a rename do to it
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { promisify } from "node:util";
import { buildChanges } from "../src/changes.mjs";
import { buildPageHistories, createPageHistories, pageHistoryFor } from "../src/page-history.mjs";
import { scanRepository } from "../src/scan.mjs";
import { tempFolder } from "./fixtures/folder.mjs";

const exec = promisify(execFile);
const routes = (pages) => `import { Routes, Route } from "react-router-dom";
${pages.map(([name]) => `import ${name} from "./pages/${name}";`).join("\n")}
export default function App() { return <Routes>${pages.map(([name, path]) => `<Route path="${path}" element={<${name} />} />`).join("")}</Routes>; }
`;
async function repoOf(t) {
  const repo = await tempFolder(t, "page-history", {});
  const git = (args, at) => exec("git", ["-C", repo, "-c", "user.name=Sam Lee", "-c", "user.email=sam@example.com", "-c", "commit.gpgsign=false", ...args],
    { env: { ...process.env, ...(at ? { GIT_AUTHOR_DATE: at, GIT_COMMITTER_DATE: at } : {}) } }).then(({ stdout }) => stdout.trim());
  const write = async (files) => { for (const [path, text] of Object.entries(files)) { await mkdir(dirname(join(repo, path)), { recursive: true }); await writeFile(join(repo, path), text); } };
  const commit = async (message, at, files = {}) => { await write(files); await git(["add", "-A"]); await git(["commit", "-q", "-m", message], at); return git(["rev-parse", "HEAD"]); };
  await git(["init", "-q", "-b", "main"]);
  return { repo, git, write, commit };
}
const read = async (repo, history = null) => {
  const scan = await scanRepository(repo), held = history ?? await buildChanges({ app: repo, scan, dir: join(repo, "..", "none") });
  const all = await buildPageHistories({ repo, scan, history: held }), listed = new Map(held.changes.map((c) => [c.id, c]));
  return { all, held, of: (path) => pageHistoryFor(path, all, listed) };
};
const said = (page) => page.changes.map((c) => c.label ?? c.text);
const body = (word) => Array.from({ length: 12 }, (_, i) => `// ${word} ${i}`).join("\n") + "\n";
const PKG = JSON.stringify({ name: "app", dependencies: { react: "^18.0.0", "react-router-dom": "^6.0.0" } });

test("a page's history begins where its file was made, looks inside a merge, and keeps a file's history from before it was renamed", async (t) => {
  const { repo, git, commit } = await repoOf(t);
  await commit("Start", "2026-01-01T09:00:00Z", { "package.json": PKG, "src/Button.tsx": "button\n", "src/App.tsx": routes([["Home", "/"]]), "src/pages/Home.tsx": `import Button from "../Button";\n${body("home")}` });
  // Before Plans was there: no change to it, though it uses the button now
  await commit("Round the button", "2026-01-02T09:00:00Z", { "src/Button.tsx": "button round\n" });
  // A branch of three, merged with a merge commit
  await git(["switch", "-q", "-c", "plans"]);
  await commit("Add a plans page", "2026-01-03T09:00:00Z", { "src/App.tsx": routes([["Home", "/"], ["Pricing", "/plans"]]), "src/pages/Pricing.tsx": `import Button from "../Button";\n${body("plans")}` });
  await commit("Show yearly prices", "2026-01-04T09:00:00Z", { "src/pages/Pricing.tsx": `import Button from "../Button";\n${body("plans")}// yearly\n` });
  await commit("Write the docs", "2026-01-05T09:00:00Z", { "docs.md": "docs\n" });
  await git(["switch", "-q", "main"]);
  await git(["merge", "-q", "--no-ff", "-m", "Merge branch 'plans'", "plans"], "2026-01-06T09:00:00Z");
  // Renamed with a line changed, then the button both pages use
  await rename(join(repo, "src/pages/Pricing.tsx"), join(repo, "src/pages/Plans.tsx"));
  await commit("Call it Plans", "2026-01-07T09:00:00Z", { "src/App.tsx": routes([["Home", "/"], ["Plans", "/plans"]]) });
  await commit("Square the button", "2026-01-08T09:00:00Z", { "src/Button.tsx": "button square\n" });

  const { all, of, held } = await read(repo);
  const plans = of("/plans"), home = of("/");
  assert.deepEqual(said(plans), ["Add a plans page", "Show yearly prices", "Call it Plans", "Square the button"]);
  assert.equal(plans.created, true);
  assert.equal(plans.file, "src/pages/Plans.tsx");
  assert.deepEqual(said(home), ["Start", "Round the button", "Square the button"]);
  assert.equal(home.created, true);
  // Changes itself still has the merge as one step, and the two inside it are here alone
  assert.deepEqual(held.changes.map((c) => c.label), ["Square the button", "Call it Plans", "Merge branch 'plans'", "Round the button", "Start"]);
  assert.deepEqual([...all.entries.values()].map((c) => c.label).sort(), ["Add a plans page", "Show yearly prices"]);
  // Each change carries this page's share of it, and what a comparison is made from stays here
  assert.deepEqual(plans.changes[1].files, [{ path: "src/pages/Plans.tsx", added: 1, removed: 0 }]);
  assert.deepEqual(Object.keys(plans.changes[3].byPage), ["/plans"]);
  assert.ok(plans.changes.every((c) => !("recipe" in c) && !("commits" in c)));
  assert.ok([...all.entries.values()].every((c) => c.recipe.commit === c.id.slice("commit:".length)));

  // The same from a clone that stops short: its first commit isn't called the one that made the page
  const short = await tempFolder(t, "page-history-shallow", {});
  await exec("git", ["clone", "-q", "--depth", "1", `file://${repo}`, join(short, "app")]);
  const cut = (await read(join(short, "app"))).of("/plans");
  assert.deepEqual([said(cut), cut.created], [["Square the button"], false]);
});

test("prompts on a page's history: the one that wrote the page made it, committed or not, and its commit isn't told twice", async (t) => {
  const { repo, write, commit } = await repoOf(t);
  await commit("Start", "2026-01-01T09:00:00Z", { "package.json": PKG, "src/App.tsx": routes([["Home", "/"]]), "src/pages/Home.tsx": "home\n" });
  const sha = await commit("About", "2026-01-02T09:00:00Z", { "src/App.tsx": routes([["Home", "/"], ["About", "/about"], ["Team", "/team"]]), "src/pages/About.tsx": "about\n" });
  await write({ "src/pages/Team.tsx": "team\n" });
  const scan = await scanRepository(repo), built = await buildChanges({ app: repo, scan, dir: join(repo, "..", "none") });
  const prompt = (id, at, text, path, more) => ({ id: `prompt:${id}`, kind: "prompt", at, text, agent: "claude-code", added: 1, removed: 0, files: [{ path: `src/pages/${path}.tsx`, added: 1, removed: 0 }],
    pages: [`/${path.toLowerCase()}`], byPage: { [`/${path.toLowerCase()}`]: { files: [`src/pages/${path}.tsx`] } }, ...more });
  const held = { changes: [
    prompt("p2", "2026-01-03T09:00:00.000Z", "Add a team page", "Team", { landed: [], uncommitted: true }),
    prompt("p1", "2026-01-02T08:59:00.000Z", "Add an about page", "About", { landed: [sha] }),
    ...built.changes.filter((c) => c.label === "Start"),
  ] };
  const { of } = await read(repo, held);
  assert.deepEqual([said(of("/about")), of("/about").created], [["Add an about page"], true]);
  assert.deepEqual([said(of("/team")), of("/team").created], [["Add a team page"], true]);
});

test("the host reads git once for every page, again once there is more, and says nothing of a page with no history", async (t) => {
  const { repo, commit } = await repoOf(t);
  await commit("Start", "2026-01-01T09:00:00Z", { "package.json": PKG, "src/App.tsx": routes([["Home", "/"]]), "src/pages/Home.tsx": "home\n" });
  const build = async () => { const scan = await scanRepository(repo); return { scan, history: await buildChanges({ app: repo, scan, dir: join(repo, "..", "none") }) }; };
  let now = await build();
  const histories = createPageHistories({ repo, history: async () => now.history, scan: () => now.scan });
  assert.deepEqual(said(await histories.page("/")), ["Start"]);
  assert.deepEqual(await histories.page("/nowhere"), { created: false, changes: [] });
  const sha = await commit("Say hello", "2026-01-02T09:00:00Z", { "src/pages/Home.tsx": "hello\n" });
  assert.deepEqual(said(await histories.page("/")), ["Start"], "until the app's history is read again");
  now = await build();
  assert.deepEqual(said(await histories.page("/")), ["Start", "Say hello"]);
  assert.deepEqual((await histories.all()).pages["/"].ids.at(-1), `commit:${sha}`);
  // Outside git, and before anything is read
  const none = createPageHistories({ repo, history: async () => null, scan: () => null });
  assert.deepEqual(await none.page("/"), { created: false, changes: [] });
  assert.equal(await none.all(), null);
});
