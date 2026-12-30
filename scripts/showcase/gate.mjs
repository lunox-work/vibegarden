// The one way out of the container a stranger's code runs in: a proxy to the
// public web. An address of this computer, its network or another container is
// refused, by where the name leads and not by the name. Run in a container of
// its own, beside that one: node gate.mjs
import { lookup } from "node:dns/promises";
import { createServer, request } from "node:http";
import { BlockList, connect, isIP } from "node:net";
import { fileURLToPath } from "node:url";

export const PORT = 8080;
const closed = new BlockList();
for (const [net, bits] of [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["224.0.0.0", 3]]) closed.addSubnet(net, bits, "ipv4");
// Of IPv6 only what is given out to the public web, less the ways to write an IPv4 address in it
const open6 = new BlockList(), inner6 = new BlockList();
open6.addSubnet("2000::", 3, "ipv6");
for (const [net, bits] of [["2001::", 32], ["2002::", 16]]) inner6.addSubnet(net, bits, "ipv6");
export const isPublic = (address) => (isIP(address) === 4 ? !closed.check(address, "ipv4") : isIP(address) === 6 && open6.check(address, "ipv6") && !inner6.check(address, "ipv6"));

// The address to go to, looked up once, so a name can't lead elsewhere the second time
async function wayTo(host, port, find) {
  if (![80, 443].includes(port)) throw new Error("port");
  const bare = host.replace(/^\[|\]$/g, ""), all = isIP(bare) ? [{ address: bare }] : await find(bare, { all: true });
  if (!all.length || !all.every(({ address }) => isPublic(address))) throw new Error("private");
  return (all.find(({ address }) => isIP(address) === 4) ?? all[0]).address;
}

export function createGate({ find = lookup } = {}) {
  const server = createServer(async (req, res) => {
    const no = () => { if (!res.headersSent) res.writeHead(403); res.end(); };
    try {
      const url = new URL(req.url), port = Number(url.port || 80);
      if (url.protocol !== "http:") return no();
      const out = request({ host: await wayTo(url.hostname, port, find), port, method: req.method, path: url.pathname + url.search, headers: { ...req.headers, host: url.host } }, (answer) => { res.writeHead(answer.statusCode, answer.headers); answer.pipe(res); });
      out.on("error", no);
      req.pipe(out);
    } catch { no(); }
  });
  server.on("connect", async (req, socket, head) => {
    socket.on("error", () => {});
    const no = () => socket.end("HTTP/1.1 403 Forbidden\r\n\r\n");
    try {
      const at = /^(.+):(\d+)$/.exec(req.url), port = Number(at[2]), out = connect({ host: await wayTo(at[1], port, find), port });
      let through = false;
      out.on("connect", () => { through = true; socket.write("HTTP/1.1 200 Connection Established\r\n\r\n"); out.write(head); out.pipe(socket); socket.pipe(out); });
      out.on("error", () => (through ? socket.destroy() : no()));
      socket.on("close", () => out.destroy());
    } catch { no(); }
  });
  return server;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) createGate().listen(PORT, "0.0.0.0", () => console.log("open"));
