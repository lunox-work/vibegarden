// Tier 2: a real sign-in, with nobody's account. The app's sign-in service
// is a stand-in here (backends/), so its own library holds a session it
// believes for a made-up person, and the harness is the person: in a
// browser context of its own it opens the app's sign-in page and types into
// the app's own form. Then the six tries of the spec, each a row:
//   browser          that context's state offered to take: kept, pages observed
//   window           the sign-in window, headless: the same
//   saved            a second garden on the same output folder: in, with no try
//   ran out          30-second tokens: after a minute the garden says so, never
//                    renews (the stand-in hears no refresh from its browser),
//                    and takes a fresh one when the person's context offers it
//   signed out       the person signs out: the copy stops getting in
//   someone else's   signed in as the admin: kept for the admin, not the member
// Only Supabase has a stand-in so far; any other app stays at tier 1.
import { setTimeout as delay } from "node:timers/promises";
import { demoWho } from "../../src/demo/account.mjs";
import { readDemo } from "../../src/demo/read.mjs";
import { createGarden } from "../../src/garden.mjs";
import { createTake } from "../../src/host/take.mjs";
import { optionalImport } from "../../src/optional.mjs";
import { dropBorrowed, forgetSignins, openSignin } from "../../src/signin.mjs";
import { supabaseStandIn } from "./backends/supabase.mjs";
import { fenced, SUPABASE_HOST } from "./browser.mjs";
import { heldBy, offer, takeWord } from "./controls.mjs";

export const PASSWORD = "corpus-made-up-password-1";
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
const signinPaths = (garden, read) => {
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
const PERSON = { "x-corpus-person": "1" };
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

async function settled(garden, ms = 120000) {
  await delay(500);
  for (let quiet = 0, end = Date.now() + ms; quiet < 6; await delay(400)) {
    quiet = garden.picturing || !garden.leafed ? 0 : quiet + 1;
    if (Date.now() > end) return false;
  }
  return true;
}
const observed = (garden, who) => [...(garden.pictures?.values() ?? [])].filter((p) => p.role === who && p.status === "captured").length;
const roleOf = (garden, who) => garden.graph?.roles.find((r) => r.name === who) ?? null;
const retake = async (garden, who) => { garden.retakePages([...(garden.pictures?.keys() ?? [])].filter((k) => garden.pictures.get(k)?.role === who && garden.pictures.get(k)?.status !== "sketch")); garden.retryJourney(who); await settled(garden); };

// The six tries: { tries, garden }, garden being the last one opened (the
// second, from "saved" on), which the caller reads and closes
export async function signinApp({ garden, out, url, dir, entry, stand, view, log, read }) {
  if (!stand) return { tries: [{ try: "all", ok: null, why: `no stand-in for ${read.cell.library}: stays at tier 1` }], garden: null };
  const tries = [], browser = await view.launch(), member = PEOPLE[0], admin = PEOPLE[1];
  const who = roleOf(garden, "member") ? "member" : garden.graph?.roles.find((r) => r.kind === "account" && r.name !== "guest")?.name;
  if (!who) return { tries: [{ try: "all", ok: null, why: "no signed-in user on the tree" }], garden: null };
  const paths = signinPaths(garden, read);
  const row = async (name, expect, fn) => {
    const t = Date.now();
    try { const got = await fn(); tries.push({ try: name, expect, ...got, ms: Date.now() - t }); } catch (error) { tries.push({ try: name, expect, ok: false, got: "error", why: String(error.message ?? error).split("\n")[0], ms: Date.now() - t }); }
  };
  const person = async () => browser.newContext({ extraHTTPHeaders: PERSON });
  // The sign-in the garden holds for who goes, whatever way it came: the
  // next is offered to a garden that holds none, as the first was
  const forget = async () => { await forgetSignins(dir); await current.signedIn(); await settled(current); };
  let current = garden, second = null, take = createTake({ repo: dir, garden, log });
  let personCtx = await person(), personPage = await personCtx.newPage();

  await row("browser", "kept, and the signed-in pages observed", async () => {
    const at = await typeIn(personPage, url, paths, member);
    if (!at) return { ok: false, got: "no sign-in", why: `no sign-in form took the made-up person at ${paths.slice(0, 4).join(", ")}` };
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
    return { ok: (done.opens !== false) && n > 0 && roleOf(current, who)?.signin === "ok", got: `opens ${done.opens}; ${n} pages observed`, why: null };
  });

  await row("saved", "in, with no try", async () => {
    await garden.close();
    second = createGarden({ repo: dir, app: entry.app ?? null, out, appUrl: url, history: false, launch: view.launch, pictureLimit: 12 });
    await second.start();
    await settled(second);
    current = second;
    take = createTake({ repo: dir, garden: second, log });
    const r = roleOf(second, who), n = observed(second, who);
    return { ok: r?.signin === "ok" && n > 0, got: `${r?.signin ?? "no user"}; ${n} pages observed`, why: null };
  });

  await row("ran out", "said to have run out, never renewed by the garden, and a fresh one taken", async () => {
    stand.sb.ttl = 30;
    await forget();
    await personCtx.close();
    personCtx = await person();
    personPage = await personCtx.newPage();
    if (!await typeIn(personPage, url, paths, member)) return { ok: false, got: "no sign-in", why: "the person couldn't sign in again" };
    const first = takeWord(await offer(take, { ...await heldBy(personCtx, url) }));
    await settled(current);
    const refreshesBefore = stand.sb.gardenRefreshes();
    await delay(65000);
    await retake(current, who);
    const out = roleOf(current, who)?.signin, renewed = stand.sb.gardenRefreshes() - refreshesBefore;
    stand.sb.ttl = 3600;
    // The person's page renews by itself, as their browser would
    await personPage.reload({ waitUntil: "domcontentloaded" }).catch(() => {});
    await delay(5000);
    const again = takeWord(await offer(take, await heldBy(personCtx, url)));
    await settled(current);
    return { ok: first === "kept" && out !== "ok" && renewed === 0 && again === "kept", got: `first ${first}; after a minute ${out}; garden refreshes ${renewed}; fresh one ${again}`, why: null };
  });

  await row("signed out", "the copy stops getting in, and says so", async () => {
    stand.sb.signOut(member.email);
    await personCtx.clearCookies();
    await personPage.evaluate(() => localStorage.clear()).catch(() => {});
    await retake(current, who);
    const r = roleOf(current, who)?.signin;
    return { ok: r !== "ok", got: r ?? "no user", why: null };
  });

  const boss = current.graph?.roles.find((r) => r.kind === "account" && r.name === "admin");
  if (!boss) tries.push({ try: "someone else's", expect: "kept for the admin", ok: null, got: "skipped", why: "no admin on the tree" });
  else await row("someone else's", "kept for the admin, not the member", async () => {
    const ctx = await person(), page = await ctx.newPage();
    try {
      if (!await typeIn(page, url, paths, admin)) return { ok: false, got: "no sign-in", why: "the admin couldn't sign in" };
      const answer = await offer(take, { ...await heldBy(ctx, url), who: "admin", use: true });
      return { ok: answer.body?.took === true && (answer.body.who ?? "admin") === "admin", got: `${takeWord(answer)} for ${answer.body?.who ?? "nobody"}`, why: null };
    } finally { await ctx.close().catch(() => {}); }
  });
  await personCtx.close().catch(() => {});
  return { tries, garden: second };
}
