#!/usr/bin/env node
// Shows another project its own changes, from a GitHub link. Posts nothing.
//
//   npm run showcase -- https://github.com/owner/repo                 the 10 newest changes that can be seen, as one page
//   npm run showcase -- https://github.com/owner/repo/tree/<branch>   the same, of a branch
//   npm run showcase -- https://github.com/owner/repo/pull/123        comment.md and its pictures, for a person to check
//
//   --n 10             how many changes the page has
//   --app apps/web     the app's folder, in a repository of several
//   --again            opens the app and asks for the sentences again
//   --container        runs the app in a container, whoever wrote it
//   --trust            runs a stranger's open pull request here, not in a container
//
// Everything is written under out/showcase, which git ignores. The page's
// sentences are written by Opus 5.6 through your own Claude Code sign-in; a
// comment has no word by a model.
// Specs: docs/specs/2026-12-29-showcase-design.md, docs/specs/2027-01-01-github-app-design.md
import { execFile, spawn } from "node:child_process";
import { mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { launchBrowser } from "../src/browser.mjs";
import { options } from "./args.mjs";
import { PORT } from "./showcase/gate.mjs";
import { cut, movesIn } from "./showcase/morph.mjs";
import { commentOf, inOrder, pageOf, pictureName, pictured } from "./showcase/page.mjs";
import { pairPicture, ringsOf } from "./showcase/pair.mjs";
import { needsContainer, parseLink, readBranch, readPull, readTaken } from "./showcase/source.mjs";
import { describe } from "./showcase/words.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url)), OUT = join(ROOT, "out", "showcase");
const json = (file) => readFile(file, "utf8").then(JSON.parse).catch(() => null), exec = promisify(execFile);

// What the container is given of this checkout, to read: never all of it, since
// lab/ and out/ hold other people's apps and what runs in there may reach the network
const GIVEN = ["src", "scripts", "test", "node_modules", "package.json"];
// The clone and its packages stay in the container and go with it (npm's locks
// don't hold on a folder shared with this computer, either): pictures come out
const INSIDE = { work: "/tmp/showcase", to: "/to" };
const imageOf = (version) => `mcr.microsoft.com/playwright:v${version}-noble`, BOUND = ["--rm", "--init", "--cap-drop=ALL", "--security-opt=no-new-privileges"];
export const containerArgs = ({ version, file, to, net }) => ["run", ...BOUND, "--ipc=private", "--shm-size=1g", "--pids-limit=2048", `--network=${net}`,
  // The network has no IPv6, and there Node looks "localhost" up as 127.0.0.1
  // alone while Next listens on ::1: nobody would find it. With IPv6 off, both
  // say 127.0.0.1
  "--sysctl=net.ipv6.conf.all.disable_ipv6=1",
  // git reads another user's folders only when told to
  ...Object.entries({ VIBEGARDEN_PROMPTS: "0", VIBEGARDEN_OLD_ENV: "1", HOME: "/tmp", GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "safe.directory", GIT_CONFIG_VALUE_0: "*", NODE_USE_ENV_PROXY: "1",
    ...Object.fromEntries(["HTTP_PROXY", "HTTPS_PROXY", "http_proxy", "https_proxy"].map((name) => [name, `http://gate:${PORT}`])), NO_PROXY: "localhost,127.0.0.1,::1", no_proxy: "localhost,127.0.0.1,::1" }).flatMap(([name, value]) => ["-e", `${name}=${value}`]),
  ...GIVEN.flatMap((name) => ["-v", `${join(ROOT, name)}:/vibegarden/${name}:ro`]), "-v", `${file}:/job.json:ro`, "-v", `${to}:${INSIDE.to}`, "-w", "/tmp",
  imageOf(version), "node", "/vibegarden/scripts/showcase/take.mjs", "/job.json"];

// A network with no way out, not even to this computer, and the gate on it
// (gate.mjs), which is on Docker's own network too. Gone once run has ended
export async function behindGate(version, run) {
  const net = `showcase-${process.pid}`, gate = `${net}-gate`, docker = (...args) => exec("docker", args);
  try {
    await docker("network", "create", "--internal", "-o", "com.docker.network.bridge.gateway_mode_ipv4=isolated", net);
    await docker("run", "-d", "--name", gate, ...BOUND, "-v", `${join(ROOT, "scripts", "showcase", "gate.mjs")}:/gate.mjs:ro`, imageOf(version), "node", "/gate.mjs");
    await docker("network", "connect", "--alias", "gate", net, gate);
    return await run(net);
  } finally {
    await docker("rm", "-f", gate).catch(() => {});
    await docker("network", "rm", net).catch(() => {});
  }
}

// The step that runs the app: with a bare environment here, or in a container
async function runTake(job, contained, flag) {
  const file = join(job.work, "job.json");
  await mkdir(job.work, { recursive: true });
  const started = async (command, args, env) => {
    const child = spawn(command, args, { stdio: ["ignore", "inherit", "inherit"], env });
    if (await new Promise((done, fail) => { child.once("error", fail); child.once("close", done); }) !== 0) throw new Error("the app couldn't be shown: the line above says why");
  };
  await writeFile(file, JSON.stringify(contained ? { ...job, ...INSIDE } : job));
  if (!contained) {
    const env = Object.fromEntries(["PATH", "HOME", "LANG", "TMPDIR", "PLAYWRIGHT_BROWSERS_PATH"].filter((name) => process.env[name]).map((name) => [name, process.env[name]]));
    return started(process.execPath, [join(ROOT, "scripts", "showcase", "take.mjs"), file], { ...env, VIBEGARDEN_PROMPTS: "0", VIBEGARDEN_OLD_ENV: "1" });
  }
  await exec("docker", ["info"]).catch(() => { throw new Error(flag("--container") ? "Docker isn't running" : "this pull request is open and by somebody outside the project, so it runs in a container, and Docker isn't running. Start Docker, or read its code and add --trust"); });
  const { version } = await json(join(ROOT, "node_modules", "playwright", "package.json"));
  return behindGate(version, (net) => started("docker", containerArgs({ version, file, to: job.to, net }), process.env));
}

// A few at a time, in order
async function each(list, most, run) {
  const out = [];
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(most, list.length) }, async () => { while (next < list.length) { const i = next++; out[i] = await run(list[i], i); } }));
  return out;
}

