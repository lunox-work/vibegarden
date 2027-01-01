// Runs the app of a job ({ source, pull, to, work, app, want }) and leaves what
// it looked like in job.to: in a container, or here with a bare environment.
// onLine: what it says as it goes. signal: stops it, and its container
// Spec: docs/specs/2027-01-01-github-app-design.md
import { execFile, spawn } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { PORT } from "./gate.mjs";
import { again } from "./source.mjs";

const ROOT = fileURLToPath(new URL("../..", import.meta.url)), exec = promisify(execFile);

// What the container is given of this checkout, to read: never all of it, since
// lab/ and out/ hold other people's apps and what runs in there may reach the network
const GIVEN = ["src", "scripts", "test", "node_modules", "package.json"];
// The clone and its packages stay in the container and go with it (npm's locks
// don't hold on a folder shared with this computer, either): pictures come out
const INSIDE = { work: "/tmp/showcase", to: "/to" };
const imageOf = (version) => `mcr.microsoft.com/playwright:v${version}-noble`, BOUND = ["--rm", "--init", "--cap-drop=ALL", "--security-opt=no-new-privileges"];
export const containerArgs = ({ version, file, to, net }) => ["run", "--name", `${net}-take`, ...BOUND, "--ipc=private", "--shm-size=1g", "--memory=6g", "--pids-limit=2048", `--network=${net}`,
  // The network has no IPv6, and there Node looks "localhost" up as 127.0.0.1
  // alone while Next listens on ::1: nobody would find it. With IPv6 off, both
  // say 127.0.0.1
  "--sysctl=net.ipv6.conf.all.disable_ipv6=1",
  // git reads another user's folders only when told to
  ...Object.entries({ VIBEGARDEN_PROMPTS: "0", VIBEGARDEN_OLD_ENV: "1", HOME: "/tmp", GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "safe.directory", GIT_CONFIG_VALUE_0: "*", NODE_USE_ENV_PROXY: "1",
    ...Object.fromEntries(["HTTP_PROXY", "HTTPS_PROXY", "http_proxy", "https_proxy"].map((name) => [name, `http://gate:${PORT}`])), NO_PROXY: "localhost,127.0.0.1,::1", no_proxy: "localhost,127.0.0.1,::1" }).flatMap(([name, value]) => ["-e", `${name}=${value}`]),
  ...GIVEN.flatMap((name) => ["-v", `${join(ROOT, name)}:/vibegarden/${name}:ro`]), "-v", `${file}:/job.json:ro`, "-v", `${to}:${INSIDE.to}`, "-w", "/tmp",
  imageOf(version), "node", "/vibegarden/scripts/showcase/take.mjs", "/job.json"];

// A network with no way out, not even to this computer, and the gate on it
// (gate.mjs), which is on Docker's own network too. Gone once run has ended
export async function behindGate(version, run) {
  const net = `showcase-${process.pid}`, gate = `${net}-gate`, docker = (...args) => exec("docker", args);
  try {
    // Fetched first and by itself: some 2 GB, and a start that waits for it gives up
    await docker("image", "inspect", imageOf(version)).catch(() => again(() => docker("pull", "-q", imageOf(version)))).catch(() => { throw new Error("The browser image couldn't be fetched"); });
    await docker("network", "create", "--internal", "-o", "com.docker.network.bridge.gateway_mode_ipv4=isolated", net);
    await docker("run", "-d", "--name", gate, ...BOUND, "-v", `${join(ROOT, "scripts", "showcase", "gate.mjs")}:/gate.mjs:ro`, imageOf(version), "node", "/gate.mjs");
    await docker("network", "connect", "--alias", "gate", net, gate);
    return await run(net);
  } finally {
    await docker("rm", "-f", gate).catch(() => {});
    await docker("network", "rm", net).catch(() => {});
  }
}

export async function runTake(job, { contained, signal, onLine = (line) => console.error(line) }) {
  const file = join(job.work, "job.json");
  await mkdir(job.work, { recursive: true });
  const started = async (command, args, env, stop) => {
    signal?.throwIfAborted();
    const child = spawn(command, args, { stdio: ["ignore", "pipe", "pipe"], env });
    let last = "";
    for (const out of [child.stdout, child.stderr]) createInterface({ input: out }).on("line", (line) => { if (line.trim()) last = line.trim(); onLine(line); });
    const halt = () => stop(child);
    signal?.addEventListener("abort", halt, { once: true });
    const code = await new Promise((done, fail) => { child.once("error", fail); child.once("close", done); }).finally(() => signal?.removeEventListener("abort", halt));
    signal?.throwIfAborted();
    if (code !== 0) throw new Error(last || "It ended and didn't say why");
  };
  await writeFile(file, JSON.stringify(contained ? { ...job, ...INSIDE } : job));
  if (!contained) {
    const env = Object.fromEntries(["PATH", "HOME", "LANG", "TMPDIR", "PLAYWRIGHT_BROWSERS_PATH"].filter((name) => process.env[name]).map((name) => [name, process.env[name]]));
    return started(process.execPath, [join(ROOT, "scripts", "showcase", "take.mjs"), file], { ...env, VIBEGARDEN_PROMPTS: "0", VIBEGARDEN_OLD_ENV: "1" }, (child) => child.kill());
  }
  await exec("docker", ["info"]).catch(() => { throw new Error("Docker isn't running"); });
  const { version } = JSON.parse(await readFile(join(ROOT, "node_modules", "playwright", "package.json"), "utf8"));
  // Ending docker's own command leaves the container running: it is ended by name
  return behindGate(version, (net) => started("docker", containerArgs({ version, file, to: job.to, net }), process.env, () => exec("docker", ["rm", "-f", `${net}-take`]).catch(() => {})));
}
