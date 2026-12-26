// A migration's text into statements, with PostgreSQL's own parser
// (libpg-query, an optional package: src/optional.mjs). The only module that
// loads it. A garden never installs it itself: `vibegarden init` does, and
// without it a file is read as missing, an answer never kept, so it is read
// again once the parser is there.
// Spec: docs/specs/2026-12-18-sql-changes-design.md
import { optionalImport } from "./optional.mjs";

// How much of a file that doesn't parse is shown
const UNREAD_LINES = 12;
const noInstall = () => { throw new Error("The SQL reader isn't installed"); };
const defaultLoad = () => optionalImport("libpg-query", { say: () => {}, install: noInstall });

// The line a byte of the text is on, counted from 1
const lineAt = (bytes, at) => { let line = 1; for (let i = 0; i < at && i < bytes.length; i++) if (bytes[i] === 10) line++; return line; };
// Where a statement's own text starts: past the white space and comments
// the parser counts as its
function startOf(text) {
  let at = 0;
  for (;;) {
    const space = /^\s+/.exec(text.slice(at)), dash = /^--[^\n]*/.exec(text.slice(at)), block = /^\/\*[\s\S]*?\*\//.exec(text.slice(at));
    const skip = space ?? dash ?? block;
    if (!skip) return at;
    at += skip[0].length;
  }
}

// ---- Another database's SQL ----
// SQLite's and MySQL's spelling, set right for PostgreSQL's parser. Only
// what says the same thing: backticks round a name, a counter's keyword, a
// table's storage options, OR IGNORE. The text shown stays the file's own
function respelt(text) {
  // Outside of quoted text alone
  return text.split(/('(?:[^']|'')*')/).map((part, i) => (i % 2 ? part : part
    .replace(/`([^`]*)`/g, (_, name) => `"${name}"`)
    // A table named by a word PostgreSQL keeps for itself
    .replace(/\b(REFERENCES|TABLE|INTO|FROM|UPDATE|JOIN)(\s+)(user|order|group)\b/gi, '$1$2"$3"')
    .replace(/\bAUTO_?INCREMENT\b/gi, "").replace(/\b(int|integer|bigint|smallint|tinyint|mediumint)\s*(?:\(\d+\))?\s+unsigned\b/gi, "$1")
    .replace(/\bINSERT\s+OR\s+\w+\s+INTO\b/gi, "INSERT INTO")
    .replace(/\)\s*(?:WITHOUT\s+ROWID|STRICT)\s*(,\s*(?:WITHOUT\s+ROWID|STRICT)\s*)?;?\s*$/i, ")")
    .replace(/\)\s*(?:(?:DEFAULT\s+)?(?:ENGINE|CHARSET|CHARACTER\s+SET|COLLATE)\b[\s\S]*)$/i, ")"))).join("");
}
// The statements of a text, cut at its semicolons outside of quotes,
// comments and a trigger's body: [{ at, text }], at a character
function cut(text) {
  const out = [], token = /'(?:[^']|'')*'|"(?:[^"]|"")*"|`[^`]*`|--[^\n]*|\/\*[\s\S]*?\*\/|\$(\w*)\$[\s\S]*?\$\1\$|;/g;
  let from = 0;
  const add = (to) => {
    const whole = text.slice(from, to), skip = startOf(whole);
    if (whole.slice(skip).replace(/;$/, "").trim()) out.push({ at: from + skip, text: whole.slice(skip).trimEnd() });
    from = to;
  };
  for (let m; (m = token.exec(text));) {
    if (m[0] !== ";") continue;
    const so = text.slice(from + startOf(text.slice(from)), m.index + 1);
    if (/^create\s+(?:temp\w*\s+)?trigger\b[\s\S]*\bbegin\b/i.test(so) && !/\bend\s*;$/i.test(so)) continue;
    add(m.index + 1);
  }
  add(text.length);
  return out;
}
// Settings of one connection: nothing a person meets
const PRAGMA = /^pragma\b/i;
// A file the parser refuses, read statement by statement. One it still
// refuses is kept with node "Unread"; null where none of them is read
async function readApart(text, parse) {
  const statements = [];
  let read = 0;
  for (const { at, text: own } of cut(text)) {
    if (PRAGMA.test(own)) continue;
    const line = text.slice(0, at).split("\n").length;
    let stmt = null;
    for (const spelt of [own, respelt(own)]) {
      try { const tree = await parse(spelt); if (tree.stmts?.length === 1) { stmt = tree.stmts[0].stmt; break; } } catch { /* the next spelling */ }
    }
    if (stmt) { read++; const node = Object.keys(stmt)[0]; statements.push({ node, line, text: own, stmt: stmt[node] }); }
    else statements.push({ node: "Unread", line, text: own.split("\n").slice(0, UNREAD_LINES).join("\n"), stmt: {} });
  }
  return read ? statements : null;
}

