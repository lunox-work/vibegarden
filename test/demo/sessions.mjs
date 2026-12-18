// node test/demo/sessions.mjs [app…]: a copy of the app (src/demo/copy.mjs)
// for small Next.js apps whose server keeps the session in a cookie it signs
// or seals itself, with no database: Auth.js 5 and NextAuth 4 with JWT
// sessions, iron-session, a jose token of the app's own, and Clerk. Each is
// started as the garden starts a copy, and must send a visitor to sign in,
// open the dashboard for Member with the cookies the copy makes, as the
// made-up person, and never be given the app's own .env.
//
// Not in npm test: Next.js and the sign-in libraries come from the registry,
// once, into out/demo/session-packages/<set> (no install scripts), or from
// VIBEGARDEN_SESSION_PACKAGES, a folder with a folder of each set.
// Spec: docs/specs/2026-12-18-sign-in-that-holds-design.md (E6)
import { spawnSync } from "node:child_process";
import { access, mkdir, realpath, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { tryCopy } from "./database.mjs";

const BASE = ["next@15", "react@19", "react-dom@19", "typescript@5", "@types/react@19", "@types/node@22"];
// Auth.js 4 and 5 can't share a folder
const SETS = { v5: [...BASE, "next-auth@beta", "@clerk/nextjs@6", "iron-session@8", "jose@6"], v4: [...BASE, "next-auth@4"] };
const there = (path) => access(path).then(() => true, () => false);

// The person's own settings: never to reach a copy
// Settings named so that only reading the code says they are secrets
const ENV = "AUTH_SECRET=not-for-the-copy\nCOOKIE_PW=not-for-the-copy-not-for-the-copy-0000\nAPP_SIGNING=not-for-the-copy\nCLERK_SECRET_KEY=sk_test_not-for-the-copy\n";
const NEXT = {
  "app/layout.tsx": "export default function Layout({ children }: { children: React.ReactNode }) { return <html><body>{children}</body></html>; }\n",
  "app/page.tsx": 'export default function Home() { return <main><h1>Home</h1><a href="/dashboard">Dashboard</a></main>; }\n',
  "app/login/page.tsx": 'export default function Login() { return <main><h1>Log in</h1><form><input type="email" /><input type="password" /></form></main>; }\n',
  "tsconfig.json": JSON.stringify({ compilerOptions: { target: "ES2022", lib: ["dom", "esnext"], strict: false, module: "esnext", moduleResolution: "bundler", jsx: "preserve", noEmit: true, esModuleInterop: true, skipLibCheck: true, plugins: [{ name: "next" }], paths: { "@/*": ["./*"] } }, include: ["**/*.ts", "**/*.tsx"] }),
  ".env": ENV,
};
const dashboard = (who) => `import { redirect } from "next/navigation";\n${who.imports}\nexport default async function Dashboard() {\n  ${who.read}\n  if (!user) redirect("/login");\n  return <main><h1>Dashboard</h1><p>Signed in as {user.email}</p></main>;\n}\n`;
const pkg = (deps) => ({ name: "app", private: true, scripts: { dev: "next dev" }, dependencies: { next: "15", react: "19", "react-dom": "19", ...deps } });

export const APPS = [
  {
    name: "authjs-jwt", set: "v5", stack: "Next.js 15, Auth.js 5 with no adapter: its session a sealed token",
    files: {
      ...NEXT, "package.json": pkg({ "next-auth": "beta" }),
      // A cookie of its own name, which seals it
      "auth.ts": 'import NextAuth from "next-auth";\nimport GitHub from "next-auth/providers/github";\nexport const { auth, handlers } = NextAuth({ providers: [GitHub], cookies: { sessionToken: { name: "acme.session" } } });\n',
      "app/dashboard/page.tsx": dashboard({ imports: 'import { auth } from "@/auth";', read: "const user = (await auth())?.user;" }),
    },
  },
  {
    name: "nextauth4-jwt", set: "v4", stack: "Next.js 15, NextAuth 4 with no adapter: getServerSession",
    files: {
      ...NEXT, "package.json": pkg({ "next-auth": "4" }),
      "lib/auth.ts": 'import type { NextAuthOptions } from "next-auth";\nimport GitHub from "next-auth/providers/github";\nexport const authOptions: NextAuthOptions = { providers: [GitHub({ clientId: process.env.GITHUB_ID!, clientSecret: process.env.GITHUB_SECRET! })] };\n',
      "app/dashboard/page.tsx": dashboard({ imports: 'import { getServerSession } from "next-auth";\nimport { authOptions } from "@/lib/auth";', read: "const user = (await getServerSession(authOptions))?.user;" }),
    },
  },
  {
    name: "iron-session", set: "v5", stack: "Next.js 15, iron-session 8: a sealed cookie named in its options",
    files: {
      ...NEXT, "package.json": pkg({ "iron-session": "8" }),
      "lib/session.ts": 'import { getIronSession } from "iron-session";\nimport { cookies } from "next/headers";\nconst SESSION_COOKIE = "acme_session";\nexport type SessionData = { userId?: string; email?: string; isLoggedIn: boolean };\nexport const sessionOptions = { password: process.env.COOKIE_PW as string, cookieName: SESSION_COOKIE };\nexport async function getSession() { return getIronSession<SessionData>(await cookies(), sessionOptions); }\n',
      "app/dashboard/page.tsx": dashboard({ imports: 'import { getSession } from "@/lib/session";', read: "const session = await getSession();\n  const user = session.isLoggedIn ? session : null;" }),
    },
  },
  {
    name: "jose-cookie", set: "v5", stack: "Next.js 15, a token the app signs with jose (HS256) in a cookie of its own",
    files: {
      ...NEXT, "package.json": pkg({ jose: "6" }),
      "lib/session.ts": 'import { jwtVerify } from "jose";\nimport { cookies } from "next/headers";\nconst key = new TextEncoder().encode(process.env.APP_SIGNING);\nexport async function getUser() {\n  const token = (await cookies()).get("token")?.value;\n  if (!token) return null;\n  try { const { payload } = await jwtVerify(token, key, { algorithms: ["HS256"] }); return payload as { email: string }; } catch { return null; }\n}\n',
      "app/dashboard/page.tsx": dashboard({ imports: 'import { getUser } from "@/lib/session";', read: "const user = await getUser();" }),
    },
  },
  {
    name: "clerk", set: "v5", stack: "Next.js 15, Clerk 6: clerkMiddleware protecting the dashboard, currentUser on it",
    files: {
      ...NEXT, "package.json": pkg({ "@clerk/nextjs": "6" }),
      // As a clone has it: the keys named, with no value of the person's
      ".env.example": "NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=\nCLERK_SECRET_KEY=\n",
      "app/layout.tsx": 'import { ClerkProvider } from "@clerk/nextjs";\nexport default function Layout({ children }: { children: React.ReactNode }) { return <ClerkProvider><html><body>{children}</body></html></ClerkProvider>; }\n',
      "middleware.ts": 'import { clerkMiddleware, createRouteMatcher } from "@clerk/nextjs/server";\nconst isPrivate = createRouteMatcher(["/dashboard(.*)"]);\nexport default clerkMiddleware(async (auth, req) => { if (isPrivate(req)) await auth.protect(); });\nexport const config = { matcher: ["/((?!_next|[^?]*\\\\.(?:html?|css|js|png|svg|ico)).*)", "/(api|trpc)(.*)"] };\n',
      "app/dashboard/page.tsx": dashboard({ imports: 'import { currentUser } from "@clerk/nextjs/server";', read: "const found = await currentUser();\n  const user = found ? { email: found.primaryEmailAddress?.emailAddress } : null;" }),
    },
    // Clerk sends a visitor to its own sign-in page, or answers 404
    visitor: (response) => response.status === 404 || (response.status >= 300 && response.status < 400),
  },
].map((app) => ({ ...app, database: false }));

async function packages(set) {
  const dir = resolve(process.env.VIBEGARDEN_SESSION_PACKAGES ? join(process.env.VIBEGARDEN_SESSION_PACKAGES, set) : fileURLToPath(new URL(`../../out/demo/session-packages/${set}`, import.meta.url)));
  if (!await there(join(dir, "node_modules/next"))) {
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, "package.json"), JSON.stringify({ name: "session-packages", private: true }));
    console.log(`Installing the test apps' libraries (${set}, once)…`);
    const out = spawnSync("npm", ["install", "--ignore-scripts", "--no-audit", "--no-fund", ...SETS[set]], { cwd: dir, stdio: "inherit" });
    if (out.status !== 0) throw new Error(`npm install exited with ${out.status}`);
  }
  return realpath(join(dir, "node_modules"));
}

if (process.argv[1] && await realpath(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const named = process.argv.slice(2);
  const apps = named.length ? APPS.filter((a) => named.includes(a.name)) : APPS;
  let failed = 0;
  for (const app of apps) {
    const t = Date.now(), got = await tryCopy(app, { modules: await packages(app.set) }).catch((error) => ({ wrong: [error.message.split("\n").slice(0, 3).join(" ")] }));
    if (got.wrong.length) failed++;
    console.log(`${got.wrong.length ? "✖" : "✔"} ${app.name} (${((Date.now() - t) / 1000).toFixed(0)} s)`);
    for (const w of got.wrong) console.log(`    ${w}`);
  }
  console.log(`\n${apps.length - failed} of ${apps.length} apps as expected`);
  process.exit(failed ? 1 : 0);
}
