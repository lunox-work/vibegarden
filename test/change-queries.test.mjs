// What a change did to what code asks of a database, to what it refuses, and
// to what a part of a page can do: said as it is, and nothing of a rewrite.
// docs/specs/2026-12-23-backend-changes-design.md
import assert from "node:assert/strict";
import { test } from "node:test";
import { factsSaid } from "../src/change-facts.mjs";
import { backendLines, calledOtherwise, unplaced } from "../src/change-backend.mjs";
import { rulesReader } from "../src/change-rules.mjs";

const lines = (file, before, after, more = {}) => backendLines({ files: [{ file, before, after }], ...more });
const said = (...args) => lines(...args).map((l) => (l.before ?? l.after ?? null) === null ? l.name : `${l.name}: ${l.before} → ${l.after}`);
const api = (body) => `import { db } from "@/lib/db";\nimport { auth } from "@/lib/auth";\nexport async function POST(req) {\n  const { userId } = await auth();\n  const { name, content } = await req.json();\n${body}\n  return Response.json({ ok: true });\n}\n`;
const change = (a, b) => said("app/api/notes/route.ts", api(a), api(b)).map((l) => l.replace(/^\/api\/notes(?:: changed)?(?:, )?/, ""));
const each = (cases, read) => { for (const [id, a, b, ...expected] of cases) assert.deepEqual(read(a, b), expected, id); };

test("a query is told by what it now asks for: whose, which, how many and in what order", () => {
  each([
    ["whose", "await db.note.findMany({ where: { archived: false } });", "await db.note.findMany({ where: { archived: false, userId } });", "now reads note only where “user id” is their own"],
    ["how many", "await db.note.findMany({ take: 10 });", "await db.note.findMany({ take: 50 });", "“take”: 10 → 50"],
    ["order", 'await db.note.findMany({ orderBy: { createdAt: "asc" } });', 'await db.note.findMany({ orderBy: { createdAt: "desc" } });', "“created at”: asc → desc"],
    ["saved", "await db.note.create({ data: { name } });", "await db.note.create({ data: { name, content } });", "now also saves “content” in note"],
    ["Supabase", 'await supabase.from("notes").select("*");', 'await supabase.from("notes").select("*").eq("user_id", userId).limit(20);', "now reads notes only where “user id” is their own, now reads 20 notes at most"],
    ["Drizzle", "await db.select().from(notes);", "await db.select().from(notes).where(eq(notes.userId, userId));", "now reads notes only where “user id” is their own"],
    ["another verb", "await db.note.findMany();", "await db.note.deleteMany({ where: { userId } });", "can now delete from note, can no longer read note"],
  ], change);
});

test("a query put together elsewhere, or a record handed on whole, makes no claim", () => {
  const model = (body) => `import Note from "@/models/note";\nexport async function PUT(req) {\n  const { id, phone } = await req.json();\n${body}\n  return Response.json({});\n}\n`;
  const [line] = said("app/api/notes/route.ts", model("  await Note.findByIdAndUpdate(id, { done: true });"), model("  let filter;\n  if (id) filter = { _id: id };\n  await Note.findOneAndUpdate(filter, { done: true });"));
  assert.equal(line, "/api/notes: changed");
  assert.deepEqual(change("await db.note.create({ data: { name, content } });", "await db.note.create({ data: { ...input } });"), [""]);
  // Kept by its own save()
  assert.deepEqual(said("app/api/notes/route.ts", model("  const note = await Note.findById(id);\n  note.name = 1;\n  await note.save();"), model("  const note = await Note.findById(id);\n  note.name = 1;\n  if (phone) note.phone = phone;\n  await note.save();")), ["/api/notes: changed, now also saves “phone” in note"]);
});

test("a constant used once is what it is given, wherever it is written", () => {
  assert.deepEqual(change("await db.note.create({ data: { name: content.trim() } });", "const clean = content.trim();\n  await db.note.create({ data: { name: clean } });"), []);
  assert.equal(change("await send(content.trim());", "const clean = content.trim();\n  await send(clean);\n  await log(clean);").length, 1, "used twice, it is another thing");
});

test("whose rows they are comes from the sign-in, and from no request", () => {
  const route = (from, where) => `import { db } from "@/lib/db";\nexport async function POST(req) {\n  ${from}\n  return Response.json(await db.note.findMany(${where}));\n}\n`;
  for (const [from, words] of [["const { userId } = await auth();", "is their own"], ["const { userId } = await req.json();", "matches"], ["const userId = event.data.metadata.userId;", "matches"]]) assert.deepEqual(said("app/api/notes/route.ts", route(from, ""), route(from, "{ where: { userId } }")), [`/api/notes: changed, now reads note only where “user id” ${words}`], from);
});

