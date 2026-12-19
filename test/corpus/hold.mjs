// Tier 2's long hold (`npm run corpus -- signin <ids…> --hold 3h`): one
// garden and the person's own browser kept going for that long, with access
// tokens that run out every few minutes. The person signs in once; their
// page is open part of the time and closed part of the time; the garden is
// started again once while it is closed; they sign out and in once. Each
// check takes the user's pages again and records whether the garden told
// the truth: in with a live copy, said to have run out (ran-out) once the
// copy ran out with no page to renew it, and the copy let go once they
// signed out. Over the whole hold, the person's own sign-in is never
// refused, and the backend hears no renewal from the garden's browser or
// from the app's server with the copy.
//
// The person's page here is the app's own tab, doing what the garden's page
// and the bubble do (src/viewer/borrow.js, bubble.js): it hands over the
// sign-in each time it changes, and opens the app again shortly before its
// session is due, or once the garden's copy ran out, so the app renews it.
// Spec: docs/specs/2026-12-18-sign-in-that-holds-design.md, F2
import { setTimeout as delay } from "node:timers/promises";
import { createGarden } from "../../src/garden.mjs";
import { createTake } from "../../src/host/take.mjs";
import { DUE_MS, copyEnds, withoutRefresh } from "../../src/no-refresh.mjs";
import { followSaved } from "../../src/signin-report.mjs";
import { NO_LAST_WAYS } from "../../src/signin-ways.mjs";
import { borrowedState, savedRoles, savedState } from "../../src/signin.mjs";
import { heldBy, offer, takeWord } from "./controls.mjs";
import { PEOPLE, PERSON, observed, retake, roleOf, settled, signinPaths, typeIn } from "./signin.mjs";

// "3h", "10m", "90s", "1h30m": in ms, or null
export function parseDuration(text) {
  const m = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(String(text ?? "").trim());
  if (!m || !(m[1] || m[2] || m[3])) return null;
  const ms = ((Number(m[1] ?? 0) * 60 + Number(m[2] ?? 0)) * 60 + Number(m[3] ?? 0)) * 1000;
  return ms > 0 ? ms : null;
}
const minutes = (ms) => `${Math.round(ms / 6000) / 10} min`;

// When each thing happens, in ms from the start. ttl: how long an access
// token lasts, in s (an eighth of the hold, between 150 and 300: over the
// 90 s at which Supabase's client renews one). every: how often a check is
// made. The page is closed for at least a token's life and a minute, so the
// copy runs out while it is
export function holdPlan(holdMs, { ttl = null, every = null } = {}) {
  ttl ??= Math.round(Math.min(300, Math.max(150, holdMs / 8000)));
  every ??= Math.max(60_000, Math.round(holdMs / 100));
  const close = Math.round(0.3 * holdMs);
  const open = close + Math.max(Math.round(0.2 * holdMs), ttl * 1000 + 60_000);
  const restart = Math.round((close + open) / 2);
  const signOut = open + Math.max(Math.round(0.1 * holdMs), 2 * every);
  const signIn = signOut + Math.max(Math.round(0.05 * holdMs), 2 * every);
  return { ttl, every, end: Math.max(holdMs, signIn + 3 * every), events: [{ at: close, do: "close" }, { at: restart, do: "restart" }, { at: open, do: "open" }, { at: signOut, do: "sign-out" }, { at: signIn, do: "sign-in" }] };
}

