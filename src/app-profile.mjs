// What the app is built on, for the Dev panel's lunox tab: its framework and
// where its pages are drawn, how it signs people in and where it checks
// that, its database, where its backend is, and who its code tells apart.
// Read from package.json and the code the scan already has in memory, the
// first time the tab asks, or once when the sign-in log writes its first
// line (src/signin-report.mjs), never on the way to a tree or a picture.
//
// readAppProfile({ repo, scan }) gives { lines, people, server }:
//   lines   { id, label, value, where, sure }: value null when nothing says;
//           sure: false for what only a dependency says
//   people  { name, values, where }: the kinds of people and the roles the
//           code tells apart (src/people.mjs), which the journeys come from
//   server  whether a sign-in is checked on the server, where
//           what a demo login answers in the browser (src/demo/) can't reach
//
// Names, files and line numbers only. A value that could be a secret (an
// environment variable's, a database's or an API's address) is never read
// into it: an address is shown when it is this machine's, else its host.
// Spec: docs/specs/2026-12-17-lunox-tab-design.md
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { TEST_FILE } from "./source-files.mjs";

const first = (...pairs) => pairs.map(([name, deps]) => ({ name, deps: [deps].flat() }));
// name → the packages that mean it; "x/" stands for every package under a scope
const FRAMEWORKS = first(["Next.js", "next"], ["SvelteKit", "@sveltejs/kit"], ["TanStack Start", ["@tanstack/react-start", "@tanstack/solid-start"]], ["React Router (framework)", "@react-router/dev"], ["Remix", "@remix-run/dev"], ["Nuxt", "nuxt"], ["Astro", "astro"]);
const BUNDLERS = first(["Vite", "vite"], ["Create React App", "react-scripts"], ["webpack", "webpack"], ["Parcel", "parcel"]);
const VIEWS = first(["React", "react"], ["Vue", "vue"], ["Svelte", "svelte"], ["Solid", "solid-js"], ["Angular", "@angular/core"]);
const SIGNINS = first(["Auth.js", ["next-auth", "@auth/"]], ["Better Auth", "better-auth"], ["Clerk", "@clerk/"], ["Supabase Auth", "@supabase/"], ["Firebase Auth", ["firebase/auth", "firebase-admin/auth", "@firebase/auth"]], ["Auth0", "@auth0/"], ["WorkOS", "@workos-inc/"], ["Kinde", "@kinde-oss/"], ["Cognito", ["aws-amplify", "@aws-amplify/", "amazon-cognito-identity-js", "@aws-sdk/client-cognito-identity-provider"]], ["iron-session", "iron-session"], ["Passport", "passport"], ["Lucia", "lucia"]);
const DATABASES = first(["Supabase", "@supabase/"], ["Firestore", ["firebase/firestore", "firebase-admin/firestore"]], ["Convex", "convex"], ["MongoDB", ["mongodb", "mongoose"]], ["DynamoDB", "@aws-sdk/client-dynamodb"], ["MySQL", ["mysql2", "mysql"]], ["SQLite", ["better-sqlite3", "@libsql/client", "bun:sqlite"]], ["Postgres", ["pg", "postgres", "@neondatabase/serverless", "@vercel/postgres", "@electric-sql/pglite"]]);
// The names a profile may give, for a report that must print nothing else
// (scripts/signin-report.mjs)
export const PROFILE_NAMES = { framework: [...FRAMEWORKS, ...BUNDLERS].map((f) => f.name), library: SIGNINS.map((s) => s.name) };
const ORMS = first(["Prisma", "@prisma/client"], ["Drizzle", "drizzle-orm"], ["TypeORM", "typeorm"], ["Kysely", "kysely"], ["Sequelize", "sequelize"]);
const SERVERS = first(["Express", "express"], ["Hono", "hono"], ["Fastify", "fastify"], ["NestJS", "@nestjs/core"], ["Koa", "koa"], ["Elysia", "elysia"], ["tRPC", "@trpc/server"]);

