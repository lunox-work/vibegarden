// What the proxies share: which requests come from this machine, and how a
// websocket (the app's HMR) is passed through to the app
import { isIP, connect } from "node:net";

export function isLoopbackAddress(address) {
  if (address === "::1") return true;
  const ipv4 = address?.replace(/^::ffff:/i, "");
  return isIP(ipv4 ?? "") === 4 && ipv4.startsWith("127.");
}

// The Host header can include a numeric port.
export const isLoopbackHost = (host) => /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(host ?? "");

// A websocket upgrade, written to the app as it came with each header passed
// through header(name, value) (the Host, an Origin), then both sockets piped
// together. Either side hanging up, closing or failing closes both: an
// upgraded socket allows half-open connections, so a hang-up is only an "end"
export function forwardUpgrade(req, socket, head, { host, port, header = (name, value) => value }) {
  const upstream = connect({ host, port }, () => {
    const lines = [`${req.method} ${req.url} HTTP/${req.httpVersion}`];
    for (let i = 0; i < req.rawHeaders.length; i += 2) lines.push(`${req.rawHeaders[i]}: ${header(req.rawHeaders[i].toLowerCase(), req.rawHeaders[i + 1])}`);
    upstream.write(lines.join("\r\n") + "\r\n\r\n");
    if (head?.length) upstream.write(head);
    upstream.pipe(socket);
    socket.pipe(upstream);
  });
  const close = () => { upstream.destroy(); socket.destroy(); };
  for (const side of [upstream, socket]) for (const event of ["end", "close", "error"]) side.on(event, close);
  return upstream;
}
