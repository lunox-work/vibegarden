// Plain sentences for what went wrong, built by rule so a person who never
// reads code can tell what broke: "Couldn't find the “Save” button after
// 10 s", not "locator.click: Timeout 10000ms exceeded". The raw error is
// kept beside the sentence for the agent. Also the names journeys are
// shown by.
// Spec: docs/specs/2026-12-06-recorded-leaves-and-history-design.md

const quote = (v) => `“${v}”`;
const cap = (s) => s[0].toUpperCase() + s.slice(1);
// A role a person would name differently from its ARIA name
const ROLE_NOUN = { textbox: "field", searchbox: "search box", combobox: "dropdown", listitem: "list item", menuitem: "menu item", tab: "tab", row: "row", cell: "cell", img: "picture" };
const noun = (role) => ROLE_NOUN[role] ?? role;

// "the “Save” button", "the “Email” field", "the text “Saved”"
export function targetText(t) {
  if (!t) return "it";
  if (t.role) return t.name ? `the ${quote(t.name)} ${noun(t.role)}` : `the ${noun(t.role)}`;
  if (t.label) return `the ${quote(t.label)} field`;
  if (t.text) return `the text ${quote(t.text)}`;
  return `the field marked ${quote(t.placeholder)}`;
}
// "“Project” links", "places showing “Saved”"; one is "1 place showing …"
const plural = (word, one) => one ? word : /(?:s|x|ch|sh)$/.test(word) ? `${word}es` : `${word}s`;
function targetsText(t, one = false) {
  if (t.role) return t.name ? `${quote(t.name)} ${plural(noun(t.role), one)}` : plural(noun(t.role), one);
  if (t.label) return `${quote(t.label)} ${plural("field", one)}`;
  if (t.text) return `${plural("place", one)} showing ${quote(t.text)}`;
  return `${plural("field", one)} marked ${quote(t.placeholder)}`;
}
const stepTarget = (step) => step.click ?? step.fill ?? step.select ?? step.on ?? (typeof step.wait === "object" ? step.wait : null);
const seconds = (ms) => `${Math.round(ms / 100) / 10} s`;

// A step that threw. `error` is the whole message, call log included:
// Playwright puts why it gave up (disabled, hidden) there, not on the first line
export function plainStepError(step, error, { baseUrl = null } = {}) {
  const text = String(error?.message ?? error ?? "");
  const first = text.split("\n")[0];
  const net = first.match(/net::ERR_(CONNECTION_\w+|EMPTY_RESPONSE|ADDRESS_UNREACHABLE|NAME_NOT_RESOLVED)/);
  if (net) {
    const at = first.match(/ at (\S+)/)?.[1] ?? (baseUrl && step?.goto ? new URL(step.goto, baseUrl).href : baseUrl);
    return at ? `The app wasn't running at ${at}` : "The app wasn't running";
  }
  const timeout = first.match(/Timeout (\d+)ms exceeded/);
  if (timeout && step && "goto" in step) return `${step.goto} took longer than ${seconds(+timeout[1])} to load`;
  const target = step && stepTarget(step);
  if (timeout && target) {
    if (/element is not enabled|element is disabled/.test(text)) return `${cap(targetText(target))} was there but greyed out`;
    if (/element is not visible/.test(text)) return `${cap(targetText(target))} is on the page but hidden`;
    return `Couldn't find ${targetText(target)} after ${seconds(+timeout[1])}`;
  }
  return `Something went wrong: ${first}`;
}

// The fallback carries its raw first line for the report and prompts.
export function publicFailure(failure) {
  const saw = failure?.saw;
  if (!saw) return saw;
  return saw === failure.raw || /^(Something went wrong:|(?:locator|page)\.\w+:|Timeout \d+ms|net::)/.test(saw)
    ? "Something went wrong."
    : saw;
}

// The test ran past its time limit and was stopped
export const plainTimeLimit = (ms) => `The test took longer than ${seconds(ms)} and was stopped`;

// A test not marked as saving data tried to, and the guard stopped it.
// `blocked` lists "METHOD /path" in the order they were tried
export function plainBlockedWrite(blocked) {
  const more = blocked.length > 1 ? ` and ${blocked.length - 1} more` : "";
  return `Tried to save data (${blocked[0]}${more}), but this test isn't marked as saving data`;
}

