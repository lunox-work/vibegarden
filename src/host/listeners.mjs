// The servers listening on this machine's local ports, with the process
// behind each and the folder it works in: how `runningApp` tells the app's
// own dev server from another app's, whatever port it chose. lsof (macOS,
// most Linux), else ss with /proc (Linux). Where neither answers (Windows,
// a bare container) nothing is known: `listeners` gives null and the caller
// keeps to the ports the app's setup names
import { execFile } from "node:child_process";
import { readFile, readlink } from "node:fs/promises";

const run = (command, args) => new Promise((done) => {
  // lsof exits 1 when one process can't be read, with the rest on stdout
  execFile(command, args, { timeout: 3000, maxBuffer: 8 << 20 }, (error, stdout) => done(stdout || (error ? null : "")));
});

// A listening address a local browser reaches: loopback or every interface
const LOCAL = /^(\*|0\.0\.0\.0|127(\.\d+){3}|\[?::1?\]?|localhost)$/;
const split = (address) => {
  const at = address.lastIndexOf(":");
  const port = Number(address.slice(at + 1));
  return { host: address.slice(0, at), port: Number.isInteger(port) && port > 0 ? port : null };
};

// The address a listener is bound to, as a URL names it: "127.0.0.1",
// "[::1]", or "*" for every interface (of either family)
const boundTo = (host) => {
  const bare = host.replace(/^\[|\]$/g, "");
  if (bare === "*" || bare === "0.0.0.0" || bare === "::") return "*";
  return bare.includes(":") ? `[${bare}]` : bare;
};

// `lsof -nP -iTCP -sTCP:LISTEN -Fpn`: a p line per process, then an n line
// per listening address
export function parseLsof(text) {
  const out = [];
  let pid = null;
  for (const line of text.split("\n")) {
    if (line[0] === "p") pid = Number(line.slice(1));
    else if (line[0] === "n" && pid) {
      const { host, port } = split(line.slice(1));
      if (port && LOCAL.test(host)) out.push({ pid, port, host: boundTo(host) });
    }
  }
  return out;
}

// `ss -ltnpH`: "LISTEN 0 511 127.0.0.1:5173 0.0.0.0:* users:(("node",pid=42,fd=20))"
export function parseSs(text) {
  const out = [];
  for (const line of text.split("\n")) {
    const cols = line.trim().split(/\s+/);
    if (cols.length < 5) continue;
    const { host, port } = split(cols[3].replace(/%\w+(?=\]?:)/, ""));
    if (!port || !LOCAL.test(host)) continue;
    for (const [, pid] of line.matchAll(/pid=(\d+)/g)) out.push({ pid: Number(pid), port, host: boundTo(host) });
  }
  return out;
}

// `lsof -a -p 1,2 -d cwd -Fn`: a p line, then the folder on an n line
export function parseCwds(text) {
  const out = new Map();
  let pid = null;
  for (const line of text.split("\n")) {
    if (line[0] === "p") pid = Number(line.slice(1));
    else if (line[0] === "n" && pid) out.set(pid, line.slice(1));
  }
  return out;
}

async function folders(pids) {
  if (process.platform === "linux") {
    const pairs = await Promise.all(pids.map(async (pid) => [pid, await readlink(`/proc/${pid}/cwd`).catch(() => null)]));
    if (pairs.some(([, cwd]) => cwd)) return new Map(pairs);
  }
  const text = await run("lsof", ["-a", "-p", pids.join(","), "-d", "cwd", "-Fn"]);
  return text ? parseCwds(text) : new Map();
}

async function commands(pids) {
  if (process.platform === "linux") {
    const pairs = await Promise.all(pids.map(async (pid) => [pid, (await readFile(`/proc/${pid}/cmdline`, "utf8").catch(() => "")).split("\0").join(" ").trim()]));
    if (pairs.some(([, command]) => command)) return new Map(pairs);
  }
  const text = await run("ps", ["-o", "pid=,command=", "-p", pids.join(",")]);
  return new Map((text ?? "").split("\n").map((line) => line.trim().match(/^(\d+)\s+(.*)$/)).filter(Boolean).map(([, pid, command]) => [Number(pid), command]));
}

// [{ port, pid, host, cwd, command }], one for each address a process listens
// on (host: "127.0.0.1", "[::1]", or "*" for every interface); cwd and
// command null where unreadable (a process of another user's); null when
// nothing on this machine says
export async function listeners() {
  if (process.platform === "win32") return null;
  const lsof = await run("lsof", ["-nP", "-iTCP", "-sTCP:LISTEN", "-Fpn"]);
  let found = lsof ? parseLsof(lsof) : null;
  if (!found?.length) {
    const ss = await run("ss", ["-ltnpH"]);
    if (ss) found = parseSs(ss);
  }
  if (!found) return null;
  const pids = [...new Set(found.map((l) => l.pid))];
  if (!pids.length) return [];
  const [cwds, cmds] = await Promise.all([folders(pids), commands(pids)]);
  const seen = new Set();
  const key = (l) => `${l.pid}:${l.port}:${l.host}`;
  return found.filter((l) => !seen.has(key(l)) && seen.add(key(l)))
    .map((l) => ({ ...l, cwd: cwds.get(l.pid) || null, command: cmds.get(l.pid) || null }));
}
