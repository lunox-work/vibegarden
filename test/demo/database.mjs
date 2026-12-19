// node test/demo/database.mjs [app…]: a copy of the app (src/demo/copy.mjs)
// on a database of its own (src/demo/database.mjs), for small Next.js apps
// whose server looks the person up in their own Postgres: one with Auth.js
// and Prisma, one with Better Auth and Drizzle. Each is started as the garden
// starts a copy, and must send a visitor to sign in, open the dashboard for
// Member with the cookie the copy makes, as the person its database holds,
// and never be given the app's own .env.
//
// Not in npm test: Next.js, Prisma, Drizzle and the sign-in libraries come
// from the registry, once, into out/demo/database-packages (with their
// install scripts, which fetch Prisma's engines), or from
// VIBEGARDEN_DATABASE_PACKAGES, a folder that has them already.
// Spec: docs/specs/2026-12-18-sign-in-that-holds-design.md (D2)
import { spawnSync } from "node:child_process";
import { access, mkdir, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { DEMO_EMAIL, demoWho } from "../../src/demo/account.mjs";
import { startCopy } from "../../src/demo/copy.mjs";
import { readDemo } from "../../src/demo/read.mjs";
import { appContext, walk } from "../../src/routes/files.mjs";
import { isSource } from "../../src/source-files.mjs";

const PACKAGES = ["next@15", "react@19", "react-dom@19", "next-auth@beta", "@auth/prisma-adapter", "prisma@6", "@prisma/client@6", "better-auth@1", "drizzle-orm@0.45", "drizzle-kit@0.31", "pg@8", "typescript@5", "@types/react@19", "@types/node@22"];
// The person's own settings: never to reach a copy
const ENV = "DATABASE_URL=postgresql://someone:not-for-the-copy@db.example.test:5432/real\nAUTH_SECRET=not-for-the-copy\nBETTER_AUTH_SECRET=not-for-the-copy\n";
const there = (path) => access(path).then(() => true, () => false);

const NEXT = {
  "app/layout.tsx": "export default function Layout({ children }: { children: React.ReactNode }) { return <html><body>{children}</body></html>; }\n",
  "app/page.tsx": 'export default function Home() { return <main><h1>Home</h1><a href="/dashboard">Dashboard</a></main>; }\n',
  "app/login/page.tsx": 'export default function Login() { return <main><h1>Log in</h1><form><input type="email" /><input type="password" /></form></main>; }\n',
  "tsconfig.json": JSON.stringify({ compilerOptions: { target: "ES2022", lib: ["dom", "esnext"], strict: false, module: "esnext", moduleResolution: "bundler", jsx: "preserve", noEmit: true, esModuleInterop: true, skipLibCheck: true, plugins: [{ name: "next" }], paths: { "@/*": ["./*"] } }, include: ["**/*.ts", "**/*.tsx"] }),
  ".env": ENV,
};
const dashboard = (who) => `import { redirect } from "next/navigation";\n${who.imports}\nexport default async function Dashboard() {\n  ${who.read}\n  if (!user) redirect("/login");\n  return <main><h1>Dashboard</h1><p>Signed in as {user.email}, {user.role}</p></main>;\n}\n`;

export const APPS = [
  {
    name: "authjs-prisma", stack: "Next.js 15, Auth.js 5 with Prisma's adapter, its tables pushed by Prisma",
    files: {
      ...NEXT,
      "package.json": { name: "app", private: true, scripts: { dev: "next dev" }, dependencies: { next: "15", react: "19", "react-dom": "19", "next-auth": "beta", "@auth/prisma-adapter": "2", "@prisma/client": "6" }, devDependencies: { prisma: "6" } },
      "prisma/schema.prisma": `datasource db {
  provider = "postgresql"
  url      = env("DATABASE_URL")
}
generator client {
  provider = "prisma-client-js"
}
model User {
  id            String    @id @default(cuid())
  name          String?
  email         String    @unique
  emailVerified DateTime?
  image         String?
  role          String    @default("member")
  accounts      Account[]
  sessions      Session[]
}
model Account {
  userId            String
  type              String
  provider          String
  providerAccountId String
  refresh_token     String?
  access_token      String?
  expires_at        Int?
  token_type        String?
  scope             String?
  id_token          String?
  session_state     String?
  user              User @relation(fields: [userId], references: [id], onDelete: Cascade)
  @@id([provider, providerAccountId])
}
model Session {
  sessionToken String   @unique
  userId       String
  expires      DateTime
  user         User     @relation(fields: [userId], references: [id], onDelete: Cascade)
}
model VerificationToken {
  identifier String
  token      String
  expires    DateTime
  @@id([identifier, token])
}
`,
      "auth.ts": 'import NextAuth from "next-auth";\nimport GitHub from "next-auth/providers/github";\nimport { PrismaAdapter } from "@auth/prisma-adapter";\nimport { PrismaClient } from "@prisma/client";\nconst prisma = new PrismaClient();\nexport const { auth, handlers } = NextAuth({ adapter: PrismaAdapter(prisma), providers: [GitHub], callbacks: { session: ({ session, user }) => ({ ...session, user: { ...session.user, role: (user as { role?: string }).role } }) } });\n',
      "app/dashboard/page.tsx": dashboard({ imports: 'import { auth } from "@/auth";', read: "const user = (await auth())?.user as { email: string; role: string } | undefined;" }),
    },
    prepare: [["prisma", "generate"]],
  },
  {
    name: "better-auth-drizzle", stack: "Next.js 15, Better Auth with Drizzle on node-postgres, its tables pushed by drizzle-kit",
    files: {
      ...NEXT,
      "package.json": { name: "app", private: true, scripts: { dev: "next dev" }, dependencies: { next: "15", react: "19", "react-dom": "19", "better-auth": "1", "drizzle-orm": "0.45", pg: "8" }, devDependencies: { "drizzle-kit": "0.31" } },
      "drizzle.config.ts": 'import { defineConfig } from "drizzle-kit";\nexport default defineConfig({ dialect: "postgresql", schema: "./db/schema.ts", dbCredentials: { url: process.env.DATABASE_URL! } });\n',
      "db/schema.ts": `import { boolean, pgTable, text, timestamp } from "drizzle-orm/pg-core";
export const user = pgTable("user", { id: text("id").primaryKey(), name: text("name").notNull(), email: text("email").notNull().unique(), emailVerified: boolean("email_verified").notNull(), image: text("image"), role: text("role").default("member"), createdAt: timestamp("created_at").notNull(), updatedAt: timestamp("updated_at").notNull() });
export const session = pgTable("session", { id: text("id").primaryKey(), expiresAt: timestamp("expires_at").notNull(), token: text("token").notNull().unique(), createdAt: timestamp("created_at").notNull(), updatedAt: timestamp("updated_at").notNull(), ipAddress: text("ip_address"), userAgent: text("user_agent"), userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }) });
export const account = pgTable("account", { id: text("id").primaryKey(), accountId: text("account_id").notNull(), providerId: text("provider_id").notNull(), userId: text("user_id").notNull().references(() => user.id), accessToken: text("access_token"), refreshToken: text("refresh_token"), idToken: text("id_token"), accessTokenExpiresAt: timestamp("access_token_expires_at"), refreshTokenExpiresAt: timestamp("refresh_token_expires_at"), scope: text("scope"), password: text("password"), createdAt: timestamp("created_at").notNull(), updatedAt: timestamp("updated_at").notNull() });
export const verification = pgTable("verification", { id: text("id").primaryKey(), identifier: text("identifier").notNull(), value: text("value").notNull(), expiresAt: timestamp("expires_at").notNull(), createdAt: timestamp("created_at"), updatedAt: timestamp("updated_at") });
`,
      "lib/auth.ts": 'import { betterAuth } from "better-auth";\nimport { drizzleAdapter } from "better-auth/adapters/drizzle";\nimport { drizzle } from "drizzle-orm/node-postgres";\nimport { Pool } from "pg";\nimport * as schema from "../db/schema";\nconst db = drizzle(new Pool({ connectionString: process.env.DATABASE_URL }), { schema });\nexport const auth = betterAuth({ database: drizzleAdapter(db, { provider: "pg", schema }), emailAndPassword: { enabled: true }, user: { additionalFields: { role: { type: "string" } } } });\n',
      "app/dashboard/page.tsx": dashboard({ imports: 'import { headers } from "next/headers";\nimport { auth } from "@/lib/auth";', read: "const user = (await auth.api.getSession({ headers: await headers() }))?.user as { email: string; role: string } | undefined;" }),
    },
  },
];

async function packages() {
  const dir = resolve(process.env.VIBEGARDEN_DATABASE_PACKAGES ?? fileURLToPath(new URL("../../out/demo/database-packages", import.meta.url)));
  if (!await there(join(dir, "node_modules/next")) || !await there(join(dir, "node_modules/typescript"))) {
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, "package.json"), JSON.stringify({ name: "database-packages", private: true }));
    console.log("Installing the test apps' libraries (once)…");
    const out = spawnSync("npm", ["install", "--no-audit", "--no-fund", ...PACKAGES], { cwd: dir, stdio: "inherit" });
    if (out.status !== 0) throw new Error(`npm install exited with ${out.status}`);
  }
  return realpath(join(dir, "node_modules"));
}

