// The five changes a garden shows and builds: the newest that touched a page,
// the first, and three between them by place in the history, not by date
// (docs/specs/2026-12-23-five-stops-design.md). Nothing here reads git or the
// disk: what each came to is told by src/host/stops.mjs, which builds them.

export const STOPS = 5;
// The stops between are picked again once the history has grown by this much:
// until then a new change moves the newest alone
const GROWN = 1.25;
// A stop that looks the same before and after gives its place to a neighbour
// no further off than this, so many of them looked at: the newest's are the
// next newest, any other's those whose code changed most of what is drawn
const NEAR = 6, TRIES = { newest: 3, other: 2 };

// A pick between the first and the latest whose code changed next to nothing of
// what is drawn (SLIGHT) gives its place, unopened, to one close by that changed
// far more (PLENTY): two versions of the app are started to find that such a
// one shows nothing. Close by is a quarter of the way to the next stop at most
const SLIGHT = 20, PLENTY = 60, CLOSE = 4;

// Files nothing on a page is drawn from: tests, docs at the root or under
// docs/, the settings of lint, formatting, CI and the editor. A change of
// these alone has nothing to show, and no version of it is started
const UNDRAWN = [
  /(^|\/)(__tests__|__mocks__|tests?|e2e|cypress|playwright)\//, /\.(test|spec|stories)\.[cm]?[jt]sx?$/, /^([^/]+|docs\/.+)\.md$/i,
  /(^|\/)\.(github|husky|vscode|changeset|storybook)\//, /(^|\/)\.(eslintrc|eslintignore|prettierrc|prettierignore|editorconfig|gitignore|gitattributes|npmrc|nvmrc|node-version|tool-versions)/,
  /(^|\/)(eslint|prettier|knip|commitlint|lint-staged|vitest|jest|playwright|cypress|renovate|stylelint|cspell)\.config\.[cm]?[jt]s$/, /(^|\/)(knip|renovate|cspell|commitlint)\.jsonc?$/,
  /(^|\/)(LICENSE|CHANGELOG|CODEOWNERS|CONTRIBUTING|SECURITY)(\.[a-z]+)?$/i,
];
// app/tests/page.tsx is a page called Tests, and what stands beside it is its own
const A_PAGE = /(?:^|\/)(?:app|pages|routes)\/(?:.*\/)?(?:tests?|e2e|playwright|cypress)\/(?!.*\.(?:test|spec|stories)\.)[^.]*\.[cm]?[jt]sx$/;
const draws = (path) => A_PAGE.test(path) || !UNDRAWN.some((pattern) => pattern.test(path));
export const undrawn = (entry) => !!entry?.files?.length && !entry.files.some((f) => draws(f.path));
export const drawnFrom = (entry) => (entry?.files ?? []).map((f) => f.path).filter(draws);

// The code behind an app that no page's or part's list names: the check before
// pages open, the app's settings, the environment it needs, its access rules
const BEHIND = /(^|\/)((middleware|proxy|(next|nuxt)\.config)\.[cm]?[jt]s|vercel\.json|netlify\.toml|firebase\.json|(firestore|storage|database)\.rules(\.json)?|\.env(\.[\w.-]+)?|[^/]+\.prisma)$|(^|\/)(migrations|drizzle)\/.*\.sql$/;

// A change that touched a page, by its own code, code it shares or the code
// behind it, or that code where no page is known to use it (a webhook, a
// setting), which has a line of its own (change-backend.mjs), or the code of a
// behaviour example. One that comes to nothing gives its place away
export const counts = (entry) => ([entry?.pages, entry?.pagesBehind, entry?.shared, entry?.parts, entry?.logic, entry?.gone, entry?.notes].some((list) => list?.length > 0) || !!entry?.files?.some((f) => BEHIND.test(f.path))) && !undrawn(entry);

// Where the stops stand among n changes, the newest at 0
export const placesOf = (n) => (n <= STOPS ? Array.from({ length: n }, (_, i) => i) : Array.from({ length: STOPS }, (_, i) => Math.round((i * (n - 1)) / (STOPS - 1))));

