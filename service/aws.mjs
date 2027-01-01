#!/usr/bin/env node
// AWS for the scripts a person runs here, and the secrets kept in it.
//
//   node service/aws.mjs database-url | google-client-id | google-client-secret | claude-token
//
// asks for that value, without showing it, and keeps it where it is read. The
// last is what `claude setup-token` gives: the sign-in the reader asks with.
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const SECRETS = "/vibegarden-app";
const MORE = ["--region", "us-east-1", "--output", "json"];
export const aws = (...args) => JSON.parse(execFileSync("aws", [...args, ...MORE], { encoding: "utf8" }).trim() || "null");
// Any other account would get a copy of everything, at an address it doesn't own
export function ours() {
  const { Account } = aws("sts", "get-caller-identity"), [zone] = aws("route53", "list-hosted-zones-by-name", "--dns-name", "prod.site", "--max-items", "1").HostedZones;
  if (zone?.Name === "prod.site.") return Account;
  console.error(`AWS account ${Account} doesn't have prod.site: sign in to the one that does`);
  process.exit(1);
}
export const has = (name) => aws("ssm", "describe-parameters", "--parameter-filters", `Key=Name,Values=${SECRETS}/${name}`).Parameters.length > 0;
// In no command line, which others on the computer can read: by way of a file
// only this person can, gone right after. (AWS's tool reads it twice, so not a pipe)
export function keep(name, value, { over = false } = {}) {
  const folder = mkdtempSync(join(tmpdir(), "vibegarden-")), file = join(folder, "it.json");
  try {
    writeFileSync(file, JSON.stringify({ Name: `${SECRETS}/${name}`, Type: "SecureString", Value: value }), { mode: 0o600 });
    const { status, stderr } = spawnSync("aws", ["ssm", "put-parameter", "--cli-input-json", `file://${file}`, ...(over ? ["--overwrite"] : []), ...MORE], { encoding: "utf8" });
    if (status !== 0) throw new Error(`AWS didn't keep ${name}: ${stderr.trim()}`);
  } finally { rmSync(folder, { recursive: true, force: true }); }
}

// The app reads its secrets as it starts: this starts it anew
export const reread = () => aws("lambda", "update-function-configuration", "--function-name", "vibegarden-app-app", "--description", `Secrets of ${new Date().toISOString()}`);

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [name] = process.argv.slice(2);
  const APP = ["database-url", "google-client-id", "google-client-secret"], READER = ["claude-token"];
  if (![...APP, ...READER].includes(name)) { console.error(`node service/aws.mjs ${[...APP, ...READER].join(" | ")}`); process.exit(1); }
  ours();
  const value = execFileSync("sh", ["-c", 'printf "%s (not shown): " "$1" >&2; stty -echo 2>/dev/null; IFS= read -r v; stty echo 2>/dev/null; echo >&2; printf %s "$v"', "sh", name], { stdio: ["inherit", "pipe", "inherit"], encoding: "utf8" }).trim();
  if (!value) { console.error("Nothing was given, and nothing is changed."); process.exit(1); }
  // Apart from the app's own, all of which the app can read
  const at = READER.includes(name) ? `reader/${name}` : `app/${name}`;
  keep(at, value, { over: true });
  if (APP.includes(name)) reread();
  console.log(`Kept as ${SECRETS}/${at}, and ${APP.includes(name) ? "the app reads it from now" : "the reader reads it when it next starts"}.`);
}
