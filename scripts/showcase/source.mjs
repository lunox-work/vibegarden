// Where a showcase's app comes from: a GitHub link read, the repository
// cloned, and a pull request made into one commit on the point it left from.
// Spec: docs/specs/2026-12-29-showcase-design.md
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { lstat, mkdir, readFile, readdir, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { promisify } from "node:util";

const exec = promisify(execFile);
// What goes over the network is tried again: a connection that drops once
// shouldn't cost the whole run. Not what the other side said no to
const NO = /not found|404|403|401|could not read Username|couldn't find remote ref/i;
export async function again(run, { times = 3, wait = 3000 } = {}) {
  for (let i = 1; ; i++) try { return await run(); } catch (error) { if (i >= times || NO.test(`${error.stderr ?? ""}${error.message}`)) throw error; await new Promise((done) => setTimeout(done, wait * i)); }
}
const NAME = /^[A-Za-z0-9_](?:[\w.-]*[\w-])?$/;

// { owner, repo, pr } or { owner, repo, branch }; branch null is the default one
export function parseLink(link) {
  let url;
  try { url = new URL(/^https?:/.test(link) ? link : `https://${link}`); } catch { throw new Error(`not a link: ${link}`); }
  if (!/^(?:www\.)?github\.com$/.test(url.hostname)) throw new Error("only github.com links are read");
  const [owner, name = "", kind, ...rest] = url.pathname.split("/").filter(Boolean).map(decodeURIComponent), repo = name.replace(/\.git$/, "");
  if (!NAME.test(owner ?? "") || !NAME.test(repo)) throw new Error("the link names no repository: https://github.com/owner/repo");
  if (kind === "pull") {
    if (!/^[1-9]\d*$/.test(rest[0] ?? "")) throw new Error("the link names no pull request: https://github.com/owner/repo/pull/123");
    return { owner, repo, pr: Number(rest[0]) };
  }
  if (kind === "tree" && rest.length) {
    const branch = rest.join("/");
    if (!/^[\w][\w./+@-]*$/.test(branch) || branch.includes("..")) throw new Error(`not a branch's name: ${branch}`);
    return { owner, repo, branch };
  }
  if (kind) throw new Error("give a repository, a branch (/tree/main) or a pull request (/pull/123)");
  return { owner, repo, branch: null };
}

// Whose pull request may run on this computer: a member's, or one the project
// has merged. Anybody else's runs in a container
const MEMBERS = new Set(["OWNER", "MEMBER", "COLLABORATOR"]);
export const needsContainer = (pull) => !!pull && !pull.merged && !MEMBERS.has(pull.association);

export async function readPull({ owner, repo, pr }) {
  const { stdout } = await again(() => exec("gh", ["api", `repos/${owner}/${repo}/pulls/${pr}`], { maxBuffer: 1 << 26 })).catch((error) => { throw new Error(`GitHub didn't give the pull request: ${String(error.stderr || error.message).trim().split("\n")[0]}`); });
  const p = JSON.parse(stdout);
  return { number: p.number, title: p.title, by: p.user?.login ?? "somebody", at: p.created_at, url: p.html_url, head: p.head.sha, base: p.base.ref, merged: !!p.merged_at, association: p.author_association };
}

// The branch a link leads to and its newest commit: { branch, head }
export async function readBranch({ owner, repo, branch }) {
  const { stdout } = await exec("git", ["ls-remote", "--symref", `https://github.com/${owner}/${repo}.git`, branch ? `refs/heads/${branch}` : "HEAD"], { env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } }).catch(() => { throw new Error(`GitHub has no public repository ${owner}/${repo}`); });
  const head = /^([0-9a-f]{40})\t/m.exec(stdout)?.[1];
  if (!head) throw new Error(`${owner}/${repo} has no branch ${branch}`);
  return { branch: branch ?? /^ref: refs\/heads\/(\S+)\tHEAD/m.exec(stdout)?.[1] ?? "HEAD", head };
}

export const gitIn = (dir) => async (...args) => (await exec("git", ["-C", dir, ...args], { maxBuffer: 1 << 28, env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } })).stdout.trim();

