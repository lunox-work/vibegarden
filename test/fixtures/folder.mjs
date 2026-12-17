// A throwaway folder for a test, holding the files it is given and removed
// when the test ends. A file's content is its text, or a value written as
// JSON. The folder's real path comes back, so it matches what the code
// under test resolves (macOS keeps its temp folder behind a link)
import "./own-sessions.mjs";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

export async function putFiles(root, files) {
  for (const [path, content] of Object.entries(files)) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), typeof content === "string" ? content : JSON.stringify(content, null, 2) + "\n");
  }
}

// Removes a folder a garden may still be writing in as it stops: tried again
// until it stays empty. Hooks run in the order they are given and the first
// to fail stops the rest, so give this one after those that close the
// garden, its server and the browser, or a failed removal leaves them open
// and the run never ends
export const removeFolder = (path) => rm(path, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });

export async function tempFolder(t, name, files = {}) {
  const root = await realpath(await mkdtemp(join(tmpdir(), `vibegarden-${name}-`)));
  // Given first, so a garden may still be open as it runs: the tries cover it
  t.after(() => removeFolder(root));
  await putFiles(root, files);
  return root;
}

// A throwaway home folder while a test runs, for code that picks its own
// output folder under ~/.vibegarden (the Next route), so none is left in
// the person's
export async function tempHome(t) {
  const home = await tempFolder(t, "home");
  for (const name of ["HOME", "USERPROFILE"]) {
    const before = process.env[name];
    process.env[name] = home;
    t.after(() => { if (before === undefined) delete process.env[name]; else process.env[name] = before; });
  }
  return home;
}
