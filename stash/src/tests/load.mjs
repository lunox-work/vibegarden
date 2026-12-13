// Reads the agent's test file and the user's own, and merges them: the
// user's tests and behaviors win by id, the user's page settings and
// suite settings win field by field, and waivers come only from the user
import { readFile } from "node:fs/promises";
import { basename } from "node:path";
import { firstLine } from "../util.mjs";
import { KINDS, PAGE_TYPES } from "./rubric.mjs";
import { isObj, nonEmpty, validateTest, validateBehavior, validateSettings } from "./validate.mjs";

async function readJson(path) {
  const data = JSON.parse(await readFile(path, "utf8"));
  if (!isObj(data)) throw new Error("not a JSON object");
  return data;
}

function readPages(data, source, problems) {
  const pages = {};
  if (data.pages === undefined) return pages;
  if (!isObj(data.pages)) { problems.push(`${source}: pages must be an object keyed by route path`); return pages; }
  for (const [path, p] of Object.entries(data.pages)) {
    if (!path.startsWith("/") || !isObj(p)) { problems.push(`${source}: pages["${path}"] must be an object under a route path`); continue; }
    const entry = {};
    if (p.type !== undefined) {
      if (PAGE_TYPES.includes(p.type)) entry.type = p.type;
      else problems.push(`${source}: pages["${path}"] has unknown type "${p.type}"`);
    }
    if (p.gated !== undefined) entry.gated = !!p.gated;
    if (p.waive !== undefined) {
      if (source !== "user") problems.push(`${source}: pages["${path}"].waive ignored; only the user file can waive a kind`);
      else if (!isObj(p.waive) || Object.entries(p.waive).some(([k, v]) => !KINDS.includes(k) || !nonEmpty(v))) problems.push(`user: pages["${path}"].waive must map a kind to a reason`);
      else entry.waive = { ...p.waive };
    }
    pages[path] = entry;
  }
  return pages;
}

// The suite's settings, one field at a time: a bad value is reported and
// dropped, so the default stands in for it
function readSettings(data, source, problems) {
  const out = {};
  if (data.settings === undefined) return out;
  if (!isObj(data.settings)) { problems.push(`${source}: ${validateSettings(data.settings).join("; ")}`); return out; }
  for (const [key, value] of Object.entries(data.settings)) {
    const p = validateSettings({ [key]: value });
    if (p.length) problems.push(`${source}: settings.${p.join("; ")}`);
    else out[key] = Array.isArray(value) ? [...value] : value;
  }
  return out;
}

// A list of entries keyed by id. Invalid entries and repeated ids are
// reported and skipped
function readList(data, key, source, problems, { noun, validate, shape }) {
  const out = new Map();
  if (data[key] === undefined) return out;
  if (!Array.isArray(data[key])) { problems.push(`${source}: ${key} must be a list`); return out; }
  data[key].forEach((entry, i) => {
    const name = nonEmpty(entry?.id) ? entry.id : `#${i + 1}`;
    const p = validate(entry);
    if (p.length) return problems.push(`${source} ${noun} ${name}: ${p.join("; ")}`);
    if (out.has(entry.id)) return problems.push(`${source} ${noun} ${entry.id}: duplicate id, the first one is kept`);
    out.set(entry.id, shape(entry, source));
  });
  return out;
}
const TESTS = { noun: "test", validate: validateTest, shape: (s, source) => ({ ...s, source }) };
const BEHAVIORS = {
  noun: "behavior", validate: validateBehavior,
  shape: (b, source) => ({ id: b.id, page: b.page, title: b.title, trigger: b.trigger, unseen: b.unseen === true, evidence: b.evidence, source }),
};

// A broken generated file is a problem to report; a broken user file stops
// the run, because the user asked for it
export async function loadTests({ generatedPath, userPath = null }) {
  const problems = [];
  let generated = {};
  if (generatedPath) {
    try { generated = await readJson(generatedPath); }
    catch (error) { if (error.code !== "ENOENT") problems.push(`${basename(generatedPath)}: ${firstLine(error)}`); }
  }
  let user = {};
  if (userPath) {
    try { user = await readJson(userPath); }
    catch (error) { throw new Error(`Cannot read test file ${userPath}: ${firstLine(error)}`); }
  }

  const gPages = readPages(generated, "generated", problems), uPages = readPages(user, "user", problems);
  const pages = {};
  for (const path of new Set([...Object.keys(gPages), ...Object.keys(uPages)])) {
    const m = { ...gPages[path], ...uPages[path] };
    pages[path] = { type: m.type ?? "static", gated: m.gated ?? false, waive: m.waive ?? {} };
  }

  const settings = { ...readSettings(generated, "generated", problems), ...readSettings(user, "user", problems) };

  // A file written before the rename lists its tests under "scenarios"
  const listKey = (data) => data.tests === undefined && data.scenarios !== undefined ? "scenarios" : "tests";
  const merged = readList(generated, listKey(generated), "generated", problems, TESTS);
  for (const [id, s] of readList(user, listKey(user), "user", problems, TESTS)) merged.set(id, s);
  // Behaviors merge the same way; an override keeps the behavior where it was listed
  const behaviors = readList(generated, "behaviors", "generated", problems, BEHAVIORS);
  for (const [id, b] of readList(user, "behaviors", "user", problems, BEHAVIORS)) behaviors.set(id, b);

  // A test links only to behaviors of its own page; other links are dropped
  const tests = [...merged.values()].map((s) => {
    if (!s.behaviors) return s;
    const ok = [];
    for (const id of new Set(s.behaviors)) {
      const b = behaviors.get(id);
      if (!b) problems.push(`${s.source} test ${s.id}: unknown behavior ${id}`);
      else if (b.page !== s.page) problems.push(`${s.source} test ${s.id}: behavior ${id} is on ${b.page}, not ${s.page}`);
      else ok.push(id);
    }
    return { ...s, behaviors: ok };
  });
  return { pages, tests, behaviors: [...behaviors.values()], settings, problems };
}
