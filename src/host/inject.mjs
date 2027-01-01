// The bubble on the app's pages where the Vite plugin's transformIndexHtml
// can't put it: pages a Vite server renders itself (SvelteKit, React
// Router's framework mode) and every page the proxy forwards. A page's
// HTML is held until its end and sent again with the bubble's script line
// before its last </body>, its length corrected. Anything else goes
// through as it came: a request that isn't a page's (no text/html in its
// Accept), an answer that isn't HTML, a compressed one, one already
// carrying the line, or one larger than MAX_PAGE.
// Next.js pages, sent piece by piece, are never held: passBubble, below.
// Spec: docs/specs/2026-12-14-pictures-and-bubble-design.md
import { BASE } from "./base.mjs";

const BUBBLE_SRC = `${BASE}/bubble.js`;
export const BUBBLE_TAG = `<script src="${BUBBLE_SRC}" defer></script>`;
const MAX_PAGE = 5 * 1024 * 1024;

// The page with the bubble's line, or null when it has it already. Only a
// whole page: a fragment with no <html>, <head> or <body> is left alone
export function withBubble(html) {
  if (html.includes(BUBBLE_SRC)) return null;
  const at = html.toLowerCase().lastIndexOf("</body>");
  return at < 0 ? html + BUBBLE_TAG : html.slice(0, at) + BUBBLE_TAG + html.slice(at);
}

// Whether a request is for a page: a browser's navigation asks for HTML
const asksForPage = (req) => req.method === "GET" && /\btext\/html\b/i.test(String(req.headers.accept ?? ""));

// Wraps a Node response so a page written to it gets the bubble. Returns
// whether it is watching (a page's request), so a proxy can ask the app for
// the page uncompressed
export function injectBubble(req, res, { max = MAX_PAGE } = {}) {
  if (!asksForPage(req)) return false;
  const { writeHead, write, end } = res;
  let mode = null, chunks = [], size = 0, head = false;
  // writeHead's headers set one by one, so they can still change when the
  // page is sent
  res.writeHead = function (status, message, headers) {
    if (typeof message !== "string") { headers = message; message = undefined; }
    res.statusCode = status;
    if (message) res.statusMessage = message;
    if (Array.isArray(headers)) for (let i = 0; i + 1 < headers.length; i += 2) res.setHeader(headers[i], headers[i + 1]);
    else if (headers) for (const [name, value] of Object.entries(headers)) if (value !== undefined) res.setHeader(name, value);
    head = true;
    return res;
  };
  const isPage = () => res.statusCode >= 200 && res.statusCode !== 204 && res.statusCode !== 304 && /\btext\/html\b/i.test(String(res.getHeader("content-type") ?? "")) && !res.getHeader("content-encoding") && Number(res.getHeader("content-length") ?? 0) <= max;
  const sendHead = () => { if (head && !res.headersSent) writeHead.call(res, res.statusCode); };
  const decide = () => {
    mode ??= isPage() ? "hold" : "pass";
    if (mode === "pass") { restore(); sendHead(); }
  };
  const restore = () => { res.writeHead = writeHead; res.write = write; res.end = end; };
  const chunkOf = (chunk, encoding) => (Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk instanceof Uint8Array ? chunk : String(chunk), typeof encoding === "string" ? encoding : "utf8"));
  // Too large to hold after all: what was held goes out as it came
  const letGo = () => {
    mode = "pass";
    restore();
    sendHead();
    for (const c of chunks) write.call(res, c);
    chunks = [];
  };
  res.write = function (chunk, encoding, done) {
    decide();
    if (mode === "pass") return write.call(res, chunk, encoding, done);
    const buffer = chunkOf(chunk, encoding);
    chunks.push(buffer);
    size += buffer.length;
    if (typeof encoding === "function") encoding();
    else if (typeof done === "function") done();
    if (size > max) letGo();
    return true;
  };
  res.end = function (chunk, encoding, done) {
    if (typeof chunk === "function") { done = chunk; chunk = null; }
    else if (typeof encoding === "function") { done = encoding; encoding = undefined; }
    decide();
    if (mode === "pass") return end.call(res, chunk ?? undefined, encoding, done);
    if (chunk != null) { const buffer = chunkOf(chunk, encoding); chunks.push(buffer); size += buffer.length; }
    restore();
    if (size > max) { letGo(); return end.call(res, done); }
    const html = Buffer.concat(chunks).toString("utf8"), page = /<html|<body|<head|<!doctype/i.test(html) ? withBubble(html) : null;
    const body = Buffer.from(page ?? html, "utf8");
    if (!res.headersSent) {
      res.removeHeader("transfer-encoding");
      res.setHeader("content-length", body.length);
    }
    sendHead();
    return end.call(res, body, done);
  };
  return true;
}

