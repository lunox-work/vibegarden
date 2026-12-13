import { open, realpath } from "node:fs/promises";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { createGarden } from "../garden.mjs";
import { physicalPath } from "../util.mjs";
import { renderHtml } from "../render.mjs";
import { withParts } from "../pictures.mjs";
import { scanRepository } from "../scan.mjs";
import { defaultOut } from "../suite-paths.mjs";
import { publishTrafficFile, trafficPath } from "./cache.mjs";
import { summarizeTraffic } from "./import.mjs";

const USAGE = "vibegarden traffic <file> [--app DIR] [--out DIR] [--preview]";
const MAX_BYTES = 64 * 1024 * 1024;

async function readInput(path) {
  const file = await open(path, "r");
  try {
    const stat = await file.stat();
    if (!stat.isFile() || stat.size > MAX_BYTES) throw new Error("Choose a traffic JSON file of at most 64 MB.");
    const buffer = Buffer.alloc(stat.size + 1);
    const { bytesRead } = await file.read(buffer);
    if (bytesRead !== stat.size) throw new Error("The traffic file changed while it was being read.");
    try { return JSON.parse(buffer.toString("utf8", 0, bytesRead)); }
    catch { throw new Error("Vibegarden couldn't read the traffic file as JSON."); }
  } finally {
    await file.close();
  }
}

function optionsOf(argv) {
  const options = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--preview") options.preview = true;
    else if (["--app", "--out"].includes(arg) && argv[i + 1] && !argv[i + 1].startsWith("--")) {
      options[arg.slice(2)] = argv[++i];
    } else if (!arg.startsWith("-") && !options.input) options.input = arg;
    else throw new Error(`usage: ${USAGE}`);
  }
  if (!options.input) throw new Error(`usage: ${USAGE}`);
  return options;
}

// `vibegarden traffic <file>`, in the app's folder
export async function importTraffic(argv, say = console.log, { dir = process.cwd() } = {}) {
  if (argv.includes("--help") || argv.includes("-h")) { say(USAGE); return; }
  const options = { ...optionsOf(argv), repo: dir };
  const repo = await realpath(resolve(options.repo));
  const out = await physicalPath(resolve(options.out ?? defaultOut(options.repo)));
  const inside = relative(repo, out);
  if (!inside || (!isAbsolute(inside) && inside !== ".." && !inside.startsWith(`..${sep}`))) {
    throw new Error("output must be outside the scanned repository");
  }
  const input = await readInput(options.input);
  let garden;
  try {
    if (options.preview) {
      garden = createGarden({ repo, app: options.app, out });
      await garden.start();
    }
    const scan = garden?.state.scan ?? await scanRepository(repo, { app: options.app });
    const traffic = summarizeTraffic(input, scan.routes.map(({ path }) => path));
    const file = await trafficPath(out, repo, scan.app);
    await publishTrafficFile(file, JSON.stringify(traffic, null, 2) + "\n");
    say(`Traffic from ${traffic.manifest.provider} · ${traffic.pages.length} measured pages · ${traffic.transitions.length} measured links`);
    const { unmatched, ambiguous, otherDomain } = traffic.excluded;
    if (unmatched || ambiguous || otherDomain) say(`${unmatched} unmatched paths · ${ambiguous} ambiguous paths · ${otherDomain} from other domains`);
    if (options.preview) {
      const preview = join(out, "traffic.html");
      await publishTrafficFile(preview, renderHtml(await withParts(garden.graph, out), { traffic }));
      say(`Traffic preview: ${preview}`);
    }
    return traffic;
  } finally {
    garden?.close();
  }
}
