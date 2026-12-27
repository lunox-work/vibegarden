// What Changes says of the logic of real commits, read again after each edit
// to the engine: no browser, no garden, a second or so a commit. For working
// on Vibegarden: outside npm test and the package.
//
//   node scripts/bench-logic.mjs pick <repo…> [--count 10] [--skip 0]
//        picks commits of each clone, the same ones each time, and writes each
//        one's diff to <out>/cases/<id>.diff, for a reader to say what changed
//   node scripts/bench-logic.mjs run <name> [id…] [--jobs 6]
//        what the engine says of every case, or those named (an id or the start
//        of one): <out>/runs/<name>/<id>.json, and .txt as a person reads it
//   node scripts/bench-logic.mjs against <old> <new> [id…]
//        the lines one run has and the other doesn't
//
//   node scripts/bench-logic.mjs score <name> [id…]
//        how many lines are right, and how much of what changed is said, by the
//        verdicts in <out>/verdicts/<name> on the lists in <out>/truth
//
// <out> is out/logic, or $VIBEGARDEN_LOGIC_OUT; clones are in <out>/repos.
// Each commit is read with the app scanned as that commit left it, as the
// garden has the newest change. How to judge the lines: docs/development.md.
import { execFile, fork } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const OUT = resolve(process.env.VIBEGARDEN_LOGIC_OUT ?? "out/logic"), REPOS = join(OUT, "repos"), CASES = join(OUT, "cases"), RUNS = join(OUT, "runs");
const exec = promisify(execFile), git = async (repo, ...args) => (await exec("git", ["-C", repo, ...args], { maxBuffer: 256 * 1024 * 1024 })).stdout;
const CODE = /\.(?:[cm]?[jt]sx?|vue|svelte|astro|sql|prisma|py|go|rb|php|toml|rules)$|(?:^|\/)(?:\.env[\w.]*|vercel\.json)$/;
const ASIDE = /(?:^|\/)(?:node_modules|dist|build|\.next|\.output|generated|__generated__|vendor|coverage)\/|\.min\.js$|\.d\.ts$|(?:^|\/)(?:database|supabase)\.types\.ts$|routeTree\.gen\.ts$|\/meta\/[^/]*\.json$/;
const TESTS = /(?:^|\/)(?:tests?|__tests__|e2e|cypress|playwright|stories)\/|\.(?:test|spec|stories|cy)\.\w+$/;

// Commits a person would open a comparison of: some code, and not a rewrite
async function pick(repos, { count, skip }) {
  await mkdir(CASES, { recursive: true });
  for (const id of repos) {
    const repo = join(REPOS, id), found = [];
    for (const row of (await git(repo, "log", "--no-merges", "--format=%x01%H%x02%P%x02%s", "--numstat", "--no-renames")).split("\x01").slice(1)) {
      const [head, ...rows] = row.split("\n"), [sha, parent, subject] = head.split("\x02");
      const files = rows.map((r) => /^(\d+)\t(\d+)\t(.+)$/.exec(r)).filter(Boolean).filter(([, , , path]) => CODE.test(path) && !ASIDE.test(path) && !TESTS.test(path)), lines = files.reduce((n, [, a, b]) => n + Number(a) + Number(b), 0);
      if (parent && files.length && files.length <= 25 && lines >= 4 && lines <= 700) found.push({ sha, parent: parent.split(" ")[0], subject, files: files.map((f) => f[3]) });
    }
    const order = (sha) => createHash("sha1").update(`logic ${sha}`).digest("hex");
    found.sort((a, b) => (order(a.sha) < order(b.sha) ? -1 : 1));
    for (const one of found.slice(skip, skip + count)) {
      const name = `${id}-${one.sha.slice(0, 7)}`, diff = await git(repo, "diff", "-U12", "--find-renames", one.parent, one.sha, "--", ...one.files);
      await writeFile(join(CASES, `${name}.json`), JSON.stringify({ id: name, repo: id, ...one }));
      await writeFile(join(CASES, `${name}.diff`), `# ${one.subject}\n${diff}`);
      console.log(name, one.files.length, one.subject.slice(0, 80));
    }
  }
}

