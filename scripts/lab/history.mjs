// The lab app's history as one fixed input: what each step on the pinned
// commit's first-parent line changed, in Vibegarden's own terms. The ground
// for the history features (a sidebar of prompts, the pages each one
// changed, the code behind them), with an expected answer to check them by.
//
//   node scripts/lab/history.mjs --mirror lab/upstream.git --pin <sha> --tree lab/history-tree --out FILE
//
// Reads git and source only: no install, no app running. Each step is a
// first-parent commit; a merge folds the commits it brought in. Per step:
//   who made it and what it says (subject, body), its kind, a label (the
//   subject, or the pages it changed when the subject says nothing),
//   the files it changed, the pages whose own files changed, files shared by
//   several pages that changed, routes added and removed, the backend parts
//   (tables, functions, APIs) whose files changed, and the pages that use them.
// Pages and parts follow the garden's rules (src/last-change.mjs pageFiles,
// src/behind.mjs), read from the commit itself in a second clone.
// Deterministic: the same pin gives the same bytes.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { scanRepository } from "../../src/scan.mjs";
import { pageFiles, whoMade } from "../../src/last-change.mjs";
import { backendParts, pageParts } from "../../src/behind.mjs";

const argv = process.argv.slice(2);
const opt = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : null; };
const mirror = resolve(opt("--mirror")), pin = opt("--pin"), tree = resolve(opt("--tree")), outFile = resolve(opt("--out"));
const EMPTY_TREE = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";

