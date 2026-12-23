// A page opened as a demo login, in one of the ways there are: what the
// garden's pictures (src/pictures.mjs) and a page before and after a change
// (src/change-capture.mjs) both do with a browser context of their own.
// Spec: docs/specs/2026-12-17-demo-login-design.md
import { reactIn, standInModule } from "../stand-in.mjs";
import { STAND_IN_COOKIE } from "../stand-in-server.mjs";
import { standInWrap } from "../stand-in-wrap.mjs";
import { bossLike, bossOf, demoWho, roleValues } from "./account.mjs";
import { answerDemo } from "./answer.mjs";

// Whether a list of the app's can be given sample rows (supabase.mjs): its
// tables are declared
const listable = (demo) => !!demo?.uses?.supabase && [...(demo.shapes?.tables?.values() ?? [])].some((t) => Object.keys(t.columns ?? {}).length);
// The same way with the lists empty
export const withoutSamples = (way) => ({ samples: "answers", "samples inside": "inside" })[way] ?? way;
// The ways that opened a user's pages, best first: { way, good } each, by
// how many of the pages it was asked about. One with sample rows that opened
// any goes before those without: a page that breaks on a row falls through
// to its lists empty by itself, and the others keep theirs
export const orderOf = (tally, all) => {
  const rows = (x) => Number(!!x.way.samples && x.good >= 1);
  return tally.filter((x) => x.good).sort((a, b) => rows(b) - rows(a) || b.good - a.good || all.indexOf(a.way) - all.indexOf(b.way)).map((x) => x.way);
};
// Last time's way (src/signin-ways.mjs), unless it is one with the lists
// empty that sample rows may now do better than: that is looked for again
export const rememberedOf = (name, all) => (name && all.some((w) => w.samples && w.name !== name && withoutSamples(w.name) === name) ? null : name);
// The ways a demo login is tried, in their order (the spec's ladder).
// samples: a list that would be empty has a few made-up rows, first, so a
// page that breaks on one is opened with its lists empty by the ways after;
// not where the app's server draws the pages, and asks for the lists itself
// server: the app's own dev server answers as this user too, for what it
// checks itself (demo.server, src/stand-in-plan.mjs): early where it draws
// the pages, else once the browser's answers have been tried
export function waysOf(demo) {
  const hook = !!demo?.standIn;
  // In a copy of the app (copy.mjs) the server decides: its answers hold
  if (demo?.inCopy) return [{ name: "answers" }, { name: "inside", inside: true }];
  const samples = demo?.server?.draws || !(demo?.samples ?? listable(demo)) ? [] : [{ name: "samples", samples: true }, { name: "samples inside", samples: true, inside: true }];
  const server = demo?.server ? [{ name: "server", server: true }] : [], early = !!demo?.server?.draws;
  return [...samples, { name: "answers" }, ...(early ? server : []), { name: "inside", inside: true }, ...(hook ? [{ name: "hook", hook }] : []), { name: "soft", soft: true }, { name: "declared", inside: true, declared: true }, ...(early ? [] : server), { name: "fuller", inside: true, hook, fuller: true, soft: true }];
}

// What the code says of the app (readDemo), with who each journey is as the
// scan told them apart, and the app's own dev server where it can answer for
// them (planStandIn)
export function withServer(demo, plan) {
  demo.shapes.people = new Map(Object.entries(plan?.people ?? {}));
  demo.server = plan?.server ? plan : null;
  return demo;
}

