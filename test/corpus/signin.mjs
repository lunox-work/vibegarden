// Tier 2: a real sign-in, with nobody's account. The app's sign-in service
// is a stand-in here (backends/), so its own library holds a session it
// believes for a made-up person, and the harness is the person: in a
// browser context of its own it opens the app's sign-in page and types into
// the app's own form. Then the six tries of the spec, each a row:
//   browser          that context's state offered to take: kept, pages observed
//   window           the sign-in window, headless: the same
//   saved            a second garden on the same output folder: in, with no try
//   ran out          three-minute tokens: once one is up the garden says so
//                    (ran-out), never renews it (the stand-in hears no
//                    refresh from its browser: else renewed), and takes a
//                    fresh one when the person's context offers it
//   signed out       the person signs out, and their page says so (ended):
//                    the copy stops getting in, said (signed-out)
// Each row has a reason from src/signin-reasons.mjs, and why in words.
//   someone else's   signed in as the admin: kept for the admin, not the member
// Only Supabase has a stand-in so far; any other app stays at tier 1.
import { setTimeout as delay } from "node:timers/promises";
import { demoWho } from "../../src/demo/account.mjs";
import { readDemo } from "../../src/demo/read.mjs";
import { createGarden } from "../../src/garden.mjs";
import { NO_LAST_WAYS } from "../../src/signin-ways.mjs";
import { createTake } from "../../src/host/take.mjs";
import { optionalImport } from "../../src/optional.mjs";
import { dropBorrowed, forgetSignins, openSignin } from "../../src/signin.mjs";
import { reasonFromWords } from "../../src/signin-reasons.mjs";
import { supabaseStandIn } from "./backends/supabase.mjs";
import { fenced, SUPABASE_HOST } from "./browser.mjs";
import { heldBy, offer, takeWord } from "./controls.mjs";

export const PASSWORD = "corpus-made-up-password-1";
const RAN_OUT_S = 180;
export const PEOPLE = [{ email: "member@corpus.test", password: PASSWORD, role: null }, { email: "admin@corpus.test", password: PASSWORD, role: "admin" }];

// The stand-in for an app's sign-in service, where there is one:
// { url, route(url), heard, sb, close }, or null
export async function standInFor(entry, read) {
  if (read.cell.library !== "supabase") return null;
  const demo = await readDemo(read.scan.ctx, read.scan.sources).catch(() => null);
  const journeys = ["guest", ...read.read.people];
  const whoFor = demo ? (user) => demoWho(user.role === "admin" && journeys.includes("admin") ? "admin" : journeys.find((j) => j !== "guest" && j !== "admin") ?? "member", journeys, demo.shapes) : null;
  const sb = await supabaseStandIn({ people: PEOPLE, shapes: demo?.shapes ?? null, whoFor });
  return { url: sb.url, route: (url) => (SUPABASE_HOST.test(url.hostname) ? sb.url : null), heard: sb.heard, sb, close: () => sb.close() };
}

const SIGNIN_PATHS = ["/login", "/signin", "/sign-in", "/auth", "/auth/login", "/auth/signin", "/auth/sign-in", "/account/login"];
export const signinPaths = (garden, read) => {
  const landed = [...(garden.pictures?.values() ?? [])].filter((p) => p.role === "guest" && p.landed).map((p) => p.landed);
  const routes = read.scan.routes.map((r) => r.path).filter((p) => /log-?in|sign-?in|auth/i.test(p) && !p.includes(":") && !/callback|confirm|reset|forgot|sign-?up|register/i.test(p));
  return [...new Set([...landed.map((l) => { try { return new URL(l, "http://x").pathname; } catch { return l; } }), ...routes, ...SIGNIN_PATHS])];
};
// Types into the app's own sign-in form, as a person would. Returns the
// path it signed in at, or null
export async function typeIn(page, url, paths, { email, password }, { go = true } = {}) {
  for (const path of paths) {
    if (go) await page.goto(new URL(path, url).href, { waitUntil: "domcontentloaded", timeout: 20000 }).catch(() => {});
    const field = page.locator("input[type=password]:visible").first();
    if (!await field.waitFor({ timeout: 8000 }).then(() => true, () => false)) { if (!go) return null; continue; }
    const user = page.locator("input[type=email]:visible, input[name*=email i]:visible, input[autocomplete=email]:visible, input[autocomplete=username]:visible, input[type=text]:visible").first();
    if (!await user.count()) continue;
    await user.fill(email);
    await field.fill(password);
    await field.press("Enter");
    for (let i = 0; i < 30; i++) {
      await delay(500);
      const held = await page.evaluate(() => Object.keys(localStorage).some((k) => /^sb-.*-auth-token/.test(k))).catch(() => false);
      const cookie = (await page.context().cookies()).some((c) => /^sb-.*-auth-token/.test(c.name));
      if (held || cookie) return path;
    }
    return null;
  }
  return null;
}

