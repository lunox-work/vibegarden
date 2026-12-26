// What a change's code does already, or did, by some other way is no news:
// told from commits in a real repository.
// docs/specs/2026-12-23-backend-changes-design.md
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { promisify } from "node:util";
import { createRules } from "../src/change-code.mjs";
import { servesActions } from "../src/parse-code.mjs";
import { scanRepository } from "../src/scan.mjs";

const exec = promisify(execFile);
const FILES = {
  "package.json": JSON.stringify({ name: "app", dependencies: { next: "^16.0.0", react: "^19.0.0" } }),
  "app/layout.tsx": "export default function Layout({ children }) { return <html><body>{children}</body></html>; }\n",
  "app/page.tsx": 'import { archiveNote } from "@/app/actions/notes";\nimport { Sign } from "@/components/sign";\nexport default function Home() { return <form action={archiveNote}><Sign /></form>; }\n',
  "app/actions/notes.ts": '"use server";\nimport { db } from "@/lib/db";\nexport async function archiveNote(id) { await db.note.update({ where: { id }, data: { archived: true } }); }\n',
  "app/api/todos/route.ts": 'import { db } from "@/lib/db";\nexport async function GET() { await db.query("CREATE TABLE IF NOT EXISTS todos (id serial PRIMARY KEY, title text)"); return Response.json(await db.query("SELECT * FROM todos")); }\n',
  "components/sign.tsx": '"use client";\nimport { toast } from "sonner";\nexport function Sign() { const send = (e) => { if (!e.target.email.value) { toast.error("Email is required"); return; } }; return <form onSubmit={send}><input name="email" /></form>; }\n',
  "messages/en.json": '{ "sign": { "emailRequired": "Email is required" } }\n',
  "lib/db.ts": "export const db = open();\n",
  "prisma/schema.prisma": 'datasource db {\n  provider = "postgresql"\n  url      = env("DATABASE_URL")\n}\nmodel Note {\n  id       String  @id\n  archived Boolean @default(false)\n}\n',
  "tsconfig.json": JSON.stringify({ compilerOptions: { paths: { "@/*": ["./*"] } } }),
};

test("the same result by another way, another name or another file is not said to be new or gone", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "vibegarden-same-end-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const git = async (...args) => (await exec("git", ["-C", root, ...args], { env: { ...process.env, GIT_CONFIG_NOSYSTEM: "1", HOME: root } })).stdout.trim();
  await git("init", "-q", "-b", "main");
  await git("config", "user.name", "Sam Lee");
  await git("config", "user.email", "sam@example.com");
  const commit = async (changes) => {
    for (const [path, text] of Object.entries(changes)) { await mkdir(dirname(join(root, path)), { recursive: true }); await writeFile(join(root, path), text); }
    await git("add", "-A");
    await git("commit", "-q", "-m", "change");
    return { id: await git("rev-parse", "HEAD"), files: Object.keys(changes).map((path) => ({ path })) };
  };
  let last = await commit(FILES);
  const made = [];
  const change = async (name, changes) => { const entry = await commit(changes); made.push([name, entry, last.id]); last = entry; };
  await change("renamed", { "app/actions/notes.ts": FILES["app/actions/notes.ts"].replace("archiveNote", "archiveOneNote"), "app/page.tsx": FILES["app/page.tsx"].replaceAll("archiveNote", "archiveOneNote") });
  await change("translated", { "components/sign.tsx": FILES["components/sign.tsx"].replace('import { toast }', 'import { useTranslations } from "next-intl";\nimport { toast }').replace("const send", 'const t = useTranslations("sign"); const send').replace('"Email is required"', 't("emailRequired")') });
  await change("setting", { "lib/db.ts": "export const db = open(process.env.DATABASE_URL);\n" });
  await change("table", { "migrations/0001_todos.sql": "CREATE TABLE todos (id serial PRIMARY KEY, title text);\n" });
  const effect = (does) => `"use client";\nimport { useEffect } from "react";\nimport { useRouter } from "next/navigation";\nexport function NAME() { const router = useRouter(); useEffect(() => { ${does} }, []); return <p>Hi</p>; }\n`, part = (name, does) => effect(does).replace("NAME", name);
  last = await commit({ "components/one.tsx": part("One", 'router.push("/start");'), "components/two.tsx": part("Two", ""), "app/page.tsx": FILES["app/page.tsx"].replaceAll("archiveNote", "archiveOneNote").replace("<Sign />", "<Sign /><One /><Two />").replace("import { Sign", 'import { One } from "@/components/one";\nimport { Two } from "@/components/two";\nimport { Sign') });
  await change("moved", { "components/one.tsx": part("One", ""), "components/two.tsx": part("Two", 'router.push("/start");') });
  await change("sent", { "components/two.tsx": part("Two", 'router.push("/finish");') });
  // Asked of the app's own address before, and done by the action itself now
  const save = (body) => `"use server";\nimport { db } from "@/lib/db";\nexport async function saveOrder(order) { ${body} }\n`;
  last = await commit({ "app/api/orders/route.ts": 'import { db } from "@/lib/db";\nexport async function POST(req) { const { total } = await req.json(); return Response.json(await db.order.create({ data: { total } })); }\n', "app/actions/orders.ts": save('await fetch("/api/orders", { method: "POST", body: JSON.stringify(order) });') });
  await change("direct", { "app/actions/orders.ts": save("await db.order.create({ data: { total: order.total } });") });
  const scan = await scanRepository(root), kept = new Map();
  const rules = createRules({ repo: root, out: root, store: { key: (...p) => JSON.stringify(p), rules: (k) => kept.get(k), setRules: async (k, list) => { kept.set(k, list); } }, scan: () => scan });
  const said = {};
  for (const [name, entry, before] of made) said[name] = (await rules.between(entry, [{ rev: before, key: before }, { rev: entry.id, key: entry.id }])).map((l) => `${l.name}${l.after === null ? "" : `: ${l.before} → ${l.after}`}`);
  assert.ok(!said.renamed.some((l) => /new|removed/.test(l)), said.renamed.join("\n"));
  assert.ok(!said.translated.some((l) => /no longer|can now/.test(l)), said.translated.join("\n"));
  assert.ok(!said.setting.some((l) => /New setting/.test(l)), said.setting.join("\n"));
  assert.ok(!said.moved.some((l) => /opening/.test(l)), said.moved.join("\n"));
  assert.deepEqual(said.sent, ["Two leads to: /start → /finish"]);
  assert.ok(!said.direct.some((l) => /also|can now|no longer/.test(l)), said.direct.join("\n"));
  assert.deepEqual(said.table, ["Todos: now set up by a migration"]);
});

test("whether a file is one of server actions is read at once, however much of it is commented out", () => {
  assert.equal(servesActions('// notes\n/* more */\n"use server";\nexport async function a() {}'), true);
  assert.equal(servesActions("export const a = 1;\n\"use server\";"), false);
  const from = performance.now();
  assert.equal(servesActions(`${"// const a = 1;\n".repeat(4000)}export {};`), false);
  assert.ok(performance.now() - from < 1000);
});