test("a refusal is what it stops for: added, narrowed, or worded otherwise", () => {
  each([
    ["added", "", 'if (!name) return new Response("Name is required", { status: 400 });', "can now answer “that isn’t right” (400), now stops without “name”"],
    ["gone", 'if (!name) return new Response("Name is required", { status: 400 });', "", "can no longer answer “that isn’t right” (400), no longer stops without “name”"],
    ["narrowed", 'if (!content) throw new Error("Nothing given");\n  await send(content);', 'if (!content && !name) throw new Error("Nothing given");\n  await send(content);', "now takes “name”"],
    ["left quietly before", "if (!content) return;\n  await send(content);", 'if (!content) return new Response("No", { status: 503 });\n  await send(content);', "can now answer “not available now” (503)"],
    ["asked by a helper", "", 'if (!(await isTeamAdmin(userId))) return new Response("No", { status: 403 });', "can now answer “not allowed” (403), now asks “is team admin” first"],
    ["another helper", 'if (!(await isTeamMember(userId))) throw new ApiError(403, "Forbidden");', 'if (!(await isTeamAdmin(userId))) throw new ApiError(403, "Forbidden");', "now asks “is team admin” first, not “is team member”"],
    ["asked by a call alone", "", 'await requireRole("admin");', "now asks “role admin” first"],
    ["there already", "", 'const nameTaken = await find(name);\n  if (nameTaken) throw new ApiError(400, "Bad request");', "can now answer “that isn’t right” (400), now stops when “name taken”"],
  ], change);
});

test("headers, cookies, settings and methods are said by their names", () => {
  each([
    ["header", "", 'await send({ "Cache-Control": "private, no-store" });', "now answers with Cache-Control “private, no-store”"],
    ["cookie", 'jar.set("session", name, { httpOnly: true });', 'jar.set("session", name, { httpOnly: true, secure: true, sameSite: "strict" });', "the cookie “session” is now sent over HTTPS only and never sent from other sites"],
    ["setting", "await send(1);", "await send(process.env.MAIL_KEY);", "now reads the setting “MAIL_KEY”"],
  ], change);
  const pages = (more) => `export default async function handler(req, res) {\n  switch (req.method) {\n    case "GET": return res.json(await all());\n${more}  }\n}\n`;
  assert.deepEqual(said("pages/api/notes.ts", pages(""), pages('    case "DELETE": return res.json(await gone());\n')), ["/api/notes: changed, now takes DELETE requests"]);
});

test("what a part of a page can newly do is said, and how it is built is not", () => {
  const part = (body, view = "<div />") => `"use client";\nexport function Editor({ note }) {\n${body}\n  return ${view};\n}\n`;
  each([
    ["sends", part(""), part('  const save = () => fetch(`/api/notes/${note.id}/text`, { method: "PATCH", body: note });', "<button onClick={save}>Save</button>"), "Editor: changed, can now send to /api/notes/…/text, now has the button “Save”"],
    ["keeps", part(""), part('  const keep = () => localStorage.setItem("draft", note);', "<button onClick={keep}>Keep</button>"), "Editor: changed, can now remember in this browser “draft”, now has the button “Keep”"],
    ["works out", part("", "<p>{money(note.price)}</p>"), part("", "<p>{money(note.price * note.quantity)}</p>"), "Editor: changed, now works out “price × quantity”"],
    ["narrows", part('  const [kind, setKind] = useState("all");\n  const all = notes;'), part('  const [kind, setKind] = useState("all");\n  const all = notes.filter((n) => kind === "all" || n.kind === kind);'), "Editor: changed, can now be narrowed by “kind”"],
    ["takes a file", part(""), part("", '<input type="file" accept="image/*" />'), "Editor: changed, can now take a picture"],
    ["looks", part("  const [open, setOpen] = useState(false);"), part("  const [open, setOpen] = useState(false);\n  const wide = open ? 1 : 2;", "<div data-w={wide} />")],
    ["a field drawn by a part", part("", '<input name="email" />'), part("", '<Field name="email" />')],
  ], (a, b) => said("components/editor.tsx", a, b));
});

test("a function called something else, and SvelteKit's own names", () => {
  const files = ["getNotes", "listNotes"].map((name) => [`export async function ${name}(id) { return db.note.findMany({ where: { id } }); }\n`, `import { ${name} } from "@/lib/notes";\nexport async function GET() { return Response.json(await ${name}(1)); }\n`]);
  const both = ["lib/notes.ts", "app/api/notes/route.ts"].map((file, i) => ({ file, before: files[0][i], after: files[1][i] }));
  assert.deepEqual(backendLines({ files: both, called: calledOtherwise(both) }), []);
  const kit = (set) => `export const actions = {\n  updateProfile: async ({ locals: { supabase } }) => {\n    await supabase.from("profiles").update(${set}).eq("id", id);\n  },\n};\n`;
  assert.deepEqual(said("src/routes/account/+page.server.ts", kit("{ name }"), kit("{ name, unsubscribed }")), ["Action update profile: changed, now also saves “unsubscribed” in profiles"]);
});

