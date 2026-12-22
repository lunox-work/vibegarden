#!/usr/bin/env node
// Times the capture alone: one running version of an app, every Visitor page
// copied once for each setting in turn, and whether the copies are the same
// as the first setting's. Well under a minute, so an idea is tried quickly;
// bench-compare.mjs then says what it does to a whole run.
//
//   node scripts/bench-capture.mjs --app <copy of the app> [--sets "base;base;virtual=1,idle=50"] [--tabs 4] [--pages 21] [--dump <folder>] [--pair "base;virtual=1,idle=50"] [--url <its dev server, already running>]
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import { options } from "./args.mjs";
import { launchBrowser } from "../src/browser.mjs";
import { capture, versionAt, waits } from "../src/change-capture.mjs";
import { buildGraph } from "../src/graph.mjs";
import { pagesOf } from "../src/pages.mjs";
import { scanRepository } from "../src/scan.mjs";
import { createWorkLog } from "../src/work-log.mjs";

const { opt } = options(process.argv.slice(2));
const app = resolve(opt("--app") ?? ""), tabs = Number(opt("--tabs", "4")), port = Number(opt("--port", "5298")), dump = opt("--dump");
const graph = buildGraph({ repoName: basename(app), scan: await scanRepository(app) });
const pages = pagesOf(graph, "guest").map((x) => x.path).filter((p) => !/[:*[\]]/.test(p)).sort().slice(0, Number(opt("--pages", "100")));
const running = opt("--url"), url = new URL(running ?? `http://127.0.0.1:${port}`);
const server = running ? null : spawn("node", [join(app, "node_modules/vite/bin/vite.js"), "--port", String(port), "--strictPort", "--host", "127.0.0.1"], { cwd: app, stdio: "ignore" });
const usual = { ...waits };
const browser = await launchBrowser({ installs: false });
try {
  for (let i = 0; i < 120 && !await fetch(url).then(() => true, () => false); i++) await new Promise((r) => setTimeout(r, 250));
  const version = versionAt(url, app);
  async function round(log = createWorkLog()) {
    const queue = [...pages], out = {}, began = performance.now();
    await Promise.all(Array.from({ length: tabs }, async () => {
      for (let address; (address = queue.shift());) {
        const row = log.row(address);
        const side = await capture(browser, version, { address, at: "2026-12-01T12:00:00.000Z", role: "guest", journeys: ["guest"], row });
        row.done();
        out[address] = side;
      }
    }));
    return { ms: performance.now() - began, out, log };
  }
  if (!running) await round(); // the dev server builds its modules
  // --pair "a;b": each page with a and with b one after the other, so what
  // else the machine is doing falls on both alike
  if (opt("--pair")) {
    const sets = opt("--pair").split(";"), took = sets.map(() => []), other = [];
    const use = (set) => { Object.assign(waits, usual); for (const pair of set.split(",").filter((p) => p.includes("="))) { const [k, v] = pair.split("="); waits[k] = typeof usual[k] === "boolean" ? v === "1" : Number(v); } };
    for (const [n, address] of pages.entries()) {
      const sides = [];
      for (const i of n % 2 ? [1, 0] : [0, 1]) {
        use(sets[i]);
        const began = performance.now();
        sides[i] = await capture(browser, version, { address, at: "2026-12-01T12:00:00.000Z", role: "guest", journeys: ["guest"], row: createWorkLog().row(address) });
        took[i].push(performance.now() - began);
      }
      if (!sides[0].html || sides[0].html !== sides[1].html) other.push(`${address} (${sides.map((s) => s.reason ?? "copied").join(" / ")})`);
    }
    const mid = (list) => [...list].sort((a, b) => a - b)[list.length >> 1];
    console.log(`${sets[0]}: ${Math.round(mid(took[0]))} ms a page; ${sets[1]}: ${Math.round(mid(took[1]))} ms; ${pages.length - other.length} of ${pages.length} the same${other.length ? `; not: ${other.join(", ")}` : ""}`);
  }
  let first = null;
  for (const set of (opt("--pair") ? [] : opt("--sets", "base;base;virtual=1,idle=50").split(";"))) {
    Object.assign(waits, usual);
    for (const pair of set.split(",").filter((p) => p.includes("="))) { const [k, v] = pair.split("="); waits[k] = typeof usual[k] === "boolean" ? v === "1" : Number(v); }
    const { ms, out, log } = await round();
    first ??= out;
    const same = pages.filter((p) => first[p].html && first[p].html === out[p].html), other = pages.filter((p) => !same.includes(p));
    console.log(`${set.padEnd(28)} ${(ms / 1000).toFixed(1)} s for ${pages.length} pages; ${same.length} the same as the first`);
    console.log(`   ${[...log.view().totals].sort((a, b) => b.ms - a.ms).slice(0, 7).map((t) => `${t.name} ${(t.ms / t.n / 1000).toFixed(2)}`).join(" · ")} (s each)`);
    for (const p of other) console.log(`   ${p}: ${out[p].reason ?? `copied otherwise (${createHash("sha1").update(out[p].html).digest("hex").slice(0, 8)}, ${out[p].html.length} against ${first[p].html?.length})`}`);
    if (dump) { await mkdir(dump, { recursive: true }); for (const p of other) for (const [n, o] of [["first", first], ["now", out]]) await writeFile(join(dump, `${p.replaceAll("/", "_")}.${n}.html`), o[p].html ?? ""); }
  }
} finally { await browser.close(); server?.kill(); }