// The same for a page sent piece by piece (Next's streaming): each piece goes
// on as it comes, and the line goes in before the </body> that ends the page,
// or after everything where no piece ends so (a browser reads it the same).
// A page that carries the line already (an earlier init's root layout) is
// left as it is. The line takes the nonce the page's policy names, without
// which a strict Content-Security-Policy would stop it. Returns whether it
// is watching
// Spec: docs/specs/2027-01-01-small-next-setup-design.md
const CLOSING = /<\/body\s*>\s*(?:<\/html\s*>\s*)?$/i;
export function passBubble(req, res) {
  if (!asksForPage(req)) return false;
  const { writeHead, write, end } = res;
  // page: whether this answer is one, known once its head is written
  let page = false, whole = false, done = false, nonce = null;
  const pairs = (headers) => (Array.isArray(headers) ? (Array.isArray(headers[0]) ? headers : headers.flatMap((v, i) => (i % 2 ? [] : [[v, headers[i + 1]]]))) : Object.entries(headers ?? {}));
  const look = (status, given = []) => {
    const of = (name) => given.find(([key]) => String(key).toLowerCase() === name)?.[1] ?? res.getHeader(name);
    page = status >= 200 && status !== 204 && status !== 304 && /\btext\/html\b/i.test(String(of("content-type") ?? "")) && !of("content-encoding");
    if (!page) return;
    nonce = /'nonce-([^']+)'/.exec(String(of("content-security-policy") ?? ""))?.[1] ?? null;
    // Its length is no longer the one the app counted
    if (res.hasHeader("content-length")) res.removeHeader("content-length");
  };
  // Node calls writeHead itself for a head nobody wrote, so this sees every one
  res.writeHead = function (status, message, headers) {
    if (typeof message !== "string") { headers = message; message = undefined; }
    const given = pairs(headers);
    look(status, given);
    if (page && headers) headers = given.filter(([name]) => String(name).toLowerCase() !== "content-length").flat();
    return writeHead.apply(res, [status, message, headers].filter((v) => v !== undefined));
  };
  const line = () => Buffer.from(nonce ? BUBBLE_TAG.replace("<script ", `<script nonce="${nonce.replace(/[^\w+/=-]/g, "")}" `) : BUBBLE_TAG);
  // A piece as it goes on
  const through = (chunk, encoding) => {
    if (!res._header) look(res.statusCode);
    if (!page || done) return chunk;
    const piece = Buffer.isBuffer(chunk) ? chunk : typeof chunk === "string" ? Buffer.from(chunk, typeof encoding === "string" ? encoding : "utf8") : Buffer.from(chunk);
    if (piece.includes(BUBBLE_SRC)) { done = true; return piece; }
    // latin1: a character a byte, so a place in the text is one in the piece
    const text = piece.toString("latin1");
    whole ||= /<(?:!doctype|html|body)\b/i.test(text);
    const at = whole ? text.search(CLOSING) : -1;
    if (at < 0) return piece;
    done = true;
    return Buffer.concat([piece.subarray(0, at), line(), piece.subarray(at)]);
  };
  res.write = function (chunk, encoding, called) {
    if (chunk == null) return write.call(res, chunk, encoding, called);
    return write.call(res, through(chunk, encoding), encoding, called);
  };
  res.end = function (chunk, encoding, called) {
    if (typeof chunk === "function") { called = chunk; chunk = null; }
    else if (typeof encoding === "function") { called = encoding; encoding = undefined; }
    let last = chunk == null ? null : through(chunk, encoding);
    if (page && whole && !done) { done = true; last = last === null ? line() : Buffer.concat([last, line()]); }
    return last === null ? end.call(res, called) : end.call(res, last, encoding, called);
  };
  return true;
}
