// What the pages ask for. Somebody sees only the repositories GitHub lets
// their own account open, and changes only those they may push to.
// session(headers) → { user } or null. tokenOf(headers) → their GitHub token
// or null. disconnect(headers) takes that away. files: the front's bucket and queue (../../front/cloud.mjs).
// Spec: docs/specs/2027-01-01-github-app-design.md
import { askGitHub } from "./github.mjs";

const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
const no = (status, message) => Object.assign(new Error(message), { status, said: true });
const RECENT = 50, REMEMBERED = 60_000;
// What a page may know of a pull request: none of our own bookkeeping
export const shownOf = ({ repo, pr, head, title, by, at, ended, done, result }) => ({ repo, pr, head, title, by, at, ended: ended ?? null, done: !!done, result: result ?? null });

// Where repositories come from: an organization or an account the app is
// installed on, with all of its repositories or those chosen. Its owner can
// change that on GitHub, and so can whoever runs one of its repositories; from
// one that shows none it can't be told, and GitHub says
const connectionOf = ({ account, repository_selection: chosen, suspended_at: paused, html_url: at }, repos, login) => ({
  name: account?.login ?? "GitHub", kind: account?.type === "Organization" ? "organization" : "account", mine: account?.login === login, all: chosen === "all", paused: !!paused, repositories: repos.length,
  manage: /^https:\/\/github\.com\//.test(at ?? "") && (account?.login === login || !repos.length || repos.some((r) => r.runs)) ? at : null });

export function createApi({ session, tokenOf, disconnect, files, site, slug, allowed, fetch, now = Date.now }) {
  const remembered = new Map(), asking = new Map();
  async function all(token, path, key) {
    const list = [];
    for (let at = `${path}?per_page=100`; at;) { const { json: page, next } = await askGitHub(token, at, fetch); list.push(...page[key]); at = next; }
    return list;
  }
  // { login, connections, repositories: [{ name, installation, private, canChange }] }, or
  // null where GitHub isn't connected, or no longer is
  // A page asks several things at once: GitHub is asked for all of them
  // together, but for one that wants it fresh where another was on its way
  function reach(user, headers, fresh) {
    const on = asking.get(user.id);
    if (on && (on.fresh || !fresh)) return on.found;
    const mine = { fresh, found: look(user, headers, fresh).finally(() => { if (asking.get(user.id) === mine) asking.delete(user.id); }) };
    asking.set(user.id, mine);
    return mine.found;
  }
  async function look(user, headers, fresh) {
    const kept = remembered.get(user.id);
    if (!fresh && kept && now() - kept.at < REMEMBERED) return kept.found;
    const token = await tokenOf(headers);
    if (!token) return null;
    try {
      const [{ json: me }, installations] = await Promise.all([askGitHub(token, "user", fetch), all(token, "user/installations", "installations")]);
      // GitHub answers for none of a paused one's repositories
      const lists = await Promise.all(installations.map(async ({ id, suspended_at: paused }) => (paused ? [] : (await all(token, `user/installations/${id}/repositories`, "repositories")).map((r) => ({ name: r.full_name, installation: id, private: r.private, canChange: !!r.permissions?.push, runs: !!r.permissions?.admin })))));
      const connections = installations.map((one, i) => connectionOf(one, lists[i], me.login)).sort((a, b) => (b.kind === "organization") - (a.kind === "organization") || a.name.localeCompare(b.name));
      const found = { login: me.login, token, connections, repositories: lists.flat().sort((a, b) => a.name.localeCompare(b.name)) };
      if (remembered.size > 500) remembered.clear();
      remembered.set(user.id, { at: now(), found });
      return found;
    } catch (error) { if (error.status === 401) return null; throw error; }
  }
  const stateOf = (r) => (r.private ? "private" : allowed.includes(r.name.split("/")[0].toLowerCase()) ? "shown" : "closed");
  // What is kept for these repositories, the newest first: looked up once for
  // each owner, who may have a hundred of them
  async function kept(kind, names) {
    const theirs = new Set(names), owners = new Set(names.map((name) => name.split("/")[0]));
    const found = (await Promise.all([...owners].map((owner) => files.newest(`${kind}/${owner}/`, Infinity)))).flat();
    return found.map(({ key, at }) => ({ key, at, name: key.split("/").slice(1, 3).join("/").replace(/\.json$/, "") })).filter((x) => theirs.has(x.name)).sort((a, b) => b.at - a.at);
  }

  async function answer(request) {
    const url = new URL(request.url), { method, headers } = request, path = url.pathname.replace(/^\/api/, "");
    const who = await session(headers);
    if (!who?.user) throw no(401, "Sign in first");
    // A page elsewhere can have a browser send its cookies, and not our address
    if (method !== "GET" && headers.get("origin") !== site) throw no(403, "Not from this page");
    if (path === "/github" && method === "DELETE") { await disconnect(headers); remembered.delete(who.user.id); return {}; }
    const mine = await reach(who.user, headers, url.searchParams.has("fresh"));
    if (path === "/me" && method === "GET") return { user: { name: who.user.name, email: who.user.email, image: who.user.image ?? null }, github: mine?.login ?? null, repositories: mine?.repositories.length ?? 0, connections: mine?.connections ?? [], install: `https://github.com/apps/${slug}/installations/new` };
    if (!mine) throw no(409, "Connect GitHub first");
    const names = mine.repositories.map((r) => r.name);
    if (path === "/repositories" && method === "GET") {
      const [open, set] = await Promise.all([kept("open", names), kept("settings", names)]);
      return Promise.all(mine.repositories.map(async (r) => {
        const last = open.find((x) => x.name === r.name), setting = set.find((x) => x.name === r.name), [pull, settings] = await Promise.all([last, setting].map((x) => (x ? files.get(x.key) : null)));
        return { name: r.name, canChange: r.canChange, state: stateOf(r), on: !settings?.off, last: pull ? shownOf(pull) : null };
      }));
    }
    if (path === "/pulls" && method === "GET") return (await Promise.all((await kept("open", names)).slice(0, RECENT).map(({ key }) => files.get(key)))).filter(Boolean).map(shownOf);

    const [, name, rest] = /^\/repositories\/([^/]+\/[^/]+)(\/open)?$/.exec(path) ?? [], body = method === "GET" ? {} : await request.json().catch(() => ({}));
    const repo = mine.repositories.find((r) => r.name === (name ?? body.repo));
    // One that is there and isn't theirs to see is answered as one that isn't
    if (!repo) throw no(404, "No such repository");
    if (rest && method === "GET") return (await askGitHub(mine.token, `repos/${repo.name}/pulls?state=open&per_page=30`, fetch)).json.filter((p) => !p.draft).map((p) => ({ pr: p.number, title: p.title, by: p.user?.login ?? "somebody", at: p.updated_at }));
    if (!repo.canChange) throw no(403, "Only somebody who can push to it can change this");
    if (name && !rest && method === "PUT") { if (typeof body.on !== "boolean") throw no(400, "on or off?"); await files.put(`settings/${repo.name}.json`, { off: !body.on }); return { on: body.on }; }
    if (path === "/show" && method === "POST") {
      if (!Number.isInteger(body.pr) || body.pr < 1) throw no(400, "Which pull request?");
      if (stateOf(repo) !== "shown") throw no(403, "Not open to this repository yet");
      const { json: pull } = await askGitHub(mine.token, `repos/${repo.name}/pulls/${body.pr}`, fetch);
      await files.later({ type: "start", installation: repo.installation, repo: repo.name, pr: body.pr, head: pull.head.sha, asked: true }, 0);
      return { repo: repo.name, pr: body.pr, head: pull.head.sha, title: pull.title };
    }
    throw no(404, "Nothing is here");
  }
  const handle = (request) => answer(request).then((body) => json(200, body), (error) => { if (!error.said) console.error(error); return json(error.said ? error.status : 502, { message: error.said ? error.message : "GitHub didn't answer. Try again in a moment." }); });
  handle.forget = (id) => remembered.delete(id);
  return handle;
}
