// Builds flow.json: one node for each page the source scan found, with
// each journey's view of it (src/pages.mjs). A view starts as found in the
// code; the garden's own pictures (pictures.mjs) mark the ones a browser
// opened. The viewer picks a display tree from the pages' paths
import { createHash } from "node:crypto";
import { areaOf, roleLabel, roleState, roleUser } from "./journeys.mjs";
import { addView } from "./pages.mjs";
import { LOCALE_PARAM, isLocale } from "./locale.mjs";
import { paramIn, paramNames, routeMatcher } from "./routes/paths.mjs";

// One id for a page, whoever looks at it: a graph before version 2 had
// route:<journey>:<hash> (pageById in pages.mjs still reads those)
const idFor = (path) => `route:${createHash("sha1").update(path).digest("hex").slice(0, 12)}`;

// A page's name from its path: / is Home, /settings/billing is Billing,
// and a pattern is named by what it shows: /projects/:id is Project
const words = (s) => s.replace(/[-_.]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()).trim();
const singular = (s) => (/ies$/i.test(s) ? s.replace(/ies$/i, "y") : /(?:ss|us|is)$/i.test(s) ? s : s.replace(/s$/i, ""));
const paramWords = (name) => words(name.replace(/(?<=[a-z])_?Id$/, "").replace(/([a-z])([A-Z])/g, "$1 $2"));
export function title(path) {
  const parts = path.split("/").filter(Boolean);
  if (!parts.length) return "Home";
  const last = parts.at(-1), kind = paramIn(last);
  if (!kind) return words(last);
  // A parameter beside fixed text (/profile/@:user) is named by itself: User
  if (kind === "part") return paramWords(paramNames(last)[0]);
  const named = parts.slice(0, -1).reverse().find((p) => !["all", "rest"].includes(paramIn(p)));
  // A short segment (/f/:folderId) says less than the parameter's own name,
  // and so does one that is itself a parameter with text beside it
  return named && named.length > 2 && !paramIn(named) ? words(singular(named)) : paramWords(paramNames(last)[0]);
}

// A concrete path belongs to its own route, else to the first pattern it
// matches, a catch-all last. Only a language fills a language's place
// (/:locale) where another page fits: an app that hides the language in its
// addresses (next-intl's localePrefix) has /:locale/calendar at /calendar,
// which is no address of /:locale. listed: the languages the app's code lists
export function routeResolver(routes = [], listed = []) {
  const parts = (path) => path.split("/").filter(Boolean);
  const patterns = routes.filter((r) => r.path.includes(":")).sort((a, b) => Number(a.path.includes("*")) - Number(b.path.includes("*"))).map((r) => [r.path, routeMatcher(r.path), LOCALE_PARAM.test(parts(r.path)[0] ?? "")]);
  // Those with fixed text after the language, the most fixed first
  const hidden = patterns.filter(([path, , local]) => local && parts(path)[1] && !paramIn(parts(path)[1])).sort(([a], [b]) => parts(a).filter(paramIn).length - parts(b).filter(paramIn).length);
  return (path) => {
    const own = routes.find((r) => r.path === path)?.path;
    if (own) return own;
    const language = isLocale(parts(path)[0], listed);
    return (patterns.find(([, re, local]) => (!local || language) && re.test(path)) ?? (language ? null : hidden.find(([, re]) => re.test(`/en${path}`))) ?? patterns.find(([, re]) => re.test(path)))?.[0] ?? path;
  };
}

export function buildGraph({ repoName, scan, configRoles = [], out = null, lastChanges = null, behindChanges = null }) {
  const configured = new Map(configRoles.map((r) => [r.name, r]));
  // No journey is tried here: each is found in the code, like its pages
  // An area's account (/admin: Admin) after the app's own accounts, so the
  // first signed-in user, whose sign-in a browser hands over with no
  // click, is a member's wherever there is one
  const areas = new Set(scan.routes.map((r) => areaOf(r.path)).filter(Boolean));
  const names = [...new Set([...scan.roles.map((r) => r.name), ...configured.keys()])];
  const kindOf = (name) => scan.roles.find((r) => r.name === name)?.kind ?? "account";
  const rank = (name) => (name === "guest" ? 0 : kindOf(name) === "context" ? 3 : areas.has(name) ? 2 : 1);
  const roles = names.map((n, i) => [n, i]).sort(([a, i], [b, j]) => rank(a) - rank(b) || i - j).map(([name]) => {
    const config = configured.get(name);
    const kind = kindOf(name);
    const named = { name, kind, user: config?.user ?? scan.roles.find((r) => r.name === name)?.user, label: config?.label };
    return { name, kind, user: roleUser(named), state: roleState(named), label: roleLabel(named), status: "source-only", reason: null };
  });
  // One node for each page; each journey's view of it starts as found in
  // the code. A page in an area for one account (/admin) is that
  // account's: every other journey's view says so (not), so no other
  // journey's tree has it and no browser opens it as anyone else
  const accounts = new Set(roles.filter((r) => r.kind === "account").map((r) => r.name));
  // A page whose own code lets in only some kinds of person (a guard: persona
  // !== "client" and away) is theirs: each other account's view says so.
  // Only where the journey's own fields name the value the guard reads; a
  // journey the guard says nothing of keeps the page
  const fieldsOf = (name) => scan.roles.find((r) => r.name === name)?.fields ?? null;
  const notLetIn = (path, name) => {
    const guard = scan.guards?.get(path), fields = fieldsOf(name);
    if (!guard || !accounts.has(name) || name === "guest" || !fields || !(guard.field in fields) || guard.values.includes(fields[guard.field])) return null;
    const ones = [...accounts].filter((other) => guard.values.includes(fieldsOf(other)?.[guard.field]));
    return ones.length ? { not: { by: "code", file: guard.file, line: guard.line, for: ones } } : null;
  };
  const nodes = scan.routes.map((route) => {
    const lastChange = lastChanges?.get(route.path), behind = behindChanges?.get(route.path), area = areaOf(route.path);
    const page = { id: idFor(route.path), type: "page", path: route.path, label: title(route.path), evidence: route.evidence.map((e) => ({ ...e, kind: "source" })), ...(lastChange ? { lastChange } : {}), ...(behind ? { behind } : {}), views: {} };
    for (const role of roles) addView(page, role.name, area && accounts.has(area) && area !== role.name ? { not: { by: "code", for: [area] } } : notLetIn(route.path, role.name) ?? {});
    return page;
  });
  return { version: 2, name: repoName, generatedAt: new Date().toISOString(), source: { root: repoName, app: scan.app ?? scan.webRoot ?? "", frameworks: scan.frameworks ?? [], guessed: scan.guessed ?? false, filesScanned: scan.filesScanned, ...(scan.fileLimit ? { fileLimit: scan.fileLimit } : {}) }, baseUrl: null, ...(scan.base ? { base: scan.base } : {}), out, roles, nodes, edges: [] };
}
