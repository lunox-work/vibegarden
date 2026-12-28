// What the coding agent understood it was asked for: the lines it writes
// before the work in a file git ignores, .vibegarden/asked/<name>.json, by the
// name of the note it writes after it, .vibegarden/changes/<name>.json. That
// name is what ties the two: the note comes in with the change, and these are
// read from the person's own folder. Each is then held against what the garden
// found itself: the engine's own line on the very code the agent points at, or
// what a browser saw on that part of that page. The agent's line never
// confirms one, a claim that isn't sure is not made, and nothing found is
// "couldn't be checked", never "not done". Pure, but for askedIn.
// Spec: docs/specs/2026-12-26-change-lines-design.md, step 2B
import { open } from "node:fs/promises";
import { join } from "node:path";
import { foundAt } from "./change-asked.mjs";
import { parsed, plain, routeOf, sameFile } from "./change-notes.mjs";
import { hidden } from "./change-secrets.mjs";
import { capital, isObj } from "./util.mjs";

export const ASKED_FOLDER = ".vibegarden/asked";
export const askedPath = (note) => note.replace(/\.vibegarden\/changes\/([^/]+)$/, `${ASKED_FOLDER}/$1`);
const MAX_LINES = 30, MAX_FILES = 60, MAX_BYTES = 64 * 1024, WORDS = 160;

// ---- What the file says ----
// [{ id, kind, page, thing, who, after, how, stays }]: a line that says of
// nothing what it should be is none
export function readAsked(text) {
  const data = parsed(text);
  if (!isObj(data) || !Array.isArray(data.asked)) return [];
  return data.asked.slice(0, MAX_LINES).flatMap((line) => {
    if (!isObj(line) || !["logic", "visual"].includes(line.kind) || !["string", "number"].includes(typeof line.id)) return [];
    const words = (value) => hidden(plain(typeof value === "number" ? String(value) : value, WORDS)) || null;
    const one = { id: String(line.id), kind: line.kind, page: plain(line.page, 400) || null, thing: words(line.thing), who: words(line.who)?.replace(/^for /i, "") ?? null, after: words(line.after), how: words(line.how), stays: line.stays === true };
    return one.thing && (one.after || one.how || one.stays) ? [one] : [];
  });
}

