// The corpus's list of repositories: not tracked. It is at the path in
// VIBEGARDEN_CORPUS, else ~/.vibegarden-corpus/repos.json; repos.example.json
// beside this file shows its shape with made-up addresses.
// Spec: docs/specs/2026-12-18-sign-in-that-holds-design.md, "C. A corpus"
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

export const listPath = (env = process.env) => resolve(env.VIBEGARDEN_CORPUS || join(homedir(), ".vibegarden-corpus", "repos.json"));

const ID = /^[a-z][a-z0-9-]{0,31}$/;
const PIN = /^[0-9a-f]{40}$/;
const TIERS = new Set([0, 1, 2]);

// What is wrong with a list, one line each: [] for a good one
export function listProblems(list) {
  if (!list || typeof list !== "object" || Array.isArray(list)) return ["the list isn't an object"];
  const wrong = [];
  if (list.version !== 1) wrong.push("version must be 1");
  if (!Array.isArray(list.apps)) return [...wrong, "apps must be a list"];
  const ids = new Set();
  list.apps.forEach((a, i) => {
    const at = `apps[${i}]${a?.id ? ` (${a.id})` : ""}`;
    if (!a || typeof a !== "object") { wrong.push(`${at} isn't an object`); return; }
    if (typeof a.id !== "string" || !ID.test(a.id)) wrong.push(`${at}: id must be short, lower case letters, digits and dashes`);
    else if (ids.has(a.id)) wrong.push(`${at}: id is used twice`);
    else ids.add(a.id);
    let url = null;
    try { url = new URL(a.repo); } catch {}
    if (!url || url.protocol !== "https:" || !/\.git$/.test(url.pathname)) wrong.push(`${at}: repo must be an https address ending in .git`);
    if (typeof a.pin !== "string" || !PIN.test(a.pin)) wrong.push(`${at}: pin must be a full commit hash`);
    if (a.app !== undefined && (typeof a.app !== "string" || a.app.startsWith("/") || a.app.split("/").includes(".."))) wrong.push(`${at}: app must be a folder inside the repository`);
    if (typeof a.license !== "string" || !a.license) wrong.push(`${at}: license is missing`);
    if (!Array.isArray(a.tiers) || !a.tiers.length || !a.tiers.every((t) => TIERS.has(t))) wrong.push(`${at}: tiers must list some of 0, 1 and 2`);
    if (a.expect !== undefined && (typeof a.expect !== "object" || Array.isArray(a.expect) || !Object.values(a.expect).every((v) => typeof v === "string"))) wrong.push(`${at}: expect maps a user to an outcome`);
  });
  return wrong;
}

export async function readList(path = listPath()) {
  let text;
  try { text = await readFile(path, "utf8"); } catch { throw new Error(`No list of repositories at ${path}: copy test/corpus/repos.example.json there, or set VIBEGARDEN_CORPUS`); }
  let list;
  try { list = JSON.parse(text); } catch (error) { throw new Error(`${path} isn't JSON: ${error.message}`); }
  const wrong = listProblems(list);
  if (wrong.length) throw new Error(`${path}:\n  ${wrong.join("\n  ")}`);
  return list;
}

// The apps named, or all of them, each at the tier asked for
export function pick(list, ids = [], tier = 0) {
  const unknown = ids.filter((id) => !list.apps.some((a) => a.id === id));
  if (unknown.length) throw new Error(`Not in the list: ${unknown.join(", ")}`);
  return list.apps.filter((a) => (ids.length ? ids.includes(a.id) : a.tiers.includes(tier)));
}
