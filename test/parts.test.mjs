// An answer that comes in parts, over both kinds of host (src/host/parts.mjs)
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { test } from "node:test";
import { answerNode, answerWeb } from "../src/host/parts.mjs";

const inParts = { accept: "application/x-ndjson, application/json" };
const lines = (text) => text.trimEnd().split("\n").map((line) => JSON.parse(line));

async function both(t, run) {
  const server = createServer((req, res) => { answerNode(req, res, run); });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => { server.closeAllConnections(); server.close(); });
  const url = `http://127.0.0.1:${server.address().port}/`;
  return [(headers) => fetch(url, { method: "POST", headers }), (headers) => answerWeb(new Request(url, { method: "POST", headers }), run)];
}

test("each part arrives before the next is known, and the whole last", async (t) => {
  let go;
  const run = async (onPart) => { onPart?.({ n: 1 }); if (onPart) await new Promise((next) => { go = next; }); return { status: 200, body: { n: 2 } }; };
  for (const ask of await both(t, run)) {
    const response = await ask(inParts), reader = response.body.getReader(), decoder = new TextDecoder();
    assert.match(response.headers.get("content-type"), /x-ndjson/);
    assert.deepEqual(lines(decoder.decode((await reader.read()).value)), [{ part: { n: 1 } }]);
    go();
    assert.deepEqual(lines(decoder.decode((await reader.read()).value)), [{ status: 200, body: { n: 2 } }]);
    // A page from before there were parts
    const plain = await ask({});
    assert.match(plain.headers.get("content-type"), /^application\/json/);
    assert.deepEqual(await plain.json(), { n: 2 });
  }
});

test("an answer with no parts keeps its status, and one that fails part way says so at its end", async (t) => {
  for (const ask of await both(t, async () => ({ status: 403, body: { reason: "No" } }))) {
    const response = await ask(inParts);
    assert.equal(response.status, 403);
    assert.deepEqual(await response.json(), { reason: "No" });
  }
  for (const ask of await both(t, async (onPart) => { onPart({ n: 1 }); throw new Error("broke"); })) {
    assert.deepEqual(lines(await (await ask(inParts)).text()), [{ part: { n: 1 } }, { status: 500, body: {} }]);
  }
});
