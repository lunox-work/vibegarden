// Bench arm A: the page's data requests answered from a recording, never the
// backend (docs/runs/2026-12-21-recorded-network.md). Not in the garden: the
// capture reads `net.tape` (src/change-capture.mjs), which only a bench sets.
//
// record: today's version of each page is opened with its network as it is,
// and each data request's answer is kept under the page's address, in the order
// asked. replay: every version's data requests are answered from that file by
// method and normalised path, the Nth ask of a key getting the Nth answer
// (the last again when more are asked); one with no answer is failed, which
// the capture counts as a page whose data didn't all load (partial)
// tally: nothing answered, every data request counted
//
// A side answered from a recording is that version's code with today's data.
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";

const ID = /^(?:\d+|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[0-9a-f]{16,}|(?=[A-Za-z0-9_-]*\d)[A-Za-z0-9_-]{20,})$/i;
export const normal = (path) => path.split("/").map((part) => (ID.test(part) ? "{id}" : part)).join("/");
// A GraphQL ask by its operation's name, a reading POST by its body's shape
function operation(request) {
  const body = request.postData();
  if (!body) return "";
  try { const json = JSON.parse(body); return json.operationName ? `#${json.operationName}` : ""; } catch { return ""; }
}
export function keyOf(request, own) {
  const url = new URL(request.url());
  const where = url.origin === own ? "" : url.host;
  const query = [...url.searchParams.keys()].sort().join("&");
  return `${request.method()} ${where}${normal(url.pathname)}${query ? `?${query}` : ""}${operation(request)}`;
}
const hash = (body) => createHash("sha1").update(body).digest("hex").slice(0, 10);

export function createTape(mode, file) {
  const recording = {}, sides = [];
  const tape = {
    mode, sides, recording,
    open({ address, origin }) {
      const side = { address, matched: 0, unmatched: [], seen: {}, asked: 0, partial: false, repeatedDifferently: 0 };
      sides.push(side);
      const kept = (recording[address] ??= {});
      return {
        async answer(route, request) {
          const key = keyOf(request, origin);
          side.asked++;
          const n = side.seen[key] = (side.seen[key] ?? -1) + 1;
          if (mode === "tally") return false;
          if (mode === "record") {
            let response;
            try { response = await route.fetch({ timeout: 8000 }); } catch { return false; }
            const body = await response.body();
            const { "content-encoding": _, "content-length": __, "set-cookie": ___, ...headers } = response.headers();
            const list = kept[key] ??= [];
            list[n] = { status: response.status(), headers, body: body.toString("base64"), print: hash(body) };
            await route.fulfill({ status: response.status(), headers, body }).catch(() => {});
            return true;
          }
          const list = kept[key];
          if (!list?.length) { side.unmatched.push(key); await route.abort("failed").catch(() => {}); return true; }
          const answer = list[Math.min(n, list.length - 1)];
          side.matched++;
          // A page that asks one thing twice and was answered differently each time
          if (n === 0 && list.length > 1 && new Set(list.map((a) => a.print)).size > 1) side.repeatedDifferently++;
          const headers = { ...answer.headers, ...(answer.headers["access-control-allow-origin"] && request.headers().origin ? { "access-control-allow-origin": request.headers().origin } : {}) };
          await route.fulfill({ status: answer.status, headers, body: Buffer.from(answer.body, "base64") }).catch(() => {});
          return true;
        },
        close({ partial }) { side.partial = !!partial; },
      };
    },
    summary() {
      const unmatched = new Map();
      for (const s of sides) for (const k of s.unmatched) unmatched.set(k, (unmatched.get(k) ?? 0) + 1);
      return {
        mode, sides: sides.length, asked: sides.reduce((n, s) => n + s.asked, 0), matched: sides.reduce((n, s) => n + s.matched, 0),
        sidesWithData: sides.filter((s) => s.asked).length, partial: sides.filter((s) => s.partial).length,
        unmatched: [...unmatched].sort((a, b) => b[1] - a[1]), repeatedDifferently: sides.reduce((n, s) => n + s.repeatedDifferently, 0),
        keys: [...new Set(sides.flatMap((s) => Object.keys(s.seen)))].sort(),
      };
    },
    async save() { await writeFile(file, JSON.stringify(recording)); },
    async load() { Object.assign(recording, JSON.parse(await readFile(file, "utf8"))); },
  };
  return tape;
}
