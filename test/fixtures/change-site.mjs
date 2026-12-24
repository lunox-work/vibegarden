// Two revisions of a small app, each started from its own worktree by the
// comparisons of Changes. Its "vite" is a file server: no dependency is
// installed
import { execFileSync } from "node:child_process";
import { chmod, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createVisualHistory } from "../../src/visual-history.mjs";
import { tempFolder } from "./folder.mjs";

export const VITE = `#!/usr/bin/env node
const { createServer } = require("node:http"), { readFile } = require("node:fs");
const port = Number(process.argv[process.argv.indexOf("--port") + 1]);
createServer((req, res) => {
  const path = new URL(req.url, "http://x").pathname, script = path.endsWith(".js");
  readFile(script ? "." + path : "index.html", (error, body) => {
    res.writeHead(error ? 404 : 200, { "content-type": script ? "text/javascript" : "text/html" });
    res.end(body);
  });
}).listen(port, "127.0.0.1");
`;
// One whose own server checks who is signed in, with Supabase: it asks the
// address in its settings, and draws what it found, and whether a .env file
// was there
export const SERVED = `#!/usr/bin/env node
const { createServer } = require("node:http"), { existsSync, readFileSync } = require("node:fs");
const port = Number(process.argv[process.argv.indexOf("--port") + 1]);
createServer(async (req, res) => {
  const path = new URL(req.url, "http://x").pathname, held = /sb-[^=]*-auth-token=([^;]*)/.exec(req.headers.cookie || "");
  let user = null;
  if (held) try {
    const { access_token } = JSON.parse(Buffer.from(decodeURIComponent(held[1]).replace(/^base64-/, ""), "base64url"));
    const answer = await fetch(process.env.SUPABASE_URL + "/auth/v1/user", { headers: { authorization: "Bearer " + access_token, apikey: "anon" } });
    if (answer.ok) user = await answer.json();
  } catch {}
  if (path !== "/login" && !user) { res.writeHead(302, { location: "/login" }); return res.end(); }
  res.writeHead(200, { "content-type": "text/html" });
  res.end(path === "/login" ? "<form>Sign in<input type=password></form>" : "<main><h1>" + readFileSync("heading.txt", "utf8") + "</h1><p>" + user.email + "</p><p>" + (existsSync(".env") ? "has" : "no") + " settings file, key " + process.env.SECRET_KEY + "</p></main>");
}).listen(port, "127.0.0.1");
`;
// The app's own sign-in hook: nobody is signed in
export const HOOK = `const supabase = { auth: { getSession: () => null } };
export function useAuth() { return { user: supabase.auth.getSession(), loading: false }; }
`;
// /account sends a visitor to /login; / opens for anyone
export const main = (heading, hook = true) => `${hook ? 'import { useAuth } from "/src/useAuth.js";' : "const useAuth = () => ({ user: null });"}
const { user } = useAuth();
if (location.pathname === "/account" && !user) location.replace("/login");
else document.body.innerHTML = "<h1>${heading}</h1><p>" + (user ? user.email : "Nobody") + "</p>";
`;

export async function site(t, before, after, options = () => ({})) {
  const repo = await tempFolder(t, "visual", {
    "package.json": { scripts: { dev: "vite" }, devDependencies: { vite: "5" } },
    ".gitignore": "node_modules\n",
    "index.html": '<!doctype html><body><script type="module" src="/src/main.js"></script></body>',
    "node_modules/.bin/vite": VITE, ...before,
  });
  await chmod(join(repo, "node_modules/.bin/vite"), 0o755);
  const git = (...args) => execFileSync("git", ["-C", repo, "-c", "user.name=T", "-c", "user.email=t@example.test", "-c", "commit.gpgsign=false", ...args], { encoding: "utf8" }).trim();
  git("init", "-q"); git("add", "."); git("commit", "-qm", "Before");
  for (const [file, text] of Object.entries(after)) await writeFile(join(repo, file), text);
  git("add", "."); git("commit", "-qm", "After");
  const entry = { id: "c", at: "2026-01-01T00:00:00Z", recipe: { commit: git("rev-parse", "HEAD") }, byPage: { "/": [], "/account": [], "/orders": [] } };
  const given = options(() => api), out = given.out ?? await tempFolder(t, "visual-out", {});
  const api = createVisualHistory({ repo, out, history: async () => ({ changes: [entry] }), ...given });
  t.after(() => api.close());
  const graph = { nodes: [], roles: [{ name: "guest" }, { name: "member" }] };
  // As the person opens it: the comparison is made then
  const open = async (path, role) => (await api.compare({ header: api.token, search: new URLSearchParams({ id: "c", path, role }), graph })).body;
  // left: the copies each version had; a warm copy (warm-) runs until the garden closes
  return { open, api, repo, out, entry,
    left: async () => (await readdir(join(out, "worktrees"))).filter((name) => !name.startsWith("warm-")) };
}

// A journey's pages, as the tree has them
export const pagesFor = (role, ...paths) => paths.map((path) => ({ type: "page", role, path }));
// More commits on a site's repository, one for each step's files. Its
// changes, newest first, each a version of its own: the site's own commit
// is the oldest, id "c"
export function onTop(repo, entry, steps) {
  const git = (...args) => execFileSync("git", ["-C", repo, "-c", "user.name=T", "-c", "user.email=t@example.test", "-c", "commit.gpgsign=false", ...args], { encoding: "utf8" }).trim();
  for (const [i, step] of steps.entries()) {
    for (const [file, text] of Object.entries(step)) execFileSync("sh", ["-c", 'cat > "$0"', join(repo, file)], { input: text });
    git("add", ".");
    git("commit", "-qm", `Step ${i}`);
  }
  const commits = git("rev-list", "HEAD").split("\n").slice(0, -1);
  return commits.map((commit, i) => (i === commits.length - 1 ? entry : { ...entry, id: `c${commits.length - 1 - i}`, recipe: { commit } }));
}
