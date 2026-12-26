// The steps an agent may leave with its note of a change (src/change-notes.mjs)
// where it takes a click to see what changed: a dialog, an error, a second
// step. They are played in the copies of the two versions that before and
// after runs, never in the person's own app, and the page is kept as it stands
// after each. Nothing they lead to is saved: the capture drops every request
// that may save, to any host, and what a page sends over a socket once they
// have begun (change-capture.mjs).
// Spec: docs/specs/2026-12-26-change-notes-design.md
import { hidden } from "./change-secrets.mjs";
import { isObj } from "./util.mjs";

// So many steps are played of one note, so many pages kept of a change, and
// so long is what a step names waited for
const MAX_STEPS = 10, MAX_FRAMES = 4, TEXT = 200, WAIT_MS = 5000, REST_MS = 3000;
const ACTS = ["goto", "click", "fill", "select", "press", "wait"], FINDS = ["role", "label", "text", "placeholder"];

const isText = (value) => typeof value === "string" && value.trim() !== "" && value.length <= TEXT;
// An address of the app itself, and no route's pattern
const isAddress = (value) => isText(value) && /^\/(?![\\/])/.test(value) && !/[\u0000-\u001f]/.test(value) && !/\/(?::|\[|\*|\$)/.test(value.replace(/[?#].*$/, ""));
const isTarget = (at) => isObj(at) && FINDS.filter((key) => at[key] !== undefined).length === 1 && FINDS.every((key) => at[key] === undefined || isText(at[key]))
  && (at.name === undefined || (at.role && isText(at.name))) && (at.nth === undefined || (Number.isInteger(at.nth) && at.nth >= 0 && at.nth < 100));
const CHECKS = {
  goto: (step) => isAddress(step.goto),
  click: (step) => isTarget(step.click),
  fill: (step) => isTarget(step.fill) && typeof step.value === "string" && step.value.length <= TEXT,
  select: (step) => isTarget(step.select) && isText(step.value),
  press: (step) => isText(step.press) && (step.on === undefined || isTarget(step.on)),
  wait: (step) => (typeof step.wait === "number" ? step.wait > 0 && step.wait <= REST_MS : isTarget(step.wait)),
};
const actOf = (step) => { const acts = isObj(step) ? ACTS.filter((act) => Object.hasOwn(step, act)) : []; return acts.length === 1 ? acts[0] : null; };

// The steps of a note, or null: one that can't be played would leave those
// after it somewhere else, so it is all of them or none. The first opens a page
export function readReplay(data) {
  const steps = isObj(data) ? data.replay : null;
  if (!Array.isArray(steps) || steps.length < 2 || steps.length > MAX_STEPS || actOf(steps[0]) !== "goto") return null;
  return steps.every((step) => { const act = actOf(step); return act && CHECKS[act](step); }) ? steps : null;
}

// ---- In words ----
const quoted = (text) => `“${hidden(text)}”`;
const named = (at) => (at.role && !at.name ? `the ${hidden(at.role)}` : quoted(at.name ?? at.label ?? at.text ?? at.placeholder));
const SAID = {
  goto: (step) => `going on to ${hidden(step.goto)}`,
  click: (step) => `a click on ${named(step.click)}`,
  fill: (step) => `filling in ${named(step.fill)}`,
  select: (step) => `choosing ${quoted(step.value)} in ${named(step.select)}`,
  press: (step) => `pressing ${hidden(step.press)}`,
};
const STUCK = {
  click: (step) => `There was no ${named(step.click)} to click.`,
  fill: (step) => `There was no ${named(step.fill)} to fill in.`,
  select: (step) => `There was no ${quoted(step.value)} to choose in ${named(step.select)}.`,
  press: (step) => (step.on ? `There was no ${named(step.on)} to press ${hidden(step.press)} in.` : `${hidden(step.press)} couldn’t be pressed.`),
  wait: (step) => (isObj(step.wait) ? `${named(step.wait)} didn’t show.` : "The page went away."),
  goto: (step) => `${hidden(step.goto)} didn’t open.`,
};

// The pages worth keeping of some notes' steps, the last few of each change:
// after each that may show another page or part, and at the end.
// { path, page, address, steps, said }: path is a name of its own beside the
// change's pages, page the route it is on, steps those up to it
export function framesOf(replays, routeOf) {
  const out = [];
  for (const [start, ...rest] of replays) {
    let page = routeOf(start.goto), said = null;
    for (const [i, step] of rest.entries()) {
      const act = actOf(step);
      if (act === "goto") page = routeOf(step.goto);
      if (SAID[act]) said = SAID[act](step);
      if (!page || act === "wait" || (act === "fill" && rest.slice(i + 1).some((next) => actOf(next) !== "wait"))) continue;
      // What is waited for after a step is part of it
      let end = i + 1;
      while (end < rest.length && actOf(rest[end]) === "wait") end++;
      out.push({ path: `${page}#step-${out.length + 1}`, page, address: start.goto, steps: rest.slice(0, end), said: `after ${said}` });
    }
  }
  return out.slice(-MAX_FRAMES);
}
export const isFrame = (path) => /#step-\d+$/.test(path ?? "");

// ---- Played ----
const find = (page, at) => (at.role ? page.getByRole(at.role, at.name ? { name: at.name } : {}) : at.label ? page.getByLabel(at.label) : at.text ? page.getByText(at.text) : page.getByPlaceholder(at.placeholder)).nth(at.nth ?? 0);
const DO = {
  goto: (page, step, { go }) => go(step.goto),
  click: (page, step, { timeout }) => find(page, step.click).click({ timeout }),
  fill: (page, step, { timeout }) => find(page, step.fill).fill(step.value, { timeout }),
  select: (page, step, { timeout }) => find(page, step.select).selectOption(step.value, { timeout }),
  press: (page, step, { timeout }) => (step.on ? find(page, step.on).press(step.press, { timeout }) : page.keyboard.press(step.press)),
  wait: (page, step, { timeout }) => (typeof step.wait === "number" ? page.waitForTimeout(step.wait) : find(page, step.wait).waitFor({ state: "visible", timeout })),
};
// go(address): opens a page of the version; still(): settles once the page has
// come to rest; stop(reason, why): the error that says a page didn't open.
// stuck: this version has nothing for the step, which is a finding
export async function play(page, steps, { go, still, stop, timeout = WAIT_MS }) {
  for (const step of steps) {
    const act = actOf(step);
    try { await DO[act](page, step, { go, timeout }); } catch (error) {
      if (page.isClosed() || error.why) throw error;
      // There, and yet not to be used: switched off is how this version is;
      // covered, or moving, may be the moment, and says nothing of it
      const at = act === "press" ? step.on : ["click", "fill"].includes(act) ? step[act] : null;
      if (at && await find(page, at).count().catch(() => 0)) {
        const off = await find(page, at).isDisabled({ timeout: 1000 }).catch(() => false);
        throw stop(`${named(at)} ${off ? "was switched off" : "couldn’t be reached"}.`.replace(/^t/, "T"), off ? { stuck: true } : {});
      }
      throw stop(STUCK[act](step), { stuck: true });
    }
    await still();
  }
}
