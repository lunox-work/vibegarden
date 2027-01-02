// A function of its own on AWS, which reads one pull request and leaves what
// it does differently in the bucket, where the front finds it (front/jobs.mjs).
// It runs none of the code it reads, has no key of the app's, and can write
// that one kind of file. Whatever goes wrong, a file is left: the front waits.
// Spec: docs/specs/2027-01-01-github-app-design.md
import { again } from "../../scripts/showcase/source.mjs";
import { linesOf, promptOf, worthReading } from "./lines.mjs";
import { askModel } from "./model.mjs";

const FILES = 150, LARGEST = 5e6;
// git puts a name with anything but plain letters in quotes, its bytes in octal
const unquoted = (name) => (name.startsWith('"') ? Buffer.from(name.slice(1, -1).replace(/\\([0-7]{3})|\\(.)/g, (_, octal, other) => String.fromCharCode(octal ? parseInt(octal, 8) : { n: 10, t: 9 }[other] ?? other.charCodeAt(0))), "latin1").toString("utf8") : name.replace(/\t$/, ""));
// [{ path, was }] of a diff, a side null where the file isn't there
export function filesIn(diff) {
  return diff.split(/^(?=diff --git )/m).flatMap((part) => {
    const head = part.split(/^@@ /m)[0], side = (mark) => { const name = new RegExp(`^${mark} (.+)$`, "m").exec(head)?.[1]; return name === undefined ? undefined : name === "/dev/null" ? null : unquoted(name).slice(2); };
    const was = side("---"), path = side("\\+\\+\\+");
    // One with no lines of its own changed (renamed, a picture, another mode) says nothing
    return was === undefined || path === undefined ? [] : [{ path: path ?? was, was, now: path }];
  });
}

// job: { source: { owner, repo, pr }, pull: { title, body }, from, head }, from
// and head being the commits it lies between. Public code, so no token
export async function read({ source: { owner, repo, pr }, pull, from, head }, { ask = askModel, fetch = globalThis.fetch } = {}) {
  const get = (url) => again(async () => {
    const answer = await fetch(url, { signal: AbortSignal.timeout(30_000), headers: { "user-agent": "vibegarden-app" } });
    if (answer.status === 404) return null;
    if (!answer.ok) throw new Error(`GitHub said ${answer.status} to ${url.split("?")[0]}`);
    if (Number(answer.headers.get("content-length")) > LARGEST) return null;
    const text = await answer.text();
    return text.length > LARGEST ? null : text;
  });
  const diff = await get(`https://github.com/${owner}/${repo}/compare/${from}...${head}.diff`);
  if (diff === null) throw new Error("GitHub gave no diff of it");
  const at = (commit, path) => (path === null ? null : get(`https://raw.githubusercontent.com/${owner}/${repo}/${commit}/${path.split("/").map(encodeURIComponent).join("/")}`));
  const wanted = filesIn(diff).filter(({ path }) => worthReading(path)).slice(0, FILES), files = [];
  const next = async () => { for (let f = wanted.shift(); f; f = wanted.shift()) { const [before, after] = await Promise.all([at(from, f.was), at(head, f.now)]); files.push({ path: f.path, before, after }); } };
  await Promise.all(Array.from({ length: 8 }, next));
  files.sort((a, b) => (a.path < b.path ? -1 : 1));
  const prompt = files.length ? promptOf({ pull, diff, files }) : null;
  if (!prompt) return { lines: [], left: 0, why: files.length ? "It is too much to read" : "It changes no code" };
  return linesOf(await ask(prompt), files);
}

let token = null;
export async function handler(job) {
  const [{ S3Client, PutObjectCommand }, { SSMClient, GetParameterCommand }] = await Promise.all([import("@aws-sdk/client-s3"), import("@aws-sdk/client-ssm")]);
  const { AWS_REGION: region, BUCKET, TOKEN } = process.env, name = `${job.source.owner}/${job.source.repo}#${job.source.pr}`;
  let found;
  try {
    token ??= (await new SSMClient({ region }).send(new GetParameterCommand({ Name: TOKEN, WithDecryption: true }))).Parameter.Value;
    found = await read(job, { ask: (prompt) => askModel(prompt, { token }) });
  } catch (error) { found = { lines: [], left: 0, why: error.message }; token = null; }
  console.log(`${name}: ${found.lines.length} lines, ${found.left} left out${found.why ? `, ${found.why}` : ""}`);
  await new S3Client({ region }).send(new PutObjectCommand({ Bucket: BUCKET, Key: job.key, Body: JSON.stringify(found), ContentType: "application/json" }));
}
