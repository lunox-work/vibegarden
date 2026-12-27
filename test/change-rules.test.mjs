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
  assert.equal(constantsChanged("limits.ts", side(before), side(after)).length > 0, true);
  assert.equal(constantsChanged("limits.ts", side(before), side(before)), null);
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
  assert.deepEqual(said(two(5, 10), two(6, 20)), []);
  // But one that is as it was leaves the other to be told
  assert.deepEqual(said(two(5, 10), two(5, 20)), ["Items limit: 10 → 20"]);
  // Nor the other way about: one that asks what the other still asks
  assert.deepEqual(said(two(5, 5), two(20, 5)), ["Items limit: 5 → 20"]);
  assert.deepEqual(said(two(5, 20), two(20, 5)), [], "the two only changed places");
  const links = (a, b) => `const Menu = () => <nav><a href="${a}">More</a><a href="${b}">More</a></nav>;`;
  assert.deepEqual(said(links("/a", "/b"), links("/c", "/d")), []);
  assert.deepEqual(said(links("/a", "/b"), links("/a", "/c")), ["Link “More” leads to: /b → /c"]);
});

test("a limit that came or went is said where it stops somebody, and not where it may live on elsewhere", () => {
  const add = (body, more = "") => `${more}export function Team({ members }) { ${body} save(); }`;
  const full = "if (members.length >= 5) return;";
  assert.deepEqual(said(add(""), add(full)), ["Members limit: none → 5"]);
  assert.deepEqual(said(add(full), add("")), ["Members limit: 5 → none"]);
  assert.deepEqual(said(add(""), add("const off = <Button disabled={members.length >= 5} />;")), ["Members limit: none → 5"]);
  // Only its one side has code to show
  const [came] = rulesBetween(["a.tsx"], side({ "a.tsx": add("") }), side({ "a.tsx": add(full) }));
  assert.deepEqual([came.code.before, came.code.after.text.slice(...came.code.after.mark)], [undefined, "5"]);
  // What only picks what to draw, and a question whether there is any
  assert.deepEqual(said(add(""), add("const more = members.length > 5 ? <All /> : null;")), []);
  assert.deepEqual(said(add(""), add("if (members.length > 5) return <All />;")), []);
  assert.deepEqual(said(add(""), add("if (members.length < 1) return;")), []);
  // In a function, or a file, that is new or gone
  assert.deepEqual(said("export const a = 1;", add(full)), []);
  assert.deepEqual(said({ "a.tsx": add(full) }, {}), []);
  // Handed to a call, asked of another name, of a limit only the app knows,
  // or moved within the file or to another
  assert.deepEqual(said(add(full), add("if (tooBig(members)) return;")), []);
  assert.deepEqual(said(add(full), add("if (isFull) return;")), []);
  assert.deepEqual(said(add("if (members.length >= plan.seats) return;"), add(full)), []);
  assert.deepEqual(said(add(full, "function check(members) { }"), add("", `function check(members) { ${full} }`)), []);
  assert.deepEqual(said({ "a.tsx": add(full), "b.ts": "export function check(members) { }" }, { "a.tsx": add(""), "b.ts": `export function check(members) { ${full} }` }), []);
});

test("a limit is the same one though its boundary moved, or what holds it was renamed", () => {
  const team = (test, { name = "Team", of = "members" } = {}) => `export function ${name}({ ${of} }) { if (${of}.length ${test}) return; }`;
  assert.deepEqual(said(team("> 5"), team(">= 5")), ["Members limit: more than 5 → 5 or more"]);
  assert.deepEqual(said(team("> 5"), team(">= 10")), ["Members limit: more than 5 → 10 or more"]);
  assert.deepEqual(said(team("> 1"), team("> 3")), ["Members limit: 1 → 3"]);
  // The same numbers, asked the other way round
  assert.deepEqual(said(team("> 5"), team("<= 5")), []);
  assert.deepEqual(said(team("> 5"), team(">= 6")), []);
  assert.deepEqual(said(team("> 5"), team("> 10", { name: "TeamPage" })), ["Members limit: 5 → 10"]);
  assert.deepEqual(said(team("> 5"), team("> 5", { name: "TeamPage" })), []);
  assert.deepEqual(said(team("> 5"), team("> 10", { of: "people" })), ["People length limit: 5 → 10"]);
  assert.deepEqual(said(team("> 5"), team("> 5", { of: "people" })), []);
  // The least and the most of one thing
  const range = (a, b) => `function save(age) { if (age < ${a} || age > ${b}) return; }`;
  assert.deepEqual(said(range(18, 65), range(21, 70)), ["Age limit: 18 → 21", "Age limit: 65 → 70"]);
});

