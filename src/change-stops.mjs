// The five changes a garden shows and builds: the newest that touched a page,
// the first, and three between them by place in the history, not by date
// (docs/specs/2026-12-23-five-stops-design.md). Nothing here reads git or the
// disk: what each came to is told by src/host/stops.mjs, which builds them.

export const STOPS = 5;
// The stops between are picked again once the history has grown by this much:
// until then a new change moves the newest alone
const GROWN = 1.25;
// A stop that looks the same before and after gives its place to a neighbour,
// so many of them looked at
const TRIES = 3;

// Files nothing on a page is drawn from: tests, docs at the root or under
// docs/, the settings of lint, formatting, CI and the editor. A change of
// these alone has nothing to show, and no version of it is started
const UNDRAWN = [
  /(^|\/)(__tests__|__mocks__|tests?|e2e|cypress|playwright)\//, /\.(test|spec|stories)\.[cm]?[jt]sx?$/, /^([^/]+|docs\/.+)\.md$/i,
  /(^|\/)\.(github|husky|vscode|changeset|storybook)\//, /(^|\/)\.(eslintrc|eslintignore|prettierrc|prettierignore|editorconfig|gitignore|gitattributes|npmrc|nvmrc|node-version|tool-versions)/,
  /(^|\/)(eslint|prettier|knip|commitlint|lint-staged|vitest|jest|playwright|cypress|renovate|stylelint|cspell)\.config\.[cm]?[jt]s$/, /(^|\/)(knip|renovate|cspell|commitlint)\.jsonc?$/,
  /(^|\/)(LICENSE|CHANGELOG|CODEOWNERS|CONTRIBUTING|SECURITY)(\.[a-z]+)?$/i,
];
const draws = (path) => !UNDRAWN.some((pattern) => pattern.test(path));
export const undrawn = (entry) => !!entry?.files?.length && !entry.files.some((f) => draws(f.path));
export const drawnFrom = (entry) => (entry?.files ?? []).map((f) => f.path).filter(draws);

// A change that touched a page, by its own code or the code behind it, or the
// code of a behaviour example, which may be on no page's own list
export const counts = (entry) => [entry?.pages, entry?.pagesBehind, entry?.logic].some((list) => list?.length > 0) && !undrawn(entry);

// Where the stops stand among n changes, the newest at 0
export const placesOf = (n) => (n <= STOPS ? Array.from({ length: n }, (_, i) => i) : Array.from({ length: STOPS }, (_, i) => Math.round((i * (n - 1)) / (STOPS - 1))));

// changes: the history, newest first. held: what was picked last ({ of, base }).
// alike: the ids that turned out to look the same before and after.
// Gives { of, base, ids }: how many changes the picks were made among, the
// picks, and the stops, a neighbour in the place of a pick that looks the
// same. All newest first
export function pickStops(changes, { held = null, alike = new Set() } = {}) {
  const list = (changes ?? []).filter(counts), n = list.length, at = new Map(list.map((c, i) => [c.id, i]));
  let places = placesOf(n), of = n;
  if (held?.base?.length === STOPS && n < GROWN * held.of) {
    // The newest is always the newest; the others stay where they are
    const kept = held.base.slice(1).map((id) => at.get(id) ?? -1);
    if (kept.every((place, i) => place > (i ? kept[i - 1] : 0))) [places, of] = [[0, ...kept], held.of];
  }
  const ids = places.map((place, i) => {
    if (!alike.has(list[place].id)) return list[place].id;
    // The older first; before the first change there is none
    const last = i === places.length - 1 && i > 0, newer = i ? places[i - 1] : -1, older = i < places.length - 1 ? places[i + 1] : n;
    const steps = !i ? [1, 2, 3] : last ? [-1, -2, -3] : [1, -1, 2, -2, 3, -3];
    const near = steps.map((step) => place + step).filter((p) => p > newer && p < older && p < n).slice(0, TRIES).map((p) => list[p].id);
    return near.find((id) => !alike.has(id)) ?? list[place].id;
  });
  return { of, base: places.map((place) => list[place].id), ids: [...new Set(ids)] };
}

// The commit whose app a stop shows: a commit's own, the last one a prompt's
// work landed in, else the newest made by the time it was typed
export function stopCommit(entry, commits = []) {
  if (entry?.recipe?.commit) return entry.recipe.commit;
  if (entry?.landed?.length) return entry.landed.at(-1);
  const at = Date.parse(entry?.at);
  return commits.find(([, ms]) => ms <= at)?.[0] ?? null;
}
