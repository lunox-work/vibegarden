// Neon's serverless driver, in a copy of the app (src/demo/copy.mjs) whose
// database is the copy's own Postgres (src/demo/database.mjs). The driver
// speaks to Neon over HTTPS (neon()) or a WebSocket (Pool, Client), never in
// Postgres's own protocol on a port, so the app's own driver can't reach the
// copy's PGlite. In the copy alone, its package is a stand-in with the same
// names that sends each query to a local endpoint on that PGlite:
//
// - serveNeon(db): the endpoint, on 127.0.0.1, answering what PGlite
//   answers, its values as the text Postgres sends, so the stand-in reads
//   them as pg and Neon do (a type parser the app or Drizzle gives is used)
// - standInNeon(dir, url): the stand-in, put in the copy's own node_modules
//   in place of the link to the app's package. Only a folder of the copy's
//   own is written to: never through a link, so the app is never touched.
//   It uses fetch alone, so it runs where Neon's driver runs, the edge too
//
// A library that loads Neon's driver from its own folder (Prisma's Neon
// adapter, drizzle(url) given only an address) still reaches the real one,
// which finds nothing there.
// Spec: docs/specs/2026-12-18-sign-in-that-holds-design.md (E6)
import { createServer } from "node:http";
import { lstat, mkdir, readdir, realpath, rm, symlink, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";

export const NEON = "@neondatabase/serverless";
// Every type's value as Postgres sent it
const RAW = new Proxy({}, { get: () => (text) => text });

// The endpoint: POST { query, params } gives { fields, rows, rowCount,
// command }, rows as lists of text; a query Postgres refused gives 400 and
// its error's own fields. { url, close }
export async function serveNeon(db) {
  const server = createServer((req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", async () => {
      let status = 200, body;
      try {
        const { query, params = [] } = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        const result = await db.query(query, params, { parsers: RAW, rowMode: "array" });
        body = { fields: result.fields, rows: result.rows, rowCount: result.affectedRows ?? result.rows.length, command: result.command ?? null };
      } catch (error) {
        status = 400;
        body = { message: String(error?.message ?? error), ...Object.fromEntries(["code", "detail", "hint", "position", "schema", "table", "column", "constraint", "severity"].filter((k) => error?.[k] !== undefined).map((k) => [k, error[k]])) };
      }
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(body));
    });
  });
  await new Promise((done, fail) => { server.once("error", fail); server.listen(0, "127.0.0.1", done); });
  return { url: `http://127.0.0.1:${server.address().port}/sql`, close: () => { server.closeAllConnections?.(); server.close(); } };
}