test("the check before pages: one that let everyone in now asks, and says where it doesn't", () => {
  const open = "export default clerkMiddleware();\n", asks = 'const isPublic = createRouteMatcher(["/", "/sign-in(.*)"]);\nexport default clerkMiddleware(async (auth, req) => {\n  if (!isPublic(req)) await auth.protect();\n});\n';
  assert.deepEqual(said("middleware.ts", open, asks), ["Check before pages open: changed, now asks people to sign in first, except at / and /sign-in"]);
  const list = (of, test) => `const protectedRoutes = ${of};\nexport function middleware(req) {\n  if (${test} && !req.cookies.get("session")) return NextResponse.redirect("/sign-in");\n}\n`;
  assert.deepEqual(said("middleware.ts", list('["/dashboard"]', "protectedRoutes.some((r) => req.url.startsWith(r))"), list('"/dashboard"', "req.url.startsWith(protectedRoutes)")), ["Check before pages open: changed"]);
});

test("a config says whose pictures may load, and nothing of how it is put together", () => {
  const config = (more, top = "") => `${top}const nextConfig = {\n  poweredByHeader: false,\n${more}};\nexport default nextConfig;\n`;
  assert.deepEqual(said("next.config.mjs", config(""), config('  images: { remotePatterns: [{ protocol: "https", hostname: "cdn.shop.dev" }] },\n')), ["Pictures, “may load from”: none → cdn.shop.dev"]);
  assert.deepEqual(said("next.config.mjs", config("", 'import "./env.mjs";\n'), config("", 'import { load } from "loader";\nload("./env");\n')), []);
  assert.deepEqual(said("next.config.mjs", config(""), config("  devIndicators: false,\n")), []);
});

test("a schema that was there says each field and setting it newly asks for", () => {
  const side = (text) => ({ text: (file) => (file === "a.ts" ? text : null), resolve: () => null }), rules = (a, b) => rulesReader(side(a), side(b))("a.ts").map((r) => `${r.name}: ${r.before} → ${r.after}`);
  const form = (more) => `const join = z.object({ email: z.string().email(),${more} });\n`, env = (more) => `export const Env = createEnv({ server: { API_KEY: z.string().min(1),${more} } });\n`;
  assert.deepEqual(rules(form(""), form(" password: z.string().min(7)")), ["Password: not asked for → required"]);
  assert.deepEqual(rules("const other = 1;\n", form("")), [], "all of a new one is new");
  assert.deepEqual(rules(form(" ...shared"), form(" password: z.string().min(7)")).filter((l) => /asked for/.test(l)), [], "it may have been among those");
  assert.deepEqual(rules(env(""), env(" MAIL_KEY: z.string(), MAIL_FROM: z.string()")), ["App settings MAIL_KEY and MAIL_FROM: not asked for → required"]);
  assert.deepEqual(rules(env(" MAIL_KEY: z.string().optional()"), env(" MAIL_KEY: z.string()")), ["App setting MAIL_KEY: optional → required"]);
});

test("where something newly leads, and what it says, are told by its own words", () => {
  const side = (text) => ({ text: (file) => (file === "a.tsx" ? text : null), resolve: () => null }), rules = (a, b) => rulesReader(side(a), side(b))("a.tsx").map((r) => `${r.name}: ${r.before} → ${r.after}`);
  const view = (body, inside = "<p />") => `export function Plans({ save }) {\n${body}\n  return <main>${inside}</main>;\n}\n`;
  assert.deepEqual(rules(view("", "<Button>Deploy</Button>"), view("", '<a href="https://host.dev/new"><Button>Deploy</Button></a>')), ["Link “Deploy” leads to: nowhere → https://host.dev/new"]);
  const go = (to) => view(`  const start = () => { router.push(${to}); };`, "<Button onClick={start}>Go</Button>");
  assert.deepEqual(rules(go('"/sign-up?back=plans"'), go("`/sign-up?back=plans&price=${id}`")), ["Start leads to: /sign-up?back=plans → /sign-up?back=plans&price=…"]);
  const tell = (fails, works = "") => view(`  const submit = async () => { try { await save();${works} } catch { toast.error("${fails}"); } };`);
  assert.deepEqual(rules(tell("Could not save"), tell("Try again")), ["Submit says: “Could not save” → “Try again”"]);
  assert.deepEqual(rules(tell("Could not save"), tell("Try again", ' toast.success("Could not save");')), [], "told still, elsewhere in it");
});

test("a line for the log is no change, wherever it is; a package brought in the older way isn't one either", () => {
  assert.deepEqual(change('if (!name) return new Response("No", { status: 400 });', 'if (!name) {\n    console.error("no name", content);\n    return new Response("No", { status: 400 });\n  }'), []);
  const mail = (top) => `${top}\nexport async function POST(req) {\n  await mailer.send(1);\n  return Response.json({});\n}\n`;
  assert.deepEqual(said("app/api/mail/route.ts", mail('const mailer = require("mailer");'), mail('import mailer from "mailer";')), []);
});

