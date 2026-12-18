// 6. A hiring app rendered on its server, in SvelteKit's shape: three kinds
// of user (recruiter, candidate, client) and two roles in a session of the
// app's own, checked where no browser sees it: in the server hook, in an
// area's layout and in a page. The dashboard reads its numbers through POST.
// The garden is in the app's dev server, so each kind of user is a journey
// from the code, drawn before anyone signs in. The recruiter signs in in the
// client's window by mistake, and nobody signs in as the candidate.
//
// The app's own server code runs, through Vite; the plugin below answers for
// the framework (the hook, each layout's and page's load, redirect), so
// nothing is installed.
import { AsyncLocalStorage } from "node:async_hooks";
import { PASSWORD, writeApp } from "./site.mjs";

const PAGES = {
  "/": ["Home", ["/login", "/dashboard", "/client", "/jobs", "/applications"]],
  "/login": ["Log in", ["/"]],
  "/dashboard": ["Dashboard", ["/team", "/"]],
  "/client": ["Client home", ["/client/reports"]],
  "/client/reports": ["Client reports", ["/client"]],
  "/jobs": ["Open jobs", ["/"]],
  "/applications": ["My applications", ["/"]],
  "/team": ["Team", ["/dashboard"]],
};
const only = (test) => `import { redirect } from "@sveltejs/kit";\nimport { getCurrentUser } from "$lib/session";\nexport const load = async () => {\n  const user = await getCurrentUser();\n  if (user?.${test}) redirect(303, "/");\n  return { name: user.name };\n};\n`;
const FILES = {
  "package.json": { name: "server", private: true, type: "module", devDependencies: { "@sveltejs/kit": "2", svelte: "5", vite: "6" } },
  "tsconfig.json": { compilerOptions: { strict: true, module: "esnext", moduleResolution: "bundler", target: "esnext", lib: ["dom", "esnext"], paths: { "$lib/*": ["./src/lib/*"] } } },
  "svelte.config.js": "export default { kit: {} };\n",
  // The dashboard's read, let through by its name
  ".vibegarden/tests.json": { settings: { reads: ["POST /dashboard"] } },
  "src/lib/session.ts": `import { getRequestEvent } from "$app/server";
export type Persona = "recruiter" | "candidate" | "client";
export type User = { id: string; email: string; name: string; persona: Persona; role: "admin" | "user" };
// The session is this app's own: who it is, in a cookie
export async function getCurrentUser(): Promise<User | null> {
  const persona = getRequestEvent().cookies.get("hiring-session") as Persona | undefined;
  return persona ? { id: persona + "-1", email: persona + "@example.com", name: "Sam " + persona, persona, role: persona === "recruiter" ? "admin" : "user" } : null;
}
`,
  "src/hooks.server.ts": `import { redirect } from "@sveltejs/kit";
import { getCurrentUser } from "$lib/session";
const OPEN = ["/", "/login"];
export const handle = async ({ event, resolve }) => {
  const user = await getCurrentUser();
  if (!user && !OPEN.includes(event.url.pathname)) redirect(303, "/login?redirect=" + encodeURIComponent(event.url.pathname));
  if (user && event.url.pathname === "/login") redirect(303, "/dashboard");
  return resolve(event);
};
`,
  "src/routes/client/+layout.server.ts": only('persona !== "client"'),
  "src/routes/jobs/+page.server.ts": only('persona !== "recruiter"'),
  "src/routes/applications/+page.server.ts": only('persona !== "candidate"'),
  "src/routes/team/+page.server.ts": only('role !== "admin"'),
  "src/routes/dashboard/+page.server.ts": 'export const actions = { default: async () => ({ jobs: 42 }) };\n',
  ...Object.fromEntries(Object.entries(PAGES).map(([path, [title]]) => [`src/routes${path === "/" ? "" : path}/+page.svelte`, `<h1>${title}</h1>\n`])),
};

