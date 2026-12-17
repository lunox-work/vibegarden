// A page opened as a demo login, in one of the ways there are: what the
// garden's pictures (src/pictures.mjs) and a page before and after a change
// (src/change-capture.mjs) both do with a browser context of their own.
// Spec: docs/specs/2026-12-17-demo-login-design.md
import { reactIn, standInModule } from "../stand-in.mjs";
import { bossLike, bossOf, demoWho, roleValues } from "./account.mjs";
import { answerDemo } from "./answer.mjs";

// The ways a demo login is tried, in their order (the spec's ladder)
export function waysOf(demo) {
  const hook = !!demo?.standIn;
  // In a copy of the app (copy.mjs) the server decides: its answers hold
  if (demo?.inCopy) return [{ name: "answers" }, { name: "inside", inside: true }];
  return [{ name: "answers" }, { name: "inside", inside: true }, ...(hook ? [{ name: "hook", hook }] : []), { name: "soft", soft: true }, { name: "declared", inside: true, declared: true }, { name: "fuller", inside: true, hook, fuller: true, soft: true }];
}

// Puts a journey's demo login into a context, in one way. Returns what to
// close() once its pages are done
export async function openDemo(context, demo, role, way, { baseUrl, journeys, settings = {} }) {
  const answering = await answerDemo(context, demo, role, { baseUrl, journeys, settings, fuller: !!way.fuller, declared: !!way.declared, soft: !!way.soft });
  // The hook's file, at any stamp Vite adds (?t=, ?v=), is answered by the
  // stand-in; the stand-in's own import of it isn't
  if (way.hook && demo.standIn) await context.route((url) => url.pathname === demo.standIn.url && !url.search.includes("vibegarden-real"), async (route) => {
    const real = await route.fetch().then((r) => r.text(), () => "");
    await route.fulfill({ status: 200, contentType: "text/javascript", body: standInModule(demo.standIn, role, journeys, { fuller: !!way.fuller, react: reactIn(real) }) });
  });
  return answering;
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
export function refusalsTo(role, journeys, demo) {
  const as = demoWho(role, journeys, demo.shapes).role, boss = bossOf(demo.shapes);
  return refusalOf([...journeys.filter((j) => j !== "guest" && j !== "member"), ...roleValues(demo.shapes).filter(bossLike), ...(boss ? [boss] : [])].filter((n) => n !== role && n !== as));
}