// What a check expects, and whether the garden said it:
//   in        the person is signed in and their page is open, or the copy
//             is still live: the user's pages open with it
//   ran-out   the page is closed and the copy is due: not in, and the log's
//             last word on the user is that it ran out
//   let-go    signed out: not in, and no copy kept
//   settling  within SETTLE_MS of the person signing in, their page opening
//             or the garden starting again: nothing is expected yet (no
//             handover can have come), and the check isn't counted
// signin is the user's state on the tree, copy the copy's ("live", "due" or
// "none"), said the reason of the log's last row for the user, since how
// long ago (ms) the last of those three happened
export const SETTLE_MS = 30_000;
export function judgeCheck({ signedOut = false, pageOpen = false, signin = null, observed = 0, copy = "none", said = null, since = Infinity }) {
  if (signedOut) return { expect: "let-go", ok: signin !== "ok" && copy === "none" };
  if (since < SETTLE_MS) return { expect: "settling", ok: null };
  if (pageOpen || copy === "live") return { expect: "in", ok: signin === "ok" && observed > 0 };
  return { expect: "ran-out", ok: signin !== "ok" && said === "ran-out" };
}
// Every check summed: "users stayed in N of M checks" and the rest
export function holdSummary(checks, { refused = 0, gardenRenewed = 0, withCopy = 0, restarted = 0, signedOutIn = 0 } = {}) {
  const of = (kind) => checks.filter((c) => c.expect === kind);
  const count = (list) => ({ n: list.filter((c) => c.ok).length, of: list.length });
  const stayed = count(of("in")), ranOut = count(of("ran-out")), letGo = count(of("let-go"));
  const ok = stayed.of > 0 && stayed.n >= Math.ceil(0.95 * stayed.of) && ranOut.n === ranOut.of && letGo.n === letGo.of && refused === 0 && gardenRenewed === 0 && withCopy === 0 && restarted > 0 && signedOutIn > 0;
  const words = [`users stayed in ${stayed.n} of ${stayed.of} checks`, `said it ran out ${ranOut.n} of ${ranOut.of}`, `let go once signed out ${letGo.n} of ${letGo.of}`, `the person's sign-in refused ${refused} times`, `renewed by the garden's browser ${gardenRenewed}, with a copy's token ${withCopy}`];
  return { stayedIn: stayed, ranOut, letGo, refused, gardenRenewed, withCopy, restarted, signedOutIn, ok, words: words.join("; ") };
}

// The refresh token a heard request sent, or null
const sentToken = (h) => { try { return JSON.parse(h.text || "{}").refresh_token ?? null; } catch { return null; } };

