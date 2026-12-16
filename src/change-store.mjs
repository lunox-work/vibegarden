// What each version of a page showed, kept in the output folder so a change
// opens at once and nothing is taken twice. Every file is named for what it
// holds. Spec: docs/specs/2026-12-16-history-index-design.md
import { createHash } from "node:crypto";
import { chmod, mkdir, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { gunzip, gzip } from "node:zlib";

// Raised when a page is frozen or compared in another way: older entries go
const VERSION = 2;
const zip = promisify(gzip), unzip = promisify(gunzip);
export const digest = (value) => createHash("sha256").update(Buffer.isBuffer(value) || typeof value === "string" ? value : JSON.stringify(value)).digest("hex");
const ASSET = /vibegarden-asset:([0-9a-f]{64})/g;
export const assetName = (hash) => `vibegarden-asset:${hash}`;
const FOLDERS = ["captures", "html", "assets", "boxes"];

export function createStore(dir) {
  let entries = null, boxes = null, loading = null;
  const at = (folder, name) => join(dir, folder, name);
  async function put(folder, name, bytes) {
    const file = at(folder, name), tmp = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
    await mkdir(join(dir, folder), { recursive: true, mode: 0o700 });
    await writeFile(tmp, bytes, { mode: 0o600 });
    await rename(tmp, file);
  }
  const names = (folder) => readdir(join(dir, folder)).catch(() => []);
  async function readAll(folder) {
    const all = new Map();
    for (const name of (await names(folder)).filter((n) => n.endsWith(".json")).sort()) {
      const value = await readFile(at(folder, name), "utf8").then(JSON.parse).catch(() => null);
      if (value) all.set(name.slice(0, -5), value);
    }
    return all;
  }
  return {
    key: (...parts) => digest([VERSION, ...parts]),
    // Read once; again after the folder was cleared under it (a reset)
    load({ again = false } = {}) {
      if (again) loading = null;
      loading ??= (async () => {
        await chmod(dir, 0o700).catch(() => {});
        [entries, boxes] = await Promise.all([readAll("captures"), readAll("boxes")]);
      })();
      return loading;
    },
    get: (key) => entries.get(key) ?? null,
    async set(key, { html = null, assets = new Map(), ...entry }) {
      if (html !== null) {
        const hash = digest(html);
        for (const [name, { type, body }] of assets) await put("assets", name, Buffer.concat([Buffer.from(`${type}\n`), body]));
        await put("html", `${hash}.gz`, await zip(html));
        entry = { html: hash, ...entry };
      }
      await put("captures", `${key}.json`, `${JSON.stringify(entry)}\n`);
      entries.set(key, entry);
      return entry;
    },
    // A page whose files are gone (the folder was cleared): what led to it goes
    // too, so it is taken again
    async drop(hash) {
      for (const [key, entry] of entries) if (entry.html === hash) { entries.delete(key); await rm(at("captures", `${key}.json`), { force: true }); }
    },
    // The page as a frame shows it, its pictures back in place
    async html(hash) {
      const text = String(await unzip(await readFile(at("html", `${hash}.gz`))));
      const data = new Map();
      for (const [, name] of text.matchAll(ASSET)) {
        if (data.has(name)) continue;
        const bytes = await readFile(at("assets", name)), end = bytes.indexOf(10);
        data.set(name, `data:${bytes.subarray(0, end)};base64,${bytes.subarray(end + 1).toString("base64")}`);
      }
      return text.replace(ASSET, (_, name) => data.get(name));
    },
    // Where two pages differ: none between two that are the same
    boxes: (a, b) => (a === b ? [] : boxes.get(digest([VERSION, a, b])) ?? null),
    async setBoxes(a, b, areas) {
      const key = digest([VERSION, a, b]);
      await put("boxes", `${key}.json`, `${JSON.stringify(areas)}\n`);
      boxes.set(key, areas);
    },
    // Only what is used stays: keys of captures, and pairs of pages
    async sweep(keys, pairs) {
      const used = { captures: new Set([...keys].map((k) => `${k}.json`)), html: new Set(), assets: new Set(), boxes: new Set(pairs.map(([a, b]) => `${digest([VERSION, a, b])}.json`)) };
      for (const key of keys) { const hash = entries.get(key)?.html; if (hash) used.html.add(`${hash}.gz`); }
      for (const name of used.html) {
        const text = await readFile(at("html", name)).then(unzip).then(String, () => "");
        for (const [, asset] of text.matchAll(ASSET)) used.assets.add(asset);
      }
      for (const folder of FOLDERS) for (const name of await names(folder)) {
        if (!used[folder].has(name)) await rm(at(folder, name), { force: true });
      }
      for (const key of [...entries.keys()]) if (!used.captures.has(`${key}.json`)) entries.delete(key);
      for (const key of [...boxes.keys()]) if (!used.boxes.has(`${key}.json`)) boxes.delete(key);
    },
  };
}
