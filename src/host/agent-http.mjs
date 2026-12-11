// Room for a notes request: up to 12 notes of 1,000 characters with their parts
const LIMIT = 48 * 1024;

const json = (status, body) => ({ status, type: "application/json; charset=utf-8", body: JSON.stringify(body) });
const text = (status, body) => ({ status, type: "text/plain; charset=utf-8", body });

async function jsonBody(body) {
  const chunks = [];
  let bytes = 0;
  for await (const chunk of body ?? []) {
    bytes += chunk.byteLength;
    if (bytes > LIMIT) {
      // Keep an HTTP request open long enough to send its error response.
      const error = new Error("The request is too long.");
      error.status = 413;
      throw error;
    }
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

export async function agentResponse({ agents, decision, protocol, host, search, header, body }) {
  const origin = new URL(`${protocol}//${host}`).origin;
  if (decision.type === "agent-callback") {
    const url = new URL(`/vibegarden/agent/callback/${decision.provider}${search}`, origin);
    const connected = await agents.callback(decision.provider, url);
    return connected
      ? text(200, "Connected. Return to Vibegarden to continue.")
      : text(400, "Vibegarden couldn't connect. Return to the garden and try again.");
  }
  if (header("origin") !== origin || header("x-vibegarden-token") !== agents.token) {
    return json(403, { error: "Open the local garden to use this action." });
  }
  if (header("content-type")?.split(";")[0].trim() !== "application/json") {
    return json(415, { error: "Vibegarden expected a JSON request." });
  }
  const contentLength = Number(header("content-length"));
  if (contentLength > LIMIT) return json(413, { error: "The request is too long." });
  let input;
  try { input = await jsonBody(body); }
  catch (error) { return json(error.status ?? 400, { error: error.status ? error.message : "Vibegarden couldn't read this request." }); }
  const result = await agents.execute(input, origin);
  return json(result.error ? 400 : 200, result);
}