function git(args, cwd = tree) {
  const out = spawnSync("git", ["-c", "core.quotePath=false", ...args], { cwd, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (out.status !== 0) throw new Error(`git ${args.join(" ")}: ${out.stderr.trim()}`);
  return out.stdout;
}
const lines = (text) => text.split("\n").filter(Boolean);
const byText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

if (!existsSync(tree)) git(["clone", "--quiet", "--no-checkout", mirror, tree], dirname(tree));
const list = lines(git(["rev-list", "--first-parent", "--reverse", pin]));

// Subjects that say nothing about what changed
const SAYS_NOTHING = /^(changes|preceding changes|work in progress|approve tool use|code edited in lovable code editor|update plan|save plan in lovable)$/i;
function commitOf(sha) {
  const [author, email, date, ...rest] = git(["log", "-1", "--format=%an%n%ae%n%aI%n%B", sha]).split("\n");
  const message = rest.join("\n").trim();
  const [subject, ...body] = message.split("\n");
  return { sha, date, who: whoMade({ author, email, body: message }), subject: subject.trim(), body: body.join("\n").trim() };
}
function kindOf(c, files) {
  if (/^\[skip lovable\]/i.test(c.subject)) return "template";
  if (/^revert/i.test(c.subject)) return "revert";
  if (/plan/i.test(c.subject) && files.every((f) => f.startsWith(".lovable/"))) return "plan";
  if (/edited ui in lovable/i.test(c.body)) return "visual edit";
  if (/^code edited in lovable code editor$/i.test(c.subject)) return "hand edit";
  if (c.who !== "Lovable") return "outside the builder";
  return "reply";
}
const BACKEND = [[/^supabase\/migrations\//, "migration"], [/^supabase\/functions\//, "function"], [/^src\/integrations\/supabase\/types\.ts$/, "generated types"], [/^supabase\/config\.toml$/, "backend config"]];

let previousRoutes = [];
const steps = [];
for (let i = 0; i < list.length; i++) {
  const sha = list[i], parent = i ? list[i - 1] : null;
  git(["checkout", "--quiet", "--detach", "--force", sha]);
  git(["clean", "-fdxq"]);
  const files = lines(git(["diff", "--name-only", "--no-renames", parent ?? EMPTY_TREE, sha])).sort(byText);
  // A merge folds the commits it brought in; their words describe the step
  const folded = lines(git(["rev-list", "--reverse", parent ? `${parent}..${sha}` : sha])).map(commitOf);
  const main = commitOf(sha);
  const told = folded.filter((c) => c.sha !== sha && !/^preceding changes$/i.test(c.subject));
  const voice = told.at(-1) ?? main;

  const scan = await scanRepository(tree);
  const prefix = scan.app ? `${scan.app}/` : "";
  const owned = await pageFiles(scan.ctx, scan.routes, prefix);
  const parts = await backendParts(scan.ctx, owned.reached);
  const calls = await pageParts(scan.ctx, owned, parts);
  const changed = new Set(files.map((f) => (prefix && f.startsWith(prefix) ? f.slice(prefix.length) : f)));

  const pages = [...owned].filter(([, own]) => own.some((f) => changed.has(f))).map(([path]) => path).sort(byText);
  const ownedFiles = new Set([...owned.values()].flat());
  const shared = [...owned.reached].filter((f) => changed.has(f) && !ownedFiles.has(f)).sort(byText);
  const routes = scan.routes.map((r) => r.path);
  const partsChanged = parts.filter((p) => (p.files ?? p.own).some((f) => changed.has(f))).map((p) => ({ kind: p.kind, name: p.name })).sort((a, b) => byText(`${a.kind}:${a.name}`, `${b.kind}:${b.name}`));
  const changedKeys = new Set(partsChanged.map((p) => `${p.kind}:${p.name}`));
  const pagesBehind = [...calls].filter(([, used]) => used.some((p) => changedKeys.has(`${p.kind}:${p.name}`))).map(([path]) => path).sort(byText);
  const backend = [...new Set(files.flatMap((f) => BACKEND.filter(([re]) => re.test(f)).map(([, kind]) => kind)))].sort(byText);

  const label = !SAYS_NOTHING.test(voice.subject) ? voice.subject
    : pages.length ? `Changed ${pages.slice(0, 3).join(", ")}${pages.length > 3 ? ` and ${pages.length - 3} more` : ""}`
    : partsChanged.length ? `Changed ${partsChanged.slice(0, 2).map((p) => `${p.kind} ${p.name}`).join(", ")}`
    : files.length ? `Changed ${files[0]}${files.length > 1 ? ` and ${files.length - 1} more` : ""}`
    : "No files changed";
  steps.push({
    n: i + 1, sha, date: main.date, who: voice.who, kind: kindOf(voice, files), label, subject: voice.subject, body: voice.body,
    folded: folded.length > 1 ? folded.map((c) => ({ sha: c.sha, who: c.who, subject: c.subject })) : undefined,
    files, pages, shared, routesAdded: routes.filter((r) => !previousRoutes.includes(r)), routesRemoved: previousRoutes.filter((r) => !routes.includes(r)),
    backend, parts: partsChanged, pagesBehind, routeCount: routes.length,
  });
  previousRoutes = routes;
  if ((i + 1) % 25 === 0) process.stderr.write(`  ${i + 1} of ${list.length}\n`);
}

// Ready-made inputs for history features, by step number, the first few of each
const first = (test, n = 5) => steps.filter(test).slice(0, n).map((x) => x.n);
const cases = {
  pagesAdded: first((x) => x.routesAdded.length > 0, 10),
  onePageFix: first((x) => x.kind === "reply" && /^fix/i.test(x.subject) && x.pages.length === 1 && x.files.length === 1),
  schemaWithPages: first((x) => x.backend.includes("migration") && x.pagesBehind.length > 0),
  sharedOnly: first((x) => !x.pages.length && x.shared.length > 0),
  handEdits: first((x) => x.kind === "hand edit"),
  visualEdits: first((x) => x.kind === "visual edit"),
  reverts: first((x) => x.kind === "revert"),
  // A step whose next step fixes the same one page: the first is likely broken
  brokenThenFixed: first((x) => { const next = steps[x.n]; return next && /^fix/i.test(next.subject) && x.pages.length === 1 && next.pages.length === 1 && next.pages[0] === x.pages[0]; }),
  subjectSaysNothing: first((x) => x.label !== x.subject),
  biggestFold: [...steps].filter((x) => x.folded).sort((a, b) => b.folded.length - a.folded.length || a.n - b.n).slice(0, 3).map((x) => x.n),
};
mkdirSync(dirname(outFile), { recursive: true });
writeFileSync(outFile, `${JSON.stringify({ version: 1, pin, cases, steps }, null, 2)}\n`);
