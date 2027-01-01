// The front's two functions on AWS. web: what anybody can reach, which checks
// that it is GitHub and puts a message in the queue. work: what the queue
// wakes, and the only one that can read the app's key.
// Spec: docs/specs/2027-01-01-github-app-design.md
import { createCloud } from "./cloud.mjs";
import { createGitHub } from "./github.mjs";
import { createJobs } from "./jobs.mjs";
import { messageOf, signed } from "./webhook.mjs";

const { AWS_REGION: region, BUCKET: bucket, QUEUE: queue, SITE: site, CLUSTER: cluster, TASK: task, SUBNETS = "", GROUP: group, ALLOWED = "", SECRETS: secrets } = process.env;
const once = (make) => { let made = null; return () => (made ??= make().catch((error) => { made = null; throw error; })); };
const cloud = once(() => createCloud({ region, bucket, queue, site, cluster, task, group, subnets: SUBNETS.split(",") }));
async function secret(name) {
  const { GetParameterCommand, SSMClient } = await import("@aws-sdk/client-ssm");
  return (await new SSMClient({ region }).send(new GetParameterCommand({ Name: `${secrets}/${name}`, WithDecryption: true }))).Parameter.Value;
}
const hook = once(() => secret("webhook-secret"));
const jobs = once(async () => {
  const [id, key] = await Promise.all([secret("id"), secret("key")]);
  return createJobs({ github: createGitHub({ id, key }), cloud: await cloud(), app: Number(id), allowed: ALLOWED.toLowerCase().split(","), log: console.log });
});

const PICTURE = /^\/p\/[\w-][\w.-]*\/[\w.-]+\/[0-9a-z]+\/\d\.png$/;
const say = (statusCode, body) => ({ statusCode, headers: { "content-type": "text/plain; charset=utf-8" }, body });
export async function web({ rawPath, requestContext, headers, body = "", isBase64Encoded }) {
  const method = requestContext?.http?.method;
  if (rawPath === "/" && method === "GET") return say(200, "Vibegarden shows a pull request's pages before and after.\nhttps://github.com/lunox-work/vibegarden\n");
  if (PICTURE.test(rawPath) && method === "GET") {
    // It has no right to see whether a file is there: both are a no
    const bytes = await (await cloud()).bytes(rawPath.slice(1)).catch((error) => { if (["NoSuchKey", "AccessDenied"].includes(error.name)) return null; throw error; });
    return bytes ? { statusCode: 200, headers: { "content-type": "image/png", "cache-control": "public, max-age=31536000, immutable", "x-content-type-options": "nosniff" }, body: bytes.toString("base64"), isBase64Encoded: true } : say(404, "This picture isn't kept any more.\n");
  }
  if (rawPath !== "/webhook" || method !== "POST") return say(404, "Nothing is here.\n");
  const raw = Buffer.from(body, isBase64Encoded ? "base64" : "utf8");
  if (!signed(raw, headers["x-hub-signature-256"], await hook())) return say(401, "Not signed by GitHub.\n");
  const found = messageOf(headers["x-github-event"], JSON.parse(raw));
  if (found) await (await cloud()).later(...found);
  return say(202, found ? "Taken.\n" : "Nothing to do.\n");
}

// Ours, or S3's word that a run has sent its result
export const messagesIn = (body) => { const said = JSON.parse(body); return said.type ? [said] : (said.Records ?? []).map((r) => ({ type: "came", key: decodeURIComponent(r.s3.object.key.replace(/\+/g, " ")) })); };
export async function work({ Records }) {
  const handle = await jobs();
  for (const { body } of Records) for (const message of messagesIn(body)) await handle(message);
}