// The clone at the version to show: { head, only }, only being the one commit
// a pull request was made into
export async function fetchSource({ owner, repo, pr, branch }, pull, dir) {
  const git = gitIn(dir), fetched = (ref) => again(() => git("fetch", "-q", "origin", ref));
  if (!existsSync(dir)) {
    await mkdir(dirname(dir), { recursive: true });
    // git takes away what a clone that failed had made
    await again(() => exec("git", ["clone", "-q", "--no-checkout", `https://github.com/${owner}/${repo}.git`, dir], { maxBuffer: 1 << 26, env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } }));
  }
  const checkout = (rev) => git("-c", "advice.detachedHead=false", "checkout", "-q", "--force", "--detach", rev);
  if (!pr) {
    await fetched(branch ? `refs/heads/${branch}` : "HEAD");
    const head = await git("rev-parse", "FETCH_HEAD");
    await checkout(head);
    return { head, only: null };
  }
  await fetched(`refs/heads/${pull.base}`);
  const base = await git("rev-parse", "FETCH_HEAD");
  await fetched(`refs/pull/${pr}/head`);
  const tip = await git("rev-parse", "FETCH_HEAD");
  let from = await git("merge-base", base, tip);
  // Merged with its own commits kept, its tip is on the base: it left from
  // where the merge's first parent is
  if (from === tip) {
    const merge = (await git("rev-list", "--merges", "--first-parent", "--ancestry-path", `${tip}..${base}`)).split("\n").at(-1);
    if (merge) from = await git("merge-base", `${merge}^1`, tip);
  }
  if (from === tip) throw new Error("the pull request's commits are on its base already, so there is no before");
  // The same commit every time, so what was compared once is kept
  const at = await git("show", "-s", "--format=%cI", tip), who = ["-c", "user.name=showcase", "-c", "user.email=showcase@localhost"];
  const { stdout } = await exec("git", ["-C", dir, ...who, "commit-tree", `${tip}^{tree}`, "-p", from, "-m", `${pull.title} (#${pr})`], { env: { ...process.env, GIT_AUTHOR_DATE: at, GIT_COMMITTER_DATE: at } });
  const only = stdout.trim();
  await checkout(only);
  return { head: only, only };
}

// What the step that runs the app left, held to what it should be: a stranger's
// code could write there too. A link would be followed when this computer reads
// or writes by its name, so anything but a plain file goes; and take.json may
// name only pictures beside it
const MOST = 60e6, PICTURE = /^[0-9a-f]{10}-\d-(?:before|after)\.png$/, SHA = /^[0-9a-f]{40}$/;
export async function readTaken(to) {
  for (const name of await readdir(to)) { const at = await lstat(join(to, name)); if (!at.isFile() || at.size > MOST) await rm(join(to, name), { recursive: true, force: true }); }
  const taken = JSON.parse(await readFile(join(to, "take.json"), "utf8")), number = Number.isFinite, wrong = () => { throw new Error("what came out of the app's run isn't what it should be, so nothing was made of it"); };
  if (!Array.isArray(taken.seen) || !Array.isArray(taken.failed) || !number(taken.looked)) wrong();
  for (const { commit, pages, paths, differ } of taken.seen) {
    if (!SHA.test(commit) || !Array.isArray(pages) || !pages.length || ![paths, differ].every((list) => Array.isArray(list) && list.every((path) => typeof path === "string"))) wrong();
    for (const { path, kind, files, box, was, moves, lines } of pages) {
      if (typeof path !== "string" || !["changed", "new"].includes(kind) || files?.length !== (kind === "new" ? 1 : 2) || !files.every((file) => PICTURE.test(file)) || !["x", "y", "w", "h"].every((side) => number(box?.[side])) || !number(was) || !Array.isArray(moves) || !Array.isArray(lines)) wrong();
      for (const { text, before, after } of lines) if (typeof text !== "string" || ![before, after].every((list) => Array.isArray(list) && list.every((b) => Array.isArray(b) && b.length === 4 && b.every(number)))) wrong();
    }
  }
  if (taken.tree && (taken.tree.file !== "tree.png" || !number(taken.tree.width) || !number(taken.tree.height) || !Object.values(taken.tree.spots ?? {}).every(([x, y]) => number(x) && number(y)))) wrong();
  return taken;
}
