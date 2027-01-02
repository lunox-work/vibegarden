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
import { ASKED_FOLDER } from "./change-understood.mjs";
import { byText } from "./util.mjs";

// The command the note asks for, and the one init lets Claude Code run
export const SHOTS_COMMAND = "npx vibegarden shots";
const START = "<!-- vibegarden:changes:start -->", END = "<!-- vibegarden:changes:end -->";
const TOP_START = "<!-- vibegarden:apps:start -->", TOP_END = "<!-- vibegarden:apps:end -->";
const OLD_START = "<!-- vibegarden:start -->", OLD_END = "<!-- vibegarden:end -->";

// at: the app's folder from the repository's top, "" for the repository's own.
// Laid out as Prettier leaves it, so that an app that formats its Markdown and
// a later init don't undo each other. shots: with the step that shows a before
// and after in its chat (src/shots.mjs); pulls: with the one for a pull
// request's description. Neither is for a builder's preview
export function instruction(at = "", { shots = true, pulls = true } = {}) {
  const top = at ? `${at}/` : "", folder = `${top}${NOTES_FOLDER}/`, asked = `${top}${ASKED_FOLDER}/`, ignore = `${top}.vibegarden/.gitignore`;
  return `${START}

## Write down what you change (Vibegarden)

When a request will change what this app does or shows, write two small files with the same name, \`<date>-<a few words>.json\`. The person reads them in Vibegarden, beside the pages before and after. Write none for a refactor, tests, docs or formatting.

**1. Before you start: what you were asked for,** in \`${asked}\`. Git ignores that folder, so it stays on this computer: never commit it. If \`${ignore}\` doesn't say \`asked/\`, add that line first.

\`\`\`json
{
  "asked": [
    { "id": 1, "kind": "logic", "page": "/checkout", "thing": "Free delivery", "after": "from $50" },
    { "id": 2, "kind": "logic", "page": "/checkout", "thing": "Free delivery", "who": "members", "stays": true },
    { "id": 3, "kind": "visual", "page": "/checkout", "thing": "“Pay now” button", "how": "larger" },
    { "id": 4, "kind": "visual", "page": "/checkout", "thing": "Bar for free delivery", "how": "new, shows how much is left" }
  ]
}
\`\`\`

- One line for each thing asked for. Keep what the person gave: where it is to change, names, addresses, numbers. Add nothing they didn't say: for "make it bigger" that is "larger", not a size or a place you chose. What you decide yourself goes in the second file alone.
- \`thing\`: what it is about, by its name. For a part of a page, the words on it in “quotes”, and what it is. \`who\`: only where it was asked for some people.
- Then one of these: \`after\`, the value asked for; \`how\`, what should be different, in a few words ("larger", "open in a new tab", "removed"); or \`"stays": true\`, for what was to stay as it is. "new" alone only says that it wasn't there.

**2. When it is done, before you commit: what you changed,** in \`${folder}\`. Commit this one with the change.

First read your whole change again (\`git diff\`, or the files you changed), as someone who didn't write it, and look for what it does beyond what was asked:

- Where else is the code you changed used, and what is different there now?
- What happens now to the other cases that go through it: nothing filled in, a failure, something saved earlier, another kind of user, the same thing done twice?
- What did the old code do, check or show that the new code doesn't?

Mend what is a mistake. What stays and people could notice gets its own line below, as much as what was asked for. Write only what you can point to in the code, and nothing where there is nothing.

\`\`\`json
{
  "version": 1,
  "lines": [
    {
      "for": 1,
      "kind": "logic",
      "page": "/checkout",
      "says": "Free delivery starts at $50, was $75",
      "file": "src/cart/delivery.ts",
      "code": "subtotal >= 50"
    },
    {
      "for": 4,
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
- \`for\`: the \`id\` of the thing asked for that the line does. Leave it out for what nobody asked for.
- \`says\`: what is different for the people who use the app, in one plain sentence, with the old value where there was one. Say what the code does now, not what was asked for.
- \`file\` and \`code\`: the file, and a short piece copied exactly from a line you changed. For something you removed, copy the code that went. A line whose code isn't in the change is left out.
- \`page\`: the page's route. Leave it out where no page shows it.
- \`replay\`: optional, beside \`lines\`, and only where it takes a click to see the change (a dialog, an error, a second step). The steps to it, like \`"replay": [{ "goto": "/checkout" }, { "click": { "role": "button", "name": "Details" } }]\`. Also \`fill\` and \`select\`, each with a \`value\`, and \`press\`, a key. Name a thing by its \`role\` and \`name\`, or by \`label\`, \`text\` or \`placeholder\`. Vibegarden plays them in throwaway copies of the app. End before a step that saves, pays, sends or deletes.

Don't edit older files in either folder. Never put a key, a password or personal data in one.
${shots ? `
**3. Before you say you are done: the before and after.** If a page looks different now, run \`${SHOTS_COMMAND}\` ${at ? `in \`${at}\`` : "in this folder"} and do what it says. If it fails or has nothing to show, go on without it.
` : ""}${pulls ? `
**${shots ? 4 : 3}. If you open a pull request: what it changes for people.** Put two short lists in its description, in the repository's own template where it has one: the pages that look different, and what the app does differently. Take them from the files in \`${folder}\` that the branch adds, and leave out a line that is no longer true of its code. Words only, no pictures, and nothing from \`${asked}\`.
` : ""}
${END}`;
}