// Puts a journey's demo login into a context, in one way. Returns what to
// close() once its pages are done. apart: the app's own server is told
// nothing made up (apart.mjs), but where it is the one that answers: the dev
// server stood in for, or a copy's
export async function openDemo(context, demo, role, way, { baseUrl, journeys, settings = {}, apart = false, onDrop = () => {}, onSample = () => {} }) {
  if (way.server) await askServer(context, demo, role, { baseUrl, journeys });
  const answering = await answerDemo(context, demo, role, { baseUrl, journeys, settings, onDrop, harmless: way.server && demo.server.undone ? (request) => serverFunction(request, baseUrl) : null, fuller: !!way.fuller, declared: !!way.declared, soft: !!way.soft, samples: !!way.samples, apart: apart && !way.server && !demo.inCopy, onSample });
  // The hook's file, at any stamp Vite adds (?t=, ?v=), is answered by the
  // stand-in; the stand-in's own import of it isn't
  if (way.hook && demo.standIn) await context.route((url) => url.pathname === demo.standIn.url && !url.search.includes("vibegarden-real"), async (route) => {
    // Its answer can be gone by the time it is read (the context closed
    // under it): an empty one, never an error nobody catches
    const real = await route.fetch().then((r) => r.text()).catch(() => "");
    await route.fulfill({ status: 200, contentType: "text/javascript", body: standInModule(demo.standIn, role, journeys, { fuller: !!way.fuller, react: reactIn(real) }) }).catch(() => {});
  });
  return answering;
}

// The garden's own requests, told apart from everyone else's by a cookie the
// app never sees (src/stand-in-server.mjs), are answered by the dev server as
// this user; and the app's sign-in code the dev server compiled for the
// browser is too (src/stand-in-wrap.mjs)
async function askServer(context, demo, role, { baseUrl, journeys }) {
  const { server, own, people } = demo.server, asked = demoWho(role, journeys, demo.shapes);
  const who = { who: role, fields: { ...(people[role] ?? people.member ?? {}), ...(asked.known ? { role: asked.role } : {}) } };
  await context.addInitScript(`globalThis[Symbol.for("vibegarden.stand-in")] = (${standInWrap})({ as: () => (${JSON.stringify(who)}), own: ${JSON.stringify(own)} });`);
  await context.addCookies([{ name: STAND_IN_COOKIE, value: server.cookie({ as: who }), url: new URL(baseUrl).origin, httpOnly: true, sameSite: "Lax" }]);
}
// A function of the app's server that a page calls as it opens (Next's and
// Astro's actions, TanStack Start's)
export function serverFunction(request, baseUrl) {
  const url = new URL(request.url());
  return url.origin === new URL(baseUrl).origin && request.method() === "POST" && (!!request.headers()["next-action"] || /^\/(?:_server(?:Fn)?|_actions)\b/.test(url.pathname));
}

// On to another of the app's pages without leaving it, as a click would
export const moveInside = (page, address) => page.evaluate((to) => { history.pushState(history.state, "", to); dispatchEvent(new PopStateEvent("popstate", { state: history.state })); }, address);

// "Producers only", "only visible to producers", "ask your producer": a no
// said with the app's own names for those who run things, which fixed words
// can't know. names: those of whoever isn't this user
export function refusalOf(names) {
  const said = [...new Set(names.filter((n) => /^[a-z][\w -]{2,}$/i.test(n)).map((n) => n.toLowerCase().replace(/[_-]+/g, " ")))].join("|");
  if (!said) return null;
  return new RegExp(`\\b(?:${said})s?(?: (?:and|or|&) \\w+)? only\\b|\\bonly (?:\\w+ ){0,3}(?:${said})s?\\b|\\b(?:ask|contact) (?:an?|the|your) (?:${said})\\b|\\b(?:for|to) (?:${said})s only\\b`, "i");
}
// With what the app's own code says in a page's place to one whose role may
// not open it (readRefusals in read.mjs), in any language. Not for whoever
// runs things: the app has nothing it keeps from them
export function refusalsTo(role, journeys, demo) {
  const who = demoWho(role, journeys, demo.shapes), as = who.role, boss = bossOf(demo.shapes);
  const named = refusalOf([...journeys.filter((j) => j !== "guest" && j !== "member"), ...roleValues(demo.shapes).filter(bossLike), ...(boss ? [boss] : [])].filter((n) => n !== role && n !== as));
  const own = who.admin ? [] : (demo.refusals ?? []).map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  return own.length ? new RegExp([...(named ? [named.source] : []), ...own].join("|"), "i") : named;
}
