// What the coding agent says it changed: a small file it writes with each
// change, .vibegarden/changes/<date>-<words>.json in the app's folder. The
// file came in with the change, so it is found as any changed file is
// (src/changes.mjs), whichever agent wrote it. A line is kept only where the
// code it names is code the change added or took out; it is still the agent's
// word, never something a browser saw.
// Spec: docs/specs/2026-12-26-change-notes-design.md
import { readFile } from "node:fs/promises";
import { join, posix } from "node:path";
import { hunksOf, snippet } from "./change-backend.mjs";
import { framesOf, readReplay } from "./change-replay.mjs";
import { hidden } from "./change-secrets.mjs";
import { LOCALE_PARAM, isLocale } from "./locale.mjs";
import { byText, isObj } from "./util.mjs";

export const NOTES_FOLDER = ".vibegarden/changes";
export const isNote = (path) => /(?:^|\/)\.vibegarden\/changes\/[^/]+\.json$/.test(path);

// So much of one note is read, and so many of them in one change (a merge
// brings every one of its branch)
const MAX_BYTES = 64 * 1024, MAX_LINES = 30, MAX_NOTES = 60, SAYS = 240, CODE = 2000;
// eslint-disable-next-line no-control-regex
export const plain = (value, most) => (typeof value === "string" ? value.replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]+/g, " ").trim().slice(0, most) : "");

// A sentence that is too long ends at a word, and shows that there was more
const sentence = (value) => { const all = plain(value, CODE); return all.length <= SAYS ? all : `${all.slice(0, SAYS - 1).replace(/\s+\S*$/, "")}…`; };

