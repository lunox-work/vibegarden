// AWS, as jobs.mjs asks for it. Its SDK is the one every Node function there
// has, so nothing is installed for it.
// Spec: docs/specs/2027-01-01-github-app-design.md
import { createHmac } from "node:crypto";
import { MOST } from "./result.mjs";

// A form that lets whoever has it put one file, of that name, no larger than
// that, until it ends (S3's POST policy, signature version 4)
export function formOf({ bucket, key, region, credentials: { accessKeyId, secretAccessKey, sessionToken }, most = MOST, seconds = 25 * 60, now = Date.now() }) {
  const at = new Date(now).toISOString().replace(/[-:]|\.\d+/g, ""), day = at.slice(0, 8), mac = (k, v) => createHmac("sha256", k).update(v).digest();
  const fields = { key, "x-amz-algorithm": "AWS4-HMAC-SHA256", "x-amz-credential": `${accessKeyId}/${day}/${region}/s3/aws4_request`, "x-amz-date": at, ...(sessionToken ? { "x-amz-security-token": sessionToken } : {}) };
  const policy = Buffer.from(JSON.stringify({ expiration: new Date(now + seconds * 1000).toISOString(), conditions: [{ bucket }, ...Object.entries(fields).map(([name, value]) => ({ [name]: value })), ["content-length-range", 1, most]] })).toString("base64");
  const signature = createHmac("sha256", [day, region, "s3", "aws4_request"].reduce(mac, `AWS4${secretAccessKey}`)).update(policy).digest("hex");
  return { url: `https://${bucket}.s3.${region}.amazonaws.com/`, fields: { ...fields, policy, "x-amz-signature": signature } };
}

export async function createCloud({ region, bucket, queue, site, cluster, task, subnets, group, reader }) {
  const [s3, sqs, ecs] = await Promise.all(["s3", "sqs", "ecs"].map((name) => import(`@aws-sdk/client-${name}`)));
  const files = new s3.S3Client({ region }), messages = new sqs.SQSClient({ region }), machines = new ecs.ECSClient({ region });
  const read = (Key) => files.send(new s3.GetObjectCommand({ Bucket: bucket, Key })).then(({ Body }) => Body.transformToString());
  const listed = async (Prefix) => { const all = []; for (let token; ;) { const page = await files.send(new s3.ListObjectsV2Command({ Bucket: bucket, Prefix, ContinuationToken: token })); all.push(...(page.Contents ?? [])); if (!(token = page.NextContinuationToken)) return all; } };
  const keys = async (prefix) => (await listed(prefix)).map((c) => c.Key);
  const write = (Key, Body, ContentType, more = {}) => files.send(new s3.PutObjectCommand({ Bucket: bucket, Key, Body, ContentType, ...more }));
  return {
    read,
    bytes: (Key) => files.send(new s3.GetObjectCommand({ Bucket: bucket, Key })).then(async ({ Body }) => Buffer.from(await Body.transformToByteArray())),
    get: (key) => read(key).then(JSON.parse, (error) => { if (error.name === "NoSuchKey") return null; throw error; }),
    put: (key, value) => write(key, JSON.stringify(value), "application/json"),
    picture: async (key, bytes) => { await write(key, bytes, "image/png", { CacheControl: "public, max-age=31536000, immutable" }); return `${site}/${key}`; },
    newest: async (prefix, most) => (await listed(prefix)).map((c) => ({ key: c.Key, at: +c.LastModified })).sort((a, b) => b.at - a.at).slice(0, most),
    count: async (prefix) => (await keys(prefix)).length,
    drop: async (prefix) => { const all = await keys(prefix); for (let i = 0; i < all.length; i += 1000) await files.send(new s3.DeleteObjectsCommand({ Bucket: bucket, Delete: { Objects: all.slice(i, i + 1000).map((Key) => ({ Key })), Quiet: true } })); },
    form: async (key) => formOf({ bucket, key, region, credentials: await files.config.credentials() }),
    later: (message, seconds) => messages.send(new sqs.SendMessageCommand({ QueueUrl: queue, MessageBody: JSON.stringify(message), DelaySeconds: seconds })),
    running: async () => (await machines.send(new ecs.ListTasksCommand({ cluster, desiredStatus: "RUNNING" }))).taskArns.length,
    run: async (job) => {
      const { tasks, failures } = await machines.send(new ecs.RunTaskCommand({ cluster, taskDefinition: task, launchType: "FARGATE", networkConfiguration: { awsvpcConfiguration: { subnets, securityGroups: [group], assignPublicIp: "ENABLED" } }, overrides: { containerOverrides: [{ name: "worker", environment: [{ name: "JOB", value: JSON.stringify(job) }] }] } }));
      if (!tasks?.length) throw new Error(`No machine was started: ${failures?.[0]?.reason}`);
      return tasks[0].taskArn;
    },
    // Started and not waited for: it leaves its answer in the bucket
    reader: async (job) => { const { InvokeCommand, LambdaClient } = await import("@aws-sdk/client-lambda"); await new LambdaClient({ region }).send(new InvokeCommand({ FunctionName: reader, InvocationType: "Event", Payload: JSON.stringify(job) })); },
    // One that has ended already is as good as stopped
    stop: (arn) => machines.send(new ecs.StopTaskCommand({ cluster, task: arn, reason: "Not needed any more" })).catch((error) => { if (error.name !== "InvalidParameterException") throw error; }),
  };
}