test("which model answers, what a part goes on for, and what a key store keeps", () => {
  const ask = (model) => `import { ChatOpenAI } from "@langchain/openai";\nexport async function POST(req) {\n  const model = new ChatOpenAI({ modelName: "${model}", temperature: 0 });\n  return Response.json(await model.invoke("hi"));\n}\n`;
  assert.deepEqual(said("app/api/chat/route.ts", ask("gpt-3.5-turbo"), ask("gpt-4o")), ["/api/chat, “model name”: gpt-3.5-turbo → gpt-4o"]);
  assert.deepEqual(change("if (name) await db.note.update({ where: { id: 1 }, data: { name } });", "if (name && canRename) await db.note.update({ where: { id: 1 }, data: { name } });"), ["does part of it only when “can rename”"]);
  const kept = (body) => `"use server";\nimport { kv } from "@vercel/kv";\nexport async function mark(id) {\n  ${body}\n}\n`;
  assert.deepEqual(said("app/actions.ts", kept("return 1;"), kept("await kv.set(`wishlist-${id}`, 1);")), ["Action mark: changed, can now save to wishlist"]);
});

test("the same call by another name, or to the app's own address in full, is no news", () => {
  const page = (body) => `export function Todos() {\n  const drop = async (id) => { ${body} };\n  return <button onClick={drop}>Delete</button>;\n}\n`, part = (a, b) => said("components/Todos.tsx", page(a), page(b));
  const send = (call, to) => `await ${call}(\`${to}/\${id}\`, { method: "DELETE" });`;
  assert.deepEqual(part(send("useFetch", "/api/todos"), send("$fetch", "/api/todos")).filter((l) => /can (?:now|no longer)/.test(l)), []);
  assert.deepEqual(part(send("fetch", "/api/todos"), send("fetch", "${process.env.APP_URL}/api/todos")).filter((l) => /can (?:now|no longer)/.test(l)), []);
  assert.deepEqual(part("", send("fetch", "${process.env.APP_URL}/api/todos")), ["Todos: changed, can now delete through /api/todos/…"]);
});

test("a value only tidied, one taken and not used, and a stop reworded say nothing false", () => {
  assert.deepEqual(change("await db.note.create({ data: { name: body.name } });", "await db.note.create({ data: { name: body.name.trim(), pinned: true } });"), ["now also saves “pinned” as yes in note"]);
  const takes = (names) => `export async function POST(req) {\n  const { ${names} } = await req.json();\n  return Response.json({ name });\n}\nexport async function PUT(req) {\n  const { phone } = await req.json();\n  return Response.json({ phone });\n}\n`;
  assert.deepEqual(said("app/api/notes/route.ts", takes("name"), takes("name, phone")).filter((l) => /now takes/.test(l)), []);
  const limit = (test) => `if (${test}) return new Response("Slow down", { status: 429 });`;
  assert.deepEqual(change(limit("!free(name)"), limit("!result.allowed")).filter((l) => /without/.test(l)), []);
});

test("which of a list are picked out, a sum with a step in it, and the Escape key", () => {
  const list = (body, more = "") => `export function Tasks({ tasks, close, days, price }) {\n  ${more}\n  const shown = ${body};\n  return <List of={shown} total={days} />;\n}\n`, part = (a, b) => said("components/Tasks.tsx", a, b);
  assert.deepEqual(part(list("tasks"), list('tasks.filter((t) => t.flagged && t.status !== "dropped")')), ["Tasks: changed, now picks out tasks where “flagged” is set and “status” isn’t “dropped”"]);
  assert.deepEqual(part(list("tasks.filter((t) => t.flagged && !t.done)"), list("tasks.filter((t) => mine(t))")).filter((l) => /picks out/.test(l)), [], "asked by a function of its own");
  assert.deepEqual(part(list("days * price"), list("(days + 1) * price")), ["Tasks: changed, now works out “(days + 1) × price”, not “days × price”"]);
  const key = 'useEffect(() => { const down = (e) => { if (e.key === "Escape") close(); }; addEventListener("keydown", down); }, []);';
  assert.deepEqual(part(list("tasks"), list("tasks", key)), ["Tasks: changed, can now act on the Escape key"]);
  assert.deepEqual(part(list("tasks", key), list("tasks", 'useKeyPress("Escape", close);')).filter((l) => /Escape/.test(l)), []);
});

test("what every answer carries, and what an app's settings run first", () => {
  const next = (top, body) => `${top}\nmodule.exports = { ${body} };\n`;
  assert.deepEqual(said("next.config.js", next("", ""), next("", 'async headers() { return [{ source: "/(.*)", headers: [{ key: "X-Frame-Options", value: "DENY" }] }]; }')), ["App settings: changed, now answers with X-Frame-Options “DENY”"]);
  assert.deepEqual(said("next.config.js", next("", 'output: "standalone"'), next('require("./env.check");', 'output: "standalone"')), ["App settings, “runs first”: none → env.check"]);
});

