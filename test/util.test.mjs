// Whether a file that names a process was written by the process that has
// that number now (src/util.mjs): what tells a lock left behind from one held
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { utimes, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { alive, startedAt, writtenByAnother } from "../src/util.mjs";
import { tempFolder } from "./fixtures/folder.mjs";

test("a process's start is read, and a file older than the process of its number was written by another", { skip: process.platform === "win32" }, async (t) => {
  const dir = await tempFolder(t, "written"), file = join(dir, "lock");
  const other = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" });
  t.after(() => other.kill());
  const began = await startedAt(other.pid);
  assert.ok(Math.abs(began - Date.now()) < 60_000, `began just now: ${began}`);
  // Its own: the same clock and time zone as this process counts in. A busy
  // machine puts seconds between a process beginning and its own clock starting
  const mine = await startedAt(process.pid), counted = Date.now() - process.uptime() * 1000;
  assert.ok(mine !== null && Math.abs(mine - counted) < 60_000, `this process: ${mine} against ${counted}`);

  await writeFile(file, String(other.pid));
  assert.equal(await writtenByAnother(file, other.pid), false, "written after it began: its own");
  const at = (ms) => utimes(file, new Date(ms), new Date(ms));
  await at(began - 3600_000);
  assert.equal(await writtenByAnother(file, other.pid), true, "written an hour before it began");
  await at(began - 1000);
  assert.equal(await writtenByAnother(file, other.pid), false, "within the second ps counts in");

  // Where it can't be told, the file is taken at its word
  assert.equal(await writtenByAnother(join(dir, "none"), other.pid), false, "no such file");
  other.kill();
  await new Promise((done) => other.once("exit", done));
  assert.equal(alive(other.pid), false);
  assert.equal(await startedAt(other.pid), null, "a process that has ended");
  assert.equal(await writtenByAnother(file, other.pid), false);
  for (const pid of [0, -1, 1.5, NaN, null, "12"]) assert.equal(await startedAt(pid), null, `no process number: ${pid}`);
});
