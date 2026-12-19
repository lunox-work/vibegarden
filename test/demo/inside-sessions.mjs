// node test/demo/inside-sessions.mjs [app…]: the person's session where the
// app reads it (F3). Small Next.js apps whose server keeps the session in a
// cookie: Supabase SSR, Auth.js 5 with credentials and a JWT session,
// Better Auth with email and password, and iron-session. Each is set up by
// `vibegarden init`, so the garden is inside its dev server, on the app's
// own origin. The person, in their own browser (a Playwright context with
// the bubble on), opens the garden, then signs in on the app's own page,
// whose form signs in by a fetch and moves on with the app's router (no
// page loads again), and does nothing else. Recorded for each:
//
//   - the cookies that reach the garden on its own page's requests and the
//     bubble's (names, and which a script can't read)
//   - whether the sign-in was taken with no click, and how soon; where it
//     wasn't, the person loads the app's page again and it is waited for
//   - what the copy holds (names, HttpOnly kept), and that Member's
//     dashboard was opened, saying who is signed in
//   - the person signs out the same way: whether the copy goes
//
// --src <checkout> puts another checkout's vibegarden in the apps (an
// earlier commit, exported with git archive), with this one's packages, so
// before and after can be compared.
//
// Not in npm test: Next.js and the libraries come from the registry, once,
// into out/demo/inside-packages (no install scripts), or from
// VIBEGARDEN_INSIDE_PACKAGES. The Supabase app signs in against the
// corpus's stand-in (test/corpus/backends/supabase.mjs).
// Spec: docs/specs/2026-12-18-sign-in-that-holds-design.md (F3)
import { spawnSync } from "node:child_process";
import { access, cp, mkdir, mkdtemp, readFile, readdir, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "playwright";
import { init } from "../../src/init.mjs";
import { readPictures } from "../../src/pictures.mjs";
import { keptProcess } from "../../src/kept-process.mjs";
import { freePort } from "../../src/util.mjs";
import { insideEnv, placeCheckout } from "../corpus/inside.mjs";
import { supabaseStandIn } from "../corpus/backends/supabase.mjs";

const PACKAGES = ["next@15", "react@19", "react-dom@19", "typescript@5", "@types/react@19", "@types/node@22", "@supabase/ssr@0", "@supabase/supabase-js@2", "next-auth@beta", "better-auth@1", "iron-session@8"];
const EMAIL = "person@example.com", PASSWORD = "a-person-password-1";
const there = (path) => access(path).then(() => true, () => false);

const NEXT = {
  "app/layout.tsx": "export default function Layout({ children }: { children: React.ReactNode }) {\n  return (\n    <html>\n      <body>{children}</body>\n    </html>\n  );\n}\n",
  "app/page.tsx": 'export default function Home() { return <main><h1>Home</h1><a href="/dashboard">Dashboard</a> <a href="/login">Log in</a></main>; }\n',
  // A form that signs in by a fetch and moves on with the app's router:
  // nothing loads again, so the bubble isn't run again either
  "app/login/page.tsx": `"use client";
import { useRouter } from "next/navigation";
export default function Login() {
  const router = useRouter();
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const r = await fetch("/api/signin", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: f.get("email"), password: f.get("password") }) });
    if (r.ok) { router.push("/dashboard"); router.refresh(); }
  }
  return <main><h1>Log in</h1><form onSubmit={submit}><input name="email" type="email" /><input name="password" type="password" /><button>Log in</button></form></main>;
}
`,
  "app/signout.tsx": `"use client";
import { useRouter } from "next/navigation";
export function SignOut() {
  const router = useRouter();
  return <button id="signout" onClick={async () => { await fetch("/api/signout", { method: "POST" }); router.push("/"); router.refresh(); }}>Sign out</button>;
}
`,
  "tsconfig.json": JSON.stringify({ compilerOptions: { target: "ES2022", lib: ["dom", "esnext"], strict: false, module: "esnext", moduleResolution: "bundler", jsx: "preserve", noEmit: true, esModuleInterop: true, skipLibCheck: true, plugins: [{ name: "next" }], paths: { "@/*": ["./*"] } }, include: ["**/*.ts", "**/*.tsx"] }),
};
const dashboard = (imports, read) => `import { redirect } from "next/navigation";\nimport { SignOut } from "@/app/signout";\n${imports}\nexport const dynamic = "force-dynamic";\nexport default async function Dashboard() {\n  ${read}\n  if (!user) redirect("/login");\n  return <main><h1>Dashboard</h1><p>Signed in as {user.email}</p><SignOut /></main>;\n}\n`;
const route = (body) => `import { NextResponse } from "next/server";\n${body}\n`;
const pkg = (deps) => JSON.stringify({ name: "app", private: true, scripts: { dev: "next dev" }, dependencies: { next: "15", react: "19", "react-dom": "19", ...deps } });
const checkPassword = `if (email !== ${JSON.stringify(EMAIL)} || password !== ${JSON.stringify(PASSWORD)}) return NextResponse.json({ ok: false }, { status: 401 });`;

export const APPS = [
  {
    name: "supabase-ssr", stack: "Next.js 15, Supabase SSR: its session in cookies a script can read, read by the server",
    env: (sb) => ({ NEXT_PUBLIC_SUPABASE_URL: sb.url, NEXT_PUBLIC_SUPABASE_ANON_KEY: sb.anonKey }),
    files: {
      "package.json": pkg({ "@supabase/ssr": "0", "@supabase/supabase-js": "2" }),
      "lib/supabase.ts": 'import { createServerClient } from "@supabase/ssr";\nimport { cookies } from "next/headers";\nexport async function supabase() {\n  const store = await cookies();\n  return createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, { cookies: { getAll: () => store.getAll(), setAll: (list) => { try { list.forEach(({ name, value, options }) => store.set(name, value, options)); } catch {} } } });\n}\n',
      "app/api/signin/route.ts": route('import { supabase } from "@/lib/supabase";\nexport async function POST(req: Request) {\n  const { email, password } = await req.json();\n  const { error } = await (await supabase()).auth.signInWithPassword({ email, password });\n  return NextResponse.json({ ok: !error }, { status: error ? 401 : 200 });\n}'),
      "app/api/signout/route.ts": route('import { supabase } from "@/lib/supabase";\nexport async function POST() { await (await supabase()).auth.signOut(); return NextResponse.json({ ok: true }); }'),
      "app/dashboard/page.tsx": dashboard('import { supabase } from "@/lib/supabase";', "const { data: { user } } = await (await supabase()).auth.getUser();"),
    },
  },
  {
    name: "authjs", stack: "Next.js 15, Auth.js 5: credentials, a JWT session in an HttpOnly cookie",
    env: () => ({ AUTH_SECRET: "inside-sessions-not-a-secret-0123456789", AUTH_TRUST_HOST: "true" }),
    files: {
      "package.json": pkg({ "next-auth": "beta" }),
      "auth.ts": `import NextAuth from "next-auth";\nimport Credentials from "next-auth/providers/credentials";\nexport const { auth, handlers, signIn, signOut } = NextAuth({ session: { strategy: "jwt" }, providers: [Credentials({ credentials: { email: {}, password: {} }, authorize: async (c) => (c?.email === ${JSON.stringify(EMAIL)} && c?.password === ${JSON.stringify(PASSWORD)} ? { id: "1", email: String(c.email), name: "Person" } : null) })] });\n`,
      "app/api/auth/[...nextauth]/route.ts": 'import { handlers } from "@/auth";\nexport const { GET, POST } = handlers;\n',
      "app/api/signin/route.ts": route('import { signIn } from "@/auth";\nexport async function POST(req: Request) {\n  const { email, password } = await req.json();\n  try { await signIn("credentials", { email, password, redirect: false }); } catch { return NextResponse.json({ ok: false }, { status: 401 }); }\n  return NextResponse.json({ ok: true });\n}'),
      "app/api/signout/route.ts": route('import { signOut } from "@/auth";\nexport async function POST() { await signOut({ redirect: false }); return NextResponse.json({ ok: true }); }'),
      "app/dashboard/page.tsx": dashboard('import { auth } from "@/auth";', "const user = (await auth())?.user;"),
    },
  },
  {
    name: "better-auth", stack: "Next.js 15, Better Auth: email and password, its session token in an HttpOnly cookie",
    env: (_, url) => ({ BETTER_AUTH_SECRET: "inside-sessions-not-a-secret-0123456789", BETTER_AUTH_URL: url }),
    files: {
      "package.json": pkg({ "better-auth": "1" }),
      // Its database in memory, once a process: Next loads this module in
      // more than one bundle
      "lib/auth.ts": 'import { betterAuth } from "better-auth";\nimport { memoryAdapter } from "better-auth/adapters/memory";\nimport { nextCookies } from "better-auth/next-js";\nconst db = ((globalThis as any).__insideDb ??= { user: [], session: [], account: [], verification: [] });\nexport const auth = betterAuth({ database: memoryAdapter(db), emailAndPassword: { enabled: true }, plugins: [nextCookies()] });\n',
      "app/api/auth/[...all]/route.ts": 'import { auth } from "@/lib/auth";\nimport { toNextJsHandler } from "better-auth/next-js";\nexport const { GET, POST } = toNextJsHandler(auth);\n',
      // The person's account, made the first time they sign in
      "app/api/signin/route.ts": route(`import { headers } from "next/headers";\nimport { auth } from "@/lib/auth";\nexport async function POST(req: Request) {\n  const { email, password } = await req.json();\n  ${checkPassword}\n  const h = await headers();\n  try { await auth.api.signInEmail({ body: { email, password }, headers: h }); } catch { await auth.api.signUpEmail({ body: { email, password, name: "Person" }, headers: h }); }\n  return NextResponse.json({ ok: true });\n}`),
      "app/api/signout/route.ts": route('import { headers } from "next/headers";\nimport { auth } from "@/lib/auth";\nexport async function POST() { await auth.api.signOut({ headers: await headers() }); return NextResponse.json({ ok: true }); }'),
      "app/dashboard/page.tsx": dashboard('import { headers } from "next/headers";\nimport { auth } from "@/lib/auth";', "const user = (await auth.api.getSession({ headers: await headers() }))?.user;"),
    },
  },
  {
    name: "iron-session", stack: "Next.js 15, iron-session 8: a sealed HttpOnly cookie of the app's own",
    env: () => ({ SESSION_PASSWORD: "inside-sessions-not-a-secret-0123456789" }),
    files: {
      "package.json": pkg({ "iron-session": "8" }),
      "lib/session.ts": 'import { getIronSession } from "iron-session";\nimport { cookies } from "next/headers";\nexport async function session() { return getIronSession<{ email?: string }>(await cookies(), { password: process.env.SESSION_PASSWORD as string, cookieName: "acme_session", cookieOptions: { secure: false } }); }\n',
      "app/api/signin/route.ts": route(`import { session } from "@/lib/session";\nexport async function POST(req: Request) {\n  const { email, password } = await req.json();\n  ${checkPassword}\n  const s = await session();\n  s.email = email;\n  await s.save();\n  return NextResponse.json({ ok: true });\n}`),
      "app/api/signout/route.ts": route('import { session } from "@/lib/session";\nexport async function POST() { (await session()).destroy(); return NextResponse.json({ ok: true }); }'),
      "app/dashboard/page.tsx": dashboard('import { session } from "@/lib/session";', "const s = await session();\n  const user = s.email ? { email: s.email } : null;"),
    },
  },
];

async function packages() {
  const dir = resolve(process.env.VIBEGARDEN_INSIDE_PACKAGES ?? fileURLToPath(new URL("../../out/demo/inside-packages", import.meta.url)));
  if (!await there(join(dir, "node_modules/next"))) {
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, "package.json"), JSON.stringify({ name: "inside-packages", private: true }));
    console.log("Installing the test apps' libraries (once)…");
    const out = spawnSync("npm", ["install", "--ignore-scripts", "--no-audit", "--no-fund", ...PACKAGES], { cwd: dir, stdio: "inherit" });
    if (out.status !== 0) throw new Error(`npm install exited with ${out.status}`);
  }
  return realpath(join(dir, "node_modules"));
}

