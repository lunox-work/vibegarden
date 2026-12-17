// An answer that comes in parts: what is known of a comparison so far, then
// the whole. One JSON line each, { part } and last { status, body }, to a
// page that asks for it (Accept); one that doesn't, or an answer with no
// part before it, gets plain JSON.
export const PARTS_TYPE = "application/x-ndjson; charset=utf-8";
const JSON_TYPE = "application/json; charset=utf-8";
const failed = () => ({ status: 500, body: {} });
export const wantsParts = (accept) => /\bapplication\/x-ndjson\b/.test(accept ?? "");

// run(onPart, gone) → { status, body }; gone() says nobody waits for it any
// more. open(status, type) is called once, before
// the first write; write and end may come after the page has gone
async function answer(run, parts, { open, write, end, gone }) {
  let streaming = false;
  const onPart = (part) => {
    if (!streaming) { streaming = true; open(200, PARTS_TYPE); }
    write(`${JSON.stringify({ part })}\n`);
  };
  const { status, body } = await Promise.resolve().then(() => run(parts ? onPart : undefined, gone)).catch(failed);
  if (!streaming) open(status, JSON_TYPE);
  end(streaming ? `${JSON.stringify({ status, body })}\n` : JSON.stringify(body));
}

export const answerNode = (req, res, run) => answer(run, wantsParts(req.headers.accept), {
  // no-transform: a compressing proxy would hold the parts back
  open: (status, type) => res.writeHead(status, { "content-type": type, "cache-control": "no-store, no-transform" }),
  write: (text) => { if (!res.destroyed) res.write(text); },
  end: (text) => { if (!res.destroyed) res.end(text); },
  gone: () => res.destroyed,
});

export const answerWeb = (request, run) => new Promise((respond) => {
  const encoder = new TextEncoder();
  let controller = null, gone = false;
  const stream = new ReadableStream({ start: (c) => { controller = c; }, cancel: () => { gone = true; } });
  answer(run, wantsParts(request.headers.get("accept")), {
    open: (status, type) => respond(new Response(stream, { status, headers: { "content-type": type, "cache-control": "no-store, no-transform" } })),
    write: (text) => { if (!gone) controller.enqueue(encoder.encode(text)); },
    end: (text) => { if (!gone) { controller.enqueue(encoder.encode(text)); controller.close(); } },
    gone: () => gone || !!request.signal?.aborted,
  });
});
