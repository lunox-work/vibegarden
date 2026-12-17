import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { stableJson } from "./archive.mjs";

export const logicKey = (value) => createHash("sha256").update(stableJson(value)).digest("hex");

export function logicStore(out) {
  // The folder's name since 0.6.1: outcomes people kept are in it
  const dir = join(out, "behavior");
  const file = (kind, key) => join(dir, kind, `${key}.json`);
  return {
    dir,
    read: (kind, key) => readFile(file(kind, key), "utf8").then(JSON.parse).catch(() => null),
    remove: (kind, key) => rm(file(kind, key), { force: true }),
    async put(kind, key, value) {
      const path = file(kind, key), temp = `${path}.${randomUUID()}.tmp`;
      await mkdir(dirname(path), { recursive: true, mode: 0o700 });
      try {
        await writeFile(temp, stableJson(value), { mode: 0o600 });
        await rename(temp, path);
      } finally { await rm(temp, { force: true }).catch(() => {}); }
    },
  };
}