test("a record put together first is read, a schema moved out is no action, and void is no change", () => {
  const save = (record) => `${record}\n  await db.note.update({ where: { id: 1 }, data: payload });`;
  assert.deepEqual(change('await db.note.update({ where: { id: 1 }, data: { name } });', save("const payload = content ? { name, done: true } : { name, done: false };")), ["now also saves “done” in note"]);
  assert.ok(change('await db.note.update({ where: { id: 1 }, data: { name, done: true } });', save("const payload = shape(name);")).every((l) => !/no longer/.test(l)));
  const schema = "export const Input = z.object({ to: z.string().email(), subject: z.string() });\n", action = "export async function send(input) {\n  return post(Input.parse(input));\n}\n", before = `"use server";\nimport { z } from "zod";\n${schema}${action}`, after = `"use server";\nimport { Input } from "./types";\n${action}`;
  const moved = backendLines({ files: [{ file: "app/send.ts", before, after }], deep: true, elsewhere: ["", unplaced(schema)] });
  assert.deepEqual(moved, []);
  assert.deepEqual(said("lib/db.ts", "const client = make();\nclient.connect();\n", "const client = make();\nvoid client.connect();\n"), []);
});

test("a refusal by a name for its status, at Nuxt's address, and one more query of what was read already", () => {
  const nuxt = (body) => `export default defineEventHandler(async (event) => {\n  const userId = event.context.user?.id;\n  ${body}\n});\n`, all = "return db.note.findMany({ where: { OR: [{ userId }, { userId: null }] } });";
  assert.deepEqual(said("server/api/notes/index.get.ts", nuxt(all), nuxt(`if (!userId) return sendMine(event, 1);\n  ${all}`)), ["/api/notes, GET: changed"]);
  assert.deepEqual(said("server/api/notes/index.get.ts", nuxt(all), nuxt(`if (!userId) return sendCustomError(event, StatusCodes.UNAUTHORIZED, "No user");\n  ${all}`)), ["/api/notes, GET: changed, can now answer “sign in first” (401)"]);
  assert.deepEqual(said("server/api/notes/index.get.ts", nuxt(all), nuxt(`if (!userId) return db.note.findMany({ where: { userId: null } });\n  ${all}`)), ["/api/notes, GET: changed"]);
  assert.deepEqual(change("await db.note.findMany({ where: { date: name ? { lte: name } : undefined } });", "await db.note.findMany({ where: { date: { lte: name } } });").filter((l) => /now reads|no longer/.test(l)), []);
});

test("what a part has the app's server do, by the names there, and where it newly links", () => {
  const part = (top, inside = "") => `export function Item({ id }) {\n  ${top}\n  return <div>${inside}</div>;\n}\n`, at = (a, b) => said("components/Item.tsx", part(...a), part(...b));
  assert.deepEqual(at([""], ["const create = useMutation(api.documents.create);"]), ["Item: changed, can now create documents"]);
  assert.deepEqual(at([""], ["const start = trpc.entries.startEntry.useMutation({});"]), ["Item: changed, can now start entry"]);
  assert.deepEqual(at([""], ["", '<fetcher.Form method="post" action="/api/items"><button>Add</button></fetcher.Form>']), ["Item: changed, can now send to /api/items, now has the button “Add”"]);
  assert.deepEqual(at([""], ["", '<Link href="/stats">Stats</Link>']), ["Item: changed, now links to /stats"]);
  assert.deepEqual(at([""], ["if (!id) return <Navigate to=\"/start\" />;"]).filter((l) => /links/.test(l)), [], "sent there, not a link");
  const router = (more) => `export const notes = router({\n  list: protectedProcedure.query(() => all()),\n${more}});\n`;
  assert.deepEqual(said("server/routers/notes.ts", router(""), router("  bump: publicProcedure.mutation(() => up()),\n")), ["Bump: new, anyone can call it"]);
});

test("Firestore's older way and MongoDB's own calls are read as the others are", () => {
  const at = (a, b) => said("app/api/load/route.ts", api(`  await ${a};`), api(`  await ${b};`));
  assert.match(at('db.collection("users").where("team", "==", team).limit(10).get()', 'db.collection("users").where("team", "==", team).limit(100).get()')[0], /10 → 100$|100 users at most, not 10$/);
  assert.match(at('db.collection("users").findOne({ team })', 'db.collection("users").deleteOne({ team })')[0], /can now delete from users/);
});

test("what one procedure of a router now checks is said of it, whatever the others check; how an app is built is not", () => {
  const router = (update) => `export const notes = router({\n  remove: protectedProcedure.input(id).mutation(async ({ ctx, input }) => {\n    const note = await ctx.prisma.note.findFirst({ where: { id: input.id, ownerId: ctx.user.id } });\n    if (!note) throw new TRPCError({ code: "NOT_FOUND" });\n    return ctx.prisma.note.delete({ where: { id: note.id } });\n  }),\n  update: protectedProcedure.input(id).mutation(async ({ ctx, input }) => {\n${update}    return ctx.prisma.note.update({ where: { id: input.id }, data: { name: input.name } });\n  }),\n});\n`;
  const [one, ...others] = said("server/routers/notes.ts", router(""), router('    const note = await ctx.prisma.note.findFirst({ where: { id: input.id, ownerId: ctx.user.id } });\n    if (!note) throw new TRPCError({ code: "NOT_FOUND" });\n'));
  assert.match(one, /^Update: changed, .*note/);
  assert.deepEqual(others, []);
  const config = (more) => `export default defineNuxtConfig({ ssr: true, ${more} });\n`;
  assert.deepEqual(said("nuxt.config.ts", config('build: { transpile: ["a"] }'), config('build: { transpile: ["a", "b"] }, vue: { compilerOptions: { comments: false } }')), []);
});

