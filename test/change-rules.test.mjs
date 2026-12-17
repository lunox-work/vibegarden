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

test("a constant from another file counts where it is used", () => {
  const use = { "upload.tsx": 'import { MAX_FILES } from "./limits"; export function Upload({ files }) { if (files.length > MAX_FILES) return null; }' };
  const [before, after] = [{ ...use, "limits.ts": "export const MAX_FILES = 3;" }, { ...use, "limits.ts": "export const MAX_FILES = 10;" }];
  const rules = rulesBetween(["limits.ts", "upload.tsx"], side(before), side(after));
  assert.deepEqual(rules, [{ file: "upload.tsx", kind: "limit", name: "Max files", before: "3", after: "10" }]);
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
