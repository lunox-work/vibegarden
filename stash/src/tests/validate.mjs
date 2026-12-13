// Checks one test or behavior from a test file and describes every
// problem as a sentence. Never throws: a bad entry is reported and skipped,
// and the rest of the file still loads. File format: skills/vibegarden/tests.md
import { KINDS } from "./rubric.mjs";

const TARGET_KEYS = ["role", "label", "text", "placeholder"];
export const CHECKS = ["visible", "hidden", "url", "enabled", "disabled", "count"];
export const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
export const nonEmpty = (v) => typeof v === "string" && v.trim() !== "";

function targetProblem(t, where) {
  if (!isObj(t)) return `${where}: target must be an object with one of ${TARGET_KEYS.join(", ")}`;
  const keys = Object.keys(t).filter((k) => k !== "nth" && k !== "name");
  if (keys.length !== 1 || !TARGET_KEYS.includes(keys[0]) || !nonEmpty(t[keys[0]])) return `${where}: target needs exactly one of ${TARGET_KEYS.join(", ")}`;
  if ("name" in t && (keys[0] !== "role" || !nonEmpty(t.name))) return `${where}: target name goes only with role`;
  if ("nth" in t && !(Number.isInteger(t.nth) && t.nth >= 0)) return `${where}: target nth must be a whole number`;
  return null;
}

function valueProblem(v) {
  if (typeof v === "string") return null;
  if (isObj(v) && typeof v.repeat === "string" && v.repeat.length > 0 && Number.isInteger(v.times) && v.times > 0) return v.times <= 10000 ? null : "fill repeat is capped at 10000";
  return "fill needs a value: a string or { repeat, times }";
}

// One checker per step action; extra keys an action may carry
const STEPS = {
  goto: (s) => (nonEmpty(s.goto) && s.goto.startsWith("/") ? null : "goto needs a path starting with /"),
  click: (s, w) => targetProblem(s.click, w),
  fill: (s, w) => targetProblem(s.fill, w) ?? valueProblem(s.value),
  select: (s, w) => targetProblem(s.select, w) ?? (typeof s.value === "string" ? null : "select needs a string value"),
  press: (s, w) => (nonEmpty(s.press) ? (s.on === undefined ? null : targetProblem(s.on, w)) : "press needs a key"),
  wait: (s, w) => (typeof s.wait === "number" ? (s.wait >= 0 && s.wait <= 5000 ? null : "wait is capped at 5000 ms") : targetProblem(s.wait, w)),
  fail: (s) => {
    const f = s.fail;
    if (!isObj(f) || !nonEmpty(f.url)) return "fail needs a url pattern";
    if (f.method !== undefined && !/^(GET|POST|PUT|PATCH|DELETE)$/.test(f.method)) return "fail method must be GET, POST, PUT, PATCH or DELETE";
    if (!(f.status === "abort" || (Number.isInteger(f.status) && f.status >= 400 && f.status <= 599))) return 'fail status must be 400-599 or "abort"';
    return null;
  },
  unfail: (s) => (nonEmpty(s.unfail) ? null : "unfail needs the url pattern it removes"),
};
const STEP_EXTRAS = { fill: ["value"], select: ["value"], press: ["on"] };

function stepProblem(step, where) {
  if (!isObj(step)) return `${where}: not an object`;
  const actions = Object.keys(step).filter((k) => Object.hasOwn(STEPS, k));
  const extra = Object.keys(step).filter((k) => !Object.hasOwn(STEPS, k) && !(STEP_EXTRAS[actions[0]] ?? []).includes(k));
  if (actions.length > 1) return `${where}: one action per step`;
  if (!actions.length || extra.length) return `${where}: unknown step ${extra.concat(actions.length ? [] : Object.keys(step)).join(", ") || "(empty)"}`;
  const p = STEPS[actions[0]](step, where);
  return p && !p.startsWith(where) ? `${where}: ${p}` : p;
}

function expectProblem(e, where) {
  if (!isObj(e)) return `${where}: not an object`;
  const keys = Object.keys(e).filter((k) => CHECKS.includes(k));
  if (keys.length !== 1) return `${where}: needs exactly one check (${CHECKS.join(", ")})`;
  const [k] = keys;
  if (k === "url") return nonEmpty(e.url) && e.url.startsWith("/") ? null : `${where}: url needs a path starting with /`;
  const p = targetProblem(e[k], where);
  if (p) return p;
  if (k === "count") {
    const n = ["equals", "min", "max"].filter((x) => x in e);
    if (!n.length || n.some((x) => !(Number.isInteger(e[x]) && e[x] >= 0))) return `${where}: count needs equals, min or max as whole numbers`;
  }
  return null;
}

