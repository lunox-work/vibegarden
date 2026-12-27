// Reads a web app's pages and journeys from its source. Pages come from the
// framework's routing (src/routes); when no framework is recognised, they
// are guessed from route strings and route regexes in the code, each with
// the file and line it came from. Journeys are guessed from the code: guest
// always; member when there is auth code; an account for each area of the
// app named for one (/admin: admin, see areaOf); owner and collaborator as
// contexts (the same account in a different relation to a record) when
// there is ownership or collaboration code
import ts from "typescript";
import { readRoutes } from "./routes/index.mjs";
import { byCodeUnit, lineOf } from "./routes/files.mjs";
import { joinPackages } from "./routes/packages.mjs";
import { fileRoutesIn } from "./routes/code-routers.mjs";
import { notAPage } from "./routes/paths.mjs";
import { readAppBase } from "./app-base.mjs";
// Test sources, generated route trees and runner configs are not app code
import { isSource } from "./source-files.mjs";
import { areaOf } from "./journeys.mjs";
import { guardsOf, journeysOf, readPeople } from "./people.mjs";

// Ownership and collaboration count only as names in the code, never as
// words in text a person reads. A name that says the relation by itself
// counts wherever it is (ownerId, isOwner, collaboratorIds); a bare owner or
// collaborators only where it is compared with someone (`doc.owner ===
// user.id`, `doc.collaborators.includes(me.id)`), since a bare one may only
// hold a name: the owner of a shop, shown on its About page, is no record
// a signed-in person owns
const OWNER_NAME = /^(?:is)?owner(?:s|id|_id|ids)?$/i;
const COLLABORATOR_NAME = /^(?:is)?collaborators?(?:id|_id|ids)?$/i;
const BARE = /^(?:owners?|collaborators?)$/i;
const EQUALS = new Set([ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsEqualsToken, ts.SyntaxKind.EqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsToken]);
const MEMBERSHIP = new Set(["includes", "some", "every", "find", "findIndex", "indexOf", "has", "filter"]);
// Whether the value a name is part of (doc.owner, doc.owner.id, doc.owner!)
// is compared with something, or searched for someone
function compared(node) {
  for (let x = node; ;) {
    const p = x.parent;
    if (!p) return false;
    if (ts.isPropertyAccessExpression(p) && p.expression === x && MEMBERSHIP.has(p.name.text) && ts.isCallExpression(p.parent) && p.parent.expression === p) return true;
    if (ts.isPropertyAccessExpression(p) || ts.isElementAccessExpression(p) || ts.isNonNullExpression(p) || ts.isParenthesizedExpression(p)) { x = p; continue; }
    return ts.isBinaryExpression(p) && EQUALS.has(p.operatorToken.kind);
  }
}

