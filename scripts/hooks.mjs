// Turns on the repository's git hooks (.githooks/: the fast checks before a
// commit, the whole suite CI runs before a push). Run by npm install in a
// checkout; a copy of the package installed from npm has no .git and is left
// alone.
import { existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
if (existsSync(join(root, ".git"))) {
  try { execFileSync("git", ["config", "core.hooksPath", ".githooks"], { cwd: root, stdio: "ignore" }); } catch {}
}
