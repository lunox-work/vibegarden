import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, mkdir, readdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sweepMedia } from "../src/output.mjs";

test("media nothing published refers to is swept; the history's live clips and the garden's own pictures stay", async (t) => {
  const out = await mkdtemp(join(tmpdir(), "vibegarden-out-"));
  t.after(() => rm(out, { recursive: true, force: true }));
  await mkdir(join(out, "shots")); await mkdir(join(out, "clips")); await mkdir(join(out, "history"));
  const files = ["shots/scn-guest-home-1.png", "shots/guest-1-abc.png", "shots/scn-guest-renamed-1.png", "shots/live-guest-a1-x-desktop.png", "shots/live-guest-a1-old-desktop.png", "clips/guest-home.webm", "clips/guest-old.webm", "clips/partial-guest-home.webm"];
  for (const file of files) await writeFile(join(out, file), "x");
  await writeFile(join(out, "flow.json"), JSON.stringify({ nodes: [{ steps: [{ screenshot: "shots/scn-guest-home-1.png" }] }] }));
  await writeFile(join(out, "crawl.json"), JSON.stringify({ runs: [{ nodes: [{ evidence: [{ screenshot: "shots/guest-1-abc.png" }] }] }] }));
  await writeFile(join(out, "history", "history.json"), JSON.stringify({ tests: { "guest:home": { versions: [{ clip: { video: "clips/guest-home.webm" } }] } } }));
  await writeFile(join(out, "pictures.json"), JSON.stringify({ version: 1, pages: [{ role: "guest", path: "/", profiles: { desktop: "shots/live-guest-a1-x-desktop.png" } }] }));
  assert.deepEqual(await sweepMedia(out), []);
  assert.deepEqual((await readdir(join(out, "shots"))).sort(), ["guest-1-abc.png", "live-guest-a1-x-desktop.png", "scn-guest-home-1.png"]);
  assert.deepEqual(await readdir(join(out, "clips")), ["guest-home.webm"]);
});