// One line as the card has it, with the code it opens on
const said = (l) => `[${l.kind}] ${l.name}${(l.before ?? l.after ?? null) === null ? "" : (l.before ?? null) === null ? `: ${l.after}` : `: ${l.before} → ${l.after}`}  (${l.file}${l.code?.after?.line ?? l.code?.before?.line ? `:${l.code.after?.line ?? l.code.before.line}` : ""}; ${l.pages.length > 4 ? `${l.pages.length} pages` : l.pages.join(", ") || "no page"})`;
async function work(repo, cases, dir) {
  const [{ createRules }, { scanRepository }] = await Promise.all([import("../src/change-code.mjs"), import("../src/scan.mjs")]);
  const tree = join(OUT, "trees", `${repo}-${process.pid}`), from = join(REPOS, repo);
  await rm(tree, { recursive: true, force: true });
  await mkdir(join(OUT, "trees"), { recursive: true });
  // A clone that shares the objects: worktrees of one repository lock it
  await exec("git", ["clone", "-q", "--shared", "--no-checkout", from, tree]);
  try {
    for (const one of cases) {
      const t = Date.now(), out = { id: one.id, subject: one.subject, lines: [] };
      try {
        await git(tree, "checkout", "-q", "-f", one.sha);
        // An app in a folder of its repository, as somebody would open it there
        const web = async (path) => /"(?:next|vite|nuxt|@sveltejs\/kit|astro|@remix-run\/dev|react-scripts)"\s*:/.test(await readFile(join(tree, path), "utf8").catch(() => ""));
        const files = (await git(tree, "diff", "--name-only", "--no-renames", "-z", one.parent, one.sha)).split("\0").filter(Boolean).map((path) => ({ path }));
        // Of several, the one the change is most about
        const apps = (await web("package.json")) ? [] : (await Promise.all((await git(tree, "ls-files", "--", "*/package.json")).split("\n").filter((path) => path && !path.includes("node_modules/")).map(async (path) => ((await web(path)) ? path.replace(/\/package\.json$/, "") : null)))).filter(Boolean);
        const held = (dir) => files.filter(({ path }) => path.startsWith(`${dir}/`)).length, within = apps.sort((a, b) => held(b) - held(a))[0] ?? null;
        const scan = await scanRepository(within ? join(tree, within) : tree), app = within ?? scan.app ?? null;
        let failed = null;
        const store = { key: (...p) => JSON.stringify(p), rules: () => undefined, setRules: async () => {} };
        const rules = createRules({ repo: tree, app, out: tree, store, scan: () => scan });
        // Its scan beside it, which a garden has already
        const from = performance.now();
        out.lines = await rules.between({ id: one.sha, files }, [{ rev: one.parent, key: one.parent }, { rev: one.sha, key: one.sha }]).catch((error) => { failed = error; return []; });
        out.read = Math.round(performance.now() - from);
        if (failed) out.error = String(failed.stack ?? failed);
      } catch (error) { out.error = String(error.stack ?? error); }
      out.ms = Date.now() - t;
      await writeFile(join(dir, `${one.id}.json`), JSON.stringify(out, null, 1));
      await writeFile(join(dir, `${one.id}.txt`), `# ${one.subject}\n${out.error ? `ERROR ${out.error}\n` : ""}${out.lines.map(said).join("\n") || "(nothing said)"}\n`);
    }
  } finally { await rm(tree, { recursive: true, force: true }); }
}
const casesOf = async (ids) => (await Promise.all((await readdir(CASES)).filter((f) => f.endsWith(".json") && (!ids.length || ids.some((id) => f.startsWith(id)))).sort().map((f) => readFile(join(CASES, f), "utf8")))).map((text) => JSON.parse(text));
async function run(name, ids, { jobs }) {
  const dir = join(RUNS, name), by = new Map(), t = Date.now();
  await mkdir(dir, { recursive: true });
  const all = await casesOf(ids);
  for (const one of all) (by.get(one.repo) ?? by.set(one.repo, []).get(one.repo)).push(one);
  // A repository of many cases is shared out
  const parts = [...by].flatMap(([repo, list]) => { const out = []; for (let i = 0; i < list.length; i += 8) out.push([repo, list.slice(i, i + 8)]); return out; }).sort((a, b) => b[1].length - a[1].length);
  await Promise.all(Array.from({ length: jobs }, async () => {
    for (let part; (part = parts.shift());) await new Promise((done) => { const child = fork(fileURLToPath(import.meta.url), ["work", name], { stdio: "inherit" }); child.send(part); child.on("exit", done); });
  }));
  let lines = 0; const failed = [], slow = [];
  for (const { id } of all) { const text = await readFile(join(dir, `${id}.json`), "utf8").catch(() => null), one = text && JSON.parse(text); if (!one || one.error) failed.push(id); else { lines += one.lines.length; if (one.ms > 6000) slow.push(`${id} ${one.ms} ms`); } }
  console.log(`${name}: ${all.length} commits, ${lines} lines, ${((Date.now() - t) / 1000).toFixed(0)} s${failed.length ? `; failed: ${failed.join(", ")}` : ""}${slow.length ? `; slow: ${slow.join(", ")}` : ""}`);
}
async function against(old, now, ids) {
  let more = 0, less = 0;
  for (const { id, subject } of await casesOf(ids)) {
    const [a, b] = await Promise.all([old, now].map(async (name) => (existsSync(join(RUNS, name, `${id}.json`)) ? JSON.parse(await readFile(join(RUNS, name, `${id}.json`), "utf8")).lines.map(said) : [])));
    const gone = a.filter((l) => !b.includes(l)), fresh = b.filter((l) => !a.includes(l));
    if (!gone.length && !fresh.length) continue;
    more += fresh.length; less += gone.length;
    console.log(`\n${id}  ${subject.slice(0, 90)}\n${[...gone.map((l) => `  - ${l}`), ...fresh.map((l) => `  + ${l}`)].join("\n")}`);
  }
  console.log(`\n${more} new, ${less} gone`);
}

