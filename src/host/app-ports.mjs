// The app's dev server as its setup names it, read as text, with nothing
// heavy imported: a Claude Code hook asks too (src/garden-address.mjs)
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { VITE_CONFIGS } from "../suite-paths.mjs";

// Whether init put the garden in this app's dev server: the Next route or
// line in its config, or the Vite plugin. A run that finds the app's server not
// answering there says so as it starts the garden beside it (src/cli.mjs)
export async function setUpInside(dir) {
  const read = (path) => readFile(join(dir, path), "utf8").catch(() => null);
  for (const at of ["app", "src/app"]) for (const ext of ["ts", "js"]) if ((await read(`${at}/vibegarden/[[...path]]/route.${ext}`))?.includes("vibegarden/next")) return true;
  for (const name of VITE_CONFIGS) if ((await read(name))?.includes("vibegarden/vite")) return true;
  // A static Next.js site has no route: its config alone serves the garden
  for (const name of ["next.config.js", "next.config.mjs", "next.config.ts"]) if ((await read(name))?.includes("vibegarden/next/config")) return true;
  return false;
}

// server.port in a Vite config's text, or null: the port of the server
// block itself, read past the blocks inside it (proxy: { … }, hmr: { … })
export function serverPort(text) {
  for (const found of text.matchAll(/\bserver\s*:\s*\{/g)) {
    let depth = 1, own = "";
    for (let i = found.index + found[0].length; i < text.length && depth; i++) {
      const c = text[i];
      if (c === "{") depth++;
      else if (c === "}") depth--;
      else if (depth === 1) own += c;
    }
    const port = own.match(/\bport\s*:\s*(\d+)/)?.[1];
    if (port) return Number(port);
  }
  return null;
}

// The port the app's own setup names: server.port in vite.config, else
// --port or -p in its dev script. Read as text
export async function configuredPort(dir) {
  const text = (name) => readFile(join(dir, name), "utf8").catch(() => "");
  for (const name of VITE_CONFIGS) {
    const port = serverPort(await text(name));
    if (port) return port;
  }
  let scripts = {};
  try { scripts = JSON.parse(await text("package.json")).scripts ?? {}; } catch {}
  const port = Object.entries(scripts).filter(([name]) => /^dev\b/.test(name)).map(([, script]) => script.match(/(?:--port|-p)[ =]+(\d+)/)?.[1]).find(Boolean);
  return port ? Number(port) : null;
}

// Where a port of the app's own process is asked: localhost, the name the
// person's browser uses, unless another process listens on the same port
// too (one on 127.0.0.1, another on every interface: localhost may reach
// either). Then the address the app's own listener is bound to; and for one
// bound to every interface, the loopback address the other doesn't hold.
// Where neither says, localhost
export function originOf(port, own, servers) {
  const mine = new Set(own.filter((s) => s.port === port).map((s) => s.pid));
  const hosts = (list) => [...new Set(list.map((s) => s.host).filter(Boolean))];
  const ours = hosts(own.filter((s) => s.port === port)), theirs = hosts((servers ?? []).filter((s) => s.port === port && !mine.has(s.pid)));
  let name = "localhost";
  if (theirs.length && ours.length) {
    const exact = ours.filter((h) => h !== "*" && !theirs.includes(h));
    if (exact.length) name = exact.includes("127.0.0.1") ? "127.0.0.1" : exact[0];
    else if (ours.includes("*") && !theirs.includes("*")) name = ["127.0.0.1", "[::1]"].find((h) => !theirs.includes(h)) ?? name;
  }
  return `http://${name}:${port}`;
}
