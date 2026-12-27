// For whom and when, from commits in a real repository to the line that is
// read. docs/specs/2026-12-26-change-lines-design.md
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { join } from "node:path";
import { test } from "node:test";
import { promisify } from "node:util";
import { createRules } from "../src/change-code.mjs";
import { scanRepository } from "../src/scan.mjs";
import { putFiles, tempFolder } from "./fixtures/folder.mjs";

const exec = promisify(execFile);
const upload = (free) => `"use client";
export default function Upload({ session }) {
  const pick = (file) => { const max = session.user.plan === "free" ? ${free} * 1024 * 1024 : 100 * 1024 * 1024; if (file.size > max) throw new Error("Too large"); };
  return <input type="file" onChange={(e) => pick(e.target.files[0])} />;
}
`;
const editor = (more) => `"use client";
export default function Editor() {
  const save = async () => { await fetch("/api/draft", { method: "POST" });${more} };
  return <button onClick={save}>Save</button>;
}
`;
// Two buttons that do the same, one with no words
const both = (more) => `"use client";
export default function Both() {
  const go = () => { check();${more} };
  return <div><button onClick={() => { go(); }}>Start</button><button onClick={() => { go(); }}><Plus /></button></div>;
}
`;
// Kept as it opens, and as another is picked
const theme = (more) => `"use client";
export default function Theme() {
  const [theme, setTheme] = useState("light");
  useEffect(() => { check();${more} }, [theme]);
  return <input type="checkbox" onChange={() => setTheme("dark")} />;
}
`;
const notes = (more) => `import { db, notes } from "@/lib/db";
import { requireAuth } from "@/lib/auth";
export async function DELETE() {
  const { error } = await requireAuth();
  if (error) return error;
  return Response.json({});
}
export async function POST(request) {
  const session = await getServerSession();
  if (!session) return new Response(null, { status: 401 });
  if (session.user.role !== "admin") return new Response(null, { status: 403 });
  ${more}return Response.json({});
}
`;
const FILES = {
  "package.json": { name: "app", dependencies: { next: "^16.0.0", react: "^19.0.0", "drizzle-orm": "^0.40.0" } },
  "tsconfig.json": { compilerOptions: { paths: { "@/*": ["./*"] } } },
  "app/page.tsx": "export default function Home() { return <h1>Home</h1>; }\n",
  "app/upload/page.tsx": upload(100),
  "app/editor/page.tsx": editor(""),
  "app/both/page.tsx": both(""),
  "app/theme/page.tsx": theme(""),
  "app/api/notes/route.ts": notes(""),
  "lib/auth.ts": "export async function requireAuth() { return {}; }\n",
  "lib/db.ts": "import { sqliteTable, text } from \"drizzle-orm/sqlite-core\";\nexport const notes = sqliteTable(\"notes\", { name: text(\"name\") });\nexport const db = open();\n",
};

test("a line says for whom and on what in its name, and keeps the thing, the who and the when beside it", async (t) => {
  const root = await tempFolder(t, "round");
  const git = async (...args) => (await exec("git", ["-C", root, ...args], { env: { ...process.env, GIT_CONFIG_NOSYSTEM: "1", HOME: root } })).stdout.trim();
  await git("init", "-q", "-b", "main");
  await git("config", "user.name", "Sam Lee");
  await git("config", "user.email", "sam@example.com");
  const commit = async (files) => { await putFiles(root, files); await git("add", "-A"); await git("commit", "-q", "-m", "change"); return git("rev-parse", "HEAD"); };
  const first = await commit(FILES);
  const edits = { "app/upload/page.tsx": upload(20), "app/editor/page.tsx": editor(' localStorage.setItem("draft", "1");'), "app/both/page.tsx": both(' localStorage.setItem("begun", "1");'), "app/theme/page.tsx": theme(' localStorage.setItem("theme", theme);'), "app/api/notes/route.ts": notes("await db.insert(notes).values({ name: \"a\" }); ") };
  const id = await commit(edits);
  const scan = await scanRepository(root), kept = new Map();
  const rules = createRules({ repo: root, app: null, out: root, store: { key: (...p) => JSON.stringify(p), rules: (key) => kept.get(key), setRules: async (key, of) => { kept.set(key, structuredClone(of)); } }, scan: () => scan });
  const read = async () => (await rules.between({ id, files: Object.keys(edits).map((path) => ({ path })) }, [{ rev: first, key: first }, { rev: id, key: id }])).map(({ name, thing, who, when, before, after }) => ({ name, thing, who, when, before, after }));
  const lines = await read(), by = (thing) => lines.find((l) => l.thing === thing);
  assert.deepEqual(by("File size limit"), { name: "File size limit, for people on Free", thing: "File size limit", who: "people on Free", when: undefined, before: "100 MB", after: "20 MB" });
  assert.deepEqual(by("Editor"), { name: "Editor, on pressing “Save”: can now remember in this browser “draft”", thing: "Editor", who: undefined, when: "pressing “Save”", before: null, after: null });
  assert.deepEqual(by("/api/notes, POST"), { name: "/api/notes, POST, for admins: can now add to notes", thing: "/api/notes, POST", who: "admins", when: undefined, before: null, after: null });
  // Set off by more than one thing: said as it was, with no "on" that leaves one out
  const others = lines.filter((l) => /^(?:Both|Theme)\b/.test(l.name));
  assert.deepEqual([others.length, others.filter((l) => l.when)], [2, []], JSON.stringify(others));
  // The same once more, from what is kept
  assert.deepEqual(await read(), lines);
});
