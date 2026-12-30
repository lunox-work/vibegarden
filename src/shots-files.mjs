// What `vibegarden shots` (src/shots.mjs) and the garden that answers it
// (src/host/shots.mjs) share: the folder both can reach, and the proof that
// one who asks may read it. In the output folder, readable by the person
// alone, never in the app:
//   shots-in-chat/asks/<id>           what one ask proves itself with, taken as it is read
//   shots-in-chat/<change>/<page>-before.png, …-after.png
// Spec: docs/specs/2026-12-30-shots-in-chat-design.md
import { randomBytes, timingSafeEqual } from "node:crypto";
import { mkdir, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";

export const SHOTS_HEADER = "x-vibegarden-shots";
export const shotsIn = (out) => join(out, "shots-in-chat");
const WEEK_MS = 7 * 24 * 3600_000, ASK_MS = 60_000;

// The command's: a secret in a file only the person's own programs can
// write. Returns the header's value, and what takes the file back
export async function ask(out) {
  const dir = join(shotsIn(out), "asks"), id = randomBytes(8).toString("hex"), secret = randomBytes(24).toString("hex"), file = join(dir, id);
  await mkdir(dir, { recursive: true, mode: 0o700 });
  await writeFile(file, secret, { mode: 0o600, flag: "wx" });
  return { header: `${id}.${secret}`, forget: () => rm(file, { force: true }).catch(() => {}) };
}
// The garden's: whether it was written there just now, once
export async function proves(out, header) {
  const [, id, secret] = /^([0-9a-f]{16})\.([0-9a-f]{48})$/.exec(header ?? "") ?? [];
  if (!id) return false;
  const file = join(shotsIn(out), "asks", id), written = await stat(file).catch(() => null);
  const held = written && await readFile(file, "utf8").catch(() => null);
  if (held?.length !== secret.length || !timingSafeEqual(Buffer.from(held), Buffer.from(secret))) return false;
  await rm(file, { force: true });
  return Date.now() - written.mtimeMs < ASK_MS;
}

// A page's name as a file's: "/" is home, /team/:id is team-id
export const fileName = (path) => path.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "home";
// A change's pictures in place of those it had: [{ path, before, after }],
// each side a PNG or null. Returns the same with each side's file
export async function writeShots(out, change, pages) {
  const dir = join(shotsIn(out), change.replace(/[^\w-]+/g, "-").slice(0, 60));
  await rm(dir, { recursive: true, force: true });
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const names = new Set(), written = [];
  for (const { before, after, ...page } of pages) {
    let name = fileName(page.path);
    for (let n = 2; names.has(name); n++) name = `${fileName(page.path)}-${n}`;
    names.add(name);
    const files = {};
    for (const [side, png] of Object.entries({ before, after })) {
      if (!png) { files[side] = null; continue; }
      files[side] = join(dir, `${name}-${side}.png`);
      await writeFile(files[side], png, { mode: 0o600 });
    }
    written.push({ ...page, ...files });
  }
  return written;
}
// What a week has passed over goes
export async function sweepShots(out) {
  const dir = shotsIn(out);
  for (const name of await readdir(dir).catch(() => [])) {
    const at = join(dir, name);
    if (name === "asks") { for (const one of await readdir(at).catch(() => [])) await old(join(at, one), ASK_MS); } else await old(at, WEEK_MS);
  }
}
async function old(path, ms) {
  const s = await stat(path).catch(() => null);
  if (s && Date.now() - s.mtimeMs > ms) await rm(path, { recursive: true, force: true });
}
