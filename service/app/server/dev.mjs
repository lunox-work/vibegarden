// The pages with made-up people, repositories and pull requests: no sign-in,
// no GitHub and nothing of AWS. ?as= sets who is looking, and stays:
// out, new (no GitHub yet), connected (no repositories yet), or member.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { createServer as vite } from "vite";
import { createApi } from "./api.mjs";

const PORT = Number(process.env.PORT ?? 5190), site = `http://localhost:${PORT}`, min = 60_000, now = Date.now(), head = "a".repeat(40);
let as = "member";
const repo = (full_name, more = {}) => ({ full_name, private: false, permissions: { push: true, admin: !full_name.startsWith("someone/") }, ...more });
const REPOS = [repo("lunox-work/omni-tools"), repo("lunox-work/mini-qr"), repo("lunox-work/searchkit", { permissions: { push: false } }), repo("lunox-work/landing", { private: true }), repo("someone/garden-shop"), ...["ui-kit", "docs", "api-client", "form-builder", "charts"].map((name) => repo(`lunox-work/${name}`))];
// What GitHub says of where the app is installed. Its own pages are played by one of ours, which adds a repository
const settings = (id, of) => `https://github.com/${of ? `organizations/${of}/` : ""}settings/installations/${id}`;
const INSTALLED = [
  { id: 1, account: { login: "lunox-work", type: "Organization" }, repository_selection: "all", suspended_at: null, html_url: settings(1, "lunox-work"), repositories: REPOS.filter((r) => r.full_name.startsWith("lunox-work/")) },
  { id: 2, account: { login: "ada", type: "User" }, repository_selection: "selected", suspended_at: null, html_url: settings(2), repositories: [repo("ada/portfolio")] },
  { id: 3, account: { login: "someone", type: "Organization" }, repository_selection: "selected", suspended_at: null, html_url: settings(3, "someone"), repositories: REPOS.filter((r) => r.full_name.startsWith("someone/")) },
];
const MORE = ["ada/recipes", "ada/notes", "ada/weather"], another = () => MORE[0] ?? `ada/project-${INSTALLED[1].repositories.length}`;
const played = (url) => {
  if (url.searchParams.has("save")) { const next = another(), first = as === "connected"; MORE.shift(); INSTALLED[1].repositories.push(repo(next)); as = "member"; api.forget("1"); return { to: `/start?installation_id=2&setup_action=${!first ? "update" : "install"}` }; }
  return { page: `<!doctype html><meta charset="utf-8"><title>Played by the preview</title><body style="font:16px system-ui;max-width:30em;margin:15vh auto;line-height:1.5"><h1 style="font-size:20px">GitHub’s own page comes here</h1><p>There you pick repositories and save. This preview only plays it: saving adds ${another()}.</p><p><a href="/played?save">Save</a> or <a href="javascript:history.back()">go back</a></p>` };
};
const picture = "/sample.png";
const kept = new Map([
  ["open/lunox-work/omni-tools/12.json", { repo: "lunox-work/omni-tools", pr: 12, head, title: "Say what the PDF tools do on the home page", by: "ada", at: now - 9 * min, done: true, ended: now - 4 * min, result: { kind: "pages", title: "2 pages look different", summary: "", pages: [{ name: "Home", isNew: false, picture }], also: ["Pdf"], lines: ["A PDF can be up to 100 MB, was 25 MB.", "Merging two files keeps their bookmarks; before, they were lost."] } }],
  ["open/lunox-work/omni-tools/13.json", { repo: "lunox-work/omni-tools", pr: 13, head, title: "Add a page for unit conversion", by: "sam", at: now - min, done: false }],
  ["open/lunox-work/mini-qr/4.json", { repo: "lunox-work/mini-qr", pr: 4, head, title: "Update the build tools", by: "lee", at: now - 400 * min, done: true, ended: now - 395 * min, result: { kind: "same", title: "No page looks different", summary: "Pages are opened as a visitor who clicks nothing sees them.", pages: [], also: [] } }],
  ["open/lunox-work/mini-qr/3.json", { repo: "lunox-work/mini-qr", pr: 3, head, title: "Move the server to its own folder", by: "ada", at: now - 3000 * min, done: true, ended: now - 2990 * min, result: { kind: "failed", title: "Couldn’t open the app", summary: "Its packages didn't install: no matching version of left-pad.", pages: [], also: [], lines: ["The server answers on port 8080, was 3000."] } }],
]);
const files = {
  get: async (key) => kept.get(key) ?? null, put: async (key, value) => { kept.set(key, value); },
  newest: async (prefix, most) => [...kept].filter(([key]) => key.startsWith(prefix)).map(([key, v]) => ({ key, at: v.at })).sort((a, b) => b.at - a.at).slice(0, most),
  later: async (job) => { setTimeout(() => kept.set(`open/${job.repo}/${job.pr}.json`, { ...job, title: "Make the header smaller", by: "sam", at: Date.now(), done: false }), 3000); },
};
const github = async (url) => {
  const { pathname } = new URL(url), say = (body) => Response.json(body);
  if (pathname === "/user") return say({ login: "ada" });
  if (pathname === "/user/installations") return say({ installations: as === "connected" ? [] : INSTALLED });
  if (pathname.endsWith("/repositories")) return say({ repositories: INSTALLED.find((one) => pathname.includes(`/installations/${one.id}/`)).repositories });
  if (pathname.endsWith("/pulls")) return say([{ number: 21, title: "Make the header smaller", user: { login: "sam" }, updated_at: new Date().toISOString(), draft: false }, { number: 19, title: "Say how long each tool takes", user: { login: "lee" }, updated_at: new Date().toISOString(), draft: false }]);
  return say({ title: "Make the header smaller", head: { sha: "b".repeat(40) } });
};
const api = createApi({ session: async () => (as === "out" ? null : { user: { id: "1", name: "Ada Park", email: "ada@example.test", image: null } }), tokenOf: async () => (as === "new" ? null : "t"), disconnect: async () => { as = "new"; }, files, site, slug: "vibegarden-app", allowed: ["lunox-work"], fetch: github });

const pages = await vite({ root: fileURLToPath(new URL("..", import.meta.url)), appType: "spa", server: { middlewareMode: true, fs: { allow: [fileURLToPath(new URL("../../..", import.meta.url))] } } });
createServer(async (req, res) => {
  const url = new URL(req.url, site);
  if (url.searchParams.has("as")) { as = url.searchParams.get("as"); api.forget("1"); }
  if (url.pathname === picture && process.env.SAMPLE) return res.writeHead(200, { "content-type": "image/png" }).end(await readFile(process.env.SAMPLE));
  if (url.pathname === "/played") { const { to, page } = played(url); return to ? res.writeHead(302, { location: to }).end() : res.writeHead(200, { "content-type": "text/html" }).end(page); }
  if (!url.pathname.startsWith("/api/")) return pages.middlewares(req, res);
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const answer = await api(new Request(url, { method: req.method, headers: req.headers, ...(chunks.length ? { body: Buffer.concat(chunks) } : {}) }));
  res.writeHead(answer.status, Object.fromEntries(answer.headers)).end((await answer.text()).replaceAll(/https:\/\/github\.com\/(apps|settings|organizations)\/[^"]*/g, "/played"));
}).listen(PORT, "127.0.0.1", () => console.log(site));
