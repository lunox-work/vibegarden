// Where a comment's pictures are: a public repository of ours, until the app
// has a server of its own to keep them. Written with a person's or bot's own
// gh sign-in, since the app asks for no right to write files anywhere.
// Spec: docs/specs/2027-01-01-github-app-design.md
import { execFile } from "node:child_process";
import { promisify } from "node:util";

export const pathOf = ({ repo, pr, head }, name) => `app/${repo}/${pr}-${head.slice(0, 12)}-${name}`;
export async function createKeep({ repo, login }, { fetch = globalThis.fetch, token = async () => (await promisify(execFile)("gh", ["auth", "token", "--user", login])).stdout.trim() } = {}) {
  const key = await token().catch(() => { throw new Error(`gh isn't signed in as ${login}, which the pictures are written with`); });
  const ask = (path, options = {}) => fetch(`https://api.github.com/repos/${repo}/contents/${path}`, { ...options, signal: AbortSignal.timeout(60_000), headers: { accept: "application/vnd.github+json", "user-agent": "vibegarden-app", authorization: `Bearer ${key}` } });
  return async (job, name, bytes) => {
    const path = pathOf(job, name), there = await ask(path), sha = there.ok ? (await there.json()).sha : undefined;
    const made = await ask(path, { method: "PUT", body: JSON.stringify({ message: `Before and after of ${job.repo}`, content: bytes.toString("base64"), sha }) });
    if (!made.ok) throw new Error(`The picture wasn't kept: GitHub said ${made.status}`);
    return `https://raw.githubusercontent.com/${repo}/${(await made.json()).commit.sha}/${path}`;
  };
}