// ---- Only what the person said ----
const COUNTED = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];
const numbersIn = (text) => [...String(text).matchAll(/\d+(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?/g)].map(([n]) => Number(n.replace(/,/g, "")));
const quotesIn = (text) => [...String(text).matchAll(/“([^”]+)”|"([^"]+)"|(?<!\w)'([^']+)'(?!\w)/g)].map((m) => m[1] ?? m[2] ?? m[3]);
const bare = (text) => String(text ?? "").toLowerCase().replace(/[“”"'‘’]/g, "").replace(/\s+/g, " ").trim();
// A line with the numbers and quoted words the prompt hasn't taken off it: they
// are the agent's own choice. Its thing keeps its name, which says what the
// agent took it for. words: the whole prompt, or null where there is none to
// hold it against
export function onlySaid(line, words) {
  if (words === null) return line;
  const said = new Set([...numbersIn(words), ...COUNTED.flatMap((word, n) => (new RegExp(`\\b${word}\\b`, "i").test(words) ? [n] : []))]), text = bare(words);
  const holds = (clause) => numbersIn(clause).every((n) => said.has(n)) && quotesIn(clause).every((q) => text.includes(bare(q)));
  const kept = (value) => value && (value.split(/(?<=\D)[,;]\s+/).filter(holds).join(", ") || null);
  return { ...line, who: kept(line.who), after: kept(line.after), how: kept(line.how), checked: true };
}

// The lines beside a change's notes, read from the folder the app is in.
// { note, id } says which note's line points at one
export async function askedIn(entry, repo, routes = []) {
  // A prompt's words may have been cut short as they were kept
  const words = entry.kind === "prompt" && typeof entry.text === "string" && !/…\s*$/.test(entry.text) ? entry.text : null;
  const all = await Promise.all((entry.notes ?? []).slice(0, MAX_FILES).map(async ({ path }) => readAsked(await textAt(join(repo, askedPath(path)))).map((line) => ({ note: path, ...onlySaid(line, words) }))));
  return all.flat().slice(0, MAX_FILES).map(({ page, ...line }) => ({ ...line, page: routeOf(page, routes) }));
}
async function textAt(path) {
  const file = await open(path).catch(() => null);
  try { const about = await file?.stat(); return about?.isFile() && about.size <= MAX_BYTES ? await file.readFile("utf8") : null; } catch { return null; } finally { await file?.close(); }
}

// ---- One value and another ----
const UNITS = { b: ["size", 1], byte: ["size", 1], bytes: ["size", 1], kb: ["size", 1024], mb: ["size", 1024 ** 2], gb: ["size", 1024 ** 3], "%": ["share", 1], percent: ["share", 1], px: ["px", 1], pixels: ["px", 1], ms: ["time", 1], second: ["time", 1000], sec: ["time", 1000], s: ["time", 1000], minute: ["time", 60e3], min: ["time", 60e3], hour: ["time", 3600e3], h: ["time", 3600e3], day: ["time", 864e5], week: ["time", 6048e5], month: ["month", 1], year: ["month", 12] };
// The one amount some words give, { n, of }, or null: of is its unit's kind, or null for a bare number
export function amountOf(text) {
  const found = [...String(text ?? "").matchAll(/([$€£¥])?\s*(\d+(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)\s*(%|[a-z]+)?/gi)];
  if (found.length !== 1) return null;
  const [, money, n, word = ""] = found[0], unit = UNITS[word.toLowerCase()] ?? UNITS[word.toLowerCase().replace(/s$/, "")];
  return { n: Number(n.replace(/,/g, "")) * (unit?.[1] ?? 1), of: money ?? unit?.[0] ?? null };
}
const near = (a, b) => (a.of === "size" ? Math.abs(a.n - b.n) <= 0.05 * Math.max(a.n, b.n) : a.n === b.n);
const TURNED = [["optional", "required"], ["on", "off"], ["yes", "no"], ["enabled", "disabled"], ["public", "private"]];
// true, false, or null where the two can't be held against each other
export function sameValue(asked, found) {
  if (!asked || found === null || found === undefined) return null;
  if (bare(asked) === bare(found)) return true;
  if (TURNED.some((pair) => pair.includes(bare(asked)) && pair.includes(bare(found)))) return false;
  const [a, b] = [amountOf(asked), amountOf(found)];
  if (!a || !b || a.of !== b.of) return null;
  if (near(a, b)) return true;
  // "fewer than 20" and "at most 19" are one rule
  return a.of === null && Math.abs(a.n - b.n) <= 1 ? null : false;
}
const MORE = /\b(?:larger|bigger|higher|more|longer|greater|wider|taller|increased?|raised?)\b/i, LESS = /\b(?:smaller|lower|less|fewer|shorter|narrower|decreased?|reduced?|lowered)\b/i;
const NEW = /^(?:new|added|add)\b/i, GONE = /^(?:removed?|gone|deleted?|no longer (?:there|shown))\b/i;
const direction = (words) => (words && MORE.test(words) !== LESS.test(words) ? (MORE.test(words) ? 1 : -1) : 0);

// ---- Logic: the engine's own line on that code ----
const linesTo = (text, at) => text.slice(0, at).split("\n").length - 1;
// The lines of the file a rule's value is on, of one side
function valueLines(rule, side) {
  const { line, text, mark } = rule.code?.[side] ?? {};
  return mark && mark[1] > mark[0] ? [line - 1 + linesTo(text, mark[0]), line - 1 + linesTo(text, mark[1])] : null;
}
// What the engine says of the very lines an agent's line copied
const valuesAt = (line, rules) => rules.filter((rule) => {
  if (!line.on || !sameFile(rule.file ?? "", line.file) || ((rule.before ?? null) === null && (rule.after ?? null) === null)) return false;
  const at = valueLines(rule, line.on.side);
  return !!at && at[0] <= line.on.lines[1] && line.on.lines[0] <= at[1];
});
const WHO_LESS = new Set(["people", "users", "user", "on", "the", "a", "an", "who", "in", "with", "of", "for", "plan", "role", "everyone", "all", "and", "or", "but"]);
const whoWords = (who) => bare(who).split(/[^\p{L}\d]+/u).filter((w) => w && !WHO_LESS.has(w)).map((w) => w.replace(/s$/, ""));
// Whether two ways to say who are of the same people: null where one says none
const sameWho = (a, b) => { const [p, q] = [whoWords(a), whoWords(b)]; return !p.length || !q.length ? null : p.some((w) => q.includes(w)); };
const changedValue = (rule) => (rule.before ?? null) !== null && (rule.after ?? null) !== null && sameValue(rule.before, rule.after) !== true;

// ---- Or the value itself, in the code that was added ----
// A size or a time is only its number in code: what goes with it for each unit
const COUNTS = { mb: /1024\s*\*\s*1024|1024\s*\*\*\s*2|1e6|1_?000_?000|1_?048_?576|<<\s*20|\bmb\b/i, kb: /1024|1e3|1_?000|\bkb\b/i, gb: /1024\s*\*\s*1024\s*\*\s*1024|1024\s*\*\*\s*3|1e9|<<\s*30|\bgb\b/i,
  second: /1_?000|sec|\ds\b/i, minute: /\b60\b|60_?000|min|\dm\b/i, hour: /3_?600|60\s*\*\s*60|hour|\dh\b/i, day: /86_?400|\b24\b|day|\dd\b/i, week: /\b7\b|week|\dw\b/i, month: /month/i, year: /\b365\b|year/i };
const literals = (code) => new Set([...String(code).matchAll(/(?<![\w.#])\d[\d_]*(?:\.\d+)?(?:e\d+)?/g)].map(([n]) => Number(n.replace(/_/g, ""))));
// What was asked, a thing at a time: "new, with a gear icon" is found only
// where both are. A quoted text is one, whatever is in it
const thingsIn = (want) => { const quotes = [], held = want.replace(/“[^”]*”|"[^"]*"/g, (q) => `\u0001${quotes.push(q) - 1}\u0001`); return held.split(/\s*[,;]\s+|\s+(?:and|with|but)\s+/).filter((one) => one.trim()).map((one) => one.replace(/\u0001(\d+)\u0001/g, (_, n) => quotes[n])); };
// The line of an agent's code that has all the numbers and quoted words asked
// for, where the lines it stands in place of had not, and the agent speaks of
// them there too; null where it hasn't, or none were asked for
function valueIn(asked, line) {
  if (line.on?.side !== "after") return null;
  const want = [asked.after, asked.how].filter(Boolean).join(", "), quoted = quotesIn(want), code = bare(line.copied), was = bare(line.gone), numbers = numbersIn(want.replace(/“[^”]*”|"[^"]*"/g, ""));
  // A value given with no quotes round it is words of its own: Not selected
  const words = quoted.length ? quoted : asked.after && !numbers.length && /\p{L}{3}/u.test(asked.after) ? [asked.after] : [];
  // A 0 or a 1 is in any code
  if (!words.length && !numbers.some((n) => n > 1)) return null;
  if (!thingsIn(want).every((one) => one === words[0] || NEW.test(one) || numbersIn(one).length || quotesIn(one).length)) return null;
  // One line of code shows one value: of “3 to 10, 5 by default”, a list of 3 to 10 has the 5 and says nothing of the default
  if (thingsIn(want).filter((one) => numbersIn(one.replace(/“[^”]*”|"[^"]*"/g, "")).length).length > 1 || (/\bdefault/i.test(want) && !/default/i.test(line.copied))) return null;
  if (!words.every((one) => bare(one).length > 2 && code.includes(bare(one)) && !was.includes(bare(one)))) return null;
  const [here, before] = [literals(line.copied), literals(line.gone)], said = numbersIn(line.name);
  if (!numbers.every((n) => (here.has(n) || (/\d\s*%|percent/i.test(want) && here.has(n / 100))) && !before.has(n) && said.includes(n))) return null;
  for (const [, unit] of want.matchAll(/\d\s*([a-z]+)/gi)) { const count = COUNTS[unit.toLowerCase()] ?? COUNTS[unit.toLowerCase().replace(/s$/, "")]; if (count && !count.test(line.copied)) return null; }
  const has = (row) => words.some((one) => bare(row).includes(bare(one))) || numbers.some((n) => literals(row).has(n));
  return hidden(line.copied.split("\n").find(has)?.trim().slice(0, 160) ?? "") || null;
}

// asked: askedIn's; rules: the engine's own; lines: the agent's (createNotes'
// notesOf). Returns those of logic as they came out, { state, found }:
//   code    the code has that value there, or went that way: found, the
//           engine's line, or line, the code itself
//   other   the same thing with another value (is)
//   moved   it was to stay, and the code says it changed (is)
//   agent   only the agent says so
//   unknown nothing to hold it against
export function heldInCode(asked, rules, lines) {
  const mine = asked.map((a) => lines.filter((line) => line.asks?.some(([note, id]) => note === a.note && id === a.id)));
  const own = rules.filter((rule) => rule.kind !== "agent"), places = mine.map((its) => its.filter((line) => line.about === "logic").map((line) => ({ line, at: valuesAt(line, own) })));
  const only = (all) => { const rows = [...new Set(all)]; return rows.length === 1 ? rows[0] : null; };
  return asked.map((a, k) => {
    const value = a.stays ? null : mine[k].map((line) => valueIn(a, line)).find(Boolean);
    const fallen = value ? { ...a, state: "code", line: value, found: [] } : { ...a, state: mine[k].length ? "agent" : "unknown", found: mine[k] };
    if (a.kind !== "logic") return fallen;
    const found = places[k].flatMap(({ at }) => at).filter((rule) => sameWho(a.who, rule.who) !== false);
    if (a.stays) {
      // By the code its own line points at, or as the same thing for others was found
      const kin = asked.flatMap((b, n) => (b !== a && b.note === a.note && bare(b.thing) === bare(a.thing) ? places[n].flatMap(({ at }) => at) : [])).filter((rule) => rule.thing);
      const beside = own.filter((rule) => rule.who && sameWho(a.who, rule.who) && kin.some((one) => one !== rule && one.thing === rule.thing && sameFile(one.file, rule.file)));
      const rule = only([...found, ...beside].filter(changedValue));
      return rule ? { ...a, state: "moved", is: rule.after, found: [rule] } : fallen;
    }
    // More than one thing asked for in a few words: a line shows one of them
    const [wanted, ...more] = thingsIn([a.after, a.how].filter(Boolean).join(", "));
    const right = !more.length && found.find((rule) => sameValue(a.after, rule.after) === true && (rule.before ?? null) !== rule.after);
    if (right) return { ...a, state: "code", found: [right] };
    const rule = only(found);
    if (!rule || !wanted || more.length) return fallen;
    const [was, is] = [amountOf(rule.before), amountOf(rule.after)], way = a.after ? 0 : direction(a.how);
    if (way && was && is && was.of === is.of && Math.sign(is.n - was.n) === way) return { ...a, state: "code", found: [rule] };
    if (NEW.test(wanted) && (rule.before ?? null) === null) return { ...a, state: "code", found: [rule] };
    if (GONE.test(wanted) && (rule.after ?? null) === null) return { ...a, state: "code", found: [rule] };
    // Another value only where nothing speaks against it: the code the agent
    // copied has the one that was found, and not the one asked for
    if (a.after && sameValue(a.after, rule.after) === false && !(a.who && !rule.who)) {
      const copied = places[k].filter(({ at }) => at.includes(rule)).map(({ line }) => line.copied).join("\n"), has = (value) => { const numbers = numbersIn(value); return numbers.length ? numbers.every((n) => numbersIn(copied).includes(n)) : null; };
      if (has(a.after) !== true && has(rule.after) !== false) return { ...a, state: "other", is: rule.after, found: [rule] };
    }
    return fallen;
  });
}

// ---- What a page shows: what a browser saw on that part ----
const KINDS = { button: "button", link: "link", field: "field", input: "field", title: "heading", heading: "heading", headline: "heading", picture: "picture", image: "picture", header: "header", footer: "footer", menu: "nav", navigation: "nav", sidebar: "aside", table: "table", form: "form", dialog: "dialog" };
// What a name in quotes may be of: “Orders” column. The dates of “Orders” are
// something else, that no line is about by those words
const NAMED = new Set([...Object.keys(KINDS), "badge", "banner", "box", "breadcrumb", "card", "checkbox", "column", "filter", "headword", "item", "label", "line", "list", "option", "panel", "placeholder", "price", "row", "section", "step", "subtitle", "switch", "tab", "tag", "text", "tile", "toggle", "widget"]);
function ownName(thing) {
  const [name, ...more] = quotesIn(thing), last = bare(thing.replace(/“[^”]*”|"[^"]*"/g, " ")).split(/[^\p{L}]+/u).filter(Boolean).at(-1);
  return name && !more.length && (!last || NAMED.has(last) || NAMED.has(last.replace(/s$/, ""))) ? name : null;
}
const partWords = (part) => [part.x, part.n, part.l].map((words) => bare(words).replace(/[\s:*…]+$/, "")).filter(Boolean);
// The one part some words name: by the words on it, else by what it is where
// the page has one of those. Two that could be it are none
function partNamed(thing, kept) {
  const parts = kept?.parts?.slice(1) ?? [], quoted = quotesIn(thing), noun = bare(thing).replace(/[“"].*?[”"]/g, "").split(/[^\p{L}]+/u).reverse().map((w) => KINDS[w]).find(Boolean) ?? null;
  if (quoted.length && !ownName(thing)) return null;
  const words = quoted.length ? bare(quoted[0]) : bare(thing).replace(/^the /, "").replace(/\s+(?:button|link|field|input|title|heading|text|label)$/, "");
  let found = parts.filter((part) => partWords(part).includes(words));
  if (found.length > 1 && noun) found = found.filter((part) => part.k === noun);
  if (!found.length && !quoted.length && noun && /^(?:the |page |main |site )*\p{L}+$/u.test(bare(thing))) found = parts.filter((part) => part.k === noun);
  return found.length === 1 ? found[0] : null;
}
const HUES = [["red", 345, 15], ["orange", 15, 42], ["yellow", 42, 68], ["green", 68, 168], ["teal", 160, 195], ["blue", 190, 255], ["purple", 250, 300], ["violet", 250, 300], ["pink", 295, 350]];
const COLOUR = new RegExp(`\\b(?:${HUES.map(([name]) => name).join("|")}|white|black|gr[ae]y)\\b`, "i");
// Whether a colour a page is drawn in is one that name stands for
function isColour(css, name) {
  const [r, g, b, a = 1] = (/^rgba?\(([^)]+)\)$/.exec(css ?? "")?.[1] ?? "").split(/[,/\s]+/).filter(Boolean).map(Number);
  if (![r, g, b].every(Number.isFinite) || a < 0.5) return false;
  const most = Math.max(r, g, b), least = Math.min(r, g, b), grey = most - least < 24;
  if (/white/i.test(name)) return least >= 245;
  if (/black/i.test(name)) return most <= 32;
  if (/gr[ae]y/i.test(name)) return grey && most > 32 && least < 245;
  if (grey) return false;
  const d = most - least, hue = ((most === r ? ((g - b) / d) % 6 : most === g ? (b - r) / d + 2 : (r - g) / d + 4) * 60 + 360) % 360, [, from, to] = HUES.find(([one]) => one === name.toLowerCase());
  return from > to ? hue >= from || hue <= to : hue >= from && hue <= to;
}
// Words for the same difference: as it is asked for, and as a line says it
const WAYS = [
  [/\b(?:larger|bigger)\b/i, /\blarger, |\btaller\b|\bwider\b/], [/\bsmaller\b/i, /\bsmaller, |\bshorter\b|\bnarrower\b/], [/\bwider\b/i, /\bwider\b|\blarger, .* wide\b/], [/\bnarrower\b/i, /\bnarrower\b|\bsmaller, .* wide\b/],
  [/\btaller\b/i, /\btaller\b|\blarger, .* high\b/], [/\bshorter\b/i, /\bshorter\b|\bsmaller, .* high\b/], [/\b(?:bolder|bold)\b/i, /\bbolder\b/], [/\blighter weight\b/i, /\blighter\b/],
  [/\b(?:more (?:space|room|padding)|roomier)\b/i, /\bmore space\b/], [/\b(?:less (?:space|room|padding)|tighter)\b/i, /\bless space\b/], [/\brounde[rd]\b/i, /\bcorners rounder\b/], [/\bsquarer?\b/i, /\bcorners squarer\b/],
  [/\bunderlined?\b/i, /\bunderline added\b/], [/\bshadow\b/i, /\bshadow (?:added|removed|changed)\b/], [/\bborder\b/i, /\bborder (?:added|removed|changed|colour changed)\b/],
  [/\bcolou?r(?:ed|s)?\b/i, /\bcolour changed\b|\bbackground added\b/], [NEW, /\badded\b/], [GONE, /\bremoved\b/],
];
const afterArrow = (text) => (text.includes(" → ") ? text.slice(text.lastIndexOf(" → ") + 3) : null);
// Whether a line a browser saw says what was asked: every part of what was
// asked that can be read is in it, and at least one is
const saysIt = (want, ...found) => thingsIn(want).every((one) => saysThis(one, ...found));
function saysThis(want, text, part, kept, own = []) {
  const quoted = quotesIn(want), size = amountOf(want), colour = COLOUR.exec(want)?.[0], to = afterArrow(text), checks = [];
  for (const words of quoted) checks.push(bare(to ?? (/\badded\b/.test(text) ? text : "")).includes(bare(words)));
  if (numbersIn(want).length && !quoted.length) checks.push(size?.of === "px" && !!to && sameValue(want, to.split(/[;,]/)[0]) === true);
  // Where it went, or beside what, is not said of a line that is only there
  if (/\b(?:above|below|under|after|before|beside|next to|inside|between|left|right|top|bottom)\b/i.test(want.replace(/“[^”]*”/g, "")) && !MORE.test(want) && !LESS.test(want)) return false;
  if (colour && !quoted.length) { const style = kept?.styles?.[part?.s]; checks.push(/\bcolour changed\b|\bbackground added\b/.test(text) && [style?.g, style?.c].some((one) => isColour(one, colour))); }
  for (const [asked, said] of WAYS) if (asked.test(want.replace(/“[^”]*”/g, ""))) checks.push((colour && asked.test("colour")) || said.test(text) || (asked === NEW && own.length === 1 && bare(quotesIn(to ?? "")[0]) === bare(own[0])));
  return checks.length > 0 && checks.every(Boolean);
}
// The words a line is about: Section “Newsletter” removed, “Buy” → “Order”
const subjectsOf = (text) => quotesIn(text.split(/ → |: /)[0]).map(bare);
// Two values of one thing that aren't the same: a size in px, or the words on it
function otherwise(a, text, name) {
  const to = afterArrow(text);
  if (!to || !a.after || / and “|…/.test(text)) return null;
  const first = to.split(/;|, (?!\d{3})/)[0].trim(), [wanted] = quotesIn(a.after), [now] = quotesIn(first);
  if (wanted) return a.checked && now && bare(quotesIn(text)[0]) === name && bare(wanted) !== bare(now) && !text.slice(0, text.indexOf(" → ")).includes(";") ? { is: `“${now}”`, not: `“${wanted}”` } : null;
  const [want, got] = [amountOf(a.after), amountOf(first)];
  return want?.of === "px" && got?.of === "px" && Math.abs(want.n - got.n) > 1 && /(?:^|[ :])(?:larger|smaller), /.test(text) && !/ (?:wide|high)$/.test(first) && !/\b(?:width|wide|height|high|space|padding|margin|gap|border|icon)\b/i.test(`${a.thing} ${a.how ?? ""} ${a.after}`) ? { is: first, not: a.after } : null;
}

// asked: heldInCode's of one page that say what it shows; sides: both
// versions' kept parts; groups: the lines that differ; alike: "same" where the
// whole page was seen to be. at: the line found, [group, line]
//   seen   the browser saw it on that part
//   other  it saw another value there (is)
//   same   the page looks the same
export function heldOnPage(asked, sides, groups, alike = null) {
  return asked.map((a) => {
    if (a.kind !== "visual") return a;
    // The code has it, and the page as it opens may not show it
    if (alike === "same") return a.state === "code" ? a : { ...a, state: "same" };
    const named = sides.map((kept) => partNamed(a.thing, kept)), want = [a.after, a.how].filter(Boolean).join(", ");
    if (a.stays || !want) return a;
    const all = (groups ?? []).flatMap((group, g) => group.lines.map((line, l) => [[g, l], line.text, line])), [at] = foundAt([named.map((part) => part?.b ?? null)], groups);
    const on = new Set(at.map((place) => place.join("."))), own = [ownName(a.thing)].filter(Boolean), only = (rows) => (rows.length === 1 ? rows : []);
    // On the part, or the one line that is about it by its words, or, where the
    // part can't be told, the one that has just the words asked for
    let rows = all.filter(([place]) => on.has(place.join(".")));
    if (!rows.length && own.length === 1) rows = only(all.filter(([, text]) => bare(own[0]).length > 2 && subjectsOf(text).includes(bare(own[0]))));
    if (!rows.length && !quotesIn(a.thing).length && a.after) rows = only(all.filter(([, text]) => { const [words] = quotesIn(a.after); return words && bare(words).length > 3 && bare(quotesIn(afterArrow(text) ?? "")[0]) === bare(words); }));
    if (!rows.length) return a;
    const right = rows.find(([, text, { after }]) => saysIt(want, text, sides[1]?.parts?.find(({ b }) => after[0] && b.every((n, i) => n === after[0][i])), sides[1], own));
    if (right) return { ...a, state: "seen", at: right[0], line: right[1] };
    const [other, ...more] = rows.flatMap(([place, text]) => { const two = otherwise(a, text, bare(quotesIn(a.thing)[0] ?? "")); return two ? [{ ...two, at: place, line: text }] : []; });
    return other && !more.length ? { ...a, state: "other", ...other } : a;
  });
}

// ---- For the viewer ----
// How it is read: "Max upload size, for people on Free" and "20 MB". said: a
// rule as the viewer has them. phone: what only a phone shows was asked for,
// and no version is opened as one
const PHONE = /\b(?:phones?|mobile|small(?:er)? screens?|tablets?)\b/i;
// A line of code it was found by is left behind: the viewer shows no code
export const understoodShown = ({ kind, page, thing, who, after, how, stays, state, is, not, found = [], at, line }, said) => ({
  kind, page, name: `${capital(thing)}${who ? `, for ${who}` : ""}`, ...(stays ? { stays } : { want: [after, how].filter(Boolean).join(", ") || null }), state,
  ...(is ? { is, not: not ?? after } : {}), ...(found.length ? { found: found.map(said) } : {}), ...(at ? { at } : {}), ...(line && state !== "code" ? { line } : {}),
  ...(kind === "visual" && state === "unknown" && PHONE.test([thing, who, after, how].join(" ")) ? { phone: true } : {}),
});
