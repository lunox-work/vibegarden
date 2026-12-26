// The server that stands beside the app in one repository, and a route said
// by its whole address: from commits in a real repository.
// docs/specs/2026-12-23-backend-changes-design.md
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { promisify } from "node:util";
import { everyPart } from "../src/behind.mjs";
import { besideContext } from "../src/beside-app.mjs";
import { backendLines } from "../src/change-backend.mjs";
import { createRules } from "../src/change-code.mjs";
import { codeReach } from "../src/code-reach.mjs";
import { scanRepository } from "../src/scan.mjs";

const exec = promisify(execFile);
const router = (more = "") => `import { Router } from "express";\nimport { db } from "../db";\nconst router = Router();\nrouter.get("/", async (req, res) => res.json(await db.ticket.findMany()));\n${more}export default router;\n`;
const FILES = {
  "package.json": JSON.stringify({ private: true, workspaces: ["client", "admin", "server"] }),
  "client/package.json": JSON.stringify({ name: "client", dependencies: { next: "^16.0.0", react: "^19.0.0" } }),
  "client/app/layout.tsx": "export default function Layout({ children }) { return <html><body>{children}</body></html>; }\n",
  "client/app/page.tsx": "export default function Home() { return <p>Hi</p>; }\n",
  "admin/package.json": JSON.stringify({ name: "admin", dependencies: { next: "^16.0.0", express: "^5.0.0" } }),
  "admin/lib/remove.ts": "export const remove = 1;\n",
  "server/package.json": JSON.stringify({ name: "server", dependencies: { express: "^5.0.0" } }),
  "server/index.ts": 'import express from "express";\nimport tickets from "./routes/tickets";\nimport v1 from "./routes/v1";\nconst app = express();\napp.use("/api/tickets", tickets);\napp.use("/v1", v1);\n',
  "server/db.ts": "export const db = open();\n",
  "server/routes/tickets.ts": router(),
  "server/routes/v1.ts": 'import { Router } from "express";\nimport tickets from "./notes";\nconst v1 = Router();\nv1.use("/notes", tickets);\nexport default v1;\n',
  "server/routes/notes.ts": 'import { Router } from "express";\nconst notes = Router();\nnotes.get("/:id", (req, res) => res.json({}));\nexport default notes;\n',
};

test("a change is read in the server beside the app too, by its routes' whole addresses", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "vibegarden-beside-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const git = async (...args) => (await exec("git", ["-C", root, ...args], { env: { ...process.env, GIT_CONFIG_NOSYSTEM: "1", HOME: root } })).stdout.trim();
  await git("init", "-q", "-b", "main");
  await git("config", "user.name", "Sam Lee");
  await git("config", "user.email", "sam@example.com");
  const commit = async (changes) => {
    for (const [path, text] of Object.entries(changes)) { await mkdir(dirname(join(root, path)), { recursive: true }); await writeFile(join(root, path), text); }
    await git("add", "-A");
    await git("commit", "-q", "-m", "change");
    return git("rev-parse", "HEAD");
  };
  const first = await commit(FILES);
  const second = await commit({
    "client/app/page.tsx": "export default function Home() { return <p>Hello</p>; }\n",
    "admin/lib/remove.ts": "export const remove = (id) => db.user.delete({ where: { id } });\n",
    "server/routes/tickets.ts": router('router.delete("/:id", async (req, res) => { await db.ticket.delete({ where: { id: req.params.id } }); res.json({}); });\n'),
  });
  const beside = await besideContext(root, "client");
  assert.deepEqual([...beside.ctx.files].filter((f) => !f.startsWith("server/")), [], "neither another web app nor the root's own files");
  assert.deepEqual((await everyPart(beside.ctx)).map((p) => p.name).sort(), ["/api/tickets", "/api/tickets/:id", "/v1/notes/:id"]);
  const scan = await scanRepository(join(root, "client")), kept = new Map();
  const rules = createRules({ repo: root, app: "client", out: root, store: { key: (...p) => JSON.stringify(p), rules: (k) => kept.get(k), setRules: async (k, list) => { kept.set(k, list); } }, scan: () => scan });
  // The change's own list holds the app's files alone
  const entry = { id: second, files: [{ path: "client/app/page.tsx" }] }, versions = [{ rev: first, key: first }, { rev: second, key: second }];
  assert.equal(await rules.known(entry, versions), undefined, "not read yet");
  const lines = await rules.between(entry, versions);
  assert.deepEqual(lines.map((l) => [l.name, l.pages]), [["/api/tickets/:id: new, can delete from ticket", []]]);
  assert.equal(lines[0].file, "server/routes/tickets.ts");
  assert.deepEqual(await rules.known(entry, versions), lines);
  assert.equal(rules.kept().size, 2);
});

test("each route of a chain is said by itself", () => {
  const api = (...more) => `import { Hono } from "hono";\nimport { db } from "./db";\nexport const app = new Hono()\n  .use(logger())\n  .get("/notes", async (c) => c.json(await db.note.findMany()))\n${more.join("")}  .post("/notes", async (c) => c.json(await db.note.create({ data: { a: 1 } })));\n`;
  const said = (a, b) => backendLines({ files: [{ file: "server/app.ts", before: a, after: b }] }).map((l) => l.name);
  assert.deepEqual(said(api(), api('  .delete("/notes/:id", async (c) => { await db.note.delete({ where: { id: c.req.param("id") } }); return c.json({}); })\n')), ["/notes/:id: new, can delete from note"]);
  assert.deepEqual(said(api(), api().replace("findMany()", "findMany({ where: { kept: true } })")), ["/notes: changed, now reads note only where “kept” is yes"]);
});

test("a class is read method by method: a controller's by the addresses they answer, a service's by who calls them", async () => {
  const controller = (more = "") => `import { Controller, Get, Delete } from "@nestjs/common";\nimport { TicketsService } from "./tickets.service";\n@Controller("tickets")\nexport class TicketsController {\n  constructor(private readonly tickets: TicketsService) {}\n  @Get() all() { return this.tickets.all(); }\n  @Get(":id") one(id) { return this.tickets.one(id); }\n${more}}\n`;
  const service = (take) => `import { db } from "./db";\nexport class TicketsService {\n  async all() { return db.ticket.findMany({ ${take} }); }\n  async one(id) { return db.ticket.findUnique({ where: { id } }); }\n}\n`;
  const said = (file, a, b) => backendLines({ files: [{ file, before: a, after: b }] });
  assert.deepEqual(said("server/tickets.controller.ts", controller(), controller("  @Delete(\":id\") remove(id) { throw new Error(\"Not here yet\"); }\n")).map((l) => [l.name, l.state]), [["/tickets/:id: new", "new"]]);
  assert.deepEqual(said("server/tickets.service.ts", service(""), service("take: 20")).map((l) => l.in), [["TicketsService.all"]]);
  const files = { "server/tickets.controller.ts": controller(), "server/tickets.service.ts": service(""), "server/db.ts": "export const db = open();\n" };
  const ctx = { files: new Set(Object.keys(files)), has: (f) => Object.hasOwn(files, f), read: async (f) => files[f] ?? null, aliases: [] };
  assert.deepEqual((await everyPart(ctx)).map((p) => p.name).sort(), ["/tickets", "/tickets/:id"]);
  const { units } = await codeReach(ctx).from([{ file: "server/tickets.controller.ts", unit: "get /tickets/:id" }]);
  assert.deepEqual([...units.get("server/tickets.service.ts")].filter((name) => name.includes(".")), ["TicketsService.one"]);
});
