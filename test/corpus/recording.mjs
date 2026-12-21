// A measurement beside tier 2, never part of the garden: does a signed-in page
// open when every request it makes is answered from a recording made while
// it was open with the person's session, with no live backend?
//   npm run corpus -- signin <id…> --recording
// The person (the harness, as in signin.mjs) signs in; the page a visitor is
// stopped at is opened once with that session while a context records every
// response (Playwright's routeFromHAR, update), then opened again in fresh
// contexts holding the same storage state with every request answered from
// the recording and anything unmatched aborted and counted:
//   straight away / with the clock two hours on (the access token past its end)
//   whole / with no refresh token anywhere (src/no-refresh.mjs, and the
//   recording's bodies and cookies)
// Each is judged by the rule the pictures use (stoppedOn), as opensWith in
// src/signin.mjs does: in, or out and why. Nothing here is a picture the
// garden keeps, marks observed, or changes a journey's sign-in for.
// What a recording carries that is a token or session is listed by endpoint,
// method and field name: never a value. Files are 0600 in a 0700 folder,
// removed afterwards.
// Not part of the product: no step or setting for the person.
import { createHash } from "node:crypto";
import { chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { dropRenewals } from "../../src/guard.mjs";
import { pageHref } from "../../src/app-base.mjs";
import { REFRESH_NAME, withoutRefresh } from "../../src/no-refresh.mjs";
import { look, snapshot, stillWaiting, stoppedOn, SESSION_WAIT_MS } from "../../src/screen.mjs";
import { elsewhere, sessionNamed } from "../../src/signin-words.mjs";
import { PEOPLE, PERSON, roleOf, settled, signInAs } from "./signin.mjs";
import { linksOnHome, signinPaths } from "./forms.mjs";

const TWO_HOURS = 2 * 60 * 60 * 1000;
const TOKENISH = /token|session|jwt|cookie|credential|secret|apikey|api_key|authorization|bearer/i;
const nameOnly = (url) => { try { const u = new URL(url); return `${u.host}${u.pathname}`; } catch { return String(url).split("?")[0]; } };

// An address with what changes from one record to the next put as a word:
// numbers, UUIDs, long hex, a JWT
export const normal = (path) => path.split("/").map((seg) => (/^eyJ[\w-]+\.[\w-]+\.[\w-]*$/.test(seg) ? "{token}" : /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(seg) ? "{id}" : /^\d+$/.test(seg) ? "{id}" : /^[0-9a-f]{20,}$/i.test(seg) || /^[\w-]{28,}$/.test(seg) ? "{id}" : seg)).join("/");

// The field names in a JSON body that look like a token or a session, by their
// path (session.refresh_token): names only
function fieldsOf(value, prefix = "", out = new Set(), depth = 0) {
  if (!value || typeof value !== "object" || depth > 6) return out;
  for (const [key, v] of Object.entries(value)) {
    const at = prefix ? `${prefix}.${key}` : key;
    if (TOKENISH.test(key) && v !== null && v !== "" && typeof v !== "object") out.add(at);
    else if (typeof v === "object") fieldsOf(v, at, out, depth + 1);
  }
  return out;
}
const jsonOf = (text) => { try { return JSON.parse(text); } catch { return null; } };
const header = (list, name) => (list ?? []).filter((h) => h.name.toLowerCase() === name);

// What a recording carries that is a token or session, and what it repeats
export function readRecording(har) {
  const carry = [], groups = new Map();
  for (const entry of har.log.entries) {
    const { request: rq, response: rs } = entry, url = (() => { try { return new URL(rq.url); } catch { return null; } })();
    if (!url) continue;
    const where = [];
    for (const h of rq.headers ?? []) if (/^(?:authorization|apikey|x-.*token.*)$/i.test(h.name)) where.push(`request header ${h.name.toLowerCase()}`);
    const cookies = (rq.cookies ?? []).map((c) => c.name).filter((n) => sessionNamed(n));
    if (cookies.length) where.push(`request cookies ${cookies.join(", ")}`);
    for (const [k] of url.searchParams) if (TOKENISH.test(k)) where.push(`query ${k}`);
    for (const f of fieldsOf(jsonOf(rq.postData?.text ?? ""))) where.push(`request body ${f}`);
    for (const h of header(rs.headers, "set-cookie")) where.push(`response set-cookie ${h.value.split("=")[0]}`);
    const text = rs.content?.text ?? "";
    const body = rs.content?.encoding === "base64" ? null : jsonOf(text);
    for (const f of fieldsOf(body)) where.push(`response body ${f}`);
    if (where.length) carry.push({ method: rq.method, path: `${url.host}${normal(url.pathname)}`, status: rs.status, where: [...new Set(where)] });
    const key = `${rq.method} ${url.host}${normal(url.pathname)}`;
    const group = groups.get(key) ?? { n: 0, answers: new Set(), queries: new Set(), names: new Set() };
    group.n++;
    group.queries.add(url.search);
    for (const [k] of url.searchParams) group.names.add(k);
    group.answers.add(createHash("sha1").update(`${rs.status}|${text}`).digest("hex").slice(0, 8));
    groups.set(key, group);
  }
  const repeats = [...groups].filter(([, g]) => g.n > 1).map(([key, g]) => ({ key, n: g.n, answers: g.answers.size }));
  // The same method and path asked with different queries: matching by the path alone would give one answer to them all
  const queryVariants = [...groups].filter(([, g]) => g.queries.size > 1).map(([key, g]) => ({ key, queries: g.queries.size, names: [...g.names].sort() }));
  const ids = [...groups.keys()].filter((k) => /\{(?:id|token)\}/.test(k));
  // Which of the carriers merge into one endpoint
  const merged = new Map();
  for (const c of carry) { const k = `${c.method} ${c.path} ${c.status}`; const m = merged.get(k) ?? { ...c, n: 0, where: new Set() }; m.n++; c.where.forEach((w) => m.where.add(w)); merged.set(k, m); }
  return { entries: har.log.entries.length, carry: [...merged.values()].map((m) => ({ ...m, where: [...m.where].sort() })), repeats, repeatsDiffering: repeats.filter((r) => r.answers > 1), queryVariants, ids };
}

// The recording with no refresh token and nothing that renews: a renewal's own
// entry dropped; a refresh field in a JSON body, or a refresh-token cookie
// (src/no-refresh.mjs's REFRESH_NAME), emptied; a session cookie set by a
// response dropped; the request headers that carry the access token or a
// key (authorization, apikey, cookie) taken off. Counts of what was done, never what it held
export function strippedRecording(har) {
  const done = { renewals: 0, fields: 0, cookies: 0, headers: 0 };
  const blank = (value) => {
    if (!value || typeof value !== "object") return value;
    for (const [k, v] of Object.entries(value)) {
      if (REFRESH_NAME.test(k) && typeof v === "string" && v) { value[k] = ""; done.fields++; } else if (typeof v === "object") blank(v);
    }
    return value;
  };
  const entries = [];
  for (const entry of har.log.entries) {
    const rq = entry.request;
    if (rq.method === "POST" && (/[?&]grant_type=refresh_token\b/.test(rq.url) || /grant_type=refresh_token|"grant_type"\s*:\s*"refresh_token"/.test(rq.postData?.text ?? ""))) { done.renewals++; continue; }
    // The access token and the key the app's own requests carried: matching never reads them
    const heads = (rq.headers ?? []).filter((h) => !(/^(?:authorization|apikey|cookie|x-.*(?:token|key).*)$/i.test(h.name) && ++done.headers));
    rq.headers = heads;
    rq.cookies = [];
    const rs = entry.response, body = rs.content?.encoding === "base64" ? null : jsonOf(rs.content?.text ?? "");
    if (body && typeof body === "object") { const before = done.fields; blank(body); if (done.fields !== before) rs.content.text = JSON.stringify(body); }
    const kept = (rs.headers ?? []).filter((h) => !(h.name.toLowerCase() === "set-cookie" && sessionNamed(h.value.split("=")[0]) && ++done.cookies));
    rs.headers = kept;
    rs.cookies = (rs.cookies ?? []).filter((c) => !sessionNamed(c.name));
    entries.push(entry);
  }
  return { har: { log: { ...har.log, entries } }, done };
}

// One try of a page in a context: in, or out and why (opensWith's judgement)
async function judge(page, href, { base, seen }) {
  await page.goto(href, { waitUntil: "domcontentloaded", timeout: 20000 }).catch(() => {});
  await page.waitForLoadState("networkidle", { timeout: 3000 }).catch(() => {});
  let s = await snapshot(page, base), screen = await look(page, s);
  for (const end = Date.now() + SESSION_WAIT_MS; stillWaiting(screen) && !elsewhere(s.url, href) && Date.now() < end;) {
    await new Promise((done) => setTimeout(done, 400));
    s = await snapshot(page, base);
    screen = await look(page, s);
  }
  const form = await page.locator("input[type=password]:visible").count().then((n) => n > 0, () => false);
  const wanted = new URL(href).pathname.replace(/\/+$/, "") || "/", at = new URL(s.url).pathname.replace(/\/+$/, "") || "/";
  // What the page said, for a failure: the made-up person's own words, a few
  const shown = (s.heading || s.text || "").slice(0, 80);
  if (elsewhere(s.url, href)) return { in: false, why: `sent to another site` };
  if (at !== wanted) return { in: false, why: `sent to ${at}` };
  const stopped = stoppedOn(s, screen, s.path) ?? (form ? "asked to sign in on the page" : null);
  if (stopped) return { in: false, why: stopped, shown };
  if (stillWaiting(screen)) return { in: false, why: "still waiting", shown };
  if (seen && seen === s.key) return { in: false, why: "the same screen as a visitor's" };
  return { in: true, why: null };
}

async function attempt(browser, state, href, { har, mode, base, seen, clock = false, dropped = [] }) {
  const context = await browser.newContext({ storageState: state, extraHTTPHeaders: PERSON });
  const failed = [];
  try {
    if (clock) await context.clock.install({ time: new Date(Date.now() + TWO_HOURS) });
    await dropRenewals(context, { dropped });
    if (mode === "record") await context.routeFromHAR(har, { update: true, updateContent: "embed", updateMode: "full" });
    else if (mode === "replay") await context.routeFromHAR(har, { notFound: "abort" });
    const page = await context.newPage();
    const said = [];
    page.on("pageerror", (e) => said.push(String(e.message).split("\n")[0].slice(0, 120)));
    page.on("console", (m) => { if (m.type() === "error") said.push(m.text().split("\n")[0].slice(0, 120)); });
    page.on("requestfailed", (r) => { if (!/^(?:data|blob):/.test(r.url())) failed.push(nameOnly(r.url())); });
    const verdict = await judge(page, href, { base, seen });
    return { ...verdict, ...(verdict.in ? {} : { errors: [...new Set(said)].slice(0, 3) }), unmatched: [...new Set(failed)].length, unmatchedNames: [...new Set(failed)].slice(0, 12), renewalsDropped: dropped.length };
  } finally {
    // The recording is written when its context closes
    await context.close().catch(() => {});
  }
}

export async function recordingApp({ garden, url, dir, entry, stand, view, read }) {
  if (!stand || stand.unavailable) return { tries: [{ try: "recording", ok: null, why: "no stand-in", reason: "no-stand-in" }], garden: null };
  if (stand.kinds.providerOnly) return { tries: [{ try: "recording", ok: null, why: "provider only", reason: "no-form" }], garden: null };
  stand.siteUrl = url;
  if (stand.sb) stand.sb.siteUrl = url;
  const browser = await view.launch(), base = read?.scan?.base ?? "";
  // The person who has pages behind a check: Member, else whoever the garden
  // has a judged page for
  const who = ["member", "admin"].find((name) => roleOf(garden, name) && garden.borrowAim?.(name)) ?? null;
  if (!who) return { tries: [{ try: "recording", ok: null, why: "no page a visitor is stopped at, for anyone", reason: "nothing-behind-a-check" }], garden: null };
  const aim = garden.borrowAim(who), person = who === "admin" ? PEOPLE[1] : PEOPLE[0];
  const personCtx = await browser.newContext({ extraHTTPHeaders: PERSON }), page = await personCtx.newPage();
  const folder = await mkdtemp(join(tmpdir(), "vibegarden-recording-"));
  const file = join(folder, "page.har");
  try {
    const paths = signinPaths(garden, read, await linksOnHome(page, url, { base }).catch(() => []));
    const got = await signInAs(page, url, stand, person, { garden, read, paths });
    if (!got.at) return { tries: [{ try: "recording", ok: null, why: got.why ?? "the made-up person couldn't sign in", reason: got.reason ?? "no-form" }], garden: null };
    const state = await personCtx.storageState({ indexedDB: true });
    // The first page of the check's own that opens live with this session
    let href = null, seen = null;
    const result = { who, path: "(a page behind a check)", pages: aim.paths.length, live: null, livePaths: [] };
    for (const path of aim.paths.slice(0, 4)) {
      const h = new URL(pageHref(path, url, base), url).href, s = aim.seen?.[path] ?? null;
      const tried = await attempt(browser, state, h, { mode: "live", base, seen: s });
      result.livePaths.push({ in: tried.in, why: tried.why });
      if (!href || tried.in) { href = h; seen = s; result.live = tried; }
      if (tried.in) break;
    }
    // Recorded with every renewal dropped, as the garden's own browsers do
    const recorded = await attempt(browser, state, href, { har: file, mode: "record", base, seen });
    result.record = recorded;
    await chmod(file, 0o600).catch(() => {});
    await chmod(folder, 0o700).catch(() => {});
    const har = jsonOf(await readFile(file, "utf8"));
    if (!har) return { tries: [], garden: null, recording: { ...result, error: "no recording was written" } };
    result.read = readRecording(har);
    // The same recording with no refresh token, and the storage state with none either
    const stripped = strippedRecording(JSON.parse(JSON.stringify(har)));
    const fileStripped = join(folder, "page-stripped.har");
    await writeFile(fileStripped, JSON.stringify(stripped.har), { mode: 0o600 });
    const { state: bare, dropped: bareDropped } = withoutRefresh(JSON.parse(JSON.stringify(state)));
    result.refreshHeldIn = bareDropped;
    result.stripped = stripped.done;
    // What the garden's own rule makes of the same clock: a copy past its end is judged out by the garden
    result.replay = {
      now: await attempt(browser, state, href, { har: file, mode: "replay", base, seen }),
      later: await attempt(browser, state, href, { har: file, mode: "replay", base, seen, clock: true }),
      nowBare: await attempt(browser, bare, href, { har: fileStripped, mode: "replay", base, seen }),
      laterBare: await attempt(browser, bare, href, { har: fileStripped, mode: "replay", base, seen, clock: true }),
    };
    // The same state with no refresh token, live: what the page does with the session a copy holds
    result.liveBare = await attempt(browser, bare, href, { mode: "live", base, seen });
    // The same page without a recording, the clock two hours on: what the
    // library's own check does with a token past its end
    result.liveLater = await attempt(browser, bare, href, { mode: "live", base, seen, clock: true });
    // Nothing renewed from the garden's side while the stand-in listened
    result.gardenRefreshes = { browser: stand.gardenRefreshes?.("browser") ?? null, server: stand.gardenRefreshes?.("server") ?? null };
    return { tries: [], garden: null, recording: result };
  } finally {
    await personCtx.close().catch(() => {});
    await rm(folder, { recursive: true, force: true }).catch(() => {});
  }
}