// The sentence of each change, kept by its commit beside its pictures
async function tell(browser, taken, to) {
  const file = join(to, "words.json"), kept = (await json(file)) ?? {};
  const told = await each(taken.seen, 3, async (change) => {
    const pairs = await Promise.all(change.pages.map(async ({ path, files, box }) => { const [before, after] = await cut(browser, files.map((f) => join(to, f)), box); return { path, before, after }; }));
    const words = kept[change.commit] ??= await describe({ title: change.title, diff: change.diff, pages: pairs });
    if (!words.show) { console.error(`  left out, ${words.why || "its pictures don't show it"}: ${change.title}`); return null; }
    const page = change.pages[words.page];
    return { ...change, ...words, path: page.path, box: page.box, files: page.files.map((f) => join(to, f)), moves: movesIn(page.moves, page.box), others: change.differ.filter((path) => path !== page.path) };
  }).finally(() => writeFile(file, `${JSON.stringify(kept, null, 1)}\n`));
  return told.filter(Boolean);
}

// A pull request's comment, and a picture for each page it shows
export async function comment(browser, { pages, differ }, to) {
  for (const [i, page] of pictured(pages).entries()) {
    const rings = ringsOf(page.lines, page), files = page.files.map((f) => join(to, f)), after = { name: page.kind === "new" ? "New page" : "After", file: files.at(-1), top: page.box.y, rings: rings.after };
    await pairPicture(browser, { box: page.box, sides: page.kind === "new" ? [after] : [{ name: "Before", file: files[0], top: page.was, rings: rings.before }, after] }, join(to, pictureName(i)));
  }
  await writeFile(join(to, "comment.md"), commentOf({ pages, differ }));
}