// The one for the repository's top, where the app is in a folder of it: agents
// read the app's own file only once they open something beside it, and a change
// may be all in a package next door. A line for each app, so that two apps set
// up in one repository don't write over each other
const topLine = (at) => `- When you change what the app in \`${at}\` does or shows, also where the code you change is in another folder, first read \`${at}/AGENTS.md\`, then finish as it says under this heading.`;
const topOf = (apps) => `${TOP_START}\n\n## Write down what you change (Vibegarden)\n\n${apps.map(topLine).join("\n")}\n\n${TOP_END}`;
const appsIn = (text) => { const from = text?.indexOf(TOP_START) ?? -1, to = text?.indexOf(TOP_END) ?? -1; return from >= 0 && to > from ? [...text.slice(from, to).matchAll(/^- [^`\n]*`([^`\n]+)`/gm)].map((m) => m[1]) : []; };

function without(text, start, end) {
  const from = text?.indexOf(start) ?? -1, to = text?.indexOf(end) ?? -1;
  if (from < 0 || to < from) return null;
  const before = text.slice(0, from).replace(/\s*$/, ""), after = text.slice(to + end.length).replace(/^\s*/, "");
  return [before, after].filter(Boolean).join("\n\n") + (before || after ? "\n" : "");
}
// The file without 0.5.0's note, or without ours; null where it has none
export const withoutOldNote = (text) => without(text, OLD_START, OLD_END);
export const withoutInstruction = (text) => without(text, START, END);
// The file with a block, in place of an older one or at its end; null where it
// is there as it should be
function withBlock(text, wanted, start, end) {
  if (text === null || !text.trim()) return `${wanted}\n`;
  const from = text.indexOf(start), to = text.indexOf(end);
  const next = from >= 0 && to > from ? text.slice(0, from) + wanted + text.slice(to + end.length) : `${text.trimEnd()}\n\n${wanted}\n`;
  return next === text ? null : next;
}
export const withInstruction = (text, at = "", more = {}) => withBlock(text, instruction(at, more), START, END);
// The same for the repository's top: this app's line put in, or taken out with
// the block where it was the last. Null where nothing changes
export const withTop = (text, at) => withBlock(text, topOf([...new Set([...appsIn(text), at])].sort(byText)), TOP_START, TOP_END);
export function withoutTop(text, at) {
  const apps = appsIn(text), left = apps.filter((app) => app !== at);
  if (left.length === apps.length) return null;
  return left.length ? withBlock(text, topOf(left), TOP_START, TOP_END) : without(text, TOP_START, TOP_END);
}

// The app's .vibegarden/.gitignore with the folder of what was asked in it; null where it is there
export const withAskedIgnored = (text) => (/^\/?asked\/?\s*$/m.test(text ?? "") ? null : `${text?.trim() ? `${text.trimEnd()}\n` : ""}asked/\n`);

const textOf = (path) => readFile(path, "utf8").catch((error) => { if (error.code === "ENOENT") return null; throw error; });
const isThere = (path) => stat(path).then(() => true, () => false);
const IMPORTS_AGENTS = /^@(?:\.\/)?AGENTS\.md\s*$/m;

const WROTE = "it writes down what each change did, and Changes shows it";
// What init writes for the agent, as its other writes: [{ path, text, said }].
// Most agents read AGENTS.md; Claude Code reads CLAUDE.md, which may import it;
// Replit's reads replit.md, and Bolt's .bolt/prompt, written only for an app
// that is theirs. repo: the repository's top, which gets a line that leads to
// the app's where that is in a folder of it. on: false takes ours out.
// preview: an app builder's, with no Claude Code to write a CLAUDE.md for
export async function instructionWrites({ dir, at = "", repo = dir, shown, on = true, preview = false, shots = !preview }) {
  const given = { shown, on, preview }, own = { put: (text) => withInstruction(text, at, { shots, pulls: !preview }), take: withoutInstruction, why: WROTE };
  if (!at || repo === dir) return writesIn(dir, own, given);
  const top = { put: (text) => withTop(text, at), take: (text) => withoutTop(text, at), has: (text) => appsIn(text).length > 0, why: `it leads to the one in ${shown(join(dir, "AGENTS.md"))}, for a change made outside the app’s folder` };
  return [...await writesIn(dir, own, given), ...await writesIn(repo, top, given)];
}
// put, take: a file's text with the block and without it, null where it is so
// already; has: whether one is there, of this app or another
async function writesIn(dir, { put, take, why, has = (text) => take(text) !== null }, { shown, on, preview }) {
  const writes = [], met = new Set();
  const edit = async (name, { wanted = on, create = true } = {}) => {
    const path = join(dir, name), text = await textOf(path);
    if (text === null && (!wanted || !create)) return;
    // CLAUDE.md is often a link to AGENTS.md: one file, written once
    const real = await realpath(path).catch(() => path);
    if (met.has(real)) return;
    met.add(real);
    const cleaned = withoutOldNote(text), held = cleaned ?? text;
    const next = wanted ? put(held) : take(held);
    if (next === null && cleaned === null) return;
    const said = [];
    if (cleaned !== null) said.push(`Took the old Vibegarden note out of ${shown(path)}: recording every change before and after is set aside for now`);
    if (next !== null) said.push(!wanted ? `Took the Vibegarden note for your coding agent out of ${shown(path)}`
      : `${text === null ? "Wrote a note for your coding agent in" : has(held) ? "Updated the note for your coding agent in" : "Added a note for your coding agent to"} ${shown(path)}: ${why}`);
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