// changes: the history, newest first. held: what was picked last ({ of, base }).
// alike: the ids that turned out to look the same before and after. weight(id):
// how much of what is drawn a change's code changed, undefined where it isn't read.
// Gives { of, base, ids, near, slight }: how many changes the picks were made
// among, the picks, the stops, a neighbour in the place of a pick that looks the
// same or changed next to nothing, the neighbours whose weight says which stands
// in for one that looks the same, and those whose weight says which picks are
// slight. All newest first
export function pickStops(changes, { held = null, alike = new Set(), weight = () => undefined } = {}) {
  const list = (changes ?? []).filter(counts), n = list.length, at = new Map(list.map((c, i) => [c.id, i]));
  let places = placesOf(n), of = n;
  if (held?.base?.length === STOPS && n < GROWN * held.of) {
    // The newest is always the newest; the others stay where they are
    const kept = held.base.slice(1).map((id) => at.get(id) ?? -1);
    if (kept.every((place, i) => place > (i ? kept[i - 1] : 0))) [places, of] = [[0, ...kept], held.of];
  }
  // last: where the stop before stands. The next is always older, so two beside
  // each other never share a stand-in or change places
  let last = -1;
  const near = [], slight = [], heavier = (a, b) => (weight(b.id) ?? 0) - (weight(a.id) ?? 0);
  const standIn = (place, i) => {
    const pick = list[place], reach = i && i < places.length - 1 ? Math.min(NEAR, Math.floor(Math.min(place - places[i - 1], places[i + 1] - place) / CLOSE)) : 0;
    if (reach && pick.kind !== "prompt" && !pick.logic?.length) {
      const close = Array.from({ length: reach }, (_, k) => [list[place + k + 1], list[place - k - 1]]).flat();
      slight.push(pick.id, ...close.map((c) => c.id));
      const far = weight(pick.id) < SLIGHT ? close.filter((c) => weight(c.id) >= PLENTY && c.kind !== "prompt" && (repacks(pick) || !repacks(c)) && at.get(c.id) > last) : [];
      const more = far.sort(heavier).slice(0, TRIES.other).find((c) => !alike.has(c.id));
      if (more) return more.id;
    }
    if (!alike.has(pick.id)) return pick.id;
    // The older first; before the first change there is none
    const first = i === places.length - 1 && i > 0, older = i < places.length - 1 ? places[i + 1] : n;
    const far = Array.from({ length: i ? NEAR : TRIES.newest }, (_, k) => k + 1), steps = !i ? far : first ? far.map((k) => -k) : far.flatMap((k) => [k, -k]);
    const beside = steps.map((step) => place + step).filter((p) => p > last && p < older && p < n).map((p) => list[p]);
    if (i) {
      near.push(...beside.map((c) => c.id));
      beside.sort((a, b) => repacks(a) - repacks(b) || heavier(a, b));
    }
    return beside.slice(0, i ? TRIES.other : TRIES.newest).find((c) => !alike.has(c.id))?.id ?? pick.id;
  };
  const ids = places.map((place, i) => {
    const id = standIn(place, i);
    last = at.get(id);
    return id;
  });
  return { of, base: places.map((place) => list[place].id), ids: [...new Set(ids)], near, slight };
}

// The stops once the five are fixed (docs/specs/2026-12-24-fixed-five-design.md):
// every counted change made since the newest of them, then the five, newest
// first. One made since that turned out to look the same is left out; a prompt
// stays, as the person's own words. A fixed one gone from the history drops
// out and none takes its place. null where none of the five is left: they are
// picked afresh.
// since: when the newest of the five was made. Where that one is gone (its
// commit amended or rebased), what stood between it and the next isn't taken
// for made since: only what is as new as it was
// added: those a person asked for between them, each in its own place, whatever
// it shows (docs/specs/2026-12-30-build-between-design.md)
export function fixedStops(changes, fixed, alike = new Set(), since = null, added = []) {
  const all = changes ?? [], at = new Map(all.map((c, i) => [c.id, i])), kept = (fixed ?? []).filter((id) => at.has(id));
  if (!kept.length) return null;
  const newest = Math.min(...kept.map((id) => at.get(id))), from = kept[0] === fixed[0] ? NaN : Date.parse(since);
  const asked = new Set(added.filter((id) => at.has(id) && !kept.includes(id)));
  const made = (c) => asked.has(c.id) || (counts(c) && (c.kind === "prompt" || !alike.has(c.id)) && !(Date.parse(c.at) < from));
  const between = [...asked].filter((id) => at.get(id) > newest);
  return [...all.slice(0, newest).filter(made).map((c) => c.id), ...(between.length ? [...kept, ...between].sort((a, b) => at.get(a) - at.get(b)) : kept)];
}

// What stands between each two of the changes listed (ids, newest first) and
// could be built: those that count, less those known to look the same. Only
// the gaps with something in them: { older, newer, ids }, newest first
export function gapsOf(changes, ids, alike = new Set()) {
  const all = changes ?? [], at = new Map(all.map((c, i) => [c.id, i])), gaps = [];
  for (let i = 0; i < ids.length - 1; i++) {
    const [newer, older] = [ids[i], ids[i + 1]], within = all.slice(at.get(newer) + 1, at.get(older)).filter((c) => counts(c) && !alike.has(c.id) && !ids.includes(c.id));
    if (within.length) gaps.push({ older, newer, ids: within.map((c) => c.id) });
  }
  return gaps;
}

// One that changed which packages the app has: two sets of them to install, where
// a neighbour that didn't runs on those its place has
const PACKAGES = /(^|\/)(package\.json|npm-shrinkwrap\.json|package-lock\.json|pnpm-lock\.yaml|yarn\.lock|bun\.lockb?)$/;
const repacks = (entry) => !!entry.files?.some((f) => PACKAGES.test(f.path));

// The commit whose app a stop shows: a commit's own, the last one a prompt's
// work landed in, else the newest made by the time it was typed
export function stopCommit(entry, commits = []) {
  if (entry?.recipe?.commit) return entry.recipe.commit;
  if (entry?.landed?.length) return entry.landed.at(-1);
  const at = Date.parse(entry?.at);
  return commits.find(([, ms]) => ms <= at)?.[0] ?? null;
}
