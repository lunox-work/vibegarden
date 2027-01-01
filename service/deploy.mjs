#!/usr/bin/env node
// Puts the GitHub App on AWS, in the account that has prod.site.
//
//   node service/deploy.mjs plan       what would change; changes nothing
//   node service/deploy.mjs apply      does what the last plan said
//   node service/deploy.mjs image      builds the worker's image from this commit, which must be on GitHub
//
// Spec: docs/specs/2027-01-01-github-app-design.md
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url)), INFRA = join(ROOT, "service", "infra"), OUT = join(ROOT, "out", "service"), PLAN = join(OUT, "last.tfplan");
const ask = (command, ...args) => execFileSync(command, args, { encoding: "utf8", cwd: ROOT }).trim();
const aws = (...args) => JSON.parse(ask("aws", ...args, "--region", "us-east-1", "--output", "json") || "null");
const terraform = (...args) => { const { status } = spawnSync("terraform", [`-chdir=${INFRA}`, ...args], { stdio: "inherit" }); if (status !== 0) process.exit(status ?? 1); };

const [what] = process.argv.slice(2);
if (!["plan", "apply", "image"].includes(what)) { console.error("node service/deploy.mjs plan | apply | image"); process.exit(1); }
// Another account would get a copy of everything, at an address it doesn't own
const { Account } = aws("sts", "get-caller-identity"), zones = aws("route53", "list-hosted-zones-by-name", "--dns-name", "prod.site", "--max-items", "1").HostedZones;
if (zones[0]?.Name !== "prod.site.") { console.error(`AWS account ${Account} doesn't have prod.site: sign in to the one that does`); process.exit(1); }

if (what === "plan") {
  const front = join(OUT, "front"), version = JSON.parse(readFileSync(join(ROOT, "package-lock.json"), "utf8")).packages["node_modules/playwright"].version;
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(front, { recursive: true });
  for (const part of ["src", "scripts/showcase", "service/front", "package.json"]) cpSync(join(ROOT, part), join(front, part), { recursive: true });
  terraform("init", "-input=false", "-reconfigure", `-backend-config=bucket=prod-site-tfstate-${Account}`, "-backend-config=key=vibegarden-app/terraform.tfstate", "-backend-config=region=us-east-1", "-backend-config=encrypt=true", "-backend-config=use_lockfile=true");
  terraform("plan", "-input=false", `-out=${PLAN}`, `-var=front=${front}`, `-var=playwright=${version}`);
} else if (what === "apply") terraform("apply", "-input=false", PLAN);
else {
  const sha = ask("git", "rev-parse", "HEAD");
  const { id } = aws("codebuild", "start-build", "--project-name", "vibegarden-app", "--source-version", sha).build;
  console.log(`Building ${sha.slice(0, 7)}`);
  for (;;) {
    const { buildStatus: status, currentPhase: phase, logs } = aws("codebuild", "batch-get-builds", "--ids", id).builds[0];
    if (status !== "IN_PROGRESS") { console.log(`${status}${status === "SUCCEEDED" ? "" : `: ${logs.deepLink}`}`); process.exit(status === "SUCCEEDED" ? 0 : 1); }
    console.log(phase);
    await new Promise((done) => setTimeout(done, 15_000));
  }
}