// load: the parser module, for tests
export function sqlReader({ load = defaultLoad } = {}) {
  let parser = null;
  const kept = new Map();
  async function parserOf() {
    parser ??= load().catch((error) => { parser = null; throw error; });
    return parser;
  }
  async function readNow(text) {
    if (startOf(text) === text.length) return { statements: [] };
    let parse;
    try { ({ parse } = await parserOf()); } catch { return { missing: true }; }
    const bytes = Buffer.from(text);
    let tree;
    try { tree = await parse(text); }
    catch (error) {
      const statements = await readApart(text, parse);
      if (statements) return { statements };
      // A position the parser gives counts characters, from 1
      const at = Number(error?.sqlDetails?.cursorPosition ?? 1) - 1;
      const line = text.slice(0, Math.max(0, at)).split("\n").length;
      return { unread: { line, text: text.split("\n").slice(0, UNREAD_LINES).join("\n").trim() } };
    }
    // DO $$ BEGIN ALTER TABLE …; EXCEPTION WHEN duplicate_object … END $$, as
    // Drizzle writes a statement that may have run: the statement inside
    const inside = async (own, line) => {
      const body = /^do\s+(\$\w*\$)\s*begin\s+([\s\S]*?;)\s*(?:exception\b[\s\S]*?)?end\s*;?\s*\1\s*;?$/i.exec(own)?.[2];
      if (!body || /\b(?:if|loop|declare|perform|execute|raise|for)\b/i.test(body.replace(/'[^']*'/g, "").replace(/\bif\s+(?:not\s+)?exists\b/gi, ""))) return null;
      try { const { stmts = [] } = await parse(body); return stmts.map(({ stmt }) => ({ node: Object.keys(stmt)[0], line, text: own, stmt: stmt[Object.keys(stmt)[0]] })); } catch { return null; }
    };
    const statements = [];
    for (const { stmt, stmt_location: from = 0, stmt_len: length } of tree.stmts ?? []) {
      const whole = bytes.toString("utf8", from, length ? from + length : bytes.length);
      const skip = startOf(whole), own = whole.slice(skip).trimEnd();
      const start = from + Buffer.byteLength(whole.slice(0, skip));
      // The parser leaves the semicolon out of the length; the text keeps it
      const semicolon = bytes[from + (length ?? bytes.length - from)] === 59 ? ";" : "";
      const node = Object.keys(stmt)[0], line = lineAt(bytes, start), within = node === "DoStmt" ? await inside(own, line) : null;
      if (within?.length) { statements.push(...within); continue; }
      statements.push({ node, line, text: own + (own.endsWith(";") ? "" : semicolon), stmt: stmt[node] });
    }
    return { statements };
  }
  // key: the file's blob, read once for it
  function read(text, key) {
    if (kept.has(key)) return kept.get(key);
    const reading = readNow(text).then((result) => {
      if (result.missing) kept.delete(key);
      return result;
    });
    kept.set(key, reading);
    return reading;
  }
  return { read };
}
