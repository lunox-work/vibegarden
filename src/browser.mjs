import { join } from "node:path";
import { lastLines, optionalImport, optionalPackageDir, runQuietly } from "./optional.mjs";

const stderr = (line) => process.stderr.write(`${line}\n`);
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
  const { code, tail } = await installChromium();
  if (code !== 0) throw new Error(`Couldn't install Chromium: ${code === null ? "the installer couldn't start" : `the installer exited with ${code}`}.${tail.trim() ? `\n${lastLines(tail)}` : ""}`);
  return chromium.launch({ headless: true });
}

function runInstaller() {
  return runQuietly(process.execPath, [join(optionalPackageDir("playwright"), "cli.js"), "install", "chromium"]);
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
