// Explicit scenarios in the app's Vibegarden settings. Paths are relative
// to the app, while a Changes entry names files from the repository root.
import { behaviorKey } from "./behavior-store.mjs";

const object = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const text = (v, max = 100) => typeof v === "string" && v.trim().length > 0 && v.length <= max;
const id = (v) => text(v, 64) && /^[a-z0-9][a-z0-9._-]*$/.test(v);
const file = (v) => text(v, 300) && !/[\\:*?\0]/.test(v) && v.split("/").every((p) => p && p !== "." && p !== ".." && p !== ".git");
const list = (v, max) => Array.isArray(v) && v.length > 0 && v.length <= max;
const distinct = (v) => new Set(v.map((x) => x.id)).size === v.length;
const scalar = (v) => typeof v === "string" || typeof v === "boolean" || Number.isFinite(v);
const stamp = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/;
const method = /^(GET|HEAD|POST|PUT|PATCH|DELETE)$/;
const address = /^\/(?![/\\])[^\\\s#]*$/;
const pointer = /^(?:\/(?:[^~/]|~[01])*)*$/;

export function behaviorProblem(scenarios) {
  if (!Array.isArray(scenarios) || scenarios.length > 20) return "behavior must be a list of up to 20 scenarios";
  for (const [i, scenario] of scenarios.entries()) {
    const field = `behavior[${i}]`;
    if (!object(scenario) || !id(scenario.id) || !text(scenario.title)) return `${field} needs an id and title`;
    if (!file(scenario.module) || !/\.[cm]?[jt]s$/.test(scenario.module)) return `${field}.module must be an app-relative JavaScript or TypeScript file`;
    if (scenario.watch !== undefined && (!list(scenario.watch, 40) || !scenario.watch.every(file))) return `${field}.watch must list app-relative files or folders`;
    if (scenario.method !== undefined && (typeof scenario.method !== "string" || !method.test(scenario.method))) return `${field}.method must be a supported HTTP method`;
    if (scenario.clock !== undefined && (typeof scenario.clock !== "string" || !stamp.test(scenario.clock) || !Number.isFinite(Date.parse(scenario.clock)))) return `${field}.clock must be a UTC timestamp`;
    if (!text(scenario.path, 1000) || !address.test(scenario.path)) return `${field}.path must be a local request path`;
    if ((!Array.isArray(scenario.observe) || scenario.observe.length > 8) || !scenario.observe.every((o) => object(o) && text(o.title) &&
      typeof o.pointer === "string" && o.pointer.length <= 250 && pointer.test(o.pointer) &&
      (o.source === undefined || ["response", "fixture", "headers"].includes(o.source)) &&
      (o.labels === undefined || (object(o.labels) && Object.values(o.labels).every((value) => text(value)))))) {
      return `${field}.observe must name up to eight JSON response fields with a title and JSON pointer`;
    }
    if (!list(scenario.cases, 8) || !scenario.cases.every((c) => object(c) && id(c.id) && text(c.title) &&
      (c.query === undefined || (object(c.query) && Object.values(c.query).every(scalar))) &&
      (c.body === undefined || !["GET", "HEAD"].includes(scenario.method ?? "GET"))) || !distinct(scenario.cases)) {
      return `${field}.cases must give up to eight examples with distinct ids and titles, scalar query values, and a body only for a write method`;
    }
    const vary = scenario.vary;
    if (vary !== undefined && (!object(vary) || !text(vary.query) || (vary.label !== undefined && !text(vary.label)) || !list(vary.values, 7) || !vary.values.every((v) => scalar(v) && String(v).length <= 100) ||
      new Set(vary.values.map(String)).size !== vary.values.length || scenario.cases.length + vary.values.length > 8 ||
      scenario.cases.some((example) => example.id.startsWith("variant-")))) {
      return `${field}.vary must name a query parameter and distinct values, with at most eight examples in total and no variant-* case ids`;
    }
    if (Buffer.byteLength(JSON.stringify(scenario)) > 32000) return `${field} must fit in 32 KB`;
  }
  return distinct(scenarios) ? null : "behavior scenario ids must be distinct";
}

export function matchesBehavior(change, scenario, app) {
  const prefix = app ? `${app.replaceAll("\\", "/")}/` : "";
  return [scenario.module, ...(scenario.watch ?? [])].some((path) =>
    change.files?.some((f) => f.path === prefix + path || f.path.startsWith(`${prefix}${path}/`)));
}

// Extend the first example by replacing a single input. Explicit examples
// come first, then the variants in their declared order.
export function behaviorExamples(scenario) {
  const { cases, vary } = scenario;
  if (!vary) return cases;
  return [...cases, ...vary.values.map((value) => ({
    ...cases[0], id: `variant-${behaviorKey([vary.query, value]).slice(0, 16)}`, title: `${cases[0].title} · ${vary.label ?? vary.query} ${value}`,
    query: { ...cases[0].query, [vary.query]: value },
  }))];
}
