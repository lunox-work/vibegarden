// What a list is sorted by, what somebody picks from, a page loaded at a
// time and a value always sent: read from the code of both versions.
// docs/specs/2026-12-23-backend-changes-design.md
import assert from "node:assert/strict";
import { test } from "node:test";
import { backendLines } from "../src/change-backend.mjs";
import { factsIn } from "../src/change-facts.mjs";
import { rulesBetween } from "../src/change-rules.mjs";
import { parseCode } from "../src/parse-code.mjs";

const facts = (code) => [...factsIn(parseCode(`function A() { ${code} }`, true))];
const part = (body) => `export function Orders({ orders }) { ${body} }\n`;
const said = (a, b) => backendLines({ files: [{ file: "components/orders.tsx", before: part(a), after: part(b) }], deep: true }).map((l) => l.name.replace(/^Orders: changed(?:, )?/, ""));
const rules = (a, b, file = "src/data/form.ts") => rulesBetween([file], ...[a, b].map((text) => ({ text: () => text, resolve: () => null }))).map((r) => `${r.name}: ${r.before} → ${r.after}`);

test("a sort is read however its two are compared, and one that can't be read says so", () => {
  for (const [code, fact] of [
    ["xs.sort((a, b) => b.price - a.price)", "sort price\tdown"],
    ["xs.toSorted((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime())", "sort created at\tup"],
    ["xs.sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()))", "sort name\tup"],
    ["xs.sort((a, b) => (a.rank < b.rank ? 1 : -1))", "sort rank\tdown"],
    ["xs.sort((a, b) => { if (a.rank < b.rank) return -1; if (a.rank > b.rank) return 1; return 0; })", "sort rank\tup"],
    ["xs.sort(function (a, b) { const x = new Date(a.date), y = new Date(b.date); return y - x; })", "sort date\tdown"],
    ["_.chain(xs).flatten().sortBy('name').value()", "sort name\tup"],
    ["orderBy(xs, ['date'], ['desc'])", "sort date\tdown"],
    ["queryContent('blog').sort({ publishedAt: -1 }).find()", "sort published at\tdown"],
    ["xs.sort((a, b) => score(b) - score(a))", "unsaid sort"],
    ["xs.sort((a, b) => (dir === 'asc' ? a.x - b.x : b.x - a.x))", "unsaid sort"],
  ]) assert.ok(facts(code).includes(fact), `${code}: ${facts(code)}`);
  assert.ok(!facts("xs.sort((a, b) => b.price - a.price)").some((f) => f.startsWith("math ")), "comparing two prices works out no sum");
});

test("a list sorted by something else is said, and one sorted by what can't be read before is not", () => {
  const list = (by) => `return <ul>{[...orders].map((x) => x)${by}.map((o) => <li>{o.name}</li>)}</ul>;`;
  assert.deepEqual(said(list(""), list(".sort((a, b) => b.date - a.date)")), ["now sorts by “date”, newest first"]);
  assert.deepEqual(said(list(".sort(byAny((a, b) => rank(a) - rank(b)))"), list(".sort(byAny((a, b) => rank(a) - rank(b)))")), []);
  assert.ok(!said(list(".sort((a, b) => rank(a) - rank(b))"), list(".sort((a, b) => a.rank - b.rank)")).some((l) => /sorts/.test(l)));
});

test("what somebody picks from is said by what is another in it", () => {
  assert.deepEqual(rules('const genderTypes = [{ value: "m", label: "Man" }, { value: "w", label: "Woman" }];', 'const genderTypes = [{ value: "m", label: "Male" }, { value: "w", label: "Woman" }];'), ["Gender choices: Man, Woman → Male, Woman"]);
  const many = (...more) => `export const COUNTRY_OPTIONS = ${JSON.stringify(["Chad", "Chile", "China", "Cuba", "Fiji", "Gabon", ...more])};`;
  assert.deepEqual(rules(many("Ghana"), many("Ghana", "Greece")), ["Country choices: 7 choices → 7 choices and Greece"]);
  assert.deepEqual(rules(many("Ghana"), many("Guinea")), ["Country choices: Ghana → Guinea"]);
  assert.deepEqual(rules(many("Ghana"), 'export const COUNTRY_OPTIONS = ["Ghana", "Chad", "Chile", "China", "Cuba", "Fiji", "Gabon"];'), [], "in another order");
  assert.deepEqual(rules('const stopWords = ["a", "an"];', 'const stopWords = ["a", "the"];'), [], "nobody picks from it");
});

test("a page loaded at a time, a value sent and both ends of a link are said", () => {
  assert.deepEqual(said("load({ sort });", "load({ sort, _page: page, _limit: 10 });").map((l) => l.includes("now loads a page at a time")), [true]);
  const press = (status) => `return <button onClick={() => updateOrder(orders[0].id, { status: "${status}" })}>Close</button>;`;
  assert.deepEqual(said(press("open"), press("closed")), ["now sends “status” as “closed”, not “open”"]);
  assert.ok(facts('return <Plan href={user ? "/projects" : "/login"} />').includes("link /login"));
  assert.ok(facts('const SHOP = "https://buy.example.org/x"; return <a href={SHOP}>Buy</a>').includes("link buy.example.org"));
});