test("what a schema asks: the least it takes, whether it has to be there, and what it may be", () => {
  const schema = (of) => `const user = z.object({ password: ${of} });`;
  assert.deepEqual(said(schema("z.string()"), schema("z.string().min(8)")), ["Password min length: none → 8"]);
  assert.deepEqual(said(schema("z.string().min(8)"), schema("z.string()")), ["Password min length: 8 → none"]);
  assert.deepEqual(said(schema("z.array(z.string())"), schema("z.array(z.string()).min(2)")), ["Password min items: none → 2"]);
  assert.deepEqual(said(schema("z.string().optional()"), schema("z.string()")), ["Password: optional → required"]);
  assert.deepEqual(said(schema('z.enum(["a", "b"])'), schema('z.enum(["a", "b", "c"])')), ["Password choices: a, b → a, b, c"]);
  assert.deepEqual(said(schema("z.string().nonempty()"), schema("z.string().min(8)")), ["Password min length: 1 → 8"]);
});

test("who is let in is a rule: a role that is another, one more, and a check that came or went", () => {
  const page = (body, more = "") => `${more}export function Admin({ user }) { ${body} return <Panel />; }`;
  const only = (...roles) => `if (${roles.map((role) => `user.role !== "${role}"`).join(" && ")}) return null;`;
  assert.deepEqual(said(page(only("admin")), page(only("editor"))), ["User role checked: admin → editor"]);
  assert.deepEqual(said(page(only("admin")), page(only("admin", "editor"))), ["User role checked: admin → admin, editor"]);
  assert.deepEqual(said(page(only("admin", "editor")), page('if (!["editor", "admin"].includes(user.role)) return null;')), [], "the same, written otherwise");
  assert.deepEqual(said(page(only("admin")), page("")), ["User role checked: admin → none"]);
  assert.deepEqual(said(page(""), page(only("admin"))), ["User role checked: none → admin"]);
  assert.deepEqual(said(page('if (!hasRole("admin")) return null;'), page('if (!hasRole("editor")) return null;')), ["Role checked: admin → editor"]);
  const gate = (role) => `const App = () => <RequireRole role="${role}"><Panel /></RequireRole>;`;
  assert.deepEqual(said(gate("admin"), gate("editor")), ["Panel role checked: admin → editor"], "by what it stands round");
  // Never said to be gone where another name may ask it
  assert.deepEqual(said(page(only("admin")), page("if (!isAdmin) return null;")), []);
  assert.deepEqual(said(page(only("admin")), page("if (!allowed(user)) return null;")), []);
  // Who says a line of a chat, a part of a page, a thing's own role
  const other = (of, value) => `const Line = ({ message, repo }) => (${of} === "${value}" ? <A /> : <B />);`;
  assert.deepEqual(said(other("message.role", "user"), other("message.role", "assistant")), []);
  assert.deepEqual(said(other("repo.role", "source"), other("repo.role", "fork")), []);
  const aria = (role) => `const App = () => <div role="${role}"><Tab role="${role}" /></div>;`;
  assert.deepEqual(said(aria("button"), aria("link")), []);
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

test("who may, whether someone must be signed in, and whether they are asked first", () => {
  const gate = (test) => `export default function Panel() { const { user } = useAuth(); if (${test}) return <Navigate to="/login" />; return <main />; }`;
  assert.deepEqual(said(gate('user.role !== "admin"'), gate('user.role !== "editor"')), ["User role checked: admin → editor"]);
  const list = (button) => `export function Row({ project }) { const { user } = useAuth(); return <li>{project.name}${button}</li>; }`;
  assert.deepEqual(said(list("<button onClick={remove}>Delete</button>"), list('{user.role === "admin" && <button onClick={remove}>Delete</button>}')), ["“Delete” shown to: everyone → admin"]);
  const remove = (ask) => `export function Row({ id }) { const handleDelete = async () => { ${ask}await api.remove(id); }; return <button onClick={handleDelete}>Delete</button>; }`;
  assert.deepEqual(said(remove(""), remove('if (!window.confirm("Delete it?")) return; ')), ["Delete asks first: no → yes"]);
});

test("a field that must be filled in, and what a format takes", () => {
  const schema = (field) => `const profile = z.object({ name: z.string(), site: ${field} });`;
  assert.deepEqual(said(schema("z.string().optional()"), schema("z.string()")), ["Site: optional → required"]);
  assert.deepEqual(said(schema("z.string()"), schema("z.string().url()")), ["Site format: any → url"]);
  const send = (test) => `export function Form() { const [title, setTitle] = useState(""); const submit = () => { if (${test}) { toast.error("Title is required"); return; } save(title); }; return <button onClick={submit}>Save</button>; }`;
  assert.deepEqual(said(send("false"), send("!title.trim()")), ["Title: optional → required"]);
});

test("a limit each plan has of its own is said for that plan", () => {
  const plans = (n) => `const LIMITS = { free: 3, pro: ${n} }; export function add(plan, projects) { if (projects.length >= LIMITS[plan]) throw new Error("Too many"); }`;
  assert.deepEqual(said(plans(20), plans(50)), ["Pro projects limit: 20 → 50"]);
});

test("where a button and a saved form lead, and nothing where only the names in the code changed", () => {
  const go = (to) => `export function Start() { const navigate = useNavigate(); return <button onClick={() => navigate("${to}")}>Get started</button>; }`;
  assert.deepEqual(said(go("/signup"), go("/plans")), ["Button “Get started” leads to: /signup → /plans"]);
  const add = (name, item) => `export function Tags() { const [${name}, setAll] = useState([]); const add = (${item}) => { if (${name}.length >= 5) return; setAll([...${name}, ${item}]); }; return <button onClick={add}>Add</button>; }`;
  assert.deepEqual(said(add("tags", "tag"), add("labels", "label")), []);
});

test("who sees a button, who is asked for, and what holds one back, in the words of the code", () => {
  const page = (gate) => `export function Bar({ user, name }) { return <div>${gate('<button onClick={remove}>Delete</button>')}</div>; }`;
  const role = (test) => page((b) => `{${test} && ${b}}`);
  assert.deepEqual(said(role('user.role === "admin"'), role('user.role === "owner"')), ["“Delete” shown to: admin → owner"]);
  assert.deepEqual(said(role('user.role === "admin"'), role('user.role !== "guest"')), ["“Delete” shown to: admin → any but guest"]);
  assert.deepEqual(said(page((b) => b), role('user.role === "admin"')), ["“Delete” shown to: everyone → admin"]);
  // Held back in a way that can't be read is never "everyone"
  assert.deepEqual(said(role("canDelete(user)"), role('user.role === "admin"')).filter((line) => /everyone/.test(line)), []);
  const save = (off) => `export function Form() { const [name, setName] = useState(""); return <button${off} onClick={send}>Save</button>; }`;
  assert.deepEqual(said(save(""), save(" disabled={!name}")), ["Button “Save” is off until: never → name"]);
});

test("a number with a name of its own is told where nothing is held against it, and one of how it is drawn is not", () => {
  assert.deepEqual(said("const DAYS_BACK = 60;\nexport const from = (now) => start(now, DAYS_BACK);\n", "const DAYS_BACK = 30;\nexport const from = (now) => start(now, DAYS_BACK);\n"), ["Days back: 60 → 30"]);
  assert.deepEqual(said("const BAR_WIDTH = 60;\nconst CACHE_TTL = 5;\n", "const BAR_WIDTH = 30;\nconst CACHE_TTL = 9;\n"), []);
});

test("what works only for those who pay, and what only some are shown, is told by its words", () => {
  const page = (off) => `export function Menu({ state, offline }) { const hasPro = state !== "free"; return <ListItemButton onClick={() => open(1)} disabled={${off}}><ListItemText primary="Export" /></ListItemButton>; }`;
  assert.deepEqual(said(page("offline"), page("offline || !hasPro")), ["“Export” works for: everyone → people who pay"]);
  const home = (link) => `export function Home({ user }) { return <main>${link}</main>; }`, link = `<Link to="/register">Create account</Link>`;
  assert.deepEqual(said(home(link), home(`{!user && (${link})}`)), ["“Create account” shown to: everyone → signed-out people"]);
});

test("a part put inside a provider is shown to whom it was", () => {
  const page = (tab) => `export function Page({ hasPro }) { return <main>{hasPro ? ${tab} : <Locked />}</main>; }`;
  assert.deepEqual(said(page("<TrendsTab />"), page("<QueryClientProvider client={client}><TrendsTab /></QueryClientProvider>")), []);
});

test("a limit asked the other way round by now is there still", () => {
  const post = (click) => `export function Post({ level }) { const [open, setOpen] = useState(false); const onClick = () => { ${click} }; return <p onClick={onClick}>{open && level < 2 && <Reply />}</p>; }`;
  const stops = "if (level >= 2) { return; }";
  assert.deepEqual(said(post(`${stops} location.hash = "a";`), post("setOpen(true);")), []);
  assert.deepEqual(said(post(`${stops.replace("2", "4")} location.hash = "a";`), post("setOpen(true);")).length, 1, "another number is another limit");
});

test("state that is new was not optional before", () => {
  const form = (top, check) => `export function Form() { const [amount, setAmount] = useState(""); ${top} const send = () => { ${check} if (!amount) { toast.error("Give an amount"); return; } save(amount); }; return <form onSubmit={send} />; }`;
  assert.deepEqual(said(form("", ""), form('const [destination, setDestination] = useState("server");', 'if (!destination) { toast.error("Pick one"); return; }')).filter((l) => /optional/.test(l)), []);
});

test("the shape an AI model answers in is no form", () => {
  const schema = (field, use) => `const draft = z.object({ title: z.string()${field} });\n${use}`, at = (use) => said(schema("", use), schema(", reason: z.string()", use));
  assert.deepEqual(at("export const save = (input) => draft.parse(input);"), ["Reason: not asked for → required"]);
  assert.deepEqual(at("export const ask = (text) => generateObject({ model, prompt: text, schema: draft });"), []);
  assert.deepEqual(at("export const ask = (text) => extract({ system: RULES, user: text, parse: (input) => draft.parse(input) });"), []);
  assert.deepEqual(at("export const ask = (text) => client.parse({ input: text, format: zodResponseFormat(draft, \"draft\") });"), []);
});
