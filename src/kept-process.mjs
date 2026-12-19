// A command that ends with this process, however that ends: it runs under a
// small parent whose input closes then, and the whole group goes
import { spawn } from "node:child_process";
import { constants, setPriority } from "node:os";
import { nodeBinary } from "./util.mjs";

const KEEPER = `const { spawn } = require("node:child_process");
const end = () => { try { process.kill(-process.pid, "SIGKILL"); } catch { process.exit(1); } };
process.stdin.on("end", end).on("close", end).on("error", end).resume();
const [command, ...args] = process.argv.slice(1);
spawn(command, args, { stdio: ["ignore", "inherit", "inherit"] }).on("exit", (code) => process.exit(code ?? 1)).on("error", () => process.exit(1));`;

// quiet: behind everything else the machine is doing. heard: whether what it
// says is read (child.stdout, child.stderr). exited: its exit code, or null
export function keptProcess(command, args, { cwd, env, quiet = false, heard = false }) {
  const child = spawn(nodeBinary(), ["-e", KEEPER, command, ...args], {
    cwd, env, detached: process.platform !== "win32", stdio: ["pipe", ...(heard ? ["pipe", "pipe"] : ["ignore", "ignore"])],
  });
  const exited = new Promise((done) => { child.once("exit", (code) => done({ code })); child.once("error", () => done({ code: null })); });
  child.stdin.on("error", () => {});
  if (quiet) try { setPriority(child.pid, constants.priority.PRIORITY_BELOW_NORMAL); } catch {}
  const end = () => { if (child.pid) try { process.kill(process.platform === "win32" ? child.pid : -child.pid, "SIGKILL"); } catch {} };
  return { child, exited, end };
}
