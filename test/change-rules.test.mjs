// The rules a change made another, read from the code of both versions: what
// is one, what it is called, and what is left out.
// docs/specs/2026-12-16-named-changes-design.md
import assert from "node:assert/strict";
import { test } from "node:test";
import { constantsChanged, rulesBetween } from "../src/change-rules.mjs";

const side = (files) => ({ text: (file) => files[file] ?? null, resolve: (from, name) => { const at = `${name.replace(/^\.\//, "")}.ts`; return files[at] ? at : null; } });
// One file's two versions, said: "Max upload size: 10 MB → 100 MB"
function said(before, after, more = {}) {
  const [a, b] = [before, after].map((x) => (typeof x === "string" ? { "a.tsx": x } : x));
  return rulesBetween(Object.keys({ ...a, ...b }), side({ ...a, ...more }), side({ ...b, ...more })).map((r) => `${r.name}: ${r.before} → ${r.after}`);
}

test("a limit something is compared with, by its constant's name, its sums worked out", () => {
  const upload = (name, value) => `const ${name} = ${value};\nexport function Upload() { const onDrop = (file) => { if (file.size > ${name}) throw new Error("Too large"); }; }`;
  assert.deepEqual(said(upload("MAX_UPLOAD_SIZE", "10 * 1024 * 1024"), upload("MAX_UPLOAD_SIZE", "100 * 1024 * 1024")), ["Max upload size: 10 MB → 100 MB"]);
  assert.deepEqual(said(upload("MAX_UPLOAD_SIZE", "10_000_000"), upload("maxPhotoBytes", "25 * 1000 * 1000")), ["Max photo: 10 MB → 25 MB"], "renamed, its use not moved");
  assert.deepEqual(said(upload("MAX_UPLOAD_SIZE", "10 * 1024 * 1024"), upload("UPLOAD_LIMIT", "1024 * 1024 * 10")), [], "the same, written otherwise");
  // With its unit in its name, or divided down
  const mb = (n) => `const MAX_FILE_MB = ${n}; function check(file) { return file.size / 1024 / 1024 <= MAX_FILE_MB; }`;
  assert.deepEqual(said(mb(5), mb(20)), ["Max file: 5 MB → 20 MB"]);
  // Written where it is used
  const bare = (n) => `function save(tags) { if (tags.length > ${n}) return; }`;
  assert.deepEqual(said(bare(5), bare(8)), ["Tags limit: 5 → 8"]);
  const weak = (n) => `const ok = (password) => password.length >= ${n};`;
  assert.deepEqual(said(weak(8), weak(12)), ["Password length limit: 8 → 12"]);
  // A member of an object of limits
  const limits = (n) => `const LIMITS = { photos: ${n}, notes: 3 } as const; function add(photos) { if (photos.length >= LIMITS.photos) return; }`;
  assert.deepEqual(said(limits(4), limits(12)), ["Photos: 4 → 12"]);
});

test("a first limit on a field of a schema has none before it", () => {
  const schema = (notes) => `const project = z.object({ name: z.string().max(80), notes: ${notes} });`;
  assert.deepEqual(said(schema("z.string().optional()"), schema("z.string().max(500).optional()")), ["Notes max length: none → 500"]);
  assert.deepEqual(said(schema("z.number()"), schema("z.number().max(9)")), ["Notes max: none → 9"]);
  assert.deepEqual(said(schema("text.optional()"), schema("z.string().max(500)")), [], "one written elsewhere may have had its own");
  assert.deepEqual(said("const other = 1;", schema("z.string()")), [], "a new field has no before");
});

test("a constant from another file counts where it is used", () => {
  const use = { "upload.tsx": 'import { MAX_FILES } from "./limits"; export function Upload({ files }) { if (files.length > MAX_FILES) return null; }' };
  const [before, after] = [{ ...use, "limits.ts": "export const MAX_FILES = 3;" }, { ...use, "limits.ts": "export const MAX_FILES = 10;" }];
  const rules = rulesBetween(["limits.ts", "upload.tsx"], side(before), side(after));
  assert.deepEqual(rules.map(({ file, kind, name, before, after }) => ({ file, kind, name, before, after })), [{ file: "upload.tsx", kind: "limit", name: "Max files", before: "3", after: "10" }]);
  // Its code is where it is written, in the other file
  assert.deepEqual(rules[0].code.after, { file: "limits.ts", line: 1, text: "export const MAX_FILES = 10;", mark: [25, 27] });
  assert.equal(constantsChanged("limits.ts", side(before), side(after)), true);
  assert.equal(constantsChanged("limits.ts", side(before), side(before)), false);
});

test("a validator's limits, a form field's rules and where things lead", () => {
  const schema = (n, m) => `const schema = z.object({ email: z.string().email().max(${n}), seats: z.coerce.number().min(${m}), tags: z.array(z.string()).max(5) });`;
  assert.deepEqual(said(schema(80, 1), schema(120, 2)), ["Email max length: 80 → 120", "Seats min: 1 → 2"]);
  const form = (more) => `export function Form() { return <form><label htmlFor="name">Full name *</label><input id="name" ${more} /><button type="submit">Send</button></form>; }`;
  assert.deepEqual(said(form("maxLength={40}"), form("maxLength={60} required")), ["Full name: optional → required", "Full name max length: 40 → 60"]);
  assert.deepEqual(said(form(""), form("{...rest}")), [], "what is spread on it may hold any of them");
  assert.deepEqual(said(form('accept=".jpg"'), form('accept=".jpg,.png"')), ["Full name file types: .jpg → .jpg, .png"]);
  const hook = (n) => `function Sign() { return <input {...register("userName", { required: "Please", maxLength: { value: ${n}, message: "Too long" } })} />; }`;
  assert.deepEqual(said(hook(20), hook(30)), ["User name max length: 20 → 30"]);
  const nav = (a, b) => `function Nav() { const navigate = useNavigate(); const handleSave = () => { navigate("${b}"); }; return <a href="${a}">Get started</a>; }`;
  assert.deepEqual(said(nav("/signup", "/done"), nav("/start", "/thanks")), ["Link “Get started” leads to: /signup → /start", "Save leads to: /done → /thanks"].sort((a, b) => (a.startsWith("Save") ? -1 : 1)));
});

