// Tier 2: a real sign-in, with nobody's account. The app's sign-in service
// is a stand-in here (backends/), so its own library holds a session it
// believes for a made-up person, and the harness is the person: in a
// browser context of its own it opens the app's sign-in page and types into
// the app's own form (forms.mjs). Then the six tries of the spec, each a row:
//   browser          that context's state offered to take: kept, pages observed
//   window           the sign-in window, headless: the same
//   saved            a second garden on the same output folder: in, with no try
//   ran out          three-minute tokens: once one is up the garden says so
//                    (ran-out), never renews it (the stand-in hears no
//                    refresh from its browser: else renewed), and takes a
//                    fresh one when the person's context offers it
//   signed out       the person signs out, and their page says so (ended):
//                    the copy stops getting in, said (signed-out)
//   someone else's   signed in as the admin: kept for the admin, not the member
// Each row has a reason from src/signin-reasons.mjs, and why in words.
//
// The stand-ins, by the app's sign-in library:
//   supabase     backends/supabase.mjs: a password, or a link by mail
//   firebase     the Firebase Auth emulator (backends/firebase.mjs), the
//                made-up people made in it
//   authjs       the app's own server on the copy's kind of database
//   better-auth  (backends/password.mjs), the person signing up first
// Every one has the mailbox (mailbox.mjs) for a link. An app that signs in
// through another provider alone (Google, GitHub) has no form a made-up
// person can use: no-form, "provider only". Any other library stays at
// tier 1. Where a stand-in can't make a session run out sooner (Auth.js,
// Better Auth: the app's own settings say how long one lasts) or a made-up
// person an admin, that try is skipped, and said.
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { demoWho } from "../../src/demo/account.mjs";
import { settingsOf } from "../../src/demo/copy.mjs";
import { readDemo } from "../../src/demo/read.mjs";
import { createGarden } from "../../src/garden.mjs";
import { NO_LAST_WAYS } from "../../src/signin-ways.mjs";
import { createTake } from "../../src/host/take.mjs";
import { copyEnds } from "../../src/no-refresh.mjs";
import { optionalImport } from "../../src/optional.mjs";
import { dropBorrowed, forgetSignins, openSignin } from "../../src/signin.mjs";
import { reasonFromWords } from "../../src/signin-reasons.mjs";
import { FIREBASE_PROJECT, firebaseEnv, firebaseSignin, firebaseStandIn, firebaseWrite, startEmulator } from "./backends/firebase.mjs";
import { providerOnlyWhy, readKinds } from "./backends/kinds.mjs";
import { basePathOf, passwordStandIn, signOutByApi, signUpByApi } from "./backends/password.mjs";
import { supabaseStandIn } from "./backends/supabase.mjs";
import { fenced, SUPABASE_HOST } from "./browser.mjs";
import { heldBy, offer, takeWord } from "./controls.mjs";
import { firebaseTools } from "./fetch.mjs";
import { heldFor, linksOnHome, signinPaths, signupPaths, typeIn, typeMagic, typeUp } from "./forms.mjs";
import { MAIL_FETCH, mailbox } from "./mailbox.mjs";

export { signinPaths, typeIn };
export const PASSWORD = "corpus-made-up-password-1";
const RAN_OUT_S = 180;
export const PEOPLE = [{ email: "member@corpus.test", password: PASSWORD, role: null }, { email: "admin@corpus.test", password: PASSWORD, role: "admin" }];
export const STAND_INS = ["supabase", "firebase", "authjs", "better-auth"];

// The stand-in's token life, read and set through: Object.assign would copy
// a getter's value once and drop its setter, so the ran-out try's shorter
// tokens never reached the stand-in
const ttlOf = (stand, from) => Object.defineProperty(stand, "ttl", { get: () => from.ttl, set: (s) => { from.ttl = s; }, enumerable: true, configurable: true });

