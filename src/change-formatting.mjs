// Whether a commit only reformats code: its changed files read from git at
// both commits, with no version started, and the same once spaces, line
// breaks, comments, semicolons, trailing commas, the kind of quote, brackets
// round JSX or round an arrow function's one parameter, and the order of a
// list of classes are set aside. Anything else is a change, so a page is
// compared for it. Spec: docs/specs/2026-12-20-first-pages-first-design.md
import { textsAt } from "./change-code.mjs";

// More files than this, and the commit is compared as any other
export const MOST_FILES = 200;
const CODE = /\.(?:[cm]?[jt]sx?|vue|svelte|astro)$/i, STYLE = /\.(?:css|scss|sass|less|pcss|styl)$/i;
// Styles where // starts a comment
const SLASHED = /\.(?:scss|sass|less|styl)$/i;
// A word of a list of classes, as Tailwind writes them
const CLASS = /^[!-]?[\w:/.[\]()%#&>*@,=+'"-]+$/;

// A string's words in order, or sorted where they all read as classes and
// one has a dash or a colon (a class list's order makes no difference)
function classes(words) {
  const list = words.trim().split(/\s+/).filter(Boolean);
  if (list.length > 1 && list.every((w) => CLASS.test(w)) && list.some((w) => /[-:]/.test(w))) return list.sort().join(" ");
  return words;
}

// The tokens of a code or style file, with what a formatter changes set aside
export function shapeOf(text, path) {
  const style = STYLE.test(path), slashes = !style || SLASHED.test(path);
  const tokens = [];
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    if (/\s/.test(c)) { i++; continue; }
    if (c === "/" && text[i + 1] === "*") {
      const end = text.indexOf("*/", i + 2);
      i = end < 0 ? text.length : end + 2;
      // A JSX comment, {/* … */}, leaves nothing behind
      const after = text.slice(i).match(/^\s*\}/);
      if (tokens.at(-1) === "{" && after) { tokens.pop(); i += after[0].length; }
      continue;
    }
    if (c === "/" && text[i + 1] === "/" && slashes) {
      const end = text.indexOf("\n", i);
      i = end < 0 ? text.length : end;
      continue;
    }
    if (c === '"' || c === "'" || c === "`") {
      let j = i + 1, words = "";
      while (j < text.length && text[j] !== c) {
        if (text[j] === "\\") { words += text[j + 1] ?? ""; j += 2; } else words += text[j++];
      }
      i = j + 1;
      tokens.push(`"${classes(words)}`);
      continue;
    }
    if (style && text.startsWith("@apply", i)) {
      const end = text.slice(i).search(/[;}]/), stop = end < 0 ? text.length : i + end;
      tokens.push(`@apply ${classes(text.slice(i + 6, stop))}`);
      i = stop;
      continue;
    }
    const word = /^[\w$]+/.exec(text.slice(i, i + 200));
    if (word) { tokens.push(word[0]); i += word[0].length; continue; }
    tokens.push(c);
    i++;
  }
  return tidy(tokens);
}

const CLOSING = new Set([")", "]", "}"]);
// Semicolons, trailing commas, brackets round JSX and round an arrow
// function's one parameter
function tidy(tokens) {
  const kept = tokens.filter((t, i) => t !== ";" && !(t === "," && CLOSING.has(tokens[i + 1])));
  const drop = new Set(), open = [];
  for (const [i, t] of kept.entries()) {
    if (t === "(") open.push(i);
    else if (t === ")") {
      const at = open.pop();
      if (at === undefined) continue;
      const jsx = kept[at + 1] === "<";
      const param = i === at + 2 && /^[A-Za-z_$][\w$]*$/.test(kept[at + 1]) && kept[i + 1] === "=" && kept[i + 2] === ">";
      if (jsx || param) drop.add(at).add(i);
    }
  }
  return kept.filter((_, i) => !drop.has(i));
}

// Two texts of one file read the same once formatting is set aside
export function sameShape(before, after, path) {
  if (before === after) return true;
  if (before === null || after === null || before.includes("\0") || after.includes("\0")) return false;
  if (!CODE.test(path) && !STYLE.test(path)) return false;
  const [a, b] = [shapeOf(before, path), shapeOf(after, path)];
  return a.length === b.length && a.every((t, i) => t === b[i]);
}

// A commit (versions: its parent and itself, each { rev }) changed these
// files (paths in the repository, those pages are drawn from): only their
// formatting
export async function formattingOnly(repo, versions, paths) {
  const [before, after] = [versions?.before?.rev, versions?.after?.rev];
  if (!before || !after || before === after || versions.before.files || versions.after.files) return false;
  if (!paths.length || paths.length > MOST_FILES) return false;
  if (paths.some((path) => !CODE.test(path) && !STYLE.test(path))) return false;
  const [was, is] = await Promise.all([textsAt(repo, before, paths), textsAt(repo, after, paths)]);
  return paths.every((path) => sameShape(was.get(path), is.get(path), path));
}
