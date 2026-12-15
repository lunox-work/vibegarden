// One call in a clean Node process. The parent gives it a detached revision,
// permission to read that tree, a fixed input and a separate output channel.
import { realpath } from "node:fs/promises";
import { join, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";

const MAX_BODY = 64 * 1024;
const MAX_VALUE = 4 * 1024;
const ENDPOINT = "http://localhost";
const CLOCK = Date.UTC(2026, 0, 1, 12);
const reasons = {
  missing: "This version has no handler at the configured file.",
  export: "This version doesn't export a handler for that request.",
  response: "The handler didn't return a Web Response.",
  large: "The response was too large to compare.",
  denied: "The handler needed resources outside the isolated run.",
  incompatible: "This handler or one of its imports couldn't open in Node.",
  failed: "The handler stopped while answering the example.",
};
const stop = (key) => ({ state: "unavailable", reason: reasons[key] });

// Keep Date() callable and preserve constructor and static methods.
function freezeClock(clock) {
  const DateOriginal = Date;
  globalThis.Date = new Proxy(DateOriginal, {
    apply: () => new DateOriginal(clock).toString(),
    construct: (target, args, receiver) => Reflect.construct(target, args.length ? args : [clock], receiver),
    get: (target, key, receiver) => key === "now" ? () => clock : Reflect.get(target, key, receiver),
  });
  let seed = 0x7c0d27a1;
  Math.random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 0x100000000;
  };
}

async function responseJson(response) {
  if (!response.body) return undefined;
  let size = 0;
  const chunks = [];
  for await (const chunk of response.body) {
    size += chunk.byteLength;
    if (size > MAX_BODY) throw new RangeError(reasons.large);
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { return undefined; }
}

function picked(root, pointer) {
  let cursor = root;
  for (const key of pointer ? pointer.slice(1).split("/") : []) {
    const property = key.replaceAll("~1", "/").replaceAll("~0", "~");
    if (!cursor || typeof cursor !== "object" || !Object.hasOwn(cursor, property)) return { missing: true };
    cursor = cursor[property];
  }
  const value = JSON.stringify(cursor);
  if (value === undefined) return { missing: true };
  if (Buffer.byteLength(value) > MAX_VALUE) throw new RangeError(reasons.large);
  return { value: JSON.parse(value) };
}

async function invoke({ dir, module, method, path, clock, observe, example }) {
  if (typeof process.permission?.has !== "function" || process.permission.has("net") || !process.allowedNodeEnvironmentFlags.has("--allow-net")) return stop("denied");
  const file = resolve(dir, module);
  const physical = await realpath(file).catch(() => null);
  if (physical !== file || !physical.startsWith(dir + sep)) return stop("missing");
  freezeClock(clock ? Date.parse(clock) : CLOCK);
  let exports;
  try { exports = await import(pathToFileURL(join(dir, module)).href); }
  catch (error) { return stop(error.code === "ERR_ACCESS_DENIED" ? "denied" : "incompatible"); }
  const handler = exports[method] ?? exports.default?.[method] ?? exports.default;
  if (typeof handler !== "function") return stop("export");
  const url = new URL(path, ENDPOINT);
  for (const [name, value] of Object.entries(example.query ?? {})) url.searchParams.set(name, String(value));
  const body = example.body === undefined ? undefined : JSON.stringify(example.body);
  const fixture = example.fixture;
  try {
    const response = await handler(new Request(url, { method, ...(body === undefined ? {} : { body, headers: { "content-type": "application/json" } }) }), { fixture });
    if (!(response instanceof Response)) return stop("response");
    const sources = {
      response: observe.some((o) => o.source === "response") ? await responseJson(response) : undefined,
      fixture,
      headers: Object.fromEntries(response.headers),
    };
    return { state: "ready", status: response.status, values: observe.map(({ source, pointer }) => picked(sources[source], pointer)) };
  } catch (error) {
    if (error.code === "ERR_ACCESS_DENIED" || error.cause?.code === "ERR_ACCESS_DENIED") return stop("denied");
    return stop(error instanceof RangeError && error.message === reasons.large ? "large" : "failed");
  }
}

const send = process.send.bind(process);
process.once("message", async (input) => {
  process.send = undefined;
  const result = await invoke(input).catch(() => stop("failed"));
  send(result, () => process.exit(0));
});
