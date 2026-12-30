// The settings the picture browser runs with, read from the app's
// .vibegarden folder: `settings` in tests.generated.json (the agent's file)
// and tests.json (the person's), the person's winning field by field. These
// are the files an app's settings have always lived in; nothing else in
// them is read here.
//
//   timezone, locale   the browser's time zone and language (UTC, en-US)
//   reads              requests that read through POST: "POST /graphql", "/api/**"
//   writeHosts         hosted backends whose saves are dropped, like abc.supabase.co
//   behavior           named examples for comparing historical HTTP handlers
//   changes            "agent" (the default): what the coding agent writes of
//                      its changes counts too; "deterministic": the code alone
//   shots              false: the coding agent isn't asked to show a before and
//                      after in its chat, and `vibegarden shots` gives none
//   devSignin          each user's dev sign-in (src/dev-signin.mjs), read
//                      from tests.json alone: the person sets it by hand
//
// Each value is checked on its own: a bad one is reported and dropped, so
// the default stands in for it. A missing or unreadable file gives none
import { readFile } from "node:fs/promises";
import { basename } from "node:path";
import { devSigninProblem } from "./dev-signin.mjs";
import { logicProblem } from "./logic-config.mjs";
import { firstLine, isObj } from "./util.mjs";

const nonEmpty = (v) => typeof v === "string" && v.trim() !== "";
// Intl throws a RangeError for a language it doesn't know. Zones are
// checked against the IANA list: Node also takes offsets ("+07:00") and any
// letter case, which Chromium refuses
const accepts = (fn) => { try { fn(); return true; } catch { return false; } };
const ZONES = new Set(["UTC", ...Intl.supportedValuesOf("timeZone")]);
// A path only: reads are matched without the query or hash
const READ_PATTERN = /^(?:(?:GET|HEAD|POST|PUT|PATCH|DELETE|OPTIONS) )?\/[^\s?#]*$/;
// A host name only: the guard matches the request's host, whatever its port
const HOST_NAME = /^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/i;
const SETTINGS = {
  behavior: logicProblem, // the key apps already have
  changes: (v) => (["agent", "deterministic"].includes(v) ? null : 'changes must be "agent" or "deterministic"'),
  shots: (v) => (typeof v === "boolean" ? null : "shots must be true or false"),
  timezone: (v) => (ZONES.has(v) ? null : "timezone must be an IANA time zone name, like Asia/Jakarta"),
  locale: (v) => (nonEmpty(v) && accepts(() => Intl.getCanonicalLocales(v)) ? null : "locale must be a language tag, like id-ID"),
  reads: (v) => (Array.isArray(v) && v.every((r) => typeof r === "string" && READ_PATTERN.test(r)) ? null : 'reads must be a list of "/path" or "METHOD /path", with an uppercase method and no query'),
  devSignin: devSigninProblem,
  writeHosts: (v) => (Array.isArray(v) && v.every((h) => typeof h === "string" && HOST_NAME.test(h)) ? null : "writeHosts must be a list of host names, like abc.supabase.co, without https://, a port or a path"),
};

// Only in the person's own file: never one an agent wrote
const PERSON_ONLY = new Set(["devSignin"]);
// One file's settings; keys this module doesn't know are left alone, since
// the same files can carry more than the picture browser reads. person:
// whether it is the person's own (tests.json)
async function readSettings(path, problems, person = false) {
  if (!path) return {};
  let data;
  try { data = JSON.parse(await readFile(path, "utf8")); }
  catch (error) { if (error.code !== "ENOENT") problems.push(`${basename(path)}: ${firstLine(error)}`); return {}; }
  if (!isObj(data) || data.settings === undefined) return {};
  if (!isObj(data.settings)) { problems.push(`${basename(path)}: settings must be an object`); return {}; }
  const out = {};
  for (const [key, value] of Object.entries(data.settings)) {
    if (!Object.hasOwn(SETTINGS, key)) continue;
    if (PERSON_ONLY.has(key) && !person) { problems.push(`${basename(path)}: settings.${key} is read only from tests.json, the file you write by hand`); continue; }
    const problem = SETTINGS[key](value);
    if (problem) problems.push(`${basename(path)}: settings.${problem}`);
    else out[key] = Array.isArray(value) ? [...value] : value;
  }
  return out;
}

// paths: suitePaths() from suite-paths.mjs. Returns { settings, problems }
export async function loadSettings({ generated = null, user = null } = {}) {
  const problems = [];
  const settings = { ...(await readSettings(generated, problems)), ...(await readSettings(user, problems, true)) };
  return { settings, problems };
}