export async function holdApp({ garden, out, url, dir, entry, stand, view, log, read, holdMs, ttl = null, every = null, say = () => {} }) {
  if (!stand) return { tries: [{ try: "hold", ok: null, why: `no stand-in for ${read.cell.library}: stays at tier 1`, reason: "no-stand-in" }], garden: null };
  if (!stand.sb) return { tries: [{ try: "hold", ok: null, why: `the hold runs on Supabase's stand-in alone, not ${read.cell.library}'s`, reason: "no-stand-in" }], garden: null };
  const who = roleOf(garden, "member") ? "member" : garden.graph?.roles.find((r) => r.kind === "account" && r.name !== "guest")?.name;
  if (!who) return { tries: [{ try: "hold", ok: null, why: "no signed-in user on the tree", reason: "nothing-behind-a-check" }], garden: null };
  const plan = holdPlan(holdMs, { ttl, every });
  const browser = await view.launch(), member = PEOPLE[0], paths = signinPaths(garden, read);
  const heardFrom = stand.heard.length;
  stand.sb.ttl = plan.ttl;
  let current = garden, take = createTake({ repo: dir, garden, log });
  let ctx = await browser.newContext({ extraHTTPHeaders: PERSON });
  let page = null, signedOut = false, stopped = false, restarted = 0, signedOutIn = 0, typedFails = 0;
  const checks = [], events = [];
  // When the person last signed in, opened their page, or the garden
  // started again: a check soon after expects nothing yet (judgeCheck)
  let calm = Date.now();
  let copyLeaks = 0;
  // While signed out the person's own renewals are refused, as they should be
  const away = [];
  const t0 = Date.now(), at = () => Date.now() - t0;
  const note = (what) => { events.push({ at: at(), what }); say(`hold ${minutes(at())}: ${what}`); };
  // Where the person's page opens: a page a visitor is stopped at, where
  // the app's own client loads
  const home = () => new URL(current.borrowAim?.(who)?.paths?.[0] ?? "/", url).href;

  // The person's page: hands over each change, and has the app renew its
  // session shortly before it is due, or once the copy ran out
  let last = null, due = { ends: null, tries: 0, at: 0 };
  // A check still under way is waited for a minute at most: one that never
  // ends is the garden's to answer for, and said
  const answered = async (held) => {
    let answer = await offer(take, held);
    for (let i = 0; i < 3 && ["late", "busy"].includes(takeWord(answer)); i++) {
      const ended = await Promise.race([Promise.resolve(take.checking).catch(() => {}).then(() => true), delay(60_000).then(() => false)]);
      if (!ended) say(`hold ${minutes(at())}: the garden's check of a handover still under way after a minute`);
      answer = await offer(take, held);
    }
    return answer;
  };
  const watch = (async () => {
    while (!stopped) {
      await delay(2000);
      if (!page || page.isClosed() || signedOut) continue;
      try {
        const held = await heldBy(ctx, url), print = JSON.stringify(held);
        // Kept as handed over only once the garden answered (one being
        // started again answers nothing): else offered again next time
        if (print !== last) {
          const answer = await answered(held).catch(() => null);
          if (answer?.status === 200) last = print;
          // Each handover the garden didn't keep, said once: what the
          // record's own log then says why
          const how = answer?.body?.renewed ? "renewed" : answer?.body?.same ? "same" : takeWord(answer);
          events.push({ at: at(), what: `handover ${how}, ending at ${minutes((copyEnds(borrowedState({ app: url, cookie: held.cookie, seen: held.seen, storage: held.storage })) ?? t0) - t0)}` });
          if (takeWord(answer) !== "kept") say(`hold ${minutes(at())}: a handover ${takeWord(answer)}${answer?.body?.ranOut ? " (ran out here)" : ""}`);
        }
        const ends = copyEnds(borrowedState({ app: url, cookie: held.cookie, seen: held.seen, storage: held.storage })), now = Date.now();
        const ranOut = ["out", "demo"].includes(roleOf(current, who)?.signin) && roleOf(current, who)?.borrowed;
        if (ends === null || (ends - now > 88_000 && !ranOut)) continue;
        if (due.ends !== ends) due = { ends, tries: 0, at: 0 };
        if (due.tries >= 3 || now - due.at < 30_000) continue;
        due.tries++;
        due.at = now;
        const loaded = onApp() ? await page.reload({ waitUntil: "domcontentloaded", timeout: 30000 }).then((r) => r?.status() ?? null, (e) => String(e.message).split("\n")[0]) : `opened, ${await load()}`;
        events.push({ at: at(), what: `the person's page loaded again for a session due at ${minutes(ends - t0)}: ${loaded}` });
      } catch { /* the page closed under it */ }
    }
  })();
  // Where the person's page stands once opened, or why it didn't open
  // A page that never loaded is opened again, as the person would
  const onApp = () => !!page && !page.isClosed() && page.url().startsWith(new URL(url).origin);
  const load = () => page.goto(home(), { waitUntil: "domcontentloaded", timeout: 30000 }).then((r) => (r ? `${r.status()} at ${new URL(page.url()).pathname}` : page.url()), (e) => String(e.message).split("\n")[0]);
  const openPage = async () => {
    page = await ctx.newPage();
    let why = await load();
    for (let i = 0; i < 2 && !onApp(); i++) why = `${why}; again: ${await load()}`;
    return why;
  };
  const signIn = async () => {
    page ??= await ctx.newPage();
    const where = await typeIn(page, url, paths, member);
    if (!where) { typedFails++; return false; }
    await page.goto(home(), { waitUntil: "domcontentloaded", timeout: 30000 }).catch(() => {});
    return true;
  };

  // The copy the garden keeps for the user: live, due, or none
  let copyEnded = null;
  const copyNow = async () => {
    copyEnded = null;
    const saved = (await savedRoles(dir).catch(() => [])).find((r) => r.name === who);
    if (!saved?.borrowed) return "none";
    const state = await savedState(dir, who);
    // A copy is never to hold one (src/no-refresh.mjs)
    if (withoutRefresh(state ?? {}).dropped.length) copyLeaks++;
    const ends = copyEnds(state);
    copyEnded = ends;
    return ends === null || ends - DUE_MS > Date.now() ? "live" : "due";
  };
  const check = async () => {
    await retake(current, who);
    const r = roleOf(current, who), copy = await copyNow(), said = log.view?.()?.tries?.filter((t) => t.who === who).at(-1)?.reason ?? null;
    const pageOpen = !!page && !page.isClosed();
    const c = { at: at(), page: pageOpen ? "open" : "closed", signedOut, signin: r?.signin ?? null, observed: observed(current, who), copy, said, since: Date.now() - calm, copyEnds: copyEnded === null ? null : copyEnded - t0 };
    Object.assign(c, judgeCheck({ ...c, pageOpen }));
    checks.push(c);
    say(`hold ${minutes(c.at)}: ${c.expect} ${c.ok === null ? "not counted" : c.ok ? "ok" : "WRONG"} (${c.signin}, copy ${c.copy}, page ${c.page}${c.said ? `, said ${c.said}` : ""})`);
  };

  try {
    if (!await signIn()) return { tries: [{ try: "hold", ok: false, got: "no sign-in", why: `no sign-in form took the made-up person at ${paths.slice(0, 4).join(", ")}`, reason: "no-form" }], garden: null };
    calm = Date.now();
    note(`signed in; tokens last ${plan.ttl} s; a check every ${minutes(plan.every)}; ${minutes(plan.end)} in all`);
    await settled(current);
    const todo = [...plan.events];
    let next = plan.every;
    while (at() < plan.end) {
      const event = todo[0];
      const wait = Math.min(next, event?.at ?? Infinity, plan.end) - at();
      if (wait > 0) await delay(wait);
      if (event && at() >= event.at) {
        todo.shift();
        if (event.do === "close") { await page?.close().catch(() => {}); page = null; note("the person's page closed"); }
        else if (event.do === "open") { const where = await openPage(); calm = Date.now(); note(`the person's page open again (${where})`); }
        else if (event.do === "restart") {
          // The garden's close closes every context of the corpus's browser,
          // the person's too: theirs comes back as it was, as a browser
          // left running would keep it
          const kept = await ctx.storageState({ indexedDB: true });
          await current.close();
          const gone = await ctx.newPage().then((p) => p.close().then(() => false), () => true);
          if (gone) ctx = await browser.newContext({ extraHTTPHeaders: PERSON, storageState: kept });
          current = createGarden({ repo: dir, app: entry.app ?? null, out, appUrl: url, history: false, launch: view.launch, pictureLimit: 12, lastWays: NO_LAST_WAYS, signinLog: log });
          const follow = followSaved(log), g = current;
          g.subscribe((s) => follow(s.graph, g.pictures ?? new Map()));
          await current.start();
          take = createTake({ repo: dir, garden: current, log });
          await settled(current);
          restarted++;
          calm = Date.now();
          note("the garden started again");
        } else if (event.do === "sign-out") {
          // As the person's own page does: it held a sign-in, holds none
          // now, and says so (ended)
          stand.sb.signOut(member.email);
          signedOut = true;
          away.push([Date.now(), Infinity]);
          await ctx.clearCookies();
          await page?.evaluate(() => { for (const k of Object.keys(localStorage)) if (/^sb-.*-auth-token/.test(k)) localStorage.removeItem(k); }).catch(() => {});
          const answer = await offer(take, { ...await heldBy(ctx, url), ended: true });
          note(`signed out: ${answer.body?.signedOut ? "said signed out" : takeWord(answer)}`);
        } else if (event.do === "sign-in") {
          signedOut = false;
          last = null;
          away.at(-1)[1] = Date.now();
          if (await signIn()) signedOutIn++;
          calm = Date.now();
          note("signed in again");
        }
        continue;
      }
      if (at() >= next) { await check(); next = Math.max(next + plan.every, at() + 1000); }
    }
  } finally {
    stopped = true;
    await watch.catch(() => {});
    await ctx.close().catch(() => {});
  }
  const heard = stand.heard.slice(heardFrom).filter((h) => h.grant === "refresh_token");
  // A renewal the garden's browser sent; one with a copy's (empty) token,
  // or while a copy held one; and one of the person's refused. A renewal by
  // the app's server with a token is the person's page's: a copy holds none
  const gardenRenewed = heard.filter((h) => !h.person && h.from !== "server").length;
  const withCopy = heard.filter((h) => !h.person && !sentToken(h)).length + copyLeaks;
  const refused = heard.filter((h) => sentToken(h) && h.status !== 200 && !away.some(([from, to]) => h.at >= from && h.at <= to + 5000)).length + typedFails;
  const summary = holdSummary(checks, { refused, gardenRenewed, withCopy, restarted, signedOutIn });
  // The sign-in log's rows for the user over the hold, newest last
  const said = (log.view?.()?.tries ?? []).filter((t) => t.who === who).slice(-120).map((t) => ({ at: t.at - t0, way: t.way, state: t.state, outcome: t.outcome, why: t.why ?? null, n: t.n ?? 1 }));
  const hold = { ms: at(), plan: { ttl: plan.ttl, every: plan.every, events: plan.events }, events, checks, said, byServer: heard.filter((h) => !h.person && h.from === "server" && h.status === 200).length, renewals: heard.slice(-120).map((h) => ({ at: h.at - t0, by: h.person ? "person" : h.from === "server" ? "server" : "browser", token: !!sentToken(h), status: h.status })), ...summary };
  say(`hold: ${summary.words}`);
  return { tries: [{ try: "hold", expect: "users stay in 95 in 100 checks; every copy that ran out said so; a signed-out copy let go; the person never refused; nothing renewed with a copy", ok: summary.ok, got: summary.words, why: summary.ok ? null : summary.words, reason: summary.ok ? "in" : checks.some((c) => !c.ok && c.expect === "ran-out") ? "ran-out" : "other" }], garden: current === garden ? null : current, hold };
}