test("what is newly there to press and fill in is said by its words, and the same one put otherwise is not", () => {
  const part = (inside) => `export function Panel({ note, setNote, saving, editing, items }) {\n  return <div>${inside}</div>;\n}\n`, at = (a, b) => said("components/Panel.tsx", part(a), part(b));
  assert.deepEqual(at("", "<Button onClick={addGuest}><Plus /> Add a guest</Button>"), ["Panel: changed, now has the button “Add a guest”"]);
  assert.deepEqual(at("<Button onClick={addGuest}>Add</Button>", "<Button onClick={addGuest}>Add a guest</Button>"), [], "the same button, in other words");
  assert.deepEqual(at("<Button onClick={addGuest}>Add a guest</Button>", ""), ["Panel: changed, no longer has the button “Add a guest”"]);
  assert.deepEqual(at("", '<Button onClick={toggle}>{editing ? "Cancel" : <><Pencil /> Edit the note</>}</Button>'), ["Panel: changed, now has the button “Edit the note”"]);
  assert.deepEqual(at("", '<Button onClick={close}>Cancel</Button>'), [], "every page has one");
  assert.deepEqual(at("", '<input placeholder="you@example.com" value={email} onChange={on} />'), ["Panel: changed, now has the field “email”"]);
  assert.deepEqual(at("{items.slice(0, 50).map(row)}", "{items.map(row)}"), ["Panel: changed, no longer takes only the first 50 of its items"]);
  assert.deepEqual(at("", "<Button onClick={() => logout()}>Leave</Button>"), ["Panel: changed, can now sign people out, now has the button “Leave”"]);
});

test("a Vue or Svelte file's markup says what there is to press and fill in", () => {
  const page = (markup) => `<script setup>\nconst user = ref({});\n</script>\n<template><section>${markup}</section></template>\n`, of = (before, after) => backendLines({ files: [{ file: "pages/people.vue", before: page(before), after: page(after) }] }).map((l) => l.text ?? l.name);
  const form = `<VaInput v-model="user.name" placeholder="Name" /><VaButton @click="save">Add person</VaButton>`;
  assert.match(JSON.stringify(backendLines({ files: [{ file: "pages/people.vue", before: page(""), after: page(form) }] })), /Add person/);
  assert.deepEqual(of(form, form.replace("Add person", "Add a person")), []);
});

test("what was there in other words is no news: SQL as text, a table joined, a filter that is a check now", () => {
  const route = (body) => `export async function DELETE(req, { params }) {\n  const session = await getServerSession();\n${body}\n}\n`, of = (before, after) => backendLines({ files: [{ file: "app/api/todos/route.ts", before: route(before), after: route(after) }] }).flatMap((l) => [...l.gains ?? [], ...l.losses ?? []]);
  assert.deepEqual(of(`  db.prepare("DELETE FROM todos WHERE id = ?").run(params.id);`, `  await db.delete(todos).where(eq(todos.id, params.id));`), []);
  assert.ok(of("", "  await sql`insert into todos (title) values (${req.title})`;").includes("add todos"));
  assert.deepEqual(of(`  await supabase.from("lists").select("id"); await supabase.from("todos").select("id");`, `  await supabase.from("todos").select("id, list:lists!inner(name)");`).filter((f) => f === "read lists"), []);
});

test("a part written in a plain .js file is a part, its fields go by their labels, and a button there before is not new", () => {
  const part = (body) => `import React from "react";\nexport default function Comment({ comment, group, deleteComment }) {\n  return (<div>${body}</div>);\n}\n`, of = (before, after) => backendLines({ files: [{ file: "src/Comment.js", before: part(before), after: part(after) }] }).flatMap((l) => l.gains ?? []);
  assert.deepEqual(of("<p>Hi</p>", "<p>Hi</p><span onClick={() => deleteComment(comment)}>Delete</span>"), ["press Delete comment\tdeleteComment"]);
  assert.deepEqual(of("<p>Hi</p>", `<p>Hi</p><label>Grouping</label><select value={group.by ?? "none"} onChange={go} />`), ["fill Grouping\tgroup.by"]);
  assert.deepEqual(of("<button>New visit</button>", "<button onClick={open}>New visit</button>"), []);
});

test("a Convex function is said by its name and file, with what it reads and saves", () => {
  const file = (body, order = "asc") => `import { v } from "convex/values";\nimport { mutation, query } from "./_generated/server";\nexport const mine = query({ handler: async (ctx) => { const identity = await ctx.auth.getUserIdentity(); const userId = identity.subject; return await ctx.db.query("tasks").withIndex("by_user", (q) => q.eq("userId", userId)).order("${order}").collect(); } });\nexport const rename = mutation({ args: { id: v.id("tasks"), title: v.string() }, handler: async (ctx, args) => { const { id, ...rest } = args; await ctx.db.patch(args.id, { ...rest${body} }); } });\n`;
  const [line, ...more] = backendLines({ files: [{ file: "convex/tasks.ts", before: file(""), after: file(", updatedAt: Date.now()") }] });
  assert.equal(more.length, 0);
  assert.equal(line.label, "Action rename (tasks)");
  assert.equal(factsSaid(line), "now also saves “updated at” as the time now in tasks");
  const [sorted] = backendLines({ files: [{ file: "convex/tasks.ts", before: file(""), after: file("", "desc") }] });
  assert.equal(factsSaid(sorted), "now sorts tasks by “created at”, newest first, not “created at”, oldest first");
});