// What the framework does with those files, in a dev server
const asked = new AsyncLocalStorage();
const VIRTUAL = {
  "@sveltejs/kit": "export class Redirect { constructor(status, location) { this.status = status; this.location = location; } }\nexport const redirect = (status, location) => { throw new Redirect(status, location); };\n",
  "$app/server": 'export const getRequestEvent = () => globalThis[Symbol.for("vibegarden-test.event")].getStore();\n',
};
function framework() {
  globalThis[Symbol.for("vibegarden-test.event")] = asked;
  return {
    name: "a-framework", enforce: "pre",
    config: () => ({ resolve: { alias: { $lib: "/src/lib" } } }),
    resolveId: (id) => (Object.hasOwn(VIRTUAL, id) ? `\0${id}` : null),
    load: (id) => (id.startsWith("\0") ? VIRTUAL[id.slice(1)] ?? null : null),
    configureServer: (server) => () => {
      server.middlewares.use((req, res) => {
        const url = new URL(req.originalUrl, "http://localhost"), path = url.pathname.replace(/\/+$/, "") || "/";
        const cookies = new Map((req.headers.cookie ?? "").split(/;\s*/).filter(Boolean).map((c) => [c.slice(0, c.indexOf("=")), c.slice(c.indexOf("=") + 1)]));
        const send = (status, body, headers = {}) => { res.writeHead(status, { "content-type": "text/html; charset=utf-8", ...headers }); res.end(body); };
        const module = (file) => (Object.hasOwn(FILES, file) ? server.ssrLoadModule(`/${file}`) : {});
        const page = async () => {
          if (path === "/login" && req.method === "POST") {
            let body = "";
            for await (const chunk of req) body += chunk;
            const sent = new URLSearchParams(body), who = /^(recruiter|candidate|client)@/.exec(sent.get("email") ?? "")?.[1];
            return who && sent.get("password") === PASSWORD ? send(303, "", { location: url.searchParams.get("redirect") ?? "/dashboard", "set-cookie": `hiring-session=${who}; Path=/; HttpOnly; SameSite=Lax` }) : send(401, "<h1>Wrong password</h1>");
          }
          if (!PAGES[path]) return send(404, "<h1>Page not found</h1>");
          const dir = `src/routes${path === "/" ? "" : path}`, { actions, load } = await module(`${dir}/+page.server.ts`);
          if (req.method === "POST") return send(200, JSON.stringify(await actions.default()), { "content-type": "application/json" });
          for (const at of dir.split("/").slice(2).map((_, i, all) => `src/routes/${all.slice(0, i + 1).join("/")}`)) await (await module(`${at}/+layout.server.ts`)).load?.();
          const data = await load?.();
          const [title, links] = PAGES[path], nav = links.map((to) => `<a href="${to}">${PAGES[to][0]}</a>`).join(" ");
          const form = path === "/login" ? `<form method="post" action="${url.pathname}${url.search}"><input type="email" name="email"><input type="password" name="password"><button type="submit">Log in</button></form>` : "";
          const numbers = actions ? '<p id="jobs">Counting…</p><script>fetch("/dashboard", { method: "POST" }).then((r) => r.json()).then((n) => { document.getElementById("jobs").textContent = n.jobs + " open jobs"; }, () => { document.getElementById("jobs").textContent = "The numbers failed"; })</script>' : "";
          send(200, `<!doctype html><html lang="en"><head><title>${title}</title></head><body><main><h1>${title}</h1><p>${data?.name ? `For ${data.name}` : `The ${title.toLowerCase()} page.`}</p>${numbers}${form}<nav>${nav}</nav></main></body></html>`);
        };
        asked.run({ url, cookies: { get: (name) => cookies.get(name) } }, async () => {
          const { getCurrentUser } = await module("src/lib/session.ts");
          // Who is signed in, where Auth.js says it
          if (path === "/api/auth/session") { const user = await getCurrentUser(); return send(200, JSON.stringify(user ? { user } : null), { "content-type": "application/json" }); }
          const { handle } = await module("src/hooks.server.ts");
          await handle({ event: asked.getStore(), resolve: page });
        }).catch((error) => (error?.location ? send(error.status, "", { location: error.location }) : send(500, `<h1>${error?.message}</h1>`)));
      });
    },
  };
}

const all = Object.keys(PAGES).sort(), rest = (opened) => all.filter((p) => !opened.includes(p));
// theirs: pages that are someone else's, by a guard in the code or by the
// browser, which this journey's tree hasn't (docs/specs/2026-12-18-one-node-per-page-design.md)
const journey = (opened, theirs = []) => ({ opened, pending: rest(opened).filter((p) => !theirs.includes(p)), fallen: {}, sapling: [] });

export default {
  name: "server",
  title: "Hiring app on a server",
  stack: "SvelteKit's shape, rendered on the server, its own session, three kinds of user and two roles",
  host: "vite",
  write: (root) => writeApp(root, FILES),
  vite: () => ({ appType: "custom", plugins: [framework()] }),
  // Drawn with nobody signed in: what each would see, and no more
  sketches: {
    recruiter: ["/", "/dashboard", "/jobs", "/team"],
    candidate: ["/", "/applications", "/dashboard", "/team"],
    client: ["/", "/client", "/client/reports", "/dashboard", "/team"],
  },
  signins: [{ who: "client", as: "recruiter", path: "/client", opens: "/jobs" }, { who: "client", path: "/client" }],
  says: [{ who: "recruiter", path: "/dashboard", text: "42 open jobs" }, { who: "recruiter", path: "/jobs", text: "For Sam recruiter" }],
  expected: {
    guest: journey(["/", "/login"]),
    candidate: journey([], ["/client", "/client/reports", "/jobs"]),
    // A client with the role user: the team page sends them on, and the
    // recruiter opened it, so it is the recruiter's
    client: journey(["/", "/client", "/client/reports", "/dashboard"], ["/applications", "/jobs", "/team"]),
    recruiter: journey(["/", "/dashboard", "/jobs", "/team"], ["/applications", "/client", "/client/reports"]),
  },
};