test("a model of Mongoose or Convex is read as a table is", () => {
  const models = (file, a, b) => backendLines({ files: [{ file, before: a, after: b }] }).map((l) => (l.after === null ? l.name : `${l.name}: ${l.before} → ${l.after}`));
  const user = (fields) => `import mongoose from "mongoose";\nconst schema = new mongoose.Schema({ name: { type: String }, ${fields} }, { timestamps: true });\nexport const User = mongoose.model("User", schema);\n`;
  assert.deepEqual(models("models/user.js", user('role: { type: String, enum: ["guest", "host"] }, age: Number'), user('role: { type: String, enum: ["guest", "host", "admin"] }, age: { type: Number, required: [true, "How old?"] }, email: { type: String, unique: true }')),
    ["User: “role”, allowed values: guest, host → guest, host, admin", "User: “age”: optional → required", "User: new column “email”"]);
  const words = (fields) => `import { defineSchema, defineTable } from "convex/server";\nimport { v } from "convex/values";\nexport default defineSchema({ words: defineTable({ text: v.string()${fields} }).index("by_text", ["text"]) });\n`;
  assert.deepEqual(models("convex/schema.ts", words(""), words(", note: v.optional(v.string())")), ["Words: new column “note”"]);
});

test("the first check of what a form is given is said, and one more field of a schema by its rule alone", () => {
  const pay = (schema, how = "") => `import { z } from "zod";\n${schema}export function Pay() { const form = useForm(${how}); return <form onSubmit={go}><input name="amount" /></form>; }\n`;
  const lines = (a, b) => backendLines({ files: [{ file: "components/pay.tsx", before: a, after: b }], deep: true }).map((l) => l.name);
  const schema = "const schema = z.object({ amount: z.number().positive(), kind: z.string() });\n", used = "{ resolver: zodResolver(schema) }";
  assert.deepEqual(lines(pay(""), pay(schema, used)), ["Pay: changed, now checks “amount” and “kind” before it goes on"]);
  assert.ok(!lines(pay(schema, used), pay(schema.replace("kind:", "note: z.string(), kind:"), used)).some((l) => /checks/.test(l)));
  assert.ok(!lines(pay('import { schema } from "./schema";\n', used), pay(schema, used)).some((l) => /checks/.test(l)), "it may have checked them there");
  assert.deepEqual(rules("const Row = z.object({ id: z.string() });\ntype Row = z.infer<typeof Row>;", "const Row = z.object({ id: z.string(), code: z.string() });\ntype Row = z.infer<typeof Row>;"), [], "read as a type alone");
  const send = (off) => `export function Pay() { const { formState } = useForm(); return <button type="submit"${off}>Pay</button>; }`;
  assert.deepEqual(rules(send(""), send(" disabled={!formState.isValid || isPending}"), "pay.tsx"), ["Button “Pay” is off until: never → the form is valid"]);
});

test("the words of a query tell its two versions apart, or say nothing", () => {
  const read = (where) => part(`const load = async (memberId, seat) => { const held = await prisma.seat.findUnique({ where: { ${where} } }); return held; }; load(orders);`);
  const lines = (a, b) => backendLines({ files: [{ file: "app/api/seats/route.ts", before: read(a), after: read(b) }], deep: true }).map((l) => l.name).join("; ");
  assert.ok(!/no longer where/.test(lines("id: seat", "id: seat.id")), lines("id: seat", "id: seat.id"));
  const both = lines("id: seat", "memberId_roomId: { memberId, roomId: seat }");
  assert.ok(!both.includes("member id room id"), both);
});

test("a cookie set through a helper and the shape a model answers in claim nothing", () => {
  assert.ok(facts('Cookies.set(headers, KEY, token)').includes("unsaid cookie"));
  assert.ok(facts('res.cookie("session", token, { httpOnly: true })').some((f) => f.startsWith("cookie ")));
  assert.ok(facts("const Form = z.object({ name: z.string() })").includes("checks name"));
  assert.ok(!facts("const RankOutput = z.object({ name: z.string() })").includes("checks name"));
});

test("a control that was there and did nothing is not new, and one drawn by an editor is not gone", () => {
  const vue = (body) => `<template><div>${body}</div></template>\n<script setup>\nconst card = ref({});\n</script>\n`;
  const lines = (a, b) => backendLines({ files: [{ file: "components/Card.vue", before: vue(a), after: vue(b) }], deep: true }).map((l) => l.name).join("; ");
  assert.ok(!/button|field/.test(lines('<input type="text"><button>Save</button>', '<input v-model="card.title" type="text"><button @click="save">Save</button>')));
  assert.ok(!/field/.test(lines('<textarea v-model="card.about" placeholder="Your story"/>', '<Editor :value="card.about" @change="set"/>')));
  assert.match(lines("<p>Card</p>", '<input v-model="card.title"><button @click="save">Save</button>'), /button “Save”/);
  assert.ok(facts("return <input name={`phone-${i}`} />").includes("unsaid field phone"));
});