// An expectation that did not hold, from what check() saw
// What a check looks for, as "What we checked" lists it: "Ends up on
// /pricing", "The text “Saved” shows", "Shows at least 2 “Row” rows"
// The noun follows the last number: "exactly 1 link", "between 1 and 2 links"
const wantsOne = (e) => "equals" in e ? e.equals === 1 : "max" in e && !("min" in e) ? e.max === 1 : !("max" in e) && e.min === 1;
const wantText = (e) => "equals" in e ? `exactly ${e.equals}` : "min" in e && "max" in e ? `between ${e.min} and ${e.max}` : "min" in e ? `at least ${e.min}` : `at most ${e.max}`;
const CHECK_TEXT = { visible: "shows", hidden: "isn't shown", enabled: "can be used", disabled: "is greyed out" };
export function plainExpect(e) {
  if ("url" in e) return `Ends up on ${e.url}`;
  if ("count" in e) return `Shows ${wantText(e)} ${targetsText(e.count, wantsOne(e))}`;
  const k = Object.keys(CHECK_TEXT).find((x) => x in e);
  return `${cap(targetText(e[k]))} ${CHECK_TEXT[k]}`;
}

export function plainCheck(e, saw) {
  if ("url" in e) { const at = saw.match(/^URL was (.*)$/)?.[1]; return at ? `Ended up on ${at} instead of ${e.url}` : `Didn't end up on ${e.url}`; }
  if ("count" in e) {
    const n = saw.match(/^(\d+) matched$/)?.[1] ?? "?";
    return `Found ${n} ${targetsText(e.count, n === "1")}, expected ${wantText(e)}`;
  }
  const k = ["visible", "hidden", "enabled", "disabled"].find((x) => x in e), t = targetText(e[k]);
  if (saw === "Nothing matched") return `Didn't see ${t}`;
  if (saw === "Matched but not visible") return `${cap(t)} is on the page but hidden`;
  if (saw === "Still visible") return `${cap(t)} never went away`;
  if (saw === "Disabled") return `${cap(t)} was there but greyed out`;
  if (saw === "Enabled") return `${cap(t)} could still be used`;
  return `Something went wrong: ${String(saw).split("\n")[0]}`;
}

// ---------- Journeys: who is using the app, and the state they are in ------------------------------
const CONTEXT_STATES = { owner: "Owner", collaborator: "Collaborator" };
const given = (s) => (typeof s === "string" && s.trim() ? s.trim() : null);
const isContext = ({ name, kind }) => kind === "context" || Object.hasOwn(CONTEXT_STATES, name);
// Who: Visitor, Member, or a second kind of account by its name ("Admin");
// a role config's `user` wins. Owner and collaborator are a member's
// relation to a record, so they belong to Member unless the config says
export function roleUser({ name, kind, user } = {}) {
  if (given(user)) return given(user);
  if (name === "guest") return "Visitor";
  return isContext({ name, kind }) || name === "member" || name === "user" ? "Member" : cap(String(name));
}
// The state they are in: Signed out, Signed in, Owner, Collaborator; a role
// config's `label` wins
export function roleState({ name, kind, label } = {}) {
  if (given(label)) return given(label);
  if (name === "guest") return "Signed out";
  return isContext({ name, kind }) ? CONTEXT_STATES[name] ?? cap(String(name)) : "Signed in";
}
// A person's states in reading order: signed out, signed in, then their
// relations to a record, each group as the roles came
export function journeyOrder(roles) {
  const rank = (r) => (r.name === "guest" ? 0 : isContext(r) ? 2 : 1);
  return roles.map((r, i) => [r, i]).sort(([a, i], [b, j]) => rank(a) - rank(b) || i - j).map(([r]) => r);
}
// The journey in a sentence: "Visitor", "Member · Owner", "Admin · Signed in"
export function roleLabel(role = {}) {
  const user = roleUser(role), state = roleState(role);
  return state === "Signed out" ? user : `${user} · ${state}`;
}