// The garden's snapshots, as the viewer reads them: the latest graph
function watch(url) {
  const state = { graph: null, stage: undefined, picturing: null }, stop = new AbortController();
  (async () => {
    const response = await fetch(`${url}/vibegarden/events`, { signal: stop.signal });
    const decoder = new TextDecoder();
    let buffer = "";
    for await (const chunk of response.body) {
      buffer += decoder.decode(chunk, { stream: true });
      for (let at; (at = buffer.indexOf("\n\n")) >= 0;) {
        const data = buffer.slice(0, at).split("\n").filter((l) => l.startsWith("data: ")).map((l) => l.slice(6)).join("\n");
        buffer = buffer.slice(at + 2);
        if (!data) continue;
        const s = JSON.parse(data);
        if (s.graph) state.graph = s.graph;
        if ("stage" in s) state.stage = s.stage;
        if ("picturing" in s) state.picturing = s.picturing;
      }
    }
  })().catch(() => {});
  return { state, close: () => stop.abort() };
}
const until = async (ms, test, every = 500) => { for (const end = Date.now() + ms; Date.now() < end; await delay(every)) { const v = await test(); if (v) return v; } return null; };
const member = (g) => g?.roles?.find((r) => r.kind !== "context" && r.name !== "guest") ?? null;
const visitorDone = (g) => ["done", "stopped"].includes(g?.roles?.find((r) => r.name === "guest")?.filling?.state);

