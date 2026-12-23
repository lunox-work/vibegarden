// The order comparisons ahead open versions in (visual-history.mjs): by
// version, not by change. Every page a block of changes wants of one version
// is a visit to that version, and the visits go the likeliest to show
// something first and then in the order of the history, newest first, so a
// change's two sides are one after the other and a copy of the app kept
// running mostly crosses one change's diff at a time. Those whose packages are to be installed go after the rest, once
// their set is whole, and their sets are installed one at a time beside the
// walk, the likeliest to show something first.
// Spec: docs/specs/2026-12-19-walk-history-design.md

// Where a version stands in the window, newest first: a change's after at
// 2 × place, its before at 2 × place + 1. Between two changes one after the
// other the older's after is the newer's before, and is put at the newer's
export const placeOf = (place, side) => 2 * place + (side === "before" ? 1 : 0);

// The visits of a pass: each want ({ key, version, job }) with where its
// change is (at(job): { place, likely }) and whether its version's packages
// are to be installed (installs(version)). One visit for each start of a
// version (startOf), each page in it once; its place the newest it serves,
// how likely it is the likeliest it serves. A want two jobs share (the same
// capture) is one, with both jobs (want.jobs)
export function visitsOf(wants, { startOf, at, installs }) {
  const visits = new Map();
  for (const want of wants) {
    const start = startOf(want), { place, likely } = at(want.job);
    const side = want.version === want.job.versions[0] ? "before" : "after";
    let visit = visits.get(start);
    if (!visit) visits.set(start, visit = { start, version: want.version, wants: new Map(), jobs: new Set(), place: Infinity, likely: Infinity, installs: !!installs(want.version) });
    if (!visit.wants.has(want.key)) visit.wants.set(want.key, { ...want, jobs: [] });
    visit.wants.get(want.key).jobs.push(want.job);
    visit.jobs.add(want.job);
    visit.place = Math.min(visit.place, placeOf(place, side));
    visit.likely = Math.min(visit.likely, likely);
  }
  return [...visits.values()].map((visit) => ({ ...visit, wants: [...visit.wants.values()] }));
}

// The walk: those that need no install first, and in each part the likeliest
// to show something first, then in the history's order, newest first
export const walkOrder = (visits) => [...visits].sort((a, b) => Number(a.installs) - Number(b.installs) || a.likely - b.likely || a.place - b.place || (a.start < b.start ? -1 : 1));

// The installs: the likeliest to show something first, then newest first
export const installOrder = (visits) => visits.filter((visit) => visit.installs).sort((a, b) => a.likely - b.likely || a.place - b.place || (a.start < b.start ? -1 : 1));

// Whether the install at this place in their order may begin. Installs and the
// starts of copies take turns, so one too early holds back what the walk opens
// next. While a version that needs none is still to be walked, they go on
// beside the walk. Once every one left needs its own, each waits until those
// before it are up (up: a Set of starts): the first change to show wants two
// versions, and not the third's packages before the second's start
export const mayInstall = (at, order, { queue, up }) => queue.some((visit) => !visit.installs) || order.slice(0, at).every((visit) => up.has(visit.start));

// The next visit to make: the first in order whose packages are ready (ready:
// a Set of starts whose install has ended), or -1 where every one left waits
// on an install
export const nextVisit = (queue, ready) => queue.findIndex((visit) => !visit.installs || ready.has(visit.start));

// So many at a time, one heavy thing by default: an install, or a copy of
// the app started on a set. take() settles with its release once there is room
export function createGate(most = 1) {
  let going = 0;
  const waiting = [];
  return {
    async take() {
      while (going >= most) await new Promise((go) => waiting.push(go));
      going++;
      let given = false;
      return () => {
        if (given) return;
        given = true;
        going--;
        waiting.shift()?.();
      };
    },
    get held() { return going > 0; },
  };
}
