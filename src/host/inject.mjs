// The bubble on the app's pages where the Vite plugin's transformIndexHtml
// can't put it: pages a Vite server renders itself (SvelteKit, React
// Router's framework mode) and every page the proxy forwards. A page's
// HTML is held until its end and sent again with the bubble's script line
// before its last </body>, its length corrected. Anything else goes
// through as it came: a request that isn't a page's (no text/html in its
// Accept), an answer that isn't HTML, a compressed one, one already
// carrying the line, or one larger than MAX_PAGE.
// Spec: docs/specs/2026-12-14-pictures-and-bubble-design.md
import { BASE } from "./core.mjs";

export const BUBBLE_SRC = `${BASE}/bubble.js`;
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
export const asksForPage = (req) => req.method === "GET" && /\btext\/html\b/i.test(String(req.headers.accept ?? ""));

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