// The stand-in's code: CommonJS, with no import, for Node and the edge alike
export const neonSource = (url) => `"use strict";
// Vibegarden's stand-in for ${NEON}, in a private copy of the app only:
// every query goes to the copy's own database at ${url}
const AT = ${JSON.stringify(url)};
const date = (v) => { const m = /^(\\d+)-(\\d\\d)-(\\d\\d)$/.exec(v); return m ? new Date(+m[1], +m[2] - 1, +m[3]) : new Date(v); };
// Without a zone it is this computer's time, as pg reads it
const stamp = () => (v) => (/^-?infinity$/.test(v) ? v : new Date(v.replace(" ", "T").replace(/([+-]\\d\\d)$/, "$1:00")));
// A Postgres array's text, its items read by one
function list(text, one) {
  const out = [], stack = [out];
  let i = 1, item = "", quoted = false, had = false;
  const end = () => { if (had || item) stack.at(-1).push(!quoted && item === "NULL" ? null : one(item)); item = ""; quoted = false; had = false; };
  for (; i < text.length - 1; i++) {
    const c = text[i];
    if (quoted && c === "\\\\") { item += text[++i]; continue; }
    if (c === '"') { if (quoted) { quoted = false; had = true; } else quoted = true; continue; }
    if (quoted) { item += c; continue; }
    if (c === "{") { const inner = []; stack.at(-1).push(inner); stack.push(inner); continue; }
    if (c === "}") { end(); stack.pop(); had = false; continue; }
    if (c === ",") { if (text[i - 1] !== "}") end(); continue; }
    item += c;
  }
  if (item || had) end();
  return out;
}
const same = (v) => v, int = (v) => parseInt(v, 10), bool = (v) => v === "t" || v === "true", json = (v) => JSON.parse(v);
const parsers = { 16: bool, 20: same, 21: int, 23: int, 26: int, 700: parseFloat, 701: parseFloat, 1700: same, 114: json, 3802: json, 1082: date, 1114: stamp(), 1184: stamp() };
for (const [array, one] of [[1000, bool], [1005, int], [1007, int], [1016, same], [1021, parseFloat], [1022, parseFloat], [1231, same], [1009, same], [1015, same], [1014, same], [2951, same], [199, json], [3807, json], [1182, date], [1115, stamp()], [1185, stamp()]]) parsers[array] = (v) => list(v, one);
const types = { getTypeParser: (oid) => parsers[oid] ?? same, setTypeParser: (oid, format, parse) => { parsers[oid] = typeof format === "function" ? format : parse; }, builtins: {} };
const value = (v) => (v instanceof Date ? v.toISOString() : typeof Buffer !== "undefined" && Buffer.isBuffer(v) ? "\\\\x" + v.toString("hex") : v instanceof Uint8Array ? "\\\\x" + Array.from(v, (b) => b.toString(16).padStart(2, "0")).join("") : v === undefined ? null : v);
class NeonDbError extends Error { constructor(said) { super(said.message); this.name = "NeonDbError"; Object.assign(this, said); } }
async function run(text, params, { arrayMode = false, types: own = null, fetchOptions = {} } = {}) {
  const res = await fetch(AT, { ...fetchOptions, method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ query: text, params: (params ?? []).map(value) }) });
  const body = await res.json();
  if (!res.ok) throw new NeonDbError(body);
  const read = body.fields.map((f) => (own?.getTypeParser ?? types.getTypeParser)(f.dataTypeID, "text"));
  const rows = body.rows.map((row) => (arrayMode ? row.map((v, i) => (v === null ? null : read[i](v))) : Object.fromEntries(body.fields.map((f, i) => [f.name, row[i] === null ? null : read[i](row[i])]))));
  return { command: body.command, rowCount: body.rowCount, rows, fields: body.fields, rowAsArray: arrayMode, oid: null, _parsers: read };
}
// neon(url): a query as a tagged template, or as text and its values; it
// runs once awaited, so a transaction can take it unrun
function neon(address, options = {}) {
  const lazy = (text, params, own) => { const all = { ...options, ...own }; let p = null; const go = () => (p ??= run(text, params, all).then((r) => (all.fullResults ? r : r.rows))); return { queryData: { query: text, params, opts: all }, then: (a, b) => go().then(a, b), catch: (b) => go().catch(b), finally: (f) => go().finally(f), [Symbol.toStringTag]: "NeonQueryPromise" }; };
  function sql(strings, ...values) {
    if (Array.isArray(strings) && strings.raw) { let text = strings[0]; values.forEach((_, i) => { text += "$" + (i + 1) + strings[i + 1]; }); return lazy(text, values); }
    return lazy(strings, values[0] ?? [], values[1]);
  }
  sql.query = (text, params, own) => lazy(text, params ?? [], own);
  sql.unsafe = (text) => ({ sql: text, toString: () => text });
  sql.transaction = async (queries, own = {}) => {
    const list = typeof queries === "function" ? queries(sql) : queries, out = [];
    await run("BEGIN");
    try {
      for (const q of list) { const d = q.queryData; const all = { ...options, ...d.opts, ...own }; const r = await run(d.query, d.params, all); out.push(all.fullResults ? r : r.rows); }
      await run("COMMIT");
    } catch (error) { await run("ROLLBACK").catch(() => {}); throw error; }
    return out;
  };
  return sql;
}
// Pool and Client as pg has them
const quiet = function () { return this; };
class Client {
  constructor(config) { this.config = config; }
  async connect() { return this; }
  query(config, values, done) {
    if (typeof values === "function") { done = values; values = undefined; }
    const text = typeof config === "string" ? config : config.text, params = (typeof config === "object" && config.values) || values || [];
    const p = run(text, params, { arrayMode: config?.rowMode === "array", types: config?.types ?? null });
    if (done) { p.then((r) => done(null, r), (e) => done(e)); return undefined; }
    return p;
  }
  release() {}
  async end() {}
}
Object.assign(Client.prototype, { on: quiet, once: quiet, off: quiet, removeListener: quiet, removeAllListeners: quiet });
class Pool extends Client {
  async connect() { return new Client(this.config); }
  get totalCount() { return 0; } get idleCount() { return 0; } get waitingCount() { return 0; }
}
const neonConfig = {};
module.exports = { neon, Pool, Client, neonConfig, types, NeonDbError, DatabaseError: NeonDbError, default: { neon, Pool, Client, neonConfig, types } };
`;

const ESM = 'import m from "./index.cjs";\nexport const { neon, Pool, Client, neonConfig, types, NeonDbError, DatabaseError } = m;\nexport default m;\n';
const own = async (path) => { try { const s = await lstat(path); return s.isDirectory() && !s.isSymbolicLink(); } catch { return false; } };
// A package whose files are the app's own under a second name, as a copy that
// needs its packages inside it has them (src/place-packages.mjs): taking its
// folder away takes the copy's names alone
const placed = async (path) => await own(path) && await lstat(join(path, "package.json")).then((s) => s.nlink > 1, () => false);
const linked = async (path) => { try { return (await lstat(path)).isSymbolicLink(); } catch { return false; } };

// Puts the stand-in in dir's node_modules, where the copy has linked the
// app's Neon driver. Returns whether it did
export async function standInNeon(dir, url) {
  const modules = join(dir, "node_modules"), scope = join(modules, "@neondatabase");
  if (!await own(modules)) return false;
  let made = false;
  if (await linked(scope)) {
    // The scope is a link to the app's own: made a folder of the copy's, its
    // other packages linked as they were
    const real = await realpath(scope);
    await unlink(scope);
    await mkdir(scope);
    for (const entry of await readdir(real, { withFileTypes: true })) if (entry.name !== "serverless") await symlink(join(real, entry.name), join(scope, entry.name), "dir").catch(() => {});
    made = true;
  } else if (!await own(scope)) return false;
  const at = join(scope, "serverless");
  // A link to the app's own goes, or its files' second names; anything else
  // is left as it is
  if (!made) { if (await linked(at)) await unlink(at); else if (await placed(at)) await rm(at, { recursive: true }); else return false; }
  await mkdir(at);
  await writeFile(join(at, "package.json"), `${JSON.stringify({ name: NEON, version: "0.0.0-vibegarden", main: "./index.cjs", module: "./index.mjs", exports: { ".": { import: "./index.mjs", require: "./index.cjs", default: "./index.cjs" }, "./package.json": "./package.json" } }, null, 2)}\n`);
  await writeFile(join(at, "index.cjs"), neonSource(url));
  await writeFile(join(at, "index.mjs"), ESM);
  return true;
}