async function main() {
  const argv = process.argv.slice(2), { opt, flag } = options(argv), link = argv.find((a) => /github\.com\//.test(a));
  if (!link || flag("--help")) { console.log((await readFile(fileURLToPath(import.meta.url), "utf8")).split("\n").slice(1).join("\n").match(/^(?:\/\/.*\n)+/)[0].replace(/^\/\/ ?/gm, "")); process.exitCode = link ? 0 : 1; return; }
  const want = Number(opt("--n", "10"));
  if (!Number.isInteger(want) || want < 1 || want > 30) throw new Error("--n is a number from 1 to 30");
  const asked = parseLink(link), pull = asked.pr ? await readPull(asked) : null, tip = pull ? null : await readBranch(asked), source = pull ? asked : { ...asked, branch: tip.branch }, contained = flag("--container") || (needsContainer(pull) && !flag("--trust"));
  const place = `${source.owner}-${source.repo}`, to = resolve(OUT, place, pull ? `pr-${source.pr}` : source.branch.replace(/[^\w.-]+/g, "-"));
  const work = resolve(OUT, ".work", place);
  await mkdir(to, { recursive: true });
  let taken = flag("--again") ? null : await json(join(to, "take.json"));
  // Kept only for the version it was taken of, and where the app opened
  if (taken && (pull ? taken.pull !== pull.head : taken.want !== want || taken.head !== tip.head)) taken = null;
  if (taken && (taken.version !== 2 || (!taken.seen.length && taken.failed.length))) taken = null;
  if (!taken) {
    for (const file of await readdir(to)) if (/^[0-9a-f]{10}-\d-(?:before|after)\.png$|^(?:take|words)\.json$|^tree\.(?:html|png)$|^index\.html$|^comment\.md$|^morph\.gif$|^pull\.json$|^before-and-after(?:-\d)?\.png$/.test(file)) await rm(join(to, file));
    await runTake({ source, pull, to, work, app: opt("--app"), want }, contained, flag);
    taken = await readTaken(to);
    if (pull) await writeFile(join(to, "take.json"), `${JSON.stringify({ ...taken, pull: pull.head }, null, 1)}\n`);
  }
  const at = (file) => relative(process.cwd(), join(to, file));
  if (!taken.seen.length) {
    for (const { title, why } of taken.failed) console.error(`  couldn't be opened, ${why}: ${title}`);
    console.log(taken.failed.length ? "Nothing to show: the app couldn't be opened at both versions." : pull ? "Nothing to say: no page this pull request touches looks different, as far as a visitor who clicks nothing can see." : "Nothing to show: none of its newest changes looks different.");
    return;
  }
  const browser = await launchBrowser({ installs: false });
  try {
    if (pull) {
      await comment(browser, taken.seen[0], to);
      await writeFile(join(to, "pull.json"), `${JSON.stringify({ owner: source.owner, repo: source.repo, pr: source.pr, head: pull.head })}\n`);
      console.log(`\n${await readFile(join(to, "comment.md"), "utf8")}\nCompare its pictures with the real page before you use it: ${relative(process.cwd(), to)}\n${pull.url}`);
      return;
    }
    console.error("Opus 5.6 is writing the sentences");
    const changes = await tell(browser, taken, to);
    if (!changes.length) { console.log("Nothing to show: the pictures differ, but not by the change."); return; }
    const ordered = inOrder(changes), shown = await Promise.all(ordered.map(async (c) => ({ ...c, size: [c.box.w, c.box.h], pictures: await cut(browser, c.files, c.box, { type: "image/webp" }) })));
    const treeImage = taken.tree ? (await cut(browser, [join(to, taken.tree.file)], { x: 0, y: 0, w: taken.tree.width * 2, h: taken.tree.height * 2 }, { type: "image/webp" }))[0] : null;
    await writeFile(join(to, "index.html"), pageOf({ ...source, changes: shown, looked: taken.looked, tree: taken.tree, treeImage }));
    console.log(`\n${ordered.map((c, i) => `${String(i + 1).padStart(2)}. ${c.sentence}\n    ${c.title}`).join("\n")}\n\n${changes.length} changes, out of the ${taken.looked} newest that touch a page. Look at every one before you send it:\n${at("index.html")}`);
  } finally { await browser.close(); }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main().catch((error) => { console.error(error.message); process.exitCode = 1; });