// Why a test did not run, as a code for the agent and a sentence for a person
export const NOT_RUN = {
  "no-url": () => "Didn't run: the app wasn't running",
  only: () => "Didn't run: outside the selected tests",
  // Only ever shown inside the journey it is about, so it doesn't name it
  session: () => "Didn't run: no saved sign-in for this journey",
  writes: () => "Didn't run: it saves data, and saving was off",
  // A save to a host in settings.writeHosts is never sent
  "hosted-save": (host) => `Didn't run to the end: it saves to ${host}, and tests only save on this computer`,
  pattern: (thing) => `Didn't run: needs a real ${thing} to open`,
  // The repository's own tests: no report says how the last run went
  "not-run-yet": () => "Not run yet",
  "skipped-in-code": () => "Skipped in your code",
  // The agent's suite in a live garden: edited since the run that saw it
  "edited-since-run": () => "Changed since your last run",
};
// What to do about each, for COVERAGE.md and the agent's prompts
export const NOT_RUN_FIX = {
  "no-url": "Start the app's dev server, then run vibegarden test.",
  only: "Remove --only or choose text that matches this test's id or page.",
  session: "Sign in for this journey with vibegarden signin <who>, then run vibegarden test again.",
  writes: "Run vibegarden test with --reset and the app's reset command, or with --allow-writes when it has none.",
  "hosted-save": "Point the app at a local backend while testing (for Supabase, supabase start), so the save happens on this computer.",
  pattern: "Replace the :param in the test's goto with a real id that exists in the local app.",
  "not-run-yet": "Run it with the repository's test runner and keep its report (a JSON or JUnit reporter), then run vibegarden again.",
  "skipped-in-code": "Remove the skip from the test, or leave it skipped on purpose.",
  "edited-since-run": "Run vibegarden on the app again to see how the changed test does.",
};
// The next thing a person can do about each, under its sentence in the
// garden: a command to run, or what to ask their agent for. `who` names
// the sign-in, as vibegarden signin takes it
export const NOT_RUN_NEXT = {
  "no-url": () => "Start your app, then run vibegarden test.",
  only: () => "Run vibegarden test without --only to include it.",
  session: (who = "member") => `Sign in once with vibegarden signin ${who}, then run vibegarden test.`,
  writes: () => "Ask your agent to let this test save data on this computer.",
  "hosted-save": () => "Ask your agent to point the app at a local backend while it's tested.",
  pattern: () => "Ask your agent to give this test a real one from your local app.",
  "not-run-yet": () => "Run your own tests once with a report, then run vibegarden again.",
  "skipped-in-code": () => "Ask your agent to take the skip out, or leave it skipped on purpose.",
  "edited-since-run": () => "Run vibegarden test to see how it does now.",
};
// A test planned but never written
export const MISSING_NEXT = "Ask your agent to write it.";
// "/items/:id" needs a real item; "/runs/:run" a real run
export function patternThing(path) {
  const seg = path.split("/").filter(Boolean);
  const at = seg.findIndex((s) => s.startsWith(":"));
  const param = seg[at]?.slice(1) ?? "";
  const before = at > 0 ? seg[at - 1] : "";
  const word = param && param !== "id" && param !== "slug" ? param : before.replace(/s$/, "") || "record";
  return word.replace(/[-_]/g, " ");
}