// One app's copy: { wrong, said }. app.database: false where it has none
// to make; app.visitor(response): true where a visitor was kept out, for a
// library that keeps one out its own way
export async function tryCopy(app, { modules }) {
  const base = await realpath(await mkdtemp(join(tmpdir(), "vibegarden-copy-db-"))), repo = join(base, app.name), wrong = [];
  let copy = null;
  try {
    for (const [file, text] of Object.entries(app.files)) {
      await mkdir(dirname(join(repo, file)), { recursive: true });
      await writeFile(join(repo, file), typeof text === "string" ? text : JSON.stringify(text, null, 2));
    }
    await symlink(modules, join(repo, "node_modules"));
    // What the person has done in their own app already (prisma generate)
    for (const [bin, ...args] of app.prepare ?? []) {
      const ran = spawnSync(join(modules, ".bin", bin), args, { cwd: repo, encoding: "utf8", env: { PATH: process.env.PATH, HOME: process.env.HOME } });
      if (ran.status !== 0) throw new Error(`${bin} ${args.join(" ")}: ${ran.stderr || ran.stdout}`);
    }
    const files = await walk(repo), ctx = appContext(repo, files), sources = files.filter(isSource), journeys = ["guest", "member"];
    const demo = await readDemo(ctx, sources);
    copy = await startCopy({ repo, out: join(base, "out"), ctx, sources, demo, journeys });
    if (!copy.database && app.database !== false) wrong.push(`no database of its own: ${copy.noDatabase ?? "none was made"}`);
    const visitor = await fetch(`${copy.url}/dashboard`, { redirect: "manual" });
    const sent = app.visitor?.(visitor) || (visitor.status >= 300 && visitor.status < 400 && /\/login/.test(visitor.headers.get("location") ?? "")) || (await visitor.text()).includes("NEXT_REDIRECT");
    if (!sent) wrong.push(`a visitor wasn't sent to sign in: HTTP ${visitor.status}`);
    const cookie = copy.cookiesFor(demoWho("member", journeys, demo.shapes)).map((c) => `${c.name}=${c.value}`).join("; ");
    // React keeps the words it was given apart with comments
    const member = await fetch(`${copy.url}/dashboard`, { redirect: "manual", headers: { cookie } }), page = (await member.text()).replaceAll("<!-- -->", "");
    if (member.status !== 200 || !page.includes(`Signed in as ${DEMO_EMAIL}`)) wrong.push(`Member didn't get in: HTTP ${member.status} ${member.headers.get("location") ?? ""} ${(/"message":"([^"]{0,300})/.exec(page)?.[1] ?? page.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").slice(0, 200))}`);
    if (/not-for-the-copy/.test(page)) wrong.push("the app's own .env reached the copy");
    return { wrong, said: copy.database ?? copy.noDatabase };
  } finally {
    await copy?.close();
    await rm(base, { recursive: true, force: true });
  }
}

if (process.argv[1] && await realpath(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const named = process.argv.slice(2), modules = await packages();
  const apps = named.length ? APPS.filter((a) => named.includes(a.name)) : APPS;
  let failed = 0;
  for (const app of apps) {
    const t = Date.now(), got = await tryCopy(app, { modules }).catch((error) => ({ wrong: [error.message.split("\n").slice(0, 3).join(" ")] }));
    if (got.wrong.length) failed++;
    console.log(`${got.wrong.length ? "✖" : "✔"} ${app.name} (${((Date.now() - t) / 1000).toFixed(0)} s${got.said ? `; ${got.said}` : ""})`);
    for (const w of got.wrong) console.log(`    ${w}`);
  }
  console.log(`\n${apps.length - failed} of ${apps.length} apps as expected`);
  process.exit(failed ? 1 : 0);
}