function routeFromRegex(raw) {
  if (!raw.startsWith("/^\\/")) return null;
  let body = raw.slice(1, raw.lastIndexOf("/"));
  body = body.replace(/^\^/, "").replace(/\$$/, "").replace(/\\\//g, "/");
  body = body.replace(/\(\[\^\/]\+\)/g, ":id").replace(/\(\.\*\)/g, ":path");
  return /^\/[\w/:.-]+$/.test(body) ? body : null;
}

function routeValue(value) {
  if (!value.startsWith("/") || value.startsWith("//") || value.length > 140 || /\s/.test(value) || notAPage(value)) return null;
  if (/^\/(?:api|brand|assets|images|fonts)(?:\/|$)/.test(value)) return null;
  if (value.includes("${")) return null;
  const path = value.split(/[?#]/)[0].replace(/\/+$/, "") || "/";
  // A hidden folder (/.well-known/…, /.lovable/…) is never a page
  return /^\/[\w/.:%-]*$/.test(path) && !path.split("/").some((p) => p.startsWith(".")) ? path : null;
}

// The fallback: any string or regex in app code that looks like a page
// address, plus TanStack file routes. Read from the first of the usual
// source folders
async function guessRoutes(ctx, sources, prefix) {
  const base = ["apps/web/src", "src", "app", "pages"].find((dir) => sources.some((f) => f.startsWith(`${dir}/`)));
  const files = base ? sources.filter((f) => f.startsWith(`${base}/`)) : sources;
  const routes = new Map();
  const add = (path, evidence) => {
    const entry = routes.get(path) ?? { path, evidence: [], files: [] };
    if (!entry.evidence.some((e) => e.file === evidence.file && e.line === evidence.line)) entry.evidence.push(evidence);
    routes.set(path, entry);
  };
  for (const file of files) {
    // Relative API fragments in a client helper are endpoints, not screens.
    if (/\/(?:api|client)\.[cm]?[jt]sx?$/.test(file)) continue;
    const source = await ctx.parse(file);
    if (!source) continue;
    const rel = prefix + file;
    for (const r of await fileRoutesIn(file, source)) add(r.path, { file: rel, line: r.line, kind: "file-route" });
    (function visit(node) {
      if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && /^(?:create(?:Lazy)?FileRoute|getRouteApi)$/.test(node.expression.text)) return;
      const route = ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) ? routeValue(node.text) :
        node.kind === ts.SyntaxKind.RegularExpressionLiteral ? routeFromRegex(node.getText(source)) : null;
      if (route) add(route, { file: rel, line: lineOf(source, node), kind: node.kind === ts.SyntaxKind.RegularExpressionLiteral ? "regex" : "route-string" });
      ts.forEachChild(node, visit);
    })(source);
  }
  return { routes: [...routes.values()], read: files.length };
}

const GENERATED_BANNER = /^\s*\/\/ This file is automatically generated/;
// A sign-in library asked who is here, or an app's own code sending a
// visitor to sign in
const SIGNIN_CODE = /\.auth\.(?:getUser|getSession|getClaims|signIn\w*|onAuthStateChange)\b|from\s*["'](?:next-auth|@auth\/|@clerk\/|better-auth|firebase\/auth|@auth0\/|@workos-inc\/|@kinde-oss\/|iron-session)|<Navigate\b[^>]{0,120}["'`/](?:log-?in|sign-?in)\b|\bredirect\([^\n;]{0,80}?\/?(?:log-?in|sign-?in)/i;
// Journeys from names in the code. Only files that mention an owner or a
// collaborator are parsed, so the guess stays cheap on a large app
async function guessRoles(ctx, sources, prefix, areas = false) {
  const evidence = { guest: [], member: [], owner: [], collaborator: [] }, library = [];
  for (const file of sources) {
    const content = await ctx.read(file);
    if (!content) continue;
    // A builder's generated scaffold (Lovable Cloud's Supabase middleware,
    // in every Cloud project) is no sign-in of the app's own
    if (GENERATED_BANNER.test(content)) { /* no sign-in evidence */ }
    else if (/useSession|signInWithGoogle|storageState|authClient/.test(content)) evidence.member.push({ file: prefix + file, line: 1, kind: "auth-code" });
    else { const m = SIGNIN_CODE.exec(content); if (m) library.push({ file: prefix + file, line: content.slice(0, m.index).split("\n").length, kind: "auth-code" }); }
    if (!/owner|collaborator/i.test(content)) continue;
    const source = await ctx.parse(file), named = { owner: false, collaborator: false };
    (function visit(node) {
      if (ts.isIdentifier(node) && (!BARE.test(node.text) || compared(node))) {
        const [role, kind] = OWNER_NAME.test(node.text) ? ["owner", "ownership-code"] : COLLABORATOR_NAME.test(node.text) ? ["collaborator", "collaboration-code"] : [];
        if (role && !named[role]) { named[role] = true; evidence[role].push({ file: prefix + file, line: lineOf(source, node), kind }); }
      }
      ts.forEachChild(node, visit);
    })(source);
  }
  const roles = [{ name: "guest", kind: "account", evidence: evidence.guest }];
  // In an app with an area of its own for an account (/admin), the library
  // may sign in nobody else: Member then waits for a visitor the browser
  // sees stopped somewhere else (build in garden.mjs)
  if (!evidence.member.length && !areas) evidence.member = library;
  if (evidence.member.length) roles.push({ name: "member", kind: "account", evidence: evidence.member.slice(0, 4) });
  if (evidence.owner.length) roles.push({ name: "owner", kind: "context", evidence: evidence.owner.slice(0, 4) });
  if (evidence.collaborator.length) roles.push({ name: "collaborator", kind: "context", evidence: evidence.collaborator.slice(0, 4) });
  return roles;
}

export async function scanRepository(repo, { app = null, readdir, limit, laid } = {}) {
  const found = await readRoutes(repo, { app, readdir, limit, laid });
  const prefix = found.app ? `${found.app}/` : "";
  const sources = found.files.filter(isSource);
  let routes = found.routes, guessed = false;
  if (!routes.length) { routes = (await guessRoutes(found.ctx, sources, prefix)).routes; guessed = true; }
  // A file that is no page (a service worker's /sw.js, /sitemap.xml made
  // by a route of its own) is never one to picture or judge a sign-in by
  routes = routes.filter((r) => !notAPage(r.path));
  if (!routes.some((r) => r.path === "/")) routes.push({ path: "/", evidence: [], files: [] });
  routes.sort((a, b) => byCodeUnit(a.path, b.path));
  // An account per area, after the accounts and before the contexts
  const areas = new Map();
  for (const r of routes) { const name = areaOf(r.path); if (name && !areas.has(name)) areas.set(name, r); }
  const roles = await guessRoles(found.ctx, sources, prefix, areas.size > 0);
  // The kinds of people the code tells apart (src/people.mjs), each an
  // account. Where everyone who signs in is one of them, none is Member
  const people = await readPeople(found.ctx, sources, prefix), told = journeysOf(people);
  if (told.kinds && roles[1]?.name === "member") roles.splice(1, 1);
  // A plain user among the roles it names is Member, whatever else it has
  if (told.ordinary && roles[1]?.name !== "member") roles.splice(1, 0, { name: "member", kind: "account", evidence: told.ordinary.slice(0, 4) });
  const last = () => roles.filter((r) => r.kind === "account").length;
  roles.splice(last(), 0, ...told.accounts.filter((a) => !areas.has(a.name)).map((a) => ({ ...a, kind: "account" })));
  const at = last();
  roles.splice(at, 0, ...[...areas].filter(([name]) => !roles.some((r) => r.name === name)).map(([name, r]) => ({ name, kind: "account", evidence: r.evidence.slice(0, 1).map((e) => ({ ...e, kind: "account-area" })) })));
  for (const role of roles) if (role.kind === "account" && role.name !== "guest") role.fields ??= areas.has(role.name) ? told.accounts.find((a) => a.name === role.name)?.fields ?? told.area(role.name) : told.member;
  // Where the app's pages are served (src/app-base.mjs): its routes stay as
  // it names them
  const base = await readAppBase(found.ctx, sources);
  const scan = { app: found.app, webRoot: found.app, frameworks: found.frameworks, guessed, filesScanned: sources.length, ...(found.fileLimit ? { fileLimit: found.fileLimit } : {}), ...(base ? { base } : {}), routes, redirects: found.redirects, roles };
  Object.defineProperty(scan, "people", { value: people, enumerable: false });
  // Whom each page's code lets in (src/people.mjs), for whose page it is
  Object.defineProperty(scan, "guards", { value: await guardsOf(found.ctx, routes, prefix), enumerable: false });
  // The packages beside it that it takes in: read after the pages and the
  // people, which come from the app's folder alone
  await joinPackages(found.ctx, { repo, app: found.app, laid });
  // The app's files and parse cache, for reading its tests next; never saved
  Object.defineProperty(scan, "ctx", { value: found.ctx, enumerable: false });
  // Its own source files, for a demo login (src/demo/read.mjs)
  Object.defineProperty(scan, "sources", { value: sources, enumerable: false });
  return scan;
}
