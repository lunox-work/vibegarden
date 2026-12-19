// Preloaded (node --import) into an app's dev server when the corpus runs
// the garden inside it (inside.mjs): every browser the garden launches there
// looks up no name but this machine's, so a page's request for another host
// fails before it leaves, as the corpus's own browser (browser.mjs) drops
// it. A request the garden answers itself (a demo login's) is answered
// before any lookup. Playwright is this checkout's, the one the linked
// vibegarden loads; a process that never launches a browser pays only for
// reading it.
import { createRequire } from "node:module";

export const RULES = "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1, EXCLUDE [::1], EXCLUDE *.localhost";

try {
  const { chromium } = createRequire(new URL("../../package.json", import.meta.url))("playwright");
  for (const name of ["launch", "launchPersistentContext"]) {
    const own = chromium[name].bind(chromium);
    chromium[name] = name === "launch"
      ? (options = {}) => own({ ...options, args: [...(options.args ?? []), RULES] })
      : (dir, options = {}) => own(dir, { ...options, args: [...(options.args ?? []), RULES] });
  }
} catch { /* no Playwright here: nothing to fence */ }