// A note's text as its lines, [{ kind, says, file, code, page }]: what isn't
// whole is left out, and a file that is no note has none
export const parsed = (text) => { if (typeof text !== "string" || text.length > MAX_BYTES) return null; try { return JSON.parse(text); } catch { return null; } };
export function readNote(text) {
  const data = parsed(text);
  if (!isObj(data) || !Array.isArray(data.lines)) return [];
  return data.lines.slice(0, MAX_LINES).flatMap((line) => {
    if (!isObj(line) || !["logic", "visual"].includes(line.kind)) return [];
    const says = sentence(line.says), file = plain(line.file, 400).replace(/^\.?\//, "");
    if (!says || !file) return [];
    return [{ kind: line.kind, says, file, code: typeof line.code === "string" ? line.code.slice(0, CODE) : "", page: plain(line.page, 400) || null, ...asksOf(line.for) }];
  });
}
// The lines of what was asked that one is of, by their ids (src/change-understood.mjs)
function asksOf(value) {
  const ids = [value].flat().filter((id) => typeof id === "number" || (typeof id === "string" && id)).slice(0, 10).map(String);
  return ids.length ? { asks: ids } : {};
}

// ---- Whether the change holds the code ----
const lineStarts = (text) => { const at = [0]; for (let i = text.indexOf("\n"); i >= 0; i = text.indexOf("\n", i + 1)) at.push(i + 1); return at; };
// The text with no spaces, and the line each character left was on
function squeezed(text) {
  const starts = lineStarts(text), lines = [];
  let out = "", line = 0;
  for (let i = 0; i < text.length; i++) {
    while (line + 1 < starts.length && starts[line + 1] <= i) line++;
    if (/\s/.test(text[i])) continue;
    out += text[i];
    lines.push(line);
  }
  return { text: out, lines };
}
// The run of changed lines (hunksOf) that some code of one side is in, with the
// lines that code is on itself, or null
function hunkOf(code, side, hunks, key) {
  for (let at = side.text.indexOf(code); at >= 0; at = side.text.indexOf(code, at + 1)) {
    const from = side.lines[at], to = side.lines[at + code.length - 1];
    const hunk = hunks.find((h) => h[key][0] <= to && h[key][1] > from);
    if (hunk) return { ...hunk, on: { side: key === "a" ? "before" : "after", lines: [from, to] } };
  }
  return null;
}
const PICTURE = /\.(?:png|jpe?g|gif|webp|avif|svg|ico|mp4|webm|woff2?)$/i;
// Where a file's change holds a note's code: the code of both versions, as
// change lines carry it, or null where it holds none of it. A few lines
// copied as one count by any whole line of them, for what stands round a
// change is copied with it
export function placeOf({ file, code }, before, after) {
  if (before === after) return null;
  if (!code.trim()) return PICTURE.test(file) ? {} : null;
  const hunks = hunksOf(before, after), sides = [["b", squeezed(after ?? "")], ["a", squeezed(before ?? "")]];
  const whole = code.replace(/\s+/g, ""), parts = code.includes("\n") ? code.split("\n").map((l) => l.replace(/\s+/g, "")).filter((l) => l.length > 7) : [];
  for (const wanted of [whole, ...parts]) {
    // "}" or "0" is in every file
    if (wanted.length < 3 || !/\w{2}/.test(wanted)) continue;
    for (const [key, side] of sides) {
      const hunk = hunkOf(wanted, side, hunks, key);
      if (!hunk) continue;
      const [a, b] = [[before, hunk.a], [after, hunk.b]].map(([text, [from, to]]) => (text === null || to === from ? null : snippet(file, hidden(text), [from, to])));
      return { at: { before: hunk.a, after: hunk.b }, on: hunk.on, gone: before === null ? "" : before.split("\n").slice(...hunk.a).join("\n"), code: { ...(a ? { before: a } : {}), ...(b ? { after: b } : {}) } };
    }
  }
  return null;
}

// ---- Which of the app's pages it names ----
const partsOf = (path) => path.replace(/[?#].*$/, "").split("/").filter(Boolean);
const isAny = (part) => /^(?::|\[|\$|\*)/.test(part);
// The route an address is of: itself, else the one with a part that is any,
// else the one with a language in front that was left out
export function routeOf(page, routes) {
  if (!page) return null;
  if (routes.includes(page)) return page;
  const asked = partsOf(page);
  const isOf = (own) => own.length === asked.length && own.every((part, i) => part === asked[i] || (LOCALE_PARAM.test(part) ? isAny(asked[i]) || isLocale(asked[i]) : isAny(part)));
  const whole = routes.filter((route) => isOf(partsOf(route)));
  const fits = whole.length ? whole : routes.filter((route) => { const [first, ...rest] = partsOf(route); return LOCALE_PARAM.test(first ?? "") && isOf(rest); });
  return fits.sort((a, b) => partsOf(a).filter(isAny).length - partsOf(b).filter(isAny).length || byText(a, b))[0] ?? null;
}

// ---- Beside the lines the code gave ----
// One that names no more than the part that changed
const isVague = (rule) => rule.kind === "backend" && !rule.means && rule.before === null && rule.after === null;
export const sameFile = (a, b) => a === b || a.endsWith(`/${b}`) || b.endsWith(`/${a}`);
const has = (says, value) => typeof value === "string" && value.trim() !== "" && says.toLowerCase().includes(value.toLowerCase());
// The change's lines with its note's. One that the code already gave with both
// its values isn't said twice, and one that says what a part now does stands
// in place of "changed" for that part
export function withNotes(rules, lines) {
  const logic = lines.filter((l) => l.about === "logic");
  const said = (line) => line.about === "logic" && rules.some((rule) => rule.kind !== "agent" && sameFile(rule.file ?? "", line.file) && rule.before !== null && rule.after !== null && has(line.name, rule.before) && has(line.name, rule.after));
  const kept = rules.filter((rule) => !(isVague(rule) && rule.file && logic.some((l) => sameFile(rule.file, l.file) && within(l, rule))));
  // also: the code has a line of its own on that very place, so it is no other
  // change to count
  const also = (line) => line.about === "logic" && kept.some((rule) => rule.kind !== "agent" && rule.code && line.at && sameFile(rule.file ?? "", line.file) && within(line, rule));
  return [...kept, ...lines.filter((line) => !said(line)).map((line) => { const { at, on, copied, gone, ...rest } = line; return also(line) ? { ...rest, also: true } : rest; })];
}
// Whether the line's code is in what the part's line shows, where it shows any
function within(line, rule) {
  const shown = rule.code?.after ?? rule.code?.before;
  if (!shown || !line.at) return true;
  const [from, to] = rule.code.after ? line.at.after : line.at.before, last = shown.line - 1 + shown.text.split("\n").length;
  return from < last && Math.max(to, from + 1) > shown.line - 1;
}

// ---- A change's notes, read ----
// repo, out: where git and the archive's blobs are; objects: many of git's
// objects at once (objectsAt); left: told how many lines were left out
// { notesOf, framesIn }
export function createNotes({ repo, out, objects, left = () => {} }) {
  const kept = new Map();
  const blob = async (name) => (await readFile(join(out, "changes", "blobs", name), "utf8").catch(() => null)) ?? (await objects(repo, [name])).get(name) ?? null;
  async function textOf(version, path) {
    if (Object.hasOwn(version.files ?? {}, path)) { const name = version.files[path]; return name === null ? null : blob(name); }
    const name = `${version.rev}:${path}`;
    return (await objects(repo, [name])).get(name) ?? null;
  }
  async function read(entry, versions) {
    const files = (entry.files ?? []).map((f) => f.path), texts = new Map(), out = [], seen = new Map();
    let lost = 0;
    const pair = (path) => { if (!texts.has(path)) texts.set(path, Promise.all(versions.map((v) => textOf(v, path)))); return texts.get(path); };
    for (const note of entry.notes.slice(0, MAX_NOTES)) {
      const app = note.path.slice(0, -note.path.split("/").slice(-3).join("/").length);
      for (const line of readNote(await blob(note.blob))) {
        // From the app's folder (../../packages/api too), or from the repository's
        const path = [posix.normalize(app + line.file), line.file].find((p) => files.includes(p));
        const place = path ? placeOf({ file: path, code: line.code }, ...await pair(path)) : null;
        if (!place) { lost++; continue; }
        const key = JSON.stringify([line.kind, line.says]), asks = line.asks?.map((id) => [note.path, id]) ?? [];
        if (seen.has(key)) { if (asks.length) seen.get(key).asks = [...seen.get(key).asks ?? [], ...asks]; continue; }
        seen.set(key, { kind: "agent", about: line.kind, file: path, name: hidden(line.says), before: null, after: null, page: line.page, ...(place.at ? { at: place.at, on: place.on, copied: line.code, gone: place.gone } : {}), ...(asks.length ? { asks } : {}), ...(place.code && Object.keys(place.code).length ? { code: place.code } : {}) });
        out.push(seen.get(key));
      }
    }
    if (lost) left(lost);
    return out;
  }
  // [{ kind: "agent", about, file, name, code, pages }]; none where a side of
  // the change can't be read. routes: the app's, as addresses
  async function notesOf(entry, versions, routes = []) {
    if (!entry.notes?.length || versions.some((v) => v.reason)) return [];
    const key = JSON.stringify([entry.notes.map((n) => n.blob), versions.map((v) => v.key ?? [v.rev, v.files]), (entry.files ?? []).map((f) => f.path)]);
    if (!kept.has(key)) kept.set(key, read(entry, versions).catch(() => { kept.delete(key); return []; }));
    return (await kept.get(key)).map(({ page, ...line }) => { const route = routeOf(page, routes); return { ...line, pages: route ? [route] : [] }; });
  }
  // The pages its steps lead to (src/change-replay.mjs), where it left any
  async function framesIn(entry, routes = []) {
    if (!entry?.notes?.length) return [];
    const replays = await Promise.all(entry.notes.slice(0, MAX_NOTES).map(async (note) => readReplay(parsed(await blob(note.blob).catch(() => null)))));
    return framesOf(replays.filter(Boolean), (address) => routeOf(address, routes));
  }
  return { notesOf, framesIn };
}
