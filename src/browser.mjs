import { access, constants, readFile } from "node:fs/promises";
import { join } from "node:path";
import { lastLines, optionalImport, optionalPackageDir, runQuietly, stillInstalling, whyStopped } from "./optional.mjs";
import { nodeBinary, stderr } from "./util.mjs";

const noBrowser = (error) => /Executable doesn't exist/.test(String(error?.message));

// Playwright's own Chromium, or installed Chrome when that is missing. With
// neither on the machine, Playwright's installer fetches Chromium, once.
// installs: false never installs anything (the live garden's pictures, in
// the background of a dev server): it fails instead
export async function launchBrowser({ say = stderr, installChromium = runInstaller, installs = true, system = systemChromium } = {}) {
  const noInstall = () => { throw new Error("Playwright isn't installed"); };
  const { chromium } = await optionalImport("playwright", installs ? { say } : { say: () => {}, install: noInstall });
  let first;
  try { return await chromium.launch({ headless: true }); }
  catch (error) {
    if (!/Executable doesn't exist|browserType\.launch/.test(String(error.message))) throw error;
    first = error;
  }
  try { return await chromium.launch({ headless: true, channel: "chrome" }); }
  catch (error) {
    // A Chromium the system has: a builder's sandbox (Lovable's has
    // /usr/bin/chromium) or a Linux machine with the distribution's own
    const found = await system();
    if (found) { try { return await chromium.launch({ headless: true, executablePath: found }); } catch {} }
    if (!noBrowser(first) || !installs) throw error;
  }
  say("Installing Chromium for the browser run (once)…");
  const result = await installChromium({ still: (seconds) => say(stillInstalling(seconds)) });
  const { code, tail = "" } = result;
  if (code !== 0) throw new Error(`Couldn't install Chromium: ${whyStopped(result, "the installer")}.${tail.trim() ? `\n${lastLines(tail)}` : ""}`);
  return chromium.launch({ headless: true });
}

// The first Chromium or Chrome found at the usual system places, or null
export const SYSTEM_CHROMIUM = ["/usr/bin/chromium", "/usr/bin/chromium-browser", "/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/snap/bin/chromium"];
export async function systemChromium({ places = SYSTEM_CHROMIUM, has = (file) => access(file, constants.X_OK).then(() => true, () => false) } = {}) {
  if (process.platform === "win32") return null;
  for (const file of places) if (await has(file)) return file;
  return null;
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
    const shell = await run(nodeBinary(), [...cli, "--only-shell", "chromium"], { still });
    if (shell.code === 0 || shell.timedOut) return shell;
  }
  return run(nodeBinary(), [...cli, "chromium"], { still });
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

// One browser kept for as long as its owner lives (the live garden's
// pictures and its sign-in checks), so nothing pays for a launch twice:
// about 3 s warm, half a minute cold. get() launches on first use, gives
// every caller meanwhile the same launch, and launches again when the one it
// held has gone (crashed, or closed by something else). close() closes it;
// after that get() rejects. Whoever takes the browser closes only the
// contexts it made. launch: the live garden passes one that installs nothing
export const BROWSER_CLOSED = "The browser was closed";
export function keptBrowser({ launch = launchBrowser } = {}) {
  let going = null, held = null, closed = false;
  const gone = (browser) => { if (held === browser) { held = null; going = null; } };
  const get = () => {
    if (closed) return Promise.reject(new Error(BROWSER_CLOSED));
    if (held && held.isConnected?.() === false) gone(held);
    if (going) return going;
    const mine = Promise.resolve().then(() => launch()).then(async (browser) => {
      // Closed while it launched: nobody gets it
      if (closed) { await browser.close().catch(() => {}); throw new Error(BROWSER_CLOSED); }
      held = browser;
      browser.on?.("disconnected", () => gone(browser));
      return browser;
    });
    going = mine;
    // A launch that failed is tried again by the next caller
    mine.catch(() => { if (going === mine) going = null; });
    return mine;
  };
  let closing = null;
  const close = () => (closing ??= (async () => {
    closed = true;
    const browser = await (going ?? Promise.resolve(held)).catch(() => null);
    held = null;
    going = null;
    await browser?.close().catch(() => {});
  })());
  return { get, close };
}
