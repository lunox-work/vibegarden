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
      // A position the parser gives counts characters, from 1
      const at = Number(error?.sqlDetails?.cursorPosition ?? 1) - 1;
      const line = text.slice(0, Math.max(0, at)).split("\n").length;
      return { unread: { line, text: text.split("\n").slice(0, UNREAD_LINES).join("\n").trim() } };
    }
    const statements = [];
    for (const { stmt, stmt_location: from = 0, stmt_len: length } of tree.stmts ?? []) {
      const whole = bytes.toString("utf8", from, length ? from + length : bytes.length);
      const skip = startOf(whole), own = whole.slice(skip).trimEnd();
      const start = from + Buffer.byteLength(whole.slice(0, skip));
      // The parser leaves the semicolon out of the length; the text keeps it
      const semicolon = bytes[from + (length ?? bytes.length - from)] === 59 ? ";" : "";
      const node = Object.keys(stmt)[0];
      statements.push({ node, line: lineAt(bytes, start), text: own + (own.endsWith(";") ? "" : semicolon), stmt: stmt[node] });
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
