// GitHub, asked as the person who connected it: what their account may see.
const GITHUB = "https://api.github.com";
export const askGitHub = async (token, path, fetch = globalThis.fetch) => {
  const answer = await fetch(path.startsWith(GITHUB) ? path : `${GITHUB}/${path}`, { signal: AbortSignal.timeout(15_000), headers: { accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28", "user-agent": "vibegarden-app", authorization: `Bearer ${token}` } });
  if (!answer.ok) throw Object.assign(new Error(`GitHub said ${answer.status} to ${path.split("?")[0]}`), { status: answer.status });
  return { json: await answer.json(), next: /<([^>]+)>; rel="next"/.exec(answer.headers.get("link") ?? "")?.[1] ?? null };
};