async function score(name, ids) {
  const lines = { right: 0, vague: 0, noise: 0, wrong: 0 }, held = { must: [0, 0, 0], minor: [0, 0, 0] };
  let judged = 0;
  for (const { id } of await casesOf(ids)) {
    const [truth, of] = await Promise.all([["truth", `${id}.json`], ["verdicts", name, `${id}.json`]].map((path) => readFile(join(OUT, ...path), "utf8").then(JSON.parse).catch(() => null)));
    if (!truth || !of) continue;
    judged++;
    for (const { verdict } of of.lines) lines[verdict]++;
    for (const { n, worth } of truth) { const by = of.lines.filter((l) => l.covers?.includes(n)).map((l) => l.verdict); held[worth][by.includes("right") ? 0 : by.includes("vague") ? 1 : 2]++; }
  }
  const all = Object.values(lines).reduce((a, b) => a + b, 0), share = (n, of) => (of ? `${Math.round(n / of * 100)}%` : "-");
  console.log(`${name}: ${judged} commits judged\nlines ${all}: ${Object.entries(lines).map(([k, n]) => `${k} ${n} (${share(n, all)})`).join(", ")}`);
  for (const [worth, [said, vague, missed]] of Object.entries(held)) { const of = said + vague + missed; console.log(`${worth} ${of}: said ${said} (${share(said, of)}), vaguely ${vague} (${share(vague, of)}), missed ${missed} (${share(missed, of)})`); }
}

const args = process.argv.slice(2), take = (name, or) => { const at = args.indexOf(`--${name}`); return at < 0 ? or : Number(args.splice(at, 2)[1]); };
const opts = { count: take("count", 10), skip: take("skip", 0), jobs: take("jobs", 6) }, [verb, ...rest] = args;
if (verb === "pick") await pick(rest, opts);
else if (verb === "run") await run(rest[0], rest.slice(1), opts);
else if (verb === "against") await against(rest[0], rest[1], rest.slice(2));
else if (verb === "score") await score(rest[0], rest.slice(1));
else if (verb === "work") process.once("message", async ([repo, cases]) => { await work(repo, cases, join(RUNS, rest[0])); process.exit(0); });
else console.log("pick <repo…>, run <name> [id…], against <old> <new> [id…], score <name> [id…]");
