// Point and ask: parts of a page picture, and the one request a person's
// notes on them make. Shared by the viewer (inlined by src/render.mjs beside
// journeys.mjs, so it imports nothing else and touches no Node API) and the
// dev host's agent actions, so the request reviewed is the request sent.
// Spec: docs/specs/2026-12-10-point-and-ask-design.md
import { roleLabel } from "./journeys.mjs";
import { pageById, pageIn } from "./pages.mjs";

export const PART_CAP = 120;
export const NOTE_LIMIT = 12;
export const NOTE_TEXT = 1000;
const PICTURE_SIZES = ["desktop", "tablet", "phone"];

const NOTE_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const noteDate = (iso) => { if (!iso) return null; const d = new Date(iso); return Number.isNaN(d.getTime()) ? null : `${d.getUTCDate()} ${NOTE_MONTHS[d.getUTCMonth()]}`; };
const noteText = (value, max) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "");
const whole = (value, min, max) => Number.isInteger(value) && value >= min && value <= max;
// A path inside the app: relative, forward slashes, never climbing out
const CODE_FILE = /^(?![/\\])(?!.*(?:^|\/)\.\.(?:\/|$))[\w@+~ .()[\]{}$-]+(?:\/[\w@+~ .()[\]{}$-]+)*$/;

// One part, as a map or a note carries it, or null when it can't be read.
// `parent` is checked against the map by cleanElements
export function cleanPart(item) {
  if (!item || typeof item !== "object" || !Array.isArray(item.box) || item.box.length !== 4) return null;
  const box = item.box.map((v) => Math.round(Number(v)));
  if (box.some((v) => !Number.isFinite(v) || v < 0 || v > 100000) || box[2] < 1 || box[3] < 1) return null;
  const part = { box, tag: /^[a-z][a-z0-9-]{0,30}$/.test(item.tag ?? "") ? item.tag : "div" };
  const role = noteText(item.role, 30), name = noteText(item.name, 80), component = noteText(item.component, 60);
  if (/^[a-z]+$/.test(role)) part.role = role;
  if (name) part.name = name;
  Object.assign(part, cleanPlace(item));
  if (/^[A-Za-z_$][\w$.]*$/.test(component)) part.component = component;
  // Where a part that is a whole component is used, in the component that
  // uses it: the place that changes this part alone
  const use = item.use && typeof item.use === "object" ? cleanPlace(item.use) : {};
  if (use.file) {
    const by = noteText(item.use.component, 60);
    part.use = /^[A-Za-z_$][\w$.]*$/.test(by) ? { ...use, component: by } : use;
  }
  return part;
}
// A file in the app and its line, or nothing
function cleanPlace(item) {
  const file = typeof item.file === "string" ? item.file.slice(0, 240) : "";
  if (!file || !CODE_FILE.test(file)) return {};
  return whole(item.line, 1, 1e7) ? { file, line: item.line } : { file };
}

// A picture's map of parts, or null. Imported files and old reports go
// through here, so a map that doesn't read is no map, never half of one
export function cleanElements(map) {
  if (!map || typeof map !== "object" || !Array.isArray(map.viewport) || !Array.isArray(map.items)) return null;
  const [w, h] = map.viewport.map(Number);
  if (!whole(w, 1, 20000) || !whole(h, 1, 20000)) return null;
  const items = [];
  for (const raw of map.items.slice(0, PART_CAP)) {
    const part = cleanPart(raw);
    if (!part) return null;
    if (whole(raw.parent, 0, items.length - 1)) part.parent = raw.parent;
    items.push(part);
  }
  const from = ["react", "tagger", "attributes"].includes(map.from) ? map.from : null;
  return { viewport: [w, h], from, more: whole(map.more, 0, 1e6) ? map.more : 0, items };
}