// ---------- A test in one plain sentence -----------------------------------------------------------
// What a test checks, told as what a person does and then sees: "When a
// visitor clicks “Annual”, they see “$5/mo”". Built from the lines the run
// recorded (stepText and plainExpect above), so it needs no test file and
// reads the same in a saved report. A test with neither steps nor checks (a
// repository's own test, one never written) keeps its name, tidied:
// "should_show_the_plans" → "Show the plans"
const article = (w) => (/^[aeiou]/i.test(w) ? "an " : "a ") + w;
const listText = (xs) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`);
const lower = (s) => s[0].toLowerCase() + s.slice(1);
const MAX_VALUE = 24;
function testAction(line, path, pageName) {
  let m;
  if ((m = line.match(/^Go to (\S+)$/))) return m[1] === path ? null : `opens ${pageName(m[1])}`;
  if ((m = line.match(/^Click (.+)$/s))) return `clicks ${quote(m[1])}`;
  if ((m = line.match(/^Fill (.+?) with “(.*)”$/s))) {
    if (!m[2] || /^•+$/.test(m[2])) return `fills in ${quote(m[1])}`;
    return m[2].length > MAX_VALUE ? `types a long text into ${quote(m[1])}` : `types ${quote(m[2])} into ${quote(m[1])}`;
  }
  if ((m = line.match(/^Fill (.+?) with \d+ × /s))) return `types a very long text into ${quote(m[1])}`;
  if ((m = line.match(/^Choose “(.*)” in (.+)$/s))) return `picks ${quote(m[1])} in ${quote(m[2])}`;
  if ((m = line.match(/^Press (\S+)/))) return `presses ${m[1]}`;
  return null;
}
function testOutcome(line, pageName) {
  let m;
  if ((m = line.match(/^Ends up on (\S+)$/))) return `end up on ${pageName(m[1])}`;
  if ((m = line.match(/^Shows (.+)$/s))) return `see ${m[1]}`;
  if ((m = line.match(/^The text (“.*”) shows$/s))) return `see ${m[1]}`;
  if ((m = line.match(/^(.+) shows$/s))) return `see ${lower(m[1])}`;
  if ((m = line.match(/^(.+) isn't shown$/s))) return `don’t see ${lower(m[1])}`;
  if ((m = line.match(/^(.+) can be used$/s))) return `can use ${lower(m[1])}`;
  if ((m = line.match(/^(.+) is greyed out$/s))) return `see ${lower(m[1])} greyed out`;
  return null;
}
export function tidyTestName(name) {
  const words = String(name ?? "").trim()
    .replace(/([a-z])([A-Z])/g, (_, a, b) => `${a} ${b.toLowerCase()}`).replace(/_+/g, " ").replace(/\s+/g, " ")
    .replace(/^(test|it)\s+/i, "").replace(/^should\s+/i, "");
  return words ? cap(words) : String(name ?? "");
}
// test: a test node ({ label, path, steps: [{ text }], expect: [{ text }] }).
// who: the journey's user ("Visitor", "Member"); pageName: path → page name
export function plainTest(test, { who = "Visitor", pageName = (p) => p } = {}) {
  const lines = (xs) => (xs ?? []).map((x) => (typeof x === "string" ? x : x?.text)).filter(Boolean);
  const steps = lines(test.steps), checks = lines(test.expect);
  if (!steps.length && !checks.length) return tidyTestName(test.label);
  // A step that makes a request fail sets the scene rather than being something the person does
  const offline = steps.some((s) => /^Make .+ (fail with \S+|drop)$/.test(s));
  let actions = steps.map((s) => testAction(s, test.path, pageName)).filter(Boolean);
  if (actions.length > 3) actions = [actions[0], "…", ...actions.slice(-2)];
  let outcomes = checks.map((c) => testOutcome(c, pageName)).filter(Boolean);
  // Staying on its own page goes without saying when something else is checked
  const stay = `end up on ${pageName(test.path)}`;
  if (outcomes.length > 1) outcomes = outcomes.filter((o) => o !== stay);
  if (outcomes.length > 2) outcomes = [outcomes[0], `${outcomes.length - 1} more things`];
  // "they see “$120” and “$390”", not "see … and see …"
  outcomes = outcomes.map((o, i) => (i && o.startsWith("see ") && outcomes[i - 1].startsWith("see ") ? o.slice(4) : o));
  const person = article(String(who).toLowerCase());
  if (!actions.length) actions = [`opens ${pageName(test.path)}`];
  const did = listText(actions).replace(", …,", ", …") + (offline ? " while the app can’t reach its server" : "");
  if (!outcomes.length) return `${cap(person)} ${did}`;
  return `When ${person} ${did}, they ${listText(outcomes)}`;
}
// A test as it is named wherever a person reads it (the garden, the bubble,
// the CLI's summary): its sentence, with the journey's user and the pages'
// names from its graph. One never written keeps its title, already plain
export function shownTest(graph, test) {
  if (test.status === "missing") return test.label;
  const role = graph?.roles?.find((r) => r.name === test.role) ?? { name: test.role };
  const pageName = (path) => graph?.nodes?.find((p) => p.type === "page" && p.role === test.role && p.path === path)?.label ?? path;
  return plainTest(test, { who: roleUser(role), pageName });
}
