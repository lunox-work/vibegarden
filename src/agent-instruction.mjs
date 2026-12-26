// The few lines `vibegarden init` leaves for the coding agent, in the file it
// reads its standing instructions from: write down each change, logic and
// visual (src/change-notes.mjs reads what it writes). Asked, never held to: no
// hook looks whether it did, and a change with no note is read from the code.
// Marked, so that init finds them again, updates them where they stand and
// takes them out where the settings say "changes": "deterministic". The marks
// are not those of 0.5.0's note, which init takes out (withoutOldNote).
// Spec: docs/specs/2026-12-26-change-notes-design.md
import { readFile, realpath, stat } from "node:fs/promises";
import { join } from "node:path";
import { NOTES_FOLDER } from "./change-notes.mjs";

const START = "<!-- vibegarden:changes:start -->", END = "<!-- vibegarden:changes:end -->";
const OLD_START = "<!-- vibegarden:start -->", OLD_END = "<!-- vibegarden:end -->";

// at: the app's folder from the repository's top, "" for the repository's own.
// Laid out as Prettier leaves it, so that an app that formats its Markdown and
// a later init don't undo each other
export function instruction(at = "") {
  const folder = `${at ? `${at}/` : ""}${NOTES_FOLDER}/`;
  return `${START}

## Write down what you change (Vibegarden)

When you change what this app does or shows, finish by writing one new file, \`${folder}<date>-<a few words>.json\`, before you commit. The person reads it in Vibegarden, beside the pages before and after.

\`\`\`json
{
  "version": 1,
  "lines": [
    {
      "kind": "logic",
      "page": "/checkout",
      "says": "Free delivery starts at $50, was $75",
      "file": "src/cart/delivery.ts",
      "code": "subtotal >= 50"
    },
    {
      "kind": "visual",
      "page": "/checkout",
      "says": "A bar shows how far the cart is from free delivery",
      "file": "src/cart/DeliveryBar.tsx",
      "code": "<DeliveryBar left={50 - subtotal} />"
    }
  ]
}
\`\`\`

- One line for each thing that changed. \`logic\`: what the app does (rules, limits, checks, who may do what, what is saved or fetched, errors). \`visual\`: what a page shows.
- \`says\`: what is different for the people who use the app, in one plain sentence, with the old value where there was one. Say what the code does now, not what was asked for.
- \`file\` and \`code\`: the file, and a short piece copied exactly from a line you changed. For something you removed, copy the code that went. A line whose code isn't in the change is left out.
- \`page\`: the page's route. Leave it out where no page shows it.
- \`replay\`: optional, beside \`lines\`, and only where it takes a click to see the change (a dialog, an error, a second step). The steps to it, like \`"replay": [{ "goto": "/checkout" }, { "click": { "role": "button", "name": "Details" } }]\`. Also \`fill\` and \`select\`, each with a \`value\`, and \`press\`, a key. Name a thing by its \`role\` and \`name\`, or by \`label\`, \`text\` or \`placeholder\`. Vibegarden plays them in throwaway copies of the app. End before a step that saves, pays, sends or deletes.
- Write none for a refactor, tests, docs or formatting. Don't edit older files there. Never put a key, a password or personal data in one.

${END}`;
}

function without(text, start, end) {
  const from = text?.indexOf(start) ?? -1, to = text?.indexOf(end) ?? -1;
  if (from < 0 || to < from) return null;
  const before = text.slice(0, from).replace(/\s*$/, ""), after = text.slice(to + end.length).replace(/^\s*/, "");
  return [before, after].filter(Boolean).join("\n\n") + (before || after ? "\n" : "");
}
// The file without 0.5.0's note, or without ours; null where it has none
export const withoutOldNote = (text) => without(text, OLD_START, OLD_END);
export const withoutInstruction = (text) => without(text, START, END);
// The file with ours, in place of an older one or at its end; null where it is
// there as it should be
export function withInstruction(text, at = "") {
  const wanted = instruction(at);
  if (text === null || !text.trim()) return `${wanted}\n`;
  const from = text.indexOf(START), to = text.indexOf(END);
  const next = from >= 0 && to > from ? text.slice(0, from) + wanted + text.slice(to + END.length) : `${text.trimEnd()}\n\n${wanted}\n`;
  return next === text ? null : next;
}

const textOf = (path) => readFile(path, "utf8").catch((error) => { if (error.code === "ENOENT") return null; throw error; });
const isThere = (path) => stat(path).then(() => true, () => false);
const IMPORTS_AGENTS = /^@(?:\.\/)?AGENTS\.md\s*$/m;

// What init writes for the agent, as its other writes: [{ path, text, said }].
// Most agents read AGENTS.md; Claude Code reads CLAUDE.md, which may import it;
// Replit's reads replit.md, and Bolt's .bolt/prompt, written only for an app
// that is theirs. on: false takes ours out. preview: an app builder's, with no
// Claude Code to write a CLAUDE.md for
export async function instructionWrites({ dir, at = "", shown, on = true, preview = false }) {
  const writes = [], met = new Set();
  const edit = async (name, { wanted = on, create = true } = {}) => {
    const path = join(dir, name), text = await textOf(path);
    if (text === null && (!wanted || !create)) return;
    // CLAUDE.md is often a link to AGENTS.md: one file, written once
    const real = await realpath(path).catch(() => path);
    if (met.has(real)) return;
    met.add(real);
    const cleaned = withoutOldNote(text), held = cleaned ?? text;
    const next = wanted ? withInstruction(held, at) : withoutInstruction(held);
    if (next === null && cleaned === null) return;
    const said = [];
    if (cleaned !== null) said.push(`Took the old Vibegarden note out of ${shown(path)}: recording every change before and after is set aside for now`);
    if (next !== null) said.push(!wanted ? `Took the Vibegarden note for your coding agent out of ${shown(path)}`
      : `${text === null ? "Wrote a note for your coding agent in" : withoutInstruction(held) !== null ? "Updated the note for your coding agent in" : "Added a note for your coding agent to"} ${shown(path)}: it writes down what each change did, and Changes shows it`);
    writes.push({ path, text: next ?? cleaned, said: said.join("\n") });
  };
  await edit("AGENTS.md");
  const claude = await textOf(join(dir, "CLAUDE.md"));
  if (claude === null) { if (on && !preview) writes.push({ path: join(dir, "CLAUDE.md"), text: "@AGENTS.md\n", said: `Wrote ${shown(join(dir, "CLAUDE.md"))}, which points Claude Code at AGENTS.md`, flag: "wx" }); }
  // One that brings AGENTS.md in has ours already
  else await edit("CLAUDE.md", { wanted: on && !IMPORTS_AGENTS.test(claude) });
  if (on && await isThere(join(dir, ".replit"))) await edit("replit.md"); else await edit("replit.md", { create: false });
  if (on && await isThere(join(dir, ".bolt"))) await edit(".bolt/prompt"); else await edit(".bolt/prompt", { create: false });
  return writes;
}
