// One tree for one text, however many readers ask for it: what a change did
// is read by several of them, each of the same two versions. The newest are
// kept, up to so many letters in all, for a tree is some forty times its text
import ts from "typescript";

const MOST = 1_500_000;
const kept = new Map();
let letters = 0;
// jsx: whether <a> in it is an element. The tree is shared: nobody changes it
export function parseCode(text, jsx) {
  const key = `${jsx ? "x" : "s"}${text}`, had = kept.get(key);
  if (had) { kept.delete(key); kept.set(key, had); return had; }
  const source = ts.createSourceFile(jsx ? "a.tsx" : "a.ts", text, ts.ScriptTarget.Latest, true, jsx ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  kept.set(key, source); letters += text.length;
  for (const old of kept.keys()) { if (letters <= MOST || kept.size < 2) break; kept.delete(old); letters -= old.length - 1; }
  return source;
}
// By a file's name: JSX is written in plain .js too, as Create React App has it
export const hasJsx = (file) => /(?:x|\.[cm]?js)$/.test(file);
// Whether a file draws a part of a page: by its name, or a plain .js file by
// the JSX it gives
export const draws = (file, ...texts) => /\.(?:[jt]sx|vue|svelte|astro)$/.test(file) || (/\.js$/.test(file) && texts.some((text) => text && /(?:\breturn|=>|\?|&&)\s*\(?\s*<(?:[A-Za-z][\w.]*[\s/>]|>)/.test(text)));
// Whether a file's first word is "use server", past its comments: read a
// comment at a time, for one pattern over them all takes forever on a file
// that is commented out
export function servesActions(text) {
  let at = 0;
  for (const space = /\s*/y; ;) {
    space.lastIndex = at; at += space.exec(text)[0].length;
    const end = text.startsWith("//", at) ? text.indexOf("\n", at) : text.startsWith("/*", at) ? text.indexOf("*/", at + 2) + 1 : null;
    if (end === null) return /^["']use server["']/.test(text.slice(at, at + 12));
    if (end <= 0) return false;
    at = end + 1;
  }
}
