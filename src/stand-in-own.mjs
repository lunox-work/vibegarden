// An app with a sign-in of its own: the functions that say who is signed in
// (getSession, useUser, requireUser…), and what each would return for a
// person made up, read from its TypeScript type. Their types are asked of
// TypeScript in a worker, so the dev server this runs in never waits.
//
// ownNamesIn(text) finds them, for the line added as the file is compiled
// (src/stand-in-transform.mjs). readOwn({ dir, files, people }) gives
// { "<file>#<name>": { async, values: { <journey>: value } } }
import { Worker } from "node:worker_threads";

const NAME = "(?:auth|(?:use|get|require|current|validate|verify|load|read|resolve|ensure)(?:Current|Server|Auth|Session|SignedIn|Request|App|Optional|My)*(?:User|Session|Auth|Viewer|Identity|Me|Account)(?:FromRequest|FromCookies|OrRedirect|OrThrow|Context)?)";
export const OWN_EXPORT = new RegExp(`\\bexport\\s+(?:(?:async\\s+)?function|const)\\s+(${NAME})\\b`);
const EACH = new RegExp(OWN_EXPORT.source, "g");
export function ownNamesIn(text) {
  // A server action file may export nothing but functions as they are
  if (!OWN_EXPORT.test(text) || /^\s*["']use server["']/.test(text)) return [];
  return [...new Set([...text.matchAll(EACH)].map((m) => m[1]))];
}

export function readOwn({ dir, files, people, timeoutMs = 30000 }) {
  if (!files.length) return Promise.resolve({});
  return new Promise((done) => {
    const worker = new Worker(new URL("./stand-in-types.mjs", import.meta.url), { workerData: { dir, files, people } });
    const end = (value) => { clearTimeout(timer); worker.terminate(); done(value); };
    const timer = setTimeout(end, timeoutMs, {});
    worker.once("message", end);
    worker.once("error", () => end({}));
    worker.once("exit", () => end({}));
    worker.unref();
  });
}