test("what a list is sorted by is said in its order, and a link's address may have a name", () => {
  const list = (order) => `export async function GET() { const { data } = await supabase.from("tasks").select("id")${order}; return Response.json(data); }\n`;
  const [line] = backendLines({ files: [{ file: "app/api/tasks/route.ts", before: list(`.order("name")`), after: list(`.order("position").order("created_at")`) }] });
  assert.match(factsSaid(line), /now sorts tasks by “position”, then “created at”, oldest first/);
  const foot = (link) => `const X_URL = "https://x.com/me";\nexport function Footer() { return <footer>${link}</footer>; }\n`;
  assert.deepEqual(backendLines({ files: [{ file: "src/Footer.tsx", before: foot("Hi"), after: foot("<a href={X_URL}>X</a>") }] }).flatMap((l) => l.gains), ["link x.com"]);
});

test("a new check before pages open says that it asks, and where not", () => {
  const [line] = backendLines({ files: [{ file: "proxy.ts", before: null, after: `const isPublic = createRouteMatcher(["/", "/preview(.*)"]);\nexport default clerkMiddleware(async (auth, req) => { if (!isPublic(req)) await auth.protect(); });\nexport const config = { matcher: ["/(.*)"] };\n` }] });
  assert.equal(factsSaid(line), "asks people to sign in first, except at / and /preview");
});

test("a procedure made to be asked less often says that, not who may call it; a field under another name is no field lost", () => {
  const router = (kind) => `export const links = router({\n  trackClick: ${kind}.input(id).mutation(({ ctx, input }) => ctx.db.click.create({ data: { linkId: input } })),\n});\n`;
  assert.deepEqual(said("server/routers/links.ts", router("publicProcedure"), router("rateLimitedProcedure")), ["Track click: now limited in how often it can be asked"]);
  const part = (field) => `export function Item() {\n  const [value, setValue] = useState("");\n  return <div>${field}</div>;\n}\n`;
  assert.deepEqual(said("components/Item.tsx", part(""), part('<input aria-label="City" value={value} onChange={(e) => setValue(e.target.value)} />')), ["Item: changed, now has the field “City”"]);
  assert.ok(!said("components/Item.tsx", part('<input aria-label="City" value={value} onChange={(e) => setValue(e.target.value)} />'), part("<CityPicker value={value} onChange={setValue} />")).some((l) => /no longer/.test(l)));
});

test("a button given a label, a condition or a limit put otherwise and a record with less in it are nothing new", () => {
  const part = (top, inside = "") => `export function Item({ id, level, isMember, remove }) {\n  ${top}\n  return <div>${inside}</div>;\n}\n`;
  assert.deepEqual(said("components/Item.tsx", part("", "<button onClick={() => remove(id)}><Bin /></button>"), part("const handleDelete = useCallback(() => remove(id), [id]);", '<button onClick={handleDelete} aria-label="Delete item"><Bin /></button>')).filter((l) => /new|button/.test(l)), []);
  assert.deepEqual(said("components/Item.tsx", part("let list; if (isMember && id) { list = await getList(); }"), part("const list = isMember && id ? await getList() : undefined;")).filter((l) => /whether|only when/.test(l)), []);
  const create = (more) => `  if (content) await db.task.create({ data: { name, content, ownerId: userId } });\n  else await db.task.create({ data: { name, content${more} } });`;
  assert.deepEqual(change(create(", listId: name, ownerId: userId"), create("")).filter((l) => /also adds/.test(l)), []);
});

test("a record's own user, a method of a word, and an import a new route needs are not mistaken for more", () => {
  const read = (where) => `for (const sale of sales) await db.note.findMany({${where} });`;
  assert.deepEqual(change(read(""), read(" where: { userId: sale.userId }")), ["now reads note only where “user id” matches"]);
  assert.deepEqual(change(read(""), read(" where: { userId }")), ["now reads note only where “user id” is their own"]);
  const list = (body) => `export function List({ words }) {\n  const [query, setQuery] = useState("");\n  return <ul>{${body}.map((w) => <li>{w}</li>)}</ul>;\n}\n`;
  assert.deepEqual(said("components/List.tsx", list("words"), list("words.filter((w) => w.toLowerCase().includes(query.toLowerCase()))")).filter((l) => /lower/.test(l)), []);
  const router = (names, more) => `import express from "express";\nimport { ${names} } from "./controller";\nconst router = express.Router();\nrouter.get("/", protect, list);\n${more}router.put("/:id", protect, change);\nexport default router;\n`;
  assert.deepEqual(said("server/routes/notes.ts", router("list, change", ""), router("list, change, add", 'router.post("/:id/tickets", protect, add);\n')), ["/:id/tickets: new"]);
});

