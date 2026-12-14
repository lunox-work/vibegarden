import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { lastLines, optionalImport, optionalPackageDir, runQuietly, stillInstalling, whyStopped } from "./optional.mjs";
import { stderr } from "./util.mjs";

const noBrowser = (error) => /Executable doesn't exist/.test(String(error?.message));

// Playwright's own Chromium, or installed Chrome when that is missing. With
// neither on the machine, Playwright's installer fetches Chromium, once.
// installs: false never installs anything (the live garden's pictures, in
// the background of a dev server): it fails instead
export async function launchBrowser({ say = stderr, installChromium = runInstaller, installs = true } = {}) {
  const noInstall = () => { throw new Error("Playwright isn't installed"); };
  const { chromium } = await optionalImport("playwright", installs ? { say } : { say: () => {}, install: noInstall });
  let first;
  try { return await chromium.launch({ headless: true }); }
  catch (error) {
    if (!/Executable doesn't exist|browserType\.launch/.test(String(error.message))) throw error;
    first = error;
  }
  try { return await chromium.launch({ headless: true, channel: "chrome" }); }
  catch (error) { if (!noBrowser(first) || !installs) throw error; }
  say("Installing Chromium for the browser run (once)…");
  const result = await installChromium({ still: (seconds) => say(stillInstalling(seconds)) });
  const { code, tail = "" } = result;
  if (code !== 0) throw new Error(`Couldn't install Chromium: ${whyStopped(result, "the installer")}.${tail.trim() ? `\n${lastLines(tail)}` : ""}`);
  return chromium.launch({ headless: true });
}

// Pictures run headless, so only Chromium's headless shell is fetched, half
// the download, where Playwright has one (1.49 and later). The sign-in
// window is installed Chrome (src/signin.mjs), never this Chromium. A shell
// install that fails falls back to the whole of Chromium
export const shellOnly = (version) => {
  const [major, minor] = String(version ?? "").split(".").map((n) => Number.parseInt(n, 10));
  return major > 1 || (major === 1 && minor >= 49);
};
export async function runInstaller({ still = null, run = runQuietly, dir = optionalPackageDir("playwright") } = {}) {
  const cli = [join(dir, "cli.js"), "install"];
  const version = await readFile(join(dir, "package.json"), "utf8").then((text) => JSON.parse(text).version, () => null);
  if (shellOnly(version)) {
    const shell = await run(process.execPath, [...cli, "--only-shell", "chromium"], { still });
    if (shell.code === 0 || shell.timedOut) return shell;
  }
  return run(process.execPath, [...cli, "chromium"], { still });
}

// The same browser on every machine, so a run repeats: size, time zone,
// language, light mode, no motion and no service workers (their caches carry
// over between runs, and their requests would slip past the writes guard).
// The suite's settings can change the zone and language; the rest is fixed
export function contextOptions(settings = {}) {
  return {
    viewport: { width: 1280, height: 800 },
    timezoneId: settings.timezone ?? "UTC",
    locale: settings.locale ?? "en-US",
    colorScheme: "light",
    reducedMotion: "reduce",
    serviceWorkers: "block",
  };
}
