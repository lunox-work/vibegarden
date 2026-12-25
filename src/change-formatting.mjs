// Whether a commit only reformats code: its changed files read from git at
// both commits, with no version started, and the same once spaces, line
// breaks, comments, semicolons, trailing commas, the kind of quote, brackets
// round JSX or round an arrow function's one parameter, and the order of a
// list of classes are set aside. Anything else is a change, so a page is
// compared for it. Spec: docs/specs/2026-12-20-first-pages-first-design.md
import { objectsAt, textsAt } from "./change-code.mjs";

// More files than this, and the commit is compared as any other
export const MOST_FILES = 200;
const CODE = /\.(?:[cm]?[jt]sx?|vue|svelte|astro)$/i, STYLE = /\.(?:css|scss|sass|less|pcss|styl)$/i;
// Styles where // starts a comment
const SLASHED = /\.(?:scss|sass|less|styl)$/i;
// A word of a list of classes, as Tailwind writes them
const CLASS = /^[!-]?[\w:/.[\]()%#&>*@,=+'"-]+$/;

// A class that draws nothing on a page nobody touches: one for the pointer on
// it, how a change of state moves, and the name such a class goes by
const POINTED = /^(?:group-|peer-)?(?:hover|active)(?:\/.+)?$/, MOVES = /^(?:transition(?:-.+)?|(?:duration|ease|delay|will-change|cursor)-.+|(?:group|peer)(?:\/.+)?)$/;
function unseen(word) {
  const parts = word.split(/:(?![^[]*\])/);
  return parts.slice(0, -1).some((part) => POINTED.test(part)) || MOVES.test(parts.at(-1));
}

// A string's words in order, or sorted where they all read as classes and
// one has a dash or a colon (a class list's order makes no difference)
function classes(words, rest) {
  let list = words.trim().split(/\s+/).filter(Boolean);
  if (rest && list.every((w) => CLASS.test(w)) && list.some((w) => /[-:/]/.test(w))) {
    list = list.filter((w) => !unseen(w));
    if (list.length < 2) return list.join("");
  }
  if (list.length > 1 && list.every((w) => CLASS.test(w)) && list.some((w) => /[-:]/.test(w))) return list.sort().join(" ");
  return words;
}

// The tokens of a code or style file, with what a formatter changes set aside
// rest: what shows only once somebody touches the page is set aside too
export function shapeOf(text, path, { rest = false } = {}) {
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
    if (c === "/" && text[i + 1] === "/" && slashes && text[i - 1] !== ":") {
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
      tokens.push(`"${classes(words, rest)}`);
      continue;
    }
    if (style && text.startsWith("@apply", i)) {
      const end = text.slice(i).search(/[;}]/), stop = end < 0 ? text.length : i + end;
      tokens.push(`@apply ${classes(text.slice(i + 6, stop), rest)}`);
      i = stop;
      continue;
    }
    const word = /^[\w$]+/.exec(text.slice(i, i + 200));
    if (word) { tokens.push(word[0]); i += word[0].length; continue; }
    tokens.push(c);
    i++;
  }
  return tidy(rest ? drawnOf(tokens) : tokens);
}
// Without the attributes that draw nothing: rel, aria-*, and a class left with no words
function drawnOf(tokens) {
  const kept = [];
  for (let i = 0; i < tokens.length; i++) {
    const at = tokens[i] === "aria" && tokens[i + 1] === "-" ? i + 3 : i + 1, value = tokens[at + 1];
    if (tokens[at] === "=" && value?.startsWith('"') && (at > i + 1 || tokens[i] === "rel" || (/^class(?:Name)?$/.test(tokens[i]) && value === '"'))) { i = at + 1; continue; }
    kept.push(tokens[i]);
  }
  return kept;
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
export function sameShape(before, after, path, how) {
  if (before === after) return true;
  if (before === null || after === null || before.includes("\0") || after.includes("\0")) return false;
  if (!CODE.test(path) && !STYLE.test(path)) return false;
  const [a, b] = [shapeOf(before, path, how), shapeOf(after, path, how)];
  return a.length === b.length && a.every((t, i) => t === b[i]);
}

// A commit (versions: its parent and itself, each { rev }) changed these
// files (paths in the repository, those pages are drawn from): only their
// formatting. rest: or what shows only once somebody touches the page. That
// is read from the code, so it says which change to look at and never that
// one shows nothing
export async function formattingOnly(repo, versions, paths, how) {
  const [before, after] = [versions?.before?.rev, versions?.after?.rev];
  if (!before || !after || before === after || versions.before.files || versions.after.files) return false;
  if (!paths.length || paths.length > MOST_FILES) return false;
  if (paths.some((path) => !CODE.test(path) && !STYLE.test(path))) return false;
  const [was, is] = await Promise.all([textsAt(repo, before, paths), textsAt(repo, after, paths)]);
  return paths.every((path) => sameShape(was.get(path), is.get(path), path, how));
}

// A class that shows only in a state no page is opened in, by its variant
const LATER = /^(?:dark|print|disabled|open|placeholder|selection|(?:focus|data|aria|max|motion|has|group|peer)(?:-.+)?)$/;
// How often each thing a page is drawn from stands in a file: its elements,
// the words between them, and those of its strings but for the paths of what
// it imports
function drawnWords(text, path) {
  const words = new Map(), add = (word) => words.set(word, (words.get(word) ?? 0) + 1), tokens = shapeOf(text ?? "", path, { rest: true });
  for (const [i, token] of tokens.entries()) {
    if (token.startsWith('"')) {
      if (/^"[@./~]/.test(token)) continue;
      for (const word of token.slice(1).split(/\s+/)) if (word && !word.split(/:(?![^[]*\])/).slice(0, -1).some((part) => LATER.test(part))) add(word);
    } else if (token === ">" && tokens[i - 1] !== "=") {
      // Text, up to the next element or expression; code after a > is not
      let end = i + 1;
      while (end < tokens.length && /^[\w$.,!?:’'-]+$/.test(tokens[end])) end++;
      if (tokens[end] === "<" || tokens[end] === "{") for (const word of tokens.slice(i + 1, end)) add(word);
    } else if (tokens[i - 1] === "<" && /^[A-Za-z]/.test(token) && !/^[\w$]+$/.test(tokens[i - 2] ?? "")) add(`<${token}`);
  }
  return words;
}
// How much of what a page is drawn from each of these commits adds or takes
// away ({ commit, paths }), as its code reads: a guess at which of them shows
// something, so the likeliest is opened first. It says nothing of what one
// shows. All of them are read in one go
export async function drawnBy(repo, changes) {
  const read = changes.map(({ paths }) => { const code = paths.filter((path) => CODE.test(path) || STYLE.test(path)); return code.length > MOST_FILES ? [] : code; });
  const texts = await objectsAt(repo, changes.flatMap(({ commit }, i) => read[i].flatMap((path) => [`${commit}^:${path}`, `${commit}:${path}`])));
  return changes.map(({ commit }, i) => {
    let more = 0;
    for (const path of read[i]) {
      const [a, b] = [`${commit}^`, commit].map((rev) => drawnWords(texts.get(`${rev}:${path}`), path));
      for (const word of new Set([...a.keys(), ...b.keys()])) more += Math.abs((a.get(word) ?? 0) - (b.get(word) ?? 0));
    }
    return more;
  });
}