test("nobody meets a cache's age, an animation's length or the width of a screen", () => {
  const all = (n) => `
    const CACHE_AGE = ${n} * 1000, FADE_MS = ${n};
    function read(entry) { if (Date.now() - entry.at > CACHE_AGE) return null; }
    function Page() { if (window.innerWidth < ${n}) return null; for (let i = 0; i < ${n}; i++) {} if (scrollY > ${n}) return 1; setTimeout(go, FADE_MS); return <div style={{ transitionDuration: FADE_MS }} />; }
    const status = (response) => response.status >= ${n};
    const top = Math.max(${n}, 3);`;
  assert.deepEqual(said(all(40), all(50)), []);
});

test("two that can't be told apart are left out", () => {
  const two = (a, b) => `function add(items) { if (items.length > ${a}) warn(); if (items.length > ${b}) stop(); }`;
  assert.deepEqual(said(two(5, 10), two(5, 20)), []);
  const links = (a, b) => `const Menu = () => <nav><a href="/a">More</a><a href="${a}">More</a></nav>;`;
  assert.deepEqual(said(links("/b"), links("/c")), []);
  // Nor one that came, or one that went
  assert.deepEqual(said("function add(items) {}", "function add(items) { if (items.length > 5) return; }"), []);
});

test("a file that isn't there, or can't be read as code, has no rules", () => {
  assert.deepEqual(rulesBetween(["gone.ts"], side({}), side({ "gone.ts": "if (a.size > 3) {}" })), []);
  assert.deepEqual(said("function ( {{{", "const = ="), []);
});

test("each rule has the lines that hold it in each version, and what it is on the page where that is certain", () => {
  const read = (a, b) => rulesBetween(["a.tsx"], side({ "a.tsx": a }), side({ "a.tsx": b }));
  // A sum written where it is declared, the use further down
  const upload = (n) => `const MAX_UPLOAD_SIZE =\n  ${n} * 1024 * 1024;\n\nexport function Upload() {\n  const onDrop = (file) => {\n    if (file.size > MAX_UPLOAD_SIZE) throw new Error("Too large");\n  };\n}`;
  const [limit] = read(upload(10), upload(100));
  assert.deepEqual(limit.code.before, { file: "a.tsx", line: 1, text: "const MAX_UPLOAD_SIZE =\n  10 * 1024 * 1024;", mark: [26, 42] });
  assert.equal(limit.code.after.text.slice(...limit.code.after.mark), "100 * 1024 * 1024");
  assert.equal(limit.match, undefined, "a limit is on no part a page shows");
  assert.equal(limit.plain, undefined);

  // A field with its label: its indent taken off, the attribute marked
  const form = (more) => `export function Form() {\n  return (\n    <form>\n      <label htmlFor="name">Full name *</label>\n      <input\n        id="name"\n        ${more}\n      />\n    </form>\n  );\n}`;
  const [field] = read(form("maxLength={40}"), form("maxLength={60}"));
  assert.equal(field.name, "Full name max length");
  assert.deepEqual(field.match, { before: { k: "field", l: "Full name" }, after: { k: "field", l: "Full name" } });
  assert.equal(field.code.after.text, "<input\n  id=\"name\"\n  maxLength={60}\n/>");
  assert.equal(field.code.after.text.slice(...field.code.after.mark), "60");
  assert.equal(field.code.after.line, 5);
  // Required, where it had none: the tag before, the attribute after
  const [needed] = read(form(""), form("required"));
  assert.equal(needed.code.after.text.slice(...needed.code.after.mark), "required");
  assert.match(needed.code.before.text.slice(...needed.code.before.mark), /^<input/);
  // A pattern reads better as code
  const [pattern] = read(form('pattern="[a-z]+"'), form('pattern="[a-z0-9]+"'));
  assert.equal(pattern.plain, false);

  // A name in the code is no label on the page
  const hook = (n) => `function Sign() { return <input {...register("userName", { maxLength: { value: ${n}, message: "Too long" } })} />; }`;
  const [named] = read(hook(20), hook(30));
  assert.equal(named.match, undefined);
  assert.equal(named.code.after.text.slice(...named.code.after.mark), "30");

  // A link by its words, a button by its kind, a redirect on the whole page
  const nav = (a, b, c) => `function Nav() { const navigate = useNavigate(); const handleSave = () => { navigate("${b}"); }; return <><a href="${a}">Get started</a><Button href="${c}">Pricing</Button></>; }`;
  const rules = read(nav("/signup", "/done", "/plans"), nav("/start", "/thanks", "/pricing"));
  const by = Object.fromEntries(rules.map((r) => [r.name, r]));
  assert.deepEqual(by["Link “Get started” leads to"].match.after, { k: "link", x: "Get started" });
  assert.deepEqual(by["Button “Pricing” leads to"].match.after, { k: "button", x: "Pricing" });
  assert.deepEqual(by["Save leads to"].match.after, { page: true });
  assert.equal(by["Save leads to"].code.after.text.slice(...by["Save leads to"].code.after.mark), '"/thanks"');
});