// What marks a request as the person's own, for the stand-in
export const PERSON = { "x-corpus-person": "1" };
// Playwright's chromium, its contexts fenced as the garden's are
function fencedChromium(chromium, view, standIn) {
  return new Proxy(chromium, {
    get(target, key) {
      // The window is the person's: what the app sends from it is theirs
      if (key === "launchPersistentContext") return async (dir, options) => fenced(await target.launchPersistentContext(dir, { ...options, extraHTTPHeaders: PERSON }), { elsewhere: view.elsewhere, standIn });
      if (key === "launch") return async (options) => { const browser = await target.launch(options); return new Proxy(browser, { get(b, k) { if (k === "newContext") return async (o) => fenced(await b.newContext({ ...o, extraHTTPHeaders: PERSON }), { elsewhere: view.elsewhere, standIn }); const v = Reflect.get(b, k); return typeof v === "function" ? v.bind(b) : v; } }); };
      const value = Reflect.get(target, key);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}

export async function settled(garden, ms = 120000) {
  await delay(500);
  for (let quiet = 0, end = Date.now() + ms; quiet < 6; await delay(400)) {
    quiet = garden.picturing || !garden.leafed ? 0 : quiet + 1;
    if (Date.now() > end) return false;
  }
  return true;
}
export const observed = (garden, who) => [...(garden.pictures?.values() ?? [])].filter((p) => p.role === who && p.status === "captured").length;
export const roleOf = (garden, who) => garden.graph?.roles.find((r) => r.name === who) ?? null;
// Whether a context's Supabase session has more than two minutes left,
// past the margin at which its client renews it
const freshIn = ({ storage }) => Object.entries(storage).some(([k, v]) => { if (!/^sb-.*-auth-token$/.test(k)) return false; try { return JSON.parse(v).expires_at * 1000 > Date.now() + 120000; } catch { return false; } });
export const retake = async (garden, who) => { garden.retakePages([...(garden.pictures?.keys() ?? [])].filter((k) => garden.pictures.get(k)?.role === who && garden.pictures.get(k)?.status !== "sketch")); garden.retryJourney(who); await settled(garden); };

// The six tries: { tries, garden }, garden being the last one opened (the
// second, from "saved" on), which the caller reads and closes
// snapshot(garden): what the record says of its users, read once a saved
// sign-in got in, before the tries that end it (state)
export async function signinApp({ garden, out, url, dir, entry, stand, view, log, read, snapshot = null }) {
  if (!stand) return { tries: [{ try: "all", ok: null, why: `no stand-in for ${read.cell.library}: stays at tier 1`, reason: "no-stand-in" }], garden: null };
  const tries = [], browser = await view.launch(), member = PEOPLE[0], admin = PEOPLE[1];
  const who = roleOf(garden, "member") ? "member" : garden.graph?.roles.find((r) => r.kind === "account" && r.name !== "guest")?.name;
  if (!who) return { tries: [{ try: "all", ok: null, why: "no signed-in user on the tree", reason: "nothing-behind-a-check" }], garden: null };
  const paths = signinPaths(garden, read);
  // Each try a row, with its reason (src/signin-reasons.mjs) and, where it
  // failed, why in words: its own, else what it got
  const row = async (name, expect, fn) => {
    const t = Date.now();
    let got;
    try { got = await fn(); } catch (error) { got = { ok: false, got: "error", why: String(error.message ?? error).split("\n")[0] }; }
    const why = got.why ?? (got.ok === false ? got.got : null);
    tries.push({ try: name, expect, ...got, why, reason: got.reason ?? (got.ok ? "in" : reasonFromWords(why) ?? reasonFromWords(got.got) ?? "other"), ms: Date.now() - t });
  };
  const person = async () => browser.newContext({ extraHTTPHeaders: PERSON });
  // The sign-in the garden holds for who goes, whatever way it came: the
  // next is offered to a garden that holds none, as the first was
  const forget = async () => { await forgetSignins(dir); await current.signedIn(); await settled(current); };
  let current = garden, second = null, take = createTake({ repo: dir, garden, log }), state = null;
  // An offer the garden had no time for is made again, as the person's
  // page makes it: once the one under way ended and the garden settled
  const answered = async (held) => { let answer = await offer(take, held); for (let i = 0; i < 3 && ["late", "busy"].includes(takeWord(answer)); i++) { await take.checking?.catch(() => {}); await settled(current); answer = await offer(take, held); } return answer; };
  const offered = async (held) => takeWord(await answered(held));
  // Why the last try of who's in the sign-in log didn't get in
  const lastWhy = () => log.view?.()?.tries?.filter((t) => t.who === who && t.way === "browser").at(-1)?.why ?? null;
  let personCtx = await person(), personPage = await personCtx.newPage();

  await row("browser", "kept, and the signed-in pages observed", async () => {
    const at = await typeIn(personPage, url, paths, member);
    if (!at) return { ok: false, got: "no sign-in", why: `no sign-in form took the made-up person at ${paths.slice(0, 4).join(", ")}`, reason: "no-form" };
    const said = takeWord(await offer(take, await heldBy(personCtx, url)));
    await settled(current);
    const n = observed(current, who);
    return { ok: said === "kept" && n > 0, got: `${said}; ${n} page${n === 1 ? "" : "s"} observed`, why: `signed in at ${at}` };
  });

  await row("window", "kept, and the signed-in pages observed", async () => {
    await dropBorrowed(dir, who);
    await current.signedIn();
    const { chromium } = await optionalImport("playwright");
    const aim = current.borrowAim?.(who);
    const done = await openSignin({ repo: dir, app: url, who, path: aim?.paths[0] ?? null, also: aim?.paths.slice(1) ?? [], headless: true, waitMs: 90000, kept: current.keptFrom?.() ?? [], chromium: fencedChromium(chromium, view, stand.route), onPage: (page) => { typeIn(page, url, paths, member).catch(() => {}); } });
    await current.signedIn();
    await settled(current);
    const n = observed(current, who);
    const ok = (done.opens !== false) && n > 0 && roleOf(current, who)?.signin === "ok";
    return { ok, got: `opens ${done.opens}; ${n} pages observed`, why: ok ? null : done.opens === false ? "signed in, but it doesn't get in" : `${n} pages observed; ${roleOf(current, who)?.signin ?? "no user"}` };
  });

  await row("saved", "in, with no try", async () => {
    await garden.close();
    second = createGarden({ repo: dir, app: entry.app ?? null, out, appUrl: url, history: false, launch: view.launch, pictureLimit: 12, lastWays: NO_LAST_WAYS });
    await second.start();
    await settled(second);
    current = second;
    take = createTake({ repo: dir, garden: second, log });
    const r = roleOf(second, who), n = observed(second, who);
    const ok = r?.signin === "ok" && n > 0;
    return { ok, got: `${r?.signin ?? "no user"}; ${n} pages observed`, why: ok ? null : !r ? "no user on the tree" : r.signin === "none" ? "no sign-in saved" : r.signin === "demo" ? "a demo login, not the saved sign-in" : `${n} pages observed with it` };
  });

  // Tokens that last RAN_OUT_S: longer than the margin before expiry at
  // which Supabase's client renews (90 s), so the copy is taken while still
  // good, and the person's own page renews it as it would
  state = await snapshot?.(current).catch(() => null) ?? null;

  await row("ran out", "said to have run out, never renewed by the garden, and a fresh one taken", async () => {
    stand.sb.ttl = RAN_OUT_S;
    await forget();
    await personCtx.close();
    personCtx = await person();
    personPage = await personCtx.newPage();
    const signedAt = Date.now();
    if (!await typeIn(personPage, url, paths, member)) return { ok: false, got: "no sign-in", why: "the person couldn't sign in again", reason: "no-form" };
    const first = await offered(await heldBy(personCtx, url)), refusedWhy = first === "kept" ? null : lastWhy();
    await settled(current);
    const refreshesBefore = stand.sb.gardenRefreshes("browser"), serverBefore = stand.sb.gardenRefreshes("server");
    await delay(Math.max(0, signedAt + RAN_OUT_S * 1000 + 5000 - Date.now()));
    await retake(current, who);
    const after = roleOf(current, who)?.signin, renewed = stand.sb.gardenRefreshes("browser") - refreshesBefore, byServer = stand.sb.gardenRefreshes("server") - serverBefore;
    const said = [...(current.pictures?.values() ?? [])].some((p) => p.role === who && p.renewal) ? "the app asked to renew it" : null;
    stand.sb.ttl = 3600;
    // The person's page renews by itself, as their browser would: until
    // what it holds has more than Supabase's margin left
    await personPage.reload({ waitUntil: "domcontentloaded" }).catch(() => {});
    for (let end = Date.now() + 30000; Date.now() < end && !freshIn(await heldBy(personCtx, url)); ) await delay(1000);
    const again = await offered(await heldBy(personCtx, url));
    await settled(current);
    // ran-out: the garden said it ran out. renewed: the app's own server
    // renewed it from the copy's refresh token, as its client does (the
    // garden can't stop that); one renewed by the garden's browser, which
    // drops every renewal, is a fault
    const reason = first !== "kept" ? reasonFromWords(refusedWhy) ?? "other" : renewed > 0 || (byServer > 0 && after === "ok") ? "renewed" : after !== "ok" ? "ran-out" : "in";
    const why = reason === "ran-out" ? `out once its ${RAN_OUT_S} s were up${said ? `: ${said}` : ""}${byServer ? `; the app's server asked to renew it ${byServer} time${byServer === 1 ? "" : "s"}` : ""}` : reason === "in" ? "still counted in once its time was up"
      : reason === "renewed" ? (renewed > 0 ? "the garden's browser renewed it" : "the app's server renewed it from the copy's refresh token") : `the copy wasn't kept: ${first}${refusedWhy ? ` (${refusedWhy})` : ""}`;
    return { ok: first === "kept" && (reason === "ran-out" || (reason === "renewed" && renewed === 0)) && again === "kept", got: `first ${first}; after it ran out ${after}; garden's browser renewed ${renewed}, the app's server ${byServer}; fresh one ${again}`, why, reason };
  });

  // As the person's own page does: it held a sign-in, holds none now, and
  // says so (ended)
  await row("signed out", "the copy stops getting in, and says so", async () => {
    stand.sb.signOut(member.email);
    await personCtx.clearCookies();
    await personPage.evaluate(() => { for (const k of Object.keys(localStorage)) if (/^sb-.*-auth-token/.test(k)) localStorage.removeItem(k); }).catch(() => {});
    const answer = await offer(take, { ...await heldBy(personCtx, url), ended: true });
    await retake(current, who);
    const r = roleOf(current, who)?.signin ?? "no user", out = answer.body?.signedOut === true;
    return { ok: r !== "ok" && out, got: `${r}; ${out ? "said signed out" : `take: ${takeWord(answer)}`}`, why: out ? "the person's browser holds no sign-in now" : r === "ok" ? "still counted in after the person signed out" : "out, but not said to be signed out", reason: out ? "signed-out" : r === "ok" ? "in" : "other" };
  });

  const boss = current.graph?.roles.find((r) => r.kind === "account" && r.name === "admin");
  if (!boss) tries.push({ try: "someone else's", expect: "kept for the admin", ok: null, got: "skipped", why: "no admin on the tree", reason: "off" });
  else await row("someone else's", "kept for the admin, not the member", async () => {
    const ctx = await person(), page = await ctx.newPage();
    try {
      if (!await typeIn(page, url, paths, admin)) return { ok: false, got: "no sign-in", why: "the admin couldn't sign in", reason: "no-form" };
      const answer = await answered({ ...await heldBy(ctx, url), who: "admin", use: true });
      const ok = answer.body?.took === true && (answer.body.who ?? "admin") === "admin";
      return { ok, got: `${takeWord(answer)} for ${answer.body?.who ?? "nobody"}`, why: ok ? null : answer.body?.is ? `kept for ${answer.body.is}` : `not kept: ${takeWord(answer)}`, ...(ok ? {} : { reason: answer.body?.is ? "someone-else" : undefined }) };
    } finally { await ctx.close().catch(() => {}); }
  });
  await personCtx.close().catch(() => {});
  return { tries, garden: second, state };
}
