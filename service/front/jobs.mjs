// What happens to a pull request, from GitHub's word of it to the comment.
// Each step is one message, and may come twice: a step done is left as it is.
// github: front/github.mjs. cloud: the queue, the bucket and the machines
// (cloud.mjs, or a made-up one in the tests). site: where the app's pages
// are. allowed: whose repositories. reads: whose a model reads too, which may
// be no others than its sign-in's own ("Whose" in the spec).
// Spec: docs/specs/2027-01-01-github-app-design.md
import { randomBytes } from "node:crypto";
import { named, pictured } from "../../scripts/showcase/page.mjs";
import { NAME, checkOf, commentOn, textOn } from "./say.mjs";
import { resultOf } from "./result.mjs";

// One at a time: the account's other apps run on the same allowance
export const A_DAY = 30, AT_ONCE = 1, BUSY = 60, GIVES_UP = 20 * 60;
// How long the pictures wait for the lines, once they are there: what the
// reader may take, and a little
export const READS = 240;
const SENTENCE = 240;
const openKey = ({ repo, pr }) => `open/${repo}/${pr}.json`, readKey = ({ repo, pr, id }) => `read/${repo}/${pr}/${id}.json`;

export function createJobs({ github, cloud, app, site, allowed, reads = [], now = Date.now, id = () => randomBytes(16).toString("hex"), log = () => {} }) {
  const gone = (pull, head) => pull.state !== "open" || pull.head.sha !== head;
  const finish = async (ask, job, found, places, lines) => {
    const { title, summary, conclusion } = checkOf(found);
    await ask(`repos/${job.repo}/check-runs/${job.check}`, { method: "PATCH", body: { status: "completed", conclusion, output: { title, summary, ...textOn(found, places, lines) } } });
    log(`${job.repo}#${job.pr} at ${job.head.slice(0, 7)}: ${found.kind}${found.why ? `, ${found.why}` : ""}`);
  };
  // result: what the app's pages say of it, in the check's own words
  const close = async (ask, job, found, places = [], lines = []) => {
    await finish(ask, job, found, places, lines);
    const { title, summary } = checkOf(found), shown = found.kind === "pages" ? pictured(found.pages) : [];
    await cloud.put(openKey(job), { ...job, done: true, ended: now(), result: { kind: found.kind, title, summary, pages: shown.map((page, i) => ({ name: named(page.path), isNew: page.kind === "new", picture: places[i] })), also: (found.differ ?? []).filter((path) => !shown.some((p) => p.path === path)).map(named), lines } });
    await cloud.drop(readKey(job));
  };
  // What the reader left: sentences, or null while it may still come
  async function linesFor(job) {
    if (!job.reading) return [];
    const said = await cloud.get(readKey(job));
    if (!said) return now() - job.reading < READS * 1000 ? null : [];
    return (Array.isArray(said.lines) ? said.lines : []).map((l) => String(l?.says ?? "").slice(0, SENTENCE)).filter(Boolean);
  }
  // The comment, where there is something to say, and then the check
  async function tell(ask, job, found, pictures, lines) {
    const at = `repos/${job.repo}`, places = [];
    for (const [i, bytes] of pictures.entries()) places.push(await cloud.picture(`p/${job.repo}/${job.id}/${i + 1}.png`, bytes));
    const earlier = (await ask.all(`${at}/issues/${job.pr}/comments`)).find((c) => c.performed_via_github_app?.id === app);
    const body = commentOn(found, job.head, { earlier: !!earlier, pictures: places, lines });
    if (body) await (earlier ? ask(`${at}/issues/comments/${earlier.id}`, { method: "PATCH", body: { body } }) : ask(`${at}/issues/${job.pr}/comments`, { method: "POST", body: { body } }));
    // The pictures a comment had until now, once nothing shows them
    const old = body ? job.shown.filter((run) => run !== job.id) : [];
    await close(ask, { ...job, shown: body ? (places.length ? [job.id] : []) : job.shown }, found, places, lines);
    for (const run of old) await cloud.drop(`p/${job.repo}/${run}/`);
  }

  async function start(message) {
    const { installation, repo, pr, head } = message, ask = github.at(installation), pull = await ask(`repos/${repo}/pulls/${pr}`);
    if (gone(pull, head) || pull.draft) return;
    // Switched off in the app. Somebody who asks there for one gets it
    if (!message.asked && (await cloud.get(`settings/${repo}.json`))?.off) return;
    const before = await cloud.get(openKey(message));
    if (before?.head === head && (before.done || before.task)) return;
    if (before && !before.done && before.head !== head) {
      if (before.task) await cloud.stop(before.task);
      await close(ask, before, { kind: "newer" });
    }
    const why = pull.base.repo.private ? "private" : !allowed.includes(repo.split("/")[0].toLowerCase()) ? "closed" : null;
    const day = `runs/${new Date(now()).toISOString().slice(0, 10)}/${repo}/`, full = !why && await cloud.count(day) >= A_DAY;
    if (!why && !full && await cloud.running() >= AT_ONCE) return cloud.later(message, BUSY);
    let job = before?.head === head ? before : null;
    if (!job) {
      const { id: check } = await ask(`repos/${repo}/check-runs`, { method: "POST", body: { name: NAME, head_sha: head, status: "in_progress", details_url: `${site}/pulls#${repo}-${pr}`, output: { title: "Opening the app before and after", summary: "It takes a few minutes." } } });
      job = { id: id(), installation, repo, pr, head, check, title: String(pull.title).slice(0, 200), by: pull.user?.login ?? "somebody", at: now(), shown: before?.shown ?? [] };
      await cloud.put(openKey(job), job);
    }
    if (why || full) return close(ask, job, { kind: why ?? "full" });
    await cloud.put(`${day}${job.id}`, {});
    const [owner, name] = repo.split("/");
    job.task = await cloud.run({ source: { owner, repo: name, pr }, pull: { title: String(pull.title).slice(0, 200), base: pull.base.ref }, form: await cloud.form(`in/${repo}/${pr}/${job.id}.json`) });
    if (reads.includes(owner.toLowerCase())) try {
      const { merge_base_commit: from } = await ask(`repos/${repo}/compare/${pull.base.sha}...${head}?per_page=1`);
      await cloud.reader({ source: { owner, repo: name, pr }, pull: { title: String(pull.title).slice(0, 200), body: String(pull.body ?? "").slice(0, 4000) }, from: from.sha, head, key: readKey(job) });
      job.reading = now();
    } catch (error) { log(`${repo}#${pr}: not read, ${error.message}`); } // the pictures don't hang on it
    await cloud.put(openKey(job), job);
    await cloud.later({ type: "late", repo, pr, id: job.id }, 900);
  }

  // A run that never sent anything: it broke, or took all its time
  async function late(message) {
    const job = await cloud.get(openKey(message));
    if (job?.id !== message.id || job.done) return;
    const left = GIVES_UP - (now() - job.at) / 1000;
    if (left > 0) return cloud.later(message, Math.ceil(Math.min(900, left)));
    await cloud.stop(job.task);
    const ask = github.at(job.installation), newer = gone(await ask(`repos/${job.repo}/pulls/${job.pr}`), job.head);
    await (newer ? close(ask, job, { kind: "newer" }) : tell(ask, job, { kind: "late" }, [], await linesFor(job) ?? []));
  }

  async function came(key) {
    const [, repo, pr, id] = /^in\/([^/]+\/[^/]+)\/(\d+)\/([0-9a-z]+)\.json$/.exec(key) ?? [], job = repo && await cloud.get(openKey({ repo, pr }));
    if (!job || job.id !== id || job.done) return cloud.drop(key);
    const lines = await linesFor(job);
    if (!lines) return cloud.later({ type: "came", key }, 20);
    const ask = github.at(job.installation), { found, pictures, wrong } = resultOf(await cloud.read(key));
    if (wrong) log(`${repo}#${pr}: what came back was refused, ${wrong}`);
    if (gone(await ask(`repos/${repo}/pulls/${pr}`), job.head)) { await close(ask, job, { kind: "newer" }); return cloud.drop(key); }
    await tell(ask, job, found, pictures, lines);
    await cloud.drop(key);
  }

  return async function handle(message) {
    if (message.type === "start") return start(message);
    if (message.type === "late") return late(message);
    if (message.type === "came") return came(message.key);
    if (message.type === "gone") for (const repo of message.repos) for (const kind of ["p", "open", "read"]) await cloud.drop(`${kind}/${repo}/`);
  };
}