// Everything wrong with one test, as sentences
export function validateTest(s) {
  if (!isObj(s)) return ["test is not an object"];
  const out = [];
  if (!nonEmpty(s.id)) out.push("id is required");
  if (!nonEmpty(s.page) || !s.page.startsWith("/")) out.push("page needs a route path starting with /");
  if (!nonEmpty(s.role)) out.push("role is required");
  if (!KINDS.includes(s.kind)) out.push(`kind must be one of ${KINDS.join(", ")}`);
  if (s.kind === "custom" && !nonEmpty(s.label)) out.push("a custom kind needs a label");
  if (!nonEmpty(s.title)) out.push("title is required");
  if (typeof s.writes !== "boolean") out.push("writes must be true or false");
  if (!Array.isArray(s.steps) || !s.steps.length) out.push("steps must be a non-empty list");
  else s.steps.forEach((step, i) => { const p = stepProblem(step, `step ${i + 1}`); if (p) out.push(p); });
  if (!Array.isArray(s.expect) || !s.expect.length) out.push("expect must be a non-empty list");
  else s.expect.forEach((e, i) => { const p = expectProblem(e, `expect ${i + 1}`); if (p) out.push(p); });
  if (s.evidence !== undefined && !Array.isArray(s.evidence)) out.push("evidence must be a list");
  if (s.behaviors !== undefined && !(Array.isArray(s.behaviors) && s.behaviors.every(nonEmpty))) out.push("behaviors must be a list of behavior ids");
  return out;
}

// A behavior is something a page does, seen or not: autosave, retries,
// session expiry. It is a ring in the end-on view under its page's
// Details; tests link to the ones they exercise. Everything wrong with one, as sentences
export function validateBehavior(b) {
  if (!isObj(b)) return ["behavior is not an object"];
  const out = [];
  if (!nonEmpty(b.id)) out.push("id is required");
  if (!nonEmpty(b.page) || !b.page.startsWith("/")) out.push("page needs a route path starting with /");
  if (!nonEmpty(b.title)) out.push("title is required");
  if (!nonEmpty(b.trigger)) out.push("trigger is required");
  if (b.unseen !== undefined && typeof b.unseen !== "boolean") out.push("unseen must be true or false");
  if (!Array.isArray(b.evidence) || !b.evidence.length || !b.evidence.every((e) => isObj(e) && nonEmpty(e.file))) out.push("evidence needs at least one source location");
  return out;
}

// Intl throws a RangeError for a language it doesn't know. Zones are
// checked against the IANA list: Node also takes offsets ("+07:00") and any
// letter case, which Chromium refuses, failing every test in the run
const accepts = (fn) => { try { fn(); return true; } catch { return false; } };
const ZONES = new Set(["UTC", ...Intl.supportedValuesOf("timeZone")]);
// A path only: reads are matched without the query or hash
const READ_PATTERN = /^(?:(?:GET|HEAD|POST|PUT|PATCH|DELETE|OPTIONS) )?\/[^\s?#]*$/;
// A host name only: the guard matches the request's host, whatever its port
const HOST_NAME = /^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/i;
// The suite's settings pin the browser so a run repeats. Each value is
// checked on its own, so a bad one can be dropped and the rest kept
const SETTINGS = {
  timezone: (v) => (ZONES.has(v) ? null : "timezone must be an IANA time zone name, like Asia/Jakarta"),
  locale: (v) => (nonEmpty(v) && accepts(() => Intl.getCanonicalLocales(v)) ? null : "locale must be a language tag, like id-ID"),
  now: (v) => (nonEmpty(v) && !Number.isNaN(Date.parse(v)) ? null : "now must be a date and time, like 2026-01-15T09:00:00Z"),
  reads: (v) => (Array.isArray(v) && v.every((r) => typeof r === "string" && READ_PATTERN.test(r)) ? null : 'reads must be a list of "/path" or "METHOD /path", with an uppercase method and no query'),
  writeHosts: (v) => (Array.isArray(v) && v.every((h) => typeof h === "string" && HOST_NAME.test(h)) ? null : "writeHosts must be a list of host names, like abc.supabase.co, without https://, a port or a path"),
};

// Everything wrong with a test file's settings, as sentences
export function validateSettings(s) {
  if (!isObj(s)) return ["settings must be an object"];
  return Object.entries(s).map(([k, v]) => (Object.hasOwn(SETTINGS, k) ? SETTINGS[k](v) : `${k} is not a setting`)).filter(Boolean);
}