// The stand-in for an app's sign-in service, where there is one, or null:
//   { kind, kinds, url, route(url), answers, env, heard, held(context),
//     ttl (where it can make a session run out sooner), signOut(email,
//     context, url), gardenRefreshes(from), admins, needsAccount, signUp,
//     isSignin(h), isWrite(h), mailbox, said, unavailable, close }
// appDir: the app's folder (a database is made from its code), root: the
// corpus's folder (the emulator's cache), database: the app has one of the
// copy's kind already (its dev script's own, database.mjs), log: what is
// said on the way
export async function standInFor(entry, read, { appDir = null, root = null, database = false, log = () => {} } = {}) {
  const kind = read.cell.library;
  if (!STAND_INS.includes(kind)) return null;
  const scan = read.scan, kinds = await readKinds(scan), { names } = await settingsOf(scan.ctx, scan.sources);
  const home = await mkdtemp(join(tmpdir(), "vibegarden-corpus-stand-in-"));
  const box = await mailbox();
  // Mail the app's own server sends comes here, by its settings, by
  // RESEND_BASE_URL, or by a fetch to api.resend.com (mail-fetch.mjs)
  const env = kinds.sends || kinds.mail ? { ...box.env(names), ...(kinds.sends ? { NODE_OPTIONS: MAIL_FETCH } : {}) } : {};
  const closing = [async () => box.close(), async () => rm(home, { recursive: true, force: true }).catch(() => {})];
  const stand = {
    kind, kinds, url: null, route: () => null, answers: null, env, heard: [], held: heldFor(kind), ttl: null, admins: false, needsAccount: false, mailbox: box, said: null, unavailable: null,
    signOut: async () => {}, gardenRefreshes: () => 0,
    isSignin: () => false, isWrite: (h) => !["GET", "HEAD", "OPTIONS"].includes(h.method),
    close: async () => { for (const c of closing.reverse()) await c().catch(() => {}); },
  };
  if (kinds.providerOnly) return stand;
  if (kind === "supabase") {
    const demo = await readDemo(scan.ctx, scan.sources).catch(() => null);
    const journeys = ["guest", ...read.read.people];
    const whoFor = demo ? (user) => demoWho(user.role === "admin" && journeys.includes("admin") ? "admin" : journeys.find((j) => j !== "guest" && j !== "admin") ?? "member", journeys, demo.shapes) : null;
    const sb = await supabaseStandIn({ people: PEOPLE, shapes: demo?.shapes ?? null, whoFor, mail: (to, m) => box.deliver(to, m) });
    closing.push(async () => sb.close());
    return Object.assign(ttlOf(stand, sb), {
      sb, url: sb.url, answers: sb.url, heard: sb.heard, admins: true,
      route: (u) => (SUPABASE_HOST.test(u.hostname) ? sb.url : null),
      signOut: async (email) => sb.signOut(email), gardenRefreshes: (from) => sb.gardenRefreshes(from),
      isSignin: (h) => /^\/auth\/v1\/(?:token|logout|signup|otp|verify)$/.test(h.path),
      isWrite: (h) => !["GET", "HEAD", "OPTIONS"].includes(h.method) && !/^\/auth\/v1\/(?:token|logout|signup|otp|verify)$/.test(h.path) && !/^\/rest\/v1\/rpc\//.test(h.path),
    });
  }
  if (kind === "firebase") {
    const tools = await firebaseTools(root, { log });
    if (!tools.bin) return Object.assign(stand, { unavailable: tools.why });
    let emulator;
    try { emulator = await startEmulator({ bin: tools.bin, home }); } catch (error) { return Object.assign(stand, { unavailable: String(error.message ?? error).split("\n")[0] }); }
    closing.push(async () => emulator.close());
    const fb = await firebaseStandIn({ emulator, people: PEOPLE });
    closing.push(async () => fb.close());
    return Object.assign(ttlOf(stand, fb), {
      fb, url: fb.url, heard: fb.heard, admins: true, route: fb.route, env: { ...env, ...firebaseEnv(names, emulator.host) },
      signOut: async (email) => fb.signOut(email), gardenRefreshes: (from) => fb.gardenRefreshes(from),
      isSignin: firebaseSignin, isWrite: firebaseWrite, said: `the Firebase Auth emulator, project ${FIREBASE_PROJECT}`,
    });
  }
  // Auth.js, Better Auth: the app's own server on a database of the copy's kind
  const made = database ? { env: {}, said: "on the database made for its dev script", close: async () => {}, basePath: kind === "better-auth" ? await basePathOf(scan) : "/api/auth" } : await passwordStandIn({ library: kind, dir: appDir ?? scan.root ?? "", scan, home });
  closing.push(made.close);
  return Object.assign(stand, {
    env: { ...env, ...made.env }, said: made.said, needsAccount: true, basePath: made.basePath,
    signUp: kind === "better-auth" ? (context, url, person) => signUpByApi(context, url, made.basePath, person) : null,
    signOut: async (email, context, url) => { if (context && url) await signOutByApi(context, url, kind, made.basePath); },
  });
}

