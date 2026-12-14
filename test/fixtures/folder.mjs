// A throwaway folder for a test, holding the files it is given and removed
// when the test ends. A file's content is its text, or a value written as
// JSON. The folder's real path comes back, so it matches what the code
// under test resolves (macOS keeps its temp folder behind a link)
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

export async function putFiles(root, files) {
  for (const [path, content] of Object.entries(files)) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), typeof content === "string" ? content : JSON.stringify(content, null, 2) + "\n");
  }
}

export async function tempFolder(t, name, files = {}) {
  const root = await realpath(await mkdtemp(join(tmpdir(), `vibegarden-${name}-`)));
  // A garden still writing as the test ends: removed once it stops
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }));
  await putFiles(root, files);
  return root;
}
