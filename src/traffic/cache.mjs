import { createHash } from "node:crypto";
import { watchFile, unwatchFile } from "node:fs";
import { mkdir, readFile, realpath } from "node:fs/promises";
import { dirname, join } from "node:path";
import { writeWhole } from "../util.mjs";

export async function trafficPath(out, repo, app) {
  const key = createHash("sha256").update(JSON.stringify([await realpath(repo), app ?? ""])).digest("hex").slice(0, 20);
  return join(out, `traffic-${key}.json`);
}

export async function publishTrafficFile(file, content) {
  await mkdir(dirname(file), { recursive: true });
  await writeWhole(file, content, { mode: 0o600, flag: "wx" });
}

export function watchTraffic(file, show) {
  let last, reading = 0, stopped = false;
  async function refresh() {
    const id = ++reading;
    let raw, summary;
    try {
      raw = await readFile(file, "utf8");
      if (raw === last) return;
      summary = JSON.parse(raw);
      if (summary.version !== 1 || !summary.manifest || !Array.isArray(summary.pages) || !Array.isArray(summary.sources)
        || !Array.isArray(summary.transitions) || !Array.isArray(summary.sameRoute) || !summary.excluded) return;
    } catch (error) {
      if (error.code !== "ENOENT") return;
      raw = null;
      summary = null;
    }
    if (stopped || id !== reading || raw === last) return;
    last = raw;
    show(summary);
  }
  watchFile(file, { interval: 750, persistent: false }, refresh);
  return { ready: refresh(), close() { stopped = true; unwatchFile(file, refresh); } };
}