// The person signs in, as they would: by a password where the app has one
// (signing up first where their account has to be made), else by a link
// in the mailbox. { at } the path, or { why, reason } where nothing took
export async function signInAs(page, url, stand, person, { garden, read, paths = null } = {}) {
  if (stand.kinds.providerOnly) return { at: null, why: providerOnlyWhy(stand.kinds), reason: "no-form" };
  const context = page.context();
  const base = read?.scan?.base ?? "";
  paths ??= signinPaths(garden, read, await linksOnHome(page, url, { base }).catch(() => []));
  const opts = { held: stand.held, base };
  if (stand.needsAccount && stand.kinds.password) {
    // Once a person: the account made through the app's own sign-up
    if (!stand.madeFor?.has(person.email)) {
      const up = signupPaths(read, await linksOnHome(page, url, { up: true, base }).catch(() => []));
      const at = await typeUp(page, url, [...up, ...paths.slice(0, 4)], person, opts);
      let by = at ? `signed up at ${at}` : null;
      if (!at && stand.signUp) { const r = await stand.signUp(context, url, person); by = r.ok ? "signed up by Better Auth's own sign-up endpoint" : null; }
      (stand.madeFor ??= new Map()).set(person.email, by);
      if (by && await stand.held(context)) return { at: by.replace(/^signed up at /, ""), by };
    }
  }
  if (stand.kinds.password || !stand.kinds.mail) {
    const at = await typeIn(page, url, paths, person, opts);
    if (at) return { at, by: stand.madeFor?.get(person.email) ?? null };
  }
  if (stand.kinds.mail) {
    const origins = [new URL(url).origin, ...(stand.url ? [new URL(stand.url).origin] : [])];
    const at = await typeMagic(page, url, paths, person, { ...opts, mailbox: stand.mailbox, origins });
    if (at) return { at, by: "a link by mail" };
  }
  const tried = paths.slice(0, 4).join(", ");
  return { at: null, why: stand.needsAccount && !stand.madeFor?.get(person.email) ? `no sign-up form took the made-up person, and no sign-in form at ${tried}` : `no sign-in form took the made-up person at ${tried}`, reason: "no-form" };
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
// Whether a context's session has more than two minutes left, past the
// margin at which its client renews it (Supabase's 90 s, Firebase's 30 s)
// (read as it would be handed over: heldBy)
const freshIn = async (context, url) => {
  const held = await heldBy(context, url).catch(() => null);
  if (!held) return false;
  const state = { cookies: await context.cookies(), origins: [{ origin: new URL(url).origin, localStorage: Object.entries(held.storage).map(([name, value]) => ({ name, value })), indexedDB: held.indexedDB }] };
  return (copyEnds(state) ?? 0) > Date.now() + 120000;
};
export const retake = async (garden, who) => { garden.retakePages([...(garden.pictures?.keys() ?? [])].filter((k) => garden.pictures.get(k)?.role === who && garden.pictures.get(k)?.status !== "sketch")); garden.retryJourney(who); await settled(garden); };
// The person signs out in their own browser: the app's own sign-out where
// the stand-in knows it, then everything the app keeps there emptied, on a
// blank page of the app's origin so none of its code holds it open
async function signOutPerson(context, page, url, stand, person) {
  await stand.signOut(person.email, context, url);
  const blank = new URL("/__corpus-signed-out", url).href;
  await context.route(blank, (r) => r.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html><title>Signed out</title>" }));
  await page.goto(blank, { waitUntil: "load", timeout: 15000 }).catch(() => {});
  await page.evaluate(async () => { localStorage.clear(); sessionStorage.clear(); for (const d of (await indexedDB.databases?.().catch(() => [])) ?? []) if (d.name) await new Promise((done) => { const r = indexedDB.deleteDatabase(d.name); r.onsuccess = r.onerror = r.onblocked = () => done(); }); }).catch(() => {});
  await context.clearCookies();
}

// The six tries: { tries, garden }, garden being the last one opened (the
// second, from "saved" on), which the caller reads and closes
// snapshot(garden): what the record says of its users, read once a saved
// sign-in got in, before the tries that end it (state)
export async function signinApp({ garden, out, url, dir, entry, stand, view, log, read, snapshot = null }) {
  if (!stand) return { tries: [{ try: "all", ok: null, why: `no stand-in for ${read.cell.library}: stays at tier 1`, reason: "no-stand-in" }], garden: null };
  if (stand.unavailable) return { tries: [{ try: "all", ok: null, why: `no stand-in for ${read.cell.library}: ${stand.unavailable}`, reason: "no-stand-in" }], garden: null };
  if (stand.kinds.providerOnly) return { tries: [{ try: "all", ok: null, why: providerOnlyWhy(stand.kinds), reason: "no-form" }], garden: null };
  const tries = [], browser = await view.launch(), admin = PEOPLE[1];
  // The person who has a page to be judged by: Member, else whoever does (an
  // app whose only page behind a check is an area's, /admin, has it for Admin
  // alone), else the first user on the tree
  const accounts = (garden.graph?.roles ?? []).filter((r) => r.kind === "account" && r.name !== "guest").map((r) => r.name);
  const who = ["member", ...accounts].find((name) => roleOf(garden, name) && garden.borrowAim?.(name)) ?? (roleOf(garden, "member") ? "member" : accounts[0]);
  if (!who) return { tries: [{ try: "all", ok: null, why: "no signed-in user on the tree", reason: "nothing-behind-a-check" }], garden: null };
  stand.siteUrl = url;
  if (stand.sb) stand.sb.siteUrl = url;
  // Who the harness is: the admin where the page to be judged by is the admin's
  const member = who === "admin" ? admin : PEOPLE[0];
  // What a context holds, offered for the user the page to be judged by is for
  const heldAs = async (ctx) => ({ ...await heldBy(ctx, url), ...(who === "admin" ? { who: "admin", use: true } : {}) });
  // Each try a row, with its reason (src/signin-reasons.mjs) and, where it
  // failed, why in words: its own, else what it got
  const row = async (name, expect, fn) => {
    const t = Date.now();
    let got;
    try { got = await fn(); } catch (error) { got = { ok: false, got: "error", why: String(error.message ?? error).split("\n")[0] }; }
    const why = got.why ?? (got.ok === false ? got.got : null);
    tries.push({ try: name, expect, ...got, why, reason: got.reason ?? (got.ok ? "in" : reasonFromWords(why) ?? reasonFromWords(got.got) ?? "other"), ms: Date.now() - t });
  };
  const skip = (name, expect, why) => tries.push({ try: name, expect, ok: null, got: "skipped", why, reason: "off", ms: 0 });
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
  // Where the form was found, kept for the tries after the first
  const paths = signinPaths(garden, read, await linksOnHome(personPage, url, { base: read?.scan?.base ?? "" }).catch(() => []));
  let signedAt = null;

  await row("browser", "kept, and the signed-in pages observed", async () => {
    const got = await signInAs(personPage, url, stand, member, { garden, read, paths });
    if (!got.at) return { ok: false, got: "no sign-in", why: got.why, reason: got.reason };
    signedAt = got.at;
    const said = takeWord(await offer(take, await heldAs(personCtx)));
    await settled(current);
    const n = observed(current, who);
    return { ok: said === "kept" && n > 0, got: `${said}; ${n} page${n === 1 ? "" : "s"} observed`, why: `signed in at ${got.at}${got.by && !got.by.startsWith("signed in") ? ` (${got.by})` : ""}` };
  });
  // Where the person couldn't sign in at all, the tries that need them
  // can't be made: said once, not as five failures of the garden's
  if (!signedAt) {
    for (const [name, expect] of [["window", "kept, and the signed-in pages observed"], ["saved", "in, with no try"], ["ran out", "said to have run out"], ["signed out", "the copy stops getting in"], ["someone else's", "kept for the admin"]]) skip(name, expect, "the made-up person couldn't sign in");
    await personCtx.close().catch(() => {});
    return { tries, garden: null, state: null };
  }

  await row("window", "kept, and the signed-in pages observed", async () => {
    await dropBorrowed(dir, who);
    await current.signedIn();
    const { chromium } = await optionalImport("playwright");
    const aim = current.borrowAim?.(who);
    const done = await openSignin({ repo: dir, app: url, base: aim?.base ?? "", who, path: aim?.paths[0] ?? null, also: aim?.paths.slice(1) ?? [], headless: true, waitMs: 90000, kept: current.keptFrom?.() ?? [], chromium: fencedChromium(chromium, view, stand.route), onPage: (page) => { signInAs(page, url, stand, member, { garden, read, paths: [signedAt, ...paths.filter((p) => p !== signedAt)] }).catch(() => {}); } });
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

  if (stand.ttl === null) skip("ran out", "said to have run out, never renewed by the garden, and a fresh one taken", `the stand-in can't make a ${stand.kind} session run out sooner: the app's own settings say how long one lasts`);
  else await row("ran out", "said to have run out, never renewed by the garden, and a fresh one taken", async () => {
    stand.ttl = RAN_OUT_S;
    await forget();
    await personCtx.close();
    personCtx = await person();
    personPage = await personCtx.newPage();
    const at = Date.now();
    if (!(await signInAs(personPage, url, stand, member, { garden, read, paths: [signedAt, ...paths.filter((p) => p !== signedAt)] })).at) return { ok: false, got: "no sign-in", why: "the person couldn't sign in again", reason: "no-form" };
    const first = await offered(await heldAs(personCtx)), refusedWhy = first === "kept" ? null : lastWhy();
    await settled(current);
    const refreshesBefore = stand.gardenRefreshes("browser"), serverBefore = stand.gardenRefreshes("server");
    await delay(Math.max(0, at + RAN_OUT_S * 1000 + 5000 - Date.now()));
    await retake(current, who);
    const after = roleOf(current, who)?.signin, renewed = stand.gardenRefreshes("browser") - refreshesBefore, byServer = stand.gardenRefreshes("server") - serverBefore;
    const said = [...(current.pictures?.values() ?? [])].some((p) => p.role === who && p.renewal) ? "the app asked to renew it" : null;
    stand.ttl = 3600;
    // The person's page renews by itself, as their browser would: until
    // what it holds has more than its library's margin left
    await personPage.reload({ waitUntil: "domcontentloaded" }).catch(() => {});
    for (let end = Date.now() + 30000; Date.now() < end && !await freshIn(personCtx, url); ) await delay(1000);
    const again = await offered(await heldAs(personCtx));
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
    await signOutPerson(personCtx, personPage, url, stand, member);
    const answer = await offer(take, { ...await heldAs(personCtx), ended: true });
    await retake(current, who);
    const r = roleOf(current, who)?.signin ?? "no user", out = answer.body?.signedOut === true;
    return { ok: r !== "ok" && out, got: `${r}; ${out ? "said signed out" : `take: ${takeWord(answer)}`}`, why: out ? "the person's browser holds no sign-in now" : r === "ok" ? "still counted in after the person signed out" : "out, but not said to be signed out", reason: out ? "signed-out" : r === "ok" ? "in" : "other" };
  });

  const boss = current.graph?.roles.find((r) => r.kind === "account" && r.name === "admin");
  if (who === "admin") skip("someone else's", "kept for the admin, not the member", "the person signed in as the admin: it is theirs");
  else if (!boss) tries.push({ try: "someone else's", expect: "kept for the admin", ok: null, got: "skipped", why: "no admin on the tree", reason: "off" });
  else if (!stand.admins) skip("someone else's", "kept for the admin, not the member", `the stand-in can't make a made-up person an admin on ${stand.kind}: the app's own rows say who is one`);
  else await row("someone else's", "kept for the admin, not the member", async () => {
    const ctx = await person(), page = await ctx.newPage();
    try {
      if (!(await signInAs(page, url, stand, admin, { garden, read, paths: [signedAt, ...paths.filter((p) => p !== signedAt)] })).at) return { ok: false, got: "no sign-in", why: "the admin couldn't sign in", reason: "no-form" };
      const answer = await answered({ ...await heldBy(ctx, url), who: "admin", use: true });
      const ok = answer.body?.took === true && (answer.body.who ?? "admin") === "admin";
      return { ok, got: `${takeWord(answer)} for ${answer.body?.who ?? "nobody"}`, why: ok ? null : answer.body?.is ? `kept for ${answer.body.is}` : `not kept: ${takeWord(answer)}`, ...(ok ? {} : { reason: answer.body?.is ? "someone-else" : undefined }) };
    } finally { await ctx.close().catch(() => {}); }
  });
  await personCtx.close().catch(() => {});
  return { tries, garden: second, state };
}