const KIND_OF_ROLE = {
  button: "Button", link: "Link", heading: "Heading", img: "Picture", textbox: "Text box", searchbox: "Text box", combobox: "Choice",
  checkbox: "Checkbox", radio: "Choice", switch: "Switch", tab: "Tab", tablist: "Tabs", tabpanel: "Section", menuitem: "Menu item",
  option: "Choice", slider: "Slider", list: "List", listitem: "List item", navigation: "Menu", banner: "Header", contentinfo: "Footer",
  main: "Main", form: "Form", dialog: "Dialog", alert: "Message", region: "Section", table: "Table",
};
const KIND_OF_TAG = {
  a: "Link", button: "Button", img: "Picture", svg: "Picture", picture: "Picture", video: "Video", input: "Text box", textarea: "Text box",
  select: "Choice", label: "Label", ul: "List", ol: "List", li: "List item", nav: "Menu", header: "Header", footer: "Footer", main: "Main",
  form: "Form", section: "Section", article: "Section", aside: "Section", dialog: "Dialog", table: "Table", p: "Text", span: "Text",
  h1: "Heading", h2: "Heading", h3: "Heading", h4: "Heading", h5: "Heading", h6: "Heading",
};
// The part's kind in plain words: Button, Heading, Section, …
const partKind = (part) => KIND_OF_ROLE[part.role] ?? KIND_OF_TAG[part.tag] ?? "Part";
// Button “Choose Pro”
export function partName(part) {
  const name = part.name && part.name.length > 48 ? `${part.name.slice(0, 47)}…` : part.name;
  return name ? `${partKind(part)} “${name}”` : partKind(part);
}
// PlanCard · Button “Choose Pro”: the component the part is in, or, for a
// part that is a whole component, the one that uses it (Navbar · Button
// “Dashboard”). A component named as the part's kind says nothing more
export function partLabel(part, sep = " · ") {
  const name = partName(part), kind = partKind(part).toLowerCase();
  const by = [part.use?.component, part.component].find((c) => c && c.toLowerCase() !== kind);
  return by ? `${by}${sep}${name}` : name;
}
// Where the part is used first, then where it's made
const placeText = (p) => `${p.file}${p.line ? `, line ${p.line}` : ""}`;
export function codePlace(part) {
  const places = [part.use, part].filter((p) => p?.file).map(placeText);
  return places.length ? `In the code: ${places.join(", then ")}` : "Not tied to a line of code";
}
// For the agent, when a part has both: which place changes what
function sharedPlace(part) {
  if (!part.use?.file || !part.file) return null;
  const made = part.component ? `${part.component} itself` : "the shared part itself";
  return `The first place changes this part alone. The second is ${made}: a change there changes every place that uses it.`;
}

// One note, as the viewer keeps it and the host receives it, or null
export function cleanNote(note) {
  if (!note || typeof note !== "object") return null;
  const part = cleanPart(note.part), text = typeof note.text === "string" ? note.text.trim().slice(0, NOTE_TEXT) : "";
  if (!part || !text || typeof note.node !== "string" || note.node.length > 400) return null;
  const size = PICTURE_SIZES.includes(note.size) ? note.size : "desktop";
  const shot = typeof note.shot === "string" && /^shots\/[\w.-]+\.(?:png|jpe?g)$/.test(note.shot) ? note.shot : null;
  // Picked on the live page (src/viewer/frame.js): when, in place of a picture
  const live = !shot && typeof note.live === "string" && note.live.length <= 40 && noteDate(note.live) ? new Date(note.live).toISOString() : null;
  // The journey whose picture it was made on
  const role = typeof note.role === "string" && /^[\w-]{1,40}$/.test(note.role) ? note.role : null;
  // How wide the page was as the part's place was measured, and whether its
  // name was there more than once: for finding it again (src/change-asked.mjs)
  const width = whole(note.width, 200, 20000) ? note.width : null;
  return { node: note.node, ...(role ? { role } : {}), size, part, text, shot, ...(live ? { live } : {}), ...(width ? { width } : {}), ...(note.several === true ? { several: true } : {}) };
}

// What a request needs from the graph: who each journey is, a page by its
// id as a journey saw it, and where the output folder is
export function promptContext(graph) {
  const roles = new Map(graph.roles.map((r) => [r.name, r]));
  const out = String(graph.out ?? "").replace(/\/+$/, "");
  return {
    who: (name) => { const r = roles.get(name); return r?.label ?? roleLabel(r ?? { name }); },
    file: (rel) => (!rel ? null : /^\//.test(rel) || !out ? rel : `${out}/${rel}`),
    many: graph.roles.length > 1,
    node: (id, role = null) => { const found = pageById(graph, id); return found && (pageIn(graph, role ?? found.role, found.page.path) ?? found.page); },
  };
}

// The request: every note in the order it was made, each with its page,
// its part, where that is in the code and on the picture, and the change.
// `c` is promptContext(graph); `at` when the garden was made
export function notesPrompt(c, notes, { at = null } = {}) {
  const when = noteDate(at);
  const pictured = `a picture taken ${when ? `on ${when}` : "earlier"}`;
  const live = notes.filter((n) => n.live).map((n) => n.live).sort();
  const picked = !live.length ? pictured : live.length === notes.length ? `the live page on ${noteDate(live.at(-1))}` : `${pictured} or on the live page`;
  const lines = [
    `Make these changes to the app. Each note points at one part of a page, picked on ${picked}. The code may have moved since: check each place before editing.`,
  ];
  notes.forEach((note, i) => {
    const page = c.node(note.node, note.role);
    const where = page ? `${page.label} (${page.path})${c.many && page.role ? ` · ${c.who(page.role)}` : ""}` : "A page no longer in the garden";
    lines.push("", `${i + 1}. ${where}, ${note.size}`, `   The part: ${partLabel(note.part, " › ")}`, `   ${codePlace(note.part)}`);
    const shared = sharedPlace(note.part);
    if (shared) lines.push(`   ${shared}`);
    const picture = note.shot ? c.file(note.shot) : null;
    if (picture) {
      const [x, y, w, h] = note.part.box;
      lines.push(`   Picture: ${picture} (the part is at ${x}, ${y}, ${w} × ${h})`);
    }
    lines.push(`   Change: ${note.text.replace(/\s*\n\s*/g, " ")}`);
  });
  return lines.join("\n");
}
