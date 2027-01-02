// What a run sent back, held to what it may be: a stranger's code ran beside
// what wrote it. Only names, a few words of its own and plain pictures get on.
// Spec: docs/specs/2027-01-01-github-app-design.md
import { pictured } from "../../scripts/showcase/page.mjs";

export const MOST = 24e6;
const PNG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), SIDE = 8000, HEAVIEST = 4e6, KINDS = ["same", "untouched", "failed", "late", "ours"];
const text = (value, most) => { if (typeof value !== "string") throw new Error("not a text"); return value.slice(0, most); };
const list = (value, most) => { if (!Array.isArray(value) || value.length > most) throw new Error("not a list, or a long one"); return value; };
function pictureOf(value) {
  const bytes = Buffer.from(text(value, MOST), "base64"), [width, height] = bytes.length > 32 ? [bytes.readUInt32BE(16), bytes.readUInt32BE(20)] : [0, 0];
  if (!bytes.subarray(0, 8).equals(PNG) || !width || !height || width > SIDE || height > SIDE || bytes.length > HEAVIEST) throw new Error("not a picture");
  return bytes;
}
// { found, pictures }: one that isn't as it should be is our own fault to see to
export function resultOf(raw) {
  try {
    const { found, pictures } = JSON.parse(raw);
    if (found.kind !== "pages") { if (!KINDS.includes(found.kind)) throw new Error("not a kind"); return { found: { kind: found.kind, ...(found.kind === "failed" ? { why: text(found.why, 1000) } : {}) }, pictures: [] }; }
    const pages = list(found.pages, 3).map((p) => ({ path: text(p.path, 300), kind: p.kind === "new" ? "new" : "changed", lines: list(p.lines, 40).map((l) => ({ text: text(l.text, 1000) })), opened: { demo: p.opened?.demo === true, samples: p.opened?.samples === true } }));
    const shown = list(pictures, 3).map(pictureOf);
    if (!pages.length || shown.length !== pictured(pages).length) throw new Error("a picture is missing");
    return { found: { kind: "pages", pages, differ: list(found.differ, 50).map((path) => text(path, 300)) }, pictures: shown };
  } catch (error) { return { found: { kind: "ours" }, pictures: [], wrong: error.message }; }
}
