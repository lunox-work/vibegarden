// Code shown beside a change never carries a key: what reads as one is said
// as dots. By its form (a provider's prefix, a JWT, a private key), by the
// name it is given to (apiKey: "…"), and, in an app's settings files, every
// value of the environment they hand the app. The dots are all of one
// length, so they don't say how long it was; lines stay where they were.
// Spec: docs/specs/2026-12-23-backend-changes-design.md
const DOTS = "••••••";
const FORMS = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g,
  /\b(?:sk|pk|rk|sb|re|key|whsec|npm|glpat|shpat|shpss|dop_v1|gh[pousr]|github_pat)[_-](?=[\w-]*\d)[\w-]{16,}/g,
  /\bxox[a-z]-[\w-]{10,}|\bA(?:KIA|SIA)[0-9A-Z]{16}\b|\bAIza[\w-]{30,}|\bSG\.[\w-]{16,}\.[\w-]{16,}/g,
  /\beyJ[\w-]{8,}\.[\w-]{8,}(?:\.[\w-]*)?/g,
  /(?<=\b(?:Bearer|Basic)\s+)[\w.~+/-]{12,}=*/g,
  // scheme://user:password@host
  /(?<=\w:\/\/[^\s:/@"'`$]*:)[^\s/@"'`${}]+(?=@)/g,
  // A line of a key whose first line isn't shown
  /^[A-Za-z0-9+/]{60,}={0,2}$/gm,
  /(?<=\bpassword\s+')[^']+(?=')|(?<=\bcreate_secret\s*\(\s*')[^']+(?=')/gi,
];
// apiKey: "…", SECRET_KEY = '…', token ?? "…", getenv("API_KEY", "…")
const NAMED = /((?:secret|token|password|passwd|passphrase|credentials?|(?:api|private|access|signing|encryption|service|service[_-]?role|client|anon|publishable|licen[cs]e|auth|webhook)[_-]?key|_KEY)["'`]?\]?\s*(?::\s*\w+\s*(?==))?(:|===?|!==?|=|\|\||\?\?|,)\s*)(["'`])((?:(?!\3)[^\s\\$]){4,})\3/gi;

function spansOf(text) {
  const spans = [];
  for (const form of FORMS) for (const m of text.matchAll(form)) spans.push([m.index, m.index + m[0].length]);
  for (const m of text.matchAll(NAMED)) {
    // ["password", "username"] is a list of names
    if ((m[2] === "," && !/\d|.{16}/.test(m[4])) || /^env\(/.test(m[4])) continue;
    const from = m.index + m[1].length + 1;
    spans.push([from, from + m[4].length]);
  }
  return spans;
}
// The text with some spans as dots, and where a place in it is now
function covered(text, spans) {
  let out = "", at = 0;
  const moves = [];
  for (const [from, to] of spans.sort((a, b) => a[0] - b[0] || b[1] - a[1])) {
    if (from < at) continue;
    const said = text.slice(from, to).split("\n").map((line) => (line.trim() ? DOTS : line)).join("\n");
    out += text.slice(at, from);
    moves.push({ from, to, start: out.length, end: out.length + said.length });
    out += said;
    at = to;
  }
  const place = (pos, last) => {
    let by = 0;
    for (const m of moves) { if (pos >= m.to) by = m.end - m.to; else if (pos > m.from) return last ? m.end : m.start; }
    return pos + by;
  };
  return { text: out + text.slice(at), place };
}
export const hidden = (text) => (text ? covered(text, spansOf(text)).text : text);
// A line's code, as change lines carry it: { file, line, text, mark? }
export function hiddenCode(at) {
  const spans = at?.text ? spansOf(at.text) : [];
  if (!spans.length) return at;
  const { text, place } = covered(at.text, spans);
  return { ...at, text, ...(at.mark ? { mark: [place(at.mark[0], false), place(at.mark[1], true)] } : {}) };
}

// ---- Settings files ----
const HELD = /["']?\b(?:env|vars|environment|secrets)\b["']?\s*[:=]\s*\{/g, SECTION = /^\s*\[+[^\]]*\b(?:env|vars|environment|secrets)\]+\s*$/;
// Every value under env, vars or environment, in JSON, a script or TOML
export function hiddenSettings(text) {
  if (!text) return text;
  const spans = spansOf(text);
  const values = (from, to) => { for (const m of text.slice(from, to).matchAll(/[:=]\s*("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`[^`$]*`|[\d.]+|true|false)/g)) if (m[1].length > 2 || !/^["'`]/.test(m[1])) { const end = from + m.index + m[0].length, quoted = /^["'`]/.test(m[1]) ? 1 : 0; spans.push([end - m[1].length + quoted, end - quoted]); } };
  for (const m of text.matchAll(HELD)) {
    let depth = 1, at = m.index + m[0].length;
    for (; at < text.length && depth; at++) depth += { "{": 1, "}": -1 }[text[at]] ?? 0;
    values(m.index + m[0].length, at);
  }
  let from = 0, held = false;
  for (const line of text.split("\n")) {
    if (/^\s*\[/.test(line)) held = SECTION.test(line);
    else if (held) values(from, from + line.length);
    from += line.length + 1;
  }
  return covered(text, spans).text;
}