const CODE = /\.(?:[cm]?[jt]sx?|svelte|vue|astro)$/;
const named = (spec, dep) => (dep.endsWith("/") ? spec.startsWith(dep) : spec === dep || spec.startsWith(`${dep}/`));
// A dependency a package.json names: firebase/auth is in firebase
const listed = (deps, dep) => deps.some((d) => (dep.endsWith("/") ? d.startsWith(dep) : d === dep || (!dep.startsWith("@") && dep.startsWith(`${d}/`))));
const lineAt = (text, i) => text.slice(0, i).split("\n").length;
const readPackage = (dir) => readFile(join(dir, "package.json"), "utf8").then(JSON.parse, () => null);
const depsOf = (pkg) => Object.keys({ ...pkg?.dependencies, ...pkg?.devDependencies });
const major = (range) => /(\d+)/.exec(String(range ?? ""))?.[1] ?? null;
const some = (list, n = 4) => [...list.slice(0, n), ...(list.length > n ? [`and ${list.length - n} more`] : [])];

const SIGNIN_WORD = "(?:log-?in|sign-?in|unauthori[sz]ed|authenticate)";
// Sent to sign in: redirect("/login"), redirect(303, signInPath(…)); in the
// browser <Navigate to="/login">, router.replace("/login"), navigate(…)
const SERVER_SENDS = new RegExp(`\\b(?:redirect|permanentRedirect|redirectToSignIn|throw redirect)\\(\\s*(?:30\\d\\s*,\\s*)?(?:\\{[^}]{0,80})?[^\\n;]{0,80}?${SIGNIN_WORD}`, "i");
const BROWSER_SENDS = new RegExp(`(?:<Navigate\\b[^>]{0,120}?|\\b(?:navigate|goto|push|replace)\\(\\s*[^\\n;]{0,60}?|\\blocation\\.(?:href|assign|replace)[^\\n;]{0,40}?)["'\`{][^\\n"'\`]{0,40}?\\/${SIGNIN_WORD}`, "i");
// An app's own session: a cookie named for one, or a bearer token it sends
const OWN_COOKIE = /\bcookies?(?:\(\))?\)?\.(?:get|set)\(\s*["'`]([\w.-]*(?:session|token|auth|sid)[\w.-]*)["'`]/i;
const OWN_FETCH = /\bcredentials\s*:\s*["'`]include["'`]/;
const OWN_TOKEN = /\bauthorization\b["']?\]?\s*[:=,]\s*[`"']Bearer/i;
const DEV_DOOR = /\b(?:env\.|env\[["'])((?:[A-Z]+_)*(?:DEV|DEMO|MOCK|FAKE|BYPASS|SKIP|DISABLE)_(?:[A-Z]+_)*(?:AUTH|LOGIN|SIGNIN|SIGN_IN|USER|SESSION)\w*|(?:[A-Z]+_)*AUTH_(?:BYPASS|DISABLED|MOCK)\w*)\b/;
// The other packages of the repository: what an app's own package.json
// doesn't say, its API and its database
async function neighbours(repo, app) {
  const dirs = [];
  for (const base of ["apps", "packages", "services", "."]) {
    for (const e of await readdir(join(repo, base), { withFileTypes: true }).catch(() => [])) {
      if (!e.isDirectory() || e.name.startsWith(".") || e.name === "node_modules" || (base === "." && ["apps", "packages", "services"].includes(e.name))) continue;
      dirs.push(base === "." ? e.name : `${base}/${e.name}`);
    }
  }
  const found = await Promise.all(dirs.filter((d) => d !== app).map(async (dir) => ({ dir, deps: depsOf(await readPackage(join(repo, dir))) })));
  return found.filter((p) => p.deps.length);
}

export async function readAppProfile({ repo, scan }) {
  const { ctx } = scan, prefix = scan.app ? `${scan.app}/` : "";
  const pkg = await readPackage(ctx.root), deps = depsOf(pkg), others = await neighbours(repo, scan.app || null);
  const files = ctx.files.filter((f) => CODE.test(f) && !TEST_FILE.test(f) && !/(?:^|\/)(?:tests?|e2e|scripts)\//.test(f));
  const at = (file, line = null) => `${prefix}${file}${line ? `:${line}` : ""}`;
  // One walk of the code: who imports what, and each thing looked for
  const imports = new Map(), seen = { server: [], browser: [], cookie: [], token: [], fetch: [], doors: new Map() };
  for (const file of files) {
    const text = await ctx.read(file);
    if (!text || text.length > 600_000) continue;
    for (const m of text.matchAll(/(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\(\s*)["']([^"'\n]+)["']/g)) {
      if (m[1].startsWith(".")) continue;
      const list = imports.get(m[1]) ?? imports.set(m[1], []).get(m[1]);
      if (list.length < 6) list.push(at(file, lineAt(text, m.index)));
    }
    const client = /^\s*(?:\/\/[^\n]*\n\s*)*["']use client["']/.test(text);
    const note = (list, m) => { if (m) list.push(at(file, lineAt(text, m.index))); };
    if (!client) note(seen.server, SERVER_SENDS.exec(text));
    note(seen.browser, BROWSER_SENDS.exec(text));
    const cookie = OWN_COOKIE.exec(text);
    if (cookie) seen.cookie.push({ name: cookie[1], at: at(file, lineAt(text, cookie.index)) });
    note(seen.token, OWN_TOKEN.exec(text));
    note(seen.fetch, OWN_FETCH.exec(text));
    const door = DEV_DOOR.exec(text);
    if (door && !seen.doors.has(door[1])) seen.doors.set(door[1], at(file, lineAt(text, door.index)));
  }
  const usedAt = (entry) => [...imports].filter(([spec]) => entry.deps.some((d) => named(spec, d))).flatMap(([, where]) => where);
  // What a list names that the code imports, else only a dependency of the
  // app's, else of another package of the repository's
  const found = (list) => {
    const used = list.map((e) => ({ name: e.name, where: usedAt(e), sure: true })).filter((e) => e.where.length);
    if (used.length) return used;
    const own = list.filter((e) => e.deps.some((d) => listed(deps, d))).map((e) => ({ name: e.name, where: [at("package.json")], sure: false }));
    if (own.length) return own;
    return others.flatMap((p) => list.filter((e) => e.deps.some((d) => listed(p.deps, d))).map((e) => ({ name: e.name, where: [`${p.dir}/package.json`], sure: false }))).filter((e, i, all) => all.findIndex((x) => x.name === e.name) === i);
  };
  const lines = [];
  const line = (id, label, value, where = [], sure = true) => lines.push({ id, label, value, where: some([...new Set(where)]), sure: value !== null && sure });

  // ---- Framework, and where its pages are drawn
  const framework = FRAMEWORKS.find((f) => f.deps.some((d) => deps.includes(d))), base = framework ?? BUNDLERS.find((b) => b.deps.some((d) => deps.includes(d))), view = VIEWS.find((v) => v.deps.some((d) => deps.includes(d)));
  const versions = { ...pkg?.dependencies, ...pkg?.devDependencies }, version = base && major(versions[base.deps.find((d) => deps.includes(d))]);
  const router = framework?.name === "Next.js" ? [ctx.files.some((f) => /^(?:src\/)?app\/(?:.*\/)?(?:page|layout)\.[jt]sx?$/.test(f)) && "App Router", ctx.files.some((f) => /^(?:src\/)?pages\/.*\.[jt]sx?$/.test(f)) && "Pages Router"].filter(Boolean).join(" and ") : null;
  line("framework", "framework", base ? [`${base.name}${version ? ` ${version}` : ""}`, router || (view && !["Next.js", "Nuxt", "SvelteKit"].includes(base.name) ? view.name : null)].filter(Boolean).join(", ") : null, base ? [at("package.json")] : []);
  const configs = ctx.files.filter((f) => !f.includes("/") && /\.config\.[cm]?[jt]s$/.test(f)).sort((a, b) => a.length - b.length), config = (await Promise.all(configs.map(async (f) => [f, await ctx.read(f) ?? ""])));
  const set = (re) => config.find(([, text]) => re.test(text))?.[0] ?? null;
  const layouts = ctx.files.filter((f) => /^src\/routes\/\+layout(?:\.server)?\.[jt]s$/.test(f));
  let off = null;
  if (framework?.name === "Next.js") off = set(/\boutput\s*:\s*["']export["']/);
  else if (framework?.name === "SvelteKit") { for (const f of layouts) if (/export const ssr\s*=\s*false/.test(await ctx.read(f) ?? "")) off = f; }
  else if (framework) off = set(/\bssr\s*:\s*false\b/);
  const server = !!framework && !off;
  line("rendered", "rendered", !base ? null : server ? "on the server (SSR)" : framework?.name === "Next.js" ? "built to static files, then in the browser" : "in the browser (no SSR)", off ? [at(off)] : base ? [at("package.json")] : []);

  // ---- The sign-in, and where it is checked
  const signins = found(SIGNINS.filter((s) => s.name !== "Supabase Auth")), supabase = found([SIGNINS.find((s) => s.name === "Supabase Auth")]);
  if (supabase.length) {
    const calls = [];
    for (const file of files) { const text = await ctx.read(file), m = text && /\.auth\.(?:getUser|getSession|getClaims|signIn\w*|onAuthStateChange)\b/.exec(text); if (m) calls.push(at(file, lineAt(text, m.index))); }
    if (calls.length) signins.unshift({ name: "Supabase Auth", where: calls, sure: true });
  }
  const own = seen.cookie[0] ? `its own session, in a cookie (${seen.cookie[0].name})` : seen.token.length ? "its own, a token it sends as Bearer" : seen.fetch.length ? "its own, a cookie another server sets" : seen.browser.length ? "its own: how it keeps it wasn't found" : null;
  const sure = signins.filter((s) => s.sure);
  if (sure.length || (signins.length && !own)) line("signin", "sign-in", signins.map((s) => s.name).join(" and "), signins.flatMap((s) => s.where.slice(0, 2)), sure.length > 0);
  else line("signin", "sign-in", own, seen.cookie.length ? seen.cookie.map((c) => c.at) : [seen.token, seen.fetch, seen.browser].find((w) => w.length) ?? []);
  const middleware = [];
  for (const f of ctx.files.filter((f) => /^(?:src\/)?(?:middleware|proxy|hooks\.server)\.[jt]s$/.test(f))) if (/auth|session|log-?in|sign-?in|token|getUser/i.test(await ctx.read(f) ?? "")) middleware.push(at(f));
  // A redirect in an app with no server of its own runs in the browser
  const api = found(SERVERS)[0] ?? null, serves = server || !!api?.sure;
  const onServer = [...new Set([...middleware, ...(serves ? seen.server : [])])], inBrowser = [...new Set([...seen.browser, ...(serves ? [] : seen.server)])];
  const places = (n) => `${n} place${n === 1 ? "" : "s"}`;
  line("checks", "checked", [onServer.length && `on the server, in ${places(onServer.length)}`, inBrowser.length && `in the browser, in ${places(inBrowser.length)}`].filter(Boolean).join("; ") || null, [...onServer, ...inBrowser]);
  line("door", "dev sign-in", seen.doors.size ? [...seen.doors.keys()].slice(0, 3).join(", ") : null, [...seen.doors.values()]);

  // ---- The database, and where the backend is
  const stores = found(DATABASES), orm = found(ORMS)[0] ?? null;
  line("database", "database", stores.length || orm ? [stores.map((s) => s.name).join(" and "), orm?.name].filter(Boolean).join(" through ") : null, [...stores, ...(orm ? [orm] : [])].flatMap((s) => s.where.slice(0, 2)), [...stores, ...(orm ? [orm] : [])].some((s) => s.sure));
  let proxied = null;
  for (const [file, text] of config) {
    const m = /\btarget\s*:\s*["'`](https?:\/\/[^"'`\s$]+)/.exec(text) ?? /\b(?:destination|proxy)\s*:\s*["'`](https?:\/\/[^"'`\s$]+)/.exec(text);
    if (m && !proxied) try { const u = new URL(m[1]); proxied = { at: at(file, lineAt(text, m.index)), local: /^(?:localhost|127\.0\.0\.1|\[::1\])$/.test(u.hostname), host: u.host }; } catch {}
  }
  const near = api && !api.sure && !api.where[0].startsWith(at("package.json")) ? api.where[0].replace("/package.json", "") : null;
  line("backend", "backend", near ? `${near} in this repository (${api.name})${proxied?.local ? `, at ${proxied.host}` : ""}`
    : proxied ? `another server, at ${proxied.host}: its code isn't here`
    : api ? `in the app (${api.name})` : server ? `in the app (${framework.name})` : supabase.length ? "Supabase" : null, [...(proxied ? [proxied.at] : []), ...(api ? api.where : [])], !!(proxied || api?.sure || server));

  return {
    lines, server: onServer.length > 0,
people: (scan.people ?? []).map((p) => ({ name: p.name, values: p.all, where: some(p.where.map((w) => `${w.file}:${w.line}`)) })),
  };
}