test("a procedure under another name is no new one, and one that asks who is there itself is open to nobody", () => {
  const list = "protectedProcedure.input(z.object({ day: z.string(), limit: z.number() })).query(async ({ ctx, input }) => ctx.db.habit.findMany({ where: { day: input.day, userId: ctx.user.id }, take: input.limit }))";
  const router = (inside) => `export const habits = router({\n  all: protectedProcedure.query(() => all()),\n  ${inside},\n});\n`, at = (a, b) => said("server/routers/habits.ts", router(a), router(b));
  assert.ok(at(`today: ${list}`, `byDate: ${list}`).every((l) => !/new/.test(l)));
  // One that deleted and marks as revoked now is another
  const keys = (does) => `protectedProcedure.input(z.object({ ids: z.array(z.string()) })).mutation(async ({ ctx, input }) => { const done = await ctx.db.key.${does}({ where: { id: { in: input.ids }, userId: ctx.user.id } }); if (!done.count) throw new Error("No such key"); return done; })`;
  assert.match(at(`deleteKeys: ${keys("deleteMany")}`, `revokeKeys: ${keys("updateMany")}`).join(), /Revoke keys: new, asks people to sign in first/);
  const added = (does) => at("one: protectedProcedure.query(() => one())", `one: protectedProcedure.query(() => one()),\n  setRole: ${does}`);
  assert.deepEqual(added("publicProcedure.mutation(() => up())"), ["Set role: new, anyone can call it"]);
  assert.deepEqual(added("publicProcedure.mutation(async ({ ctx, input }) => { const me = await getServerSession(); if (me.role !== \"admin\") return null; return up(input); })"), ["Set role: new"]);
  assert.deepEqual(added("publicProcedure.mutation(({ ctx, input }) => setRole(ctx, input))"), ["Set role: new"], "what it is handed on to may ask");
  assert.deepEqual(added("publicProcedure.mutation(setRole)"), ["Set role: new"]);
});

test("words caught where they are thrown stop nobody, unless what was caught is shown or thrown on", () => {
  const save = (body) => `export function Calendars({ id }) {\n  const save = async () => { ${body} };\n  return <button onClick={save}>Save</button>;\n}\n`, at = (caught) => said("components/Calendars.tsx", save("await patch(id);"), save(`try { const res = await patch(id); if (!res.ok) throw new Error("Patch failed"); } catch ${caught}`)).join();
  assert.doesNotMatch(at("{ undo(id); }"), /Patch failed/);
  assert.doesNotMatch(at("(error) { console.error(error); undo(id); }"), /Patch failed/);
  assert.match(at("(error) { setError(error.message); }"), /Patch failed/);
  assert.match(at("(error) { throw error; }"), /Patch failed/);
});

test("the same address asked another way, and a value read off the address another way, are no news", () => {
  const part = (how) => `export function Slug({ slug }) {\n  useEffect(() => { ${how} }, [slug]);\n  return <p>{slug}</p>;\n}\n`;
  const read = "fetch(`/api/visit?slug=${slug}`)", send = 'fetch("/api/visit", { method: "POST", body: JSON.stringify({ slug }) })';
  assert.doesNotMatch(said("components/Slug.tsx", part(read), part(send)).join(), /can now send/);
  assert.match(said("components/Slug.tsx", part(read), part(`${read}; ${send}`)).join(), /can now send to \/api\/visit/, "read still, and sent to as well");
  const route = (reads) => `export async function POST(request) {\n  ${reads}\n  return Response.json({ slug });\n}\n`;
  assert.doesNotMatch(said("app/api/visit/route.ts", route('const slug = new URL(request.url).searchParams.get("slug");'), route("const { slug } = await request.json();")).join(), /takes/);
});

test("a button that says one thing while it works is the button it was", () => {
  const page = (button) => `<script>\n  let busy = false;\n</script>\n<section>${button}</section>\n`, of = (a, b) => said("src/routes/Panel.svelte", page(a), page(b));
  assert.doesNotMatch(of("<button on:click={undo}>Roll back</button>", "<button on:click={undo}>{busy ? 'Working…' : 'Roll back'}</button>").join(), /Roll back/);
  assert.match(of("", "<button on:click={undo}>{busy ? 'Working…' : 'Roll back'}</button>").join(), /now has the button “Roll back”/);
  // An icon in place of its word, and a label that is worked out
  const row = (reset, remove) => `<button onclick={() => reset(user)} ${reset}</button><button onclick={() => removeUser(user.id)} ${remove}</button>`;
  assert.deepEqual(of(row(">{busy ? 'Resetting…' : 'Reset password'}", ">Delete"), row("aria-label={resetLabel}><Key />", 'aria-label="Delete user"><Trash />')).filter((l) => /button/.test(l)), []);
  assert.match(of('<button :title="on ? \'Stop\' : \'Share\'" aria-label="Share where I am" @click="share"><Pin /></button>', "").join(), /no longer has the button “Share where I am”/, "one name is worked out, the other written");
});