// What the garden saved as the person's copy: { file, state }
async function savedCopy(home) {
  const root = join(home, ".vibegarden", ".sessions");
  for (const dir of await readdir(root).catch(() => [])) {
    if (dir.startsWith(".")) continue;
    for (const f of await readdir(join(root, dir)).catch(() => [])) if (f.endsWith(".borrowed")) {
      const file = join(root, dir, f.replace(/\.borrowed$/, ".json"));
      return { file, state: JSON.parse(await readFile(file, "utf8")) };
    }
  }
  return null;
}
async function pictures(home) {
  const root = join(home, ".vibegarden");
  for (const name of (await readdir(root).catch(() => [])).filter((n) => !n.startsWith("."))) {
    if (await there(join(root, name, "pictures.json"))) return [...(await readPictures(join(root, name))).values()];
  }
  return [];
}
async function signinLog(home) {
  const root = join(home, ".vibegarden");
  for (const name of (await readdir(root).catch(() => [])).filter((n) => !n.startsWith("."))) {
    const text = await readFile(join(root, name, "signin", "log.jsonl"), "utf8").catch(() => null);
    if (text) return text.split("\n").filter(Boolean).map((l) => JSON.parse(l));
  }
  return [];
}

// Another checkout as the app's vibegarden, as placeCheckout puts this one
async function placeFrom(src, at) {
  const pkg = JSON.parse(await readFile(join(src, "package.json"), "utf8"));
  await mkdir(at, { recursive: true });
  for (const entry of ["package.json", ...pkg.files]) await cp(join(src, entry), join(at, entry), { recursive: true });
  await symlink(fileURLToPath(new URL("../../node_modules", import.meta.url)), join(at, "node_modules"), "dir");
}

