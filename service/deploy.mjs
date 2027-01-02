#!/usr/bin/env node
// Puts the GitHub App on AWS, in the account that has prod.site.
//
//   node service/deploy.mjs plan       what would change; changes nothing
//   node service/deploy.mjs apply      does what the last plan said
//   node service/deploy.mjs tables     makes what the sign-in needs in its database
//
// A person gives it three things first: node service/aws.mjs <name>
//
// The worker's image and the reader's are built by GitHub, when main changes (.github/workflows/app-image.yml).
// Spec: docs/specs/2027-01-01-github-app-design.md
import { execFileSync, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { aws, has, keep, ours } from "./aws.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url)), INFRA = join(ROOT, "service", "infra"), OUT = join(ROOT, "out", "service"), PLAN = join(OUT, "last.tfplan");
const terraform = (...args) => { const { status } = spawnSync("terraform", [`-chdir=${INFRA}`, ...args], { stdio: "inherit" }); if (status !== 0) process.exit(status ?? 1); };

const [what] = process.argv.slice(2);
if (!["plan", "apply", "tables"].includes(what)) { console.error("node service/deploy.mjs plan | apply | tables"); process.exit(1); }
const account = ours();

if (what === "plan") {
  const front = join(OUT, "front"), app = join(OUT, "app"), pages = join(ROOT, "service", "app");
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(front, { recursive: true });
  for (const part of ["src", "scripts/showcase", "service/front", "package.json"]) cpSync(join(ROOT, part), join(front, part), { recursive: true });
  if (!existsSync(join(pages, "node_modules"))) execFileSync("npm", ["ci"], { cwd: pages, stdio: "inherit" });
  execFileSync("npm", ["run", "build"], { cwd: pages, stdio: ["ignore", "ignore", "inherit"] });
  cpSync(join(pages, "dist"), app, { recursive: true });
  writeFileSync(join(app, "package.json"), '{"type":"module"}\n');
  terraform("init", "-input=false", "-reconfigure", `-backend-config=bucket=prod-site-tfstate-${account}`, "-backend-config=key=vibegarden-app/terraform.tfstate", "-backend-config=region=us-east-1", "-backend-config=encrypt=true", "-backend-config=use_lockfile=true");
  // The reader by the image there is, so that a new one is a change. None before the first is built
  let reader = "";
  try { reader = aws("ecr", "describe-images", "--repository-name", "vibegarden-app-reader", "--image-ids", "imageTag=live").imageDetails[0].imageDigest; } catch (error) {
    // Any other failure would read as none, and the plan would take the reader away
    if (!/(Image|Repository)NotFoundException/.test(error.stderr ?? "")) throw error;
    console.log("The reader has no image yet: pull requests are shown and not read.");
  }
  terraform("plan", "-input=false", `-out=${PLAN}`, `-var=reader=${reader}`, `-var=front=${front}`, `-var=app=${app}`);
} else if (what === "apply") {
  terraform("apply", "-input=false", PLAN);
  // What signs the sessions: made once, here, and known to nobody
  if (!has("app/session-secret")) keep("app/session-secret", randomBytes(32).toString("base64url"));
} else {
  const said = join(OUT, "tables.json"), { FunctionError } = aws("lambda", "invoke", "--function-name", "vibegarden-app-app", "--cli-binary-format", "raw-in-base64-out", "--payload", '{"migrate":true}', said);
  console.log(readFileSync(said, "utf8"));
  if (FunctionError) process.exit(1);
}