export async function tryApp(app, { modules, browser, src = null, waitMs = 60000 }) {
  const base = await realpath(await mkdtemp(join(dirname(modules), "inside-"))), dir = join(base, "app"), home = join(base, "home"), wrong = [], found = { stack: app.stack };
  let server = null, w = null, sb = null, context = null;
  try {
    for (const [file, text] of Object.entries({ ...NEXT, ...app.files })) { await mkdir(dirname(join(dir, file)), { recursive: true }); await writeFile(join(dir, file), text); }
    if (src) await placeFrom(src, join(dir, "node_modules", "vibegarden"));
    else await placeCheckout(join(dir, "node_modules", "vibegarden"));
    const { changed } = await init(["--no-open"], { cwd: dir, say: () => {}, run: async () => ({ code: 1 }), browser: async () => {}, sql: async () => {}, open: async () => false, running: async () => null, serves: async () => false });
    if (!changed.some((f) => /next\.config/.test(f))) wrong.push(`init didn't set up next.config: ${changed.join(", ")}`);
    if (!changed.some((f) => /layout\.tsx$/.test(f))) wrong.push("init didn't put the bubble in the layout");
    await mkdir(home);
    sb = app.name === "supabase-ssr" ? await supabaseStandIn({ people: [{ email: EMAIL, password: PASSWORD }] }) : null;
    const port = await freePort(), url = `http://127.0.0.1:${port}`;
    const env = { PATH: process.env.PATH, HOME: home, TMPDIR: process.env.TMPDIR ?? tmpdir(), NEXT_TELEMETRY_DISABLED: "1", ...insideEnv(), VIBEGARDEN_SKETCH: "0", ...app.env(sb, url) };
    server = keptProcess(join(modules, ".bin", "next"), ["dev", "-p", String(port), "-H", "127.0.0.1"], { cwd: dir, env, heard: true });
    let said = "";
    for (const s of [server.child.stdout, server.child.stderr]) s?.on("data", (c) => { said = (said + c).slice(-20000); });
    found.said = () => said;
    if (!await until(120000, () => fetch(`${url}/login`).then((r) => r.ok, () => false), 1000)) throw new Error(`Next didn't start: ${said.slice(-400)}`);
    // Every page compiled once, so the garden's deadlines aren't spent on it
    for (const p of ["/", "/dashboard", "/api/signin"]) await fetch(`${url}${p}`, { redirect: "manual" }).catch(() => {});

    // The person's own browser, with the bubble on (a driven browser has none)
    context = await browser.newContext();
    await context.addInitScript(() => localStorage.setItem("vibegarden:bubble", "show"));
    const reached = [];
    context.on("request", async (r) => {
      const u = new URL(r.url());
      if (!u.pathname.startsWith("/vibegarden")) return;
      const cookie = (await r.allHeaders().catch(() => ({}))).cookie ?? "";
      reached.push({ at: Date.now(), path: u.pathname.replace(/^\/vibegarden/, "") || "/", method: r.method(), names: cookie.split(/;\s*/).filter(Boolean).map((c) => c.split("=")[0]) });
    });
    const answers = [];
    context.on("response", async (r) => { if (r.url().includes("/vibegarden/signin/take")) answers.push({ at: Date.now(), ...(await r.json().catch(() => ({ status: r.status() }))) }); });
    context.on("requestfailed", (r) => { if (r.url().includes("/vibegarden/signin/take")) answers.push({ at: Date.now(), failed: r.failure()?.errorText ?? "failed" }); });

    // The garden first, as the person opens it; it grows until a visitor is
    // stopped at the dashboard and Member wants a sign-in
    const garden = await context.newPage();
    await garden.goto(`${url}/vibegarden/`);
    w = watch(url);
    // Visitor's pictures in (or stopped, on a busy machine) and a page to
    // judge a sign-in by: status.json names whose it would be
    const judging = async () => (await fetch(`${url}/vibegarden/status.json`).then((r) => r.json(), () => null))?.signin;
    // A visitor's pictures stopped (it took too long, on a busy machine):
    // Try again, as the person would press it, every half minute at most
    let retried = 0;
    const again = async () => {
      if (w.state.graph?.roles?.find((r) => r.name === "guest")?.filling?.state !== "stopped" || Date.now() - retried < 30000) return;
      retried = Date.now();
      await garden.evaluate(() => fetch(LIVE.mend.url + "retry", { method: "POST", headers: { "content-type": "application/json", [LIVE.mend.header]: LIVE.mend.token }, body: JSON.stringify({ role: "guest" }) })).catch(() => {});
    };
    if (!await until(300000, async () => { const ok = visitorDone(w.state.graph) && member(w.state.graph)?.signin === "none" && await judging(); if (!ok) await again(); return ok; })) throw new Error(`the garden didn't come to want Member's sign-in: stage ${JSON.stringify(w.state.stage ?? null)}, ${JSON.stringify((w.state.graph?.roles ?? []).map((r) => [r.name, r.signin, r.filling?.state, r.filling?.why]))}`);
    found.member = member(w.state.graph).name;

    // Signed in on the app's own page, in a tab of its own; nothing loads again
    const tab = await context.newPage();
    await tab.goto(`${url}/login`);
    await tab.fill("input[name=email]", EMAIL);
    await tab.fill("input[name=password]", PASSWORD);
    const signedAt = Date.now();
    await tab.click("button");
    await tab.waitForURL(/\/dashboard/, { timeout: 60000 });
    const jar = await context.cookies(url);
    found.held = jar.map((c) => `${c.name}${c.httpOnly ? " (HttpOnly)" : ""}`);
    const taken = () => { const m = member(w.state.graph); return m?.borrowed && m.signin === "ok"; };
    let in_ = await until(waitMs, taken);
    found.taken = in_ ? `with no click, ${Math.round((Date.now() - signedAt) / 1000)} s after signing in` : null;
    if (!in_) {
      // Not taken: the person opens a page of the app again, as they would
      await tab.reload();
      in_ = await until(waitMs, taken);
      found.taken = in_ ? "only once a page of the app loaded again" : "not taken";
    }
    found.answers = Object.entries(answers.filter((a) => a.at >= signedAt).map(({ at, ...a }) => JSON.stringify(a)).reduce((n, a) => ({ ...n, [a]: (n[a] ?? 0) + 1 }), {})).map(([a, n]) => `${a} ×${n}`);
    found.byPage = answers.some((a) => a.took && a.at >= signedAt) ? "a take its page or the bubble sent" : in_ ? "the garden, from a request's cookies" : null;
    const copy = await savedCopy(home);
    found.copy = copy ? copy.state.cookies.map((c) => `${c.name}${c.httpOnly ? " (HttpOnly)" : ""}`) : [];
    if (copy && /refresh_token\\?":\\?"[^"\\]/.test(JSON.stringify(copy.state))) wrong.push("the copy holds a refresh token");
    for (const c of jar.filter((c) => c.httpOnly)) if (copy && !copy.state.cookies.some((k) => k.name === c.name && k.httpOnly)) wrong.push(`${c.name} is HttpOnly in the person's browser and not in the copy`);
    // Member's dashboard opened, saying who is signed in
    const dash = in_ ? await until(waitMs, async () => (await pictures(home)).find((p) => p.role === found.member && p.path === "/dashboard" && p.status === "captured")) : null;
    found.dashboard = dash ? `${dash.status}${dash.heading ? `: ${dash.heading}` : ""}` : "not opened";
    if (!in_) wrong.push("the sign-in wasn't taken");
    else if (!dash) wrong.push("Member's dashboard wasn't opened");

    // What reached the garden, by the request
    const by = (test) => [...new Set(reached.filter(test).flatMap((r) => r.names))];
    found.reached = {
      page: by((r) => r.path === "/" && r.at >= signedAt), take: by((r) => r.path === "/signin/take" && r.at >= signedAt), status: by((r) => r.path === "/status.json" && r.at >= signedAt),
      bubble: by((r) => r.path === "/bubble.js" && r.at >= signedAt), heard: by((r) => r.path === "/signin/heard" && r.at >= signedAt),
      requests: Object.entries(reached.filter((r) => r.at >= signedAt).reduce((n, r) => ({ ...n, [r.path]: (n[r.path] ?? 0) + 1 }), {})).map(([p, n]) => `${p} ${n}`),
    };

    // Signed out the same way, with nothing loading again
    if (in_) {
      const outAt = Date.now();
      await tab.click("#signout");
      await tab.waitForURL((u) => u.pathname === "/", { timeout: 30000 }).catch(() => {});
      found.heldAfter = (await context.cookies(url)).map((c) => `${c.name}${c.httpOnly ? " (HttpOnly)" : ""}`);
      let gone = await until(waitMs, () => !member(w.state.graph)?.borrowed);
      found.signedOut = gone ? `the copy went, ${Math.round((Date.now() - outAt) / 1000)} s after` : null;
      if (!gone) {
        await tab.reload();
        gone = await until(waitMs, () => !member(w.state.graph)?.borrowed);
        found.signedOut = gone ? "the copy went only once a page of the app loaded again" : "the copy stayed";
      }
      if (!gone) wrong.push("the copy stayed after the person signed out");
    }
    found.log = (await signinLog(home)).filter((r) => r.way === "browser").map((r) => `${r.outcome}: ${r.why ?? ""}${r.n > 1 ? ` (×${r.n})` : ""}`);
    return { wrong, found };
  } catch (error) {
    wrong.push(String(error.message ?? error).split("\n")[0]);
    return { wrong, found };
  } finally {
    w?.close();
    await context?.close().catch(() => {});
    server?.end();
    await Promise.race([server?.exited, delay(5000)]);
    sb?.close();
    await rm(base, { recursive: true, force: true, maxRetries: 5 }).catch(() => {});
  }
}

if (process.argv[1] && await realpath(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2), at = args.indexOf("--src"), src = at >= 0 ? resolve(args[at + 1]) : null;
  const named = args.filter((a, i) => !a.startsWith("--") && (at < 0 || i !== at + 1));
  const json = args.includes("--json");
  const apps = named.length ? APPS.filter((a) => named.includes(a.name)) : APPS;
  const modules = await packages(), browser = await chromium.launch();
  let failed = 0;
  const all = [];
  for (const app of apps) {
    const t = Date.now(), { wrong, found } = await tryApp(app, { modules, browser, src });
    if (wrong.length) failed++;
    all.push({ app: app.name, wrong, ...found, said: undefined });
    console.log(`${wrong.length ? "✖" : "✔"} ${app.name} (${Math.round((Date.now() - t) / 1000)} s): ${app.stack}`);
    for (const [k, v] of Object.entries(found)) if (!["stack", "said"].includes(k)) console.log(`    ${k}: ${typeof v === "string" ? v : JSON.stringify(v)}`);
    for (const x of wrong) console.log(`    ✖ ${x}`);
    if (wrong.length && process.env.VIBEGARDEN_SAY) console.log(found.said?.().slice(-3000));
  }
  await browser.close();
  if (json) console.log(JSON.stringify(all, null, 2));
  console.log(`\n${apps.length - failed} of ${apps.length} apps as expected`);
  process.exit(failed ? 1 : 0);
}
