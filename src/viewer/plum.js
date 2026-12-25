// ---------- Plum: the tree at Chinese New Year ---------------------------------------------------
// While Chinese New Year is on (festive.js) the same pages stand on a plum
// tree in flower: every page where it is on the ordinary tree, on darker wood
// that bends more on its way, with blossom for leaves. What the tree says is
// unchanged: a page with a picture is in flower, a pending one is a bare
// branch. The blossom is the page's own leaves turned (crownOf, leaves.js),
// so it grows, mutes, sways and moves with the wood as they do. The young
// trees of an open plot stay leafy. m.plum: how far tree m is one, 0 to 1,
// in between only in a move (reshape.js)
// Of a page's leaves, the share that turn into flowers and into buds; the
// rest fall, since a plum in flower has no leaves and shows its branches
const BLOOM_SHARE = 0.23, BUD_SHARE = 0.13;
// How much more its wood bends than the ordinary tree's
const PLUM_BEND = 2.3;
const PLUM_WOOD = { twig: [98, 74, 70], bark: [70, 52, 50], old: [46, 36, 37] }, PLUM_WOOD_NIGHT = { twig: [158, 132, 128], bark: [126, 104, 102], old: [98, 82, 82] };
const inPlum = (m = model) => (m?.plum ?? 0) >= 0.5;

// Turns a page's leaves into blossom, k of them, each in a moment of its own.
// A leaf's 11th place says its shape: "bloom" or "bud" here, true for a fir's
// frond, none for a leaf
function blossomed(leaves, path, k) {
  const out = [], seed = hash(`${path}:plum`) % 997;
  leaves.forEach((l, i) => {
    const roll = ((i + seed) * 0.7548777) % 1, turn = ((i + seed) * 0.5698403) % 1;
    if (turn >= k) { out.push(l); return; }
    // A pink or two off its neighbours', so each flower stands out from the next
    const tone = clamp(l[5] + ((i * 7 + seed) % 5) - 2, 0, LEAF_TONES - 1);
    if (roll < BLOOM_SHARE) out.push([l[0], l[1], l[2], l[3], l[4] * (0.86 + 0.3 * turn), tone, ...l.slice(6, 10), "bloom"]);
    else if (roll < BLOOM_SHARE + BUD_SHARE) out.push([l[0], l[1], l[2], l[3], l[4] * 0.42, ...l.slice(5, 10), "bud"]);
  });
  return out;
}
// A flower of five round petals, its middle a little out along its stalk
const PETALS = Array.from({ length: 5 }, (_, i) => [Math.cos((i * Math.PI * 2) / 5), Math.sin((i * Math.PI * 2) / 5)]);
function bloomPath(P, x, y, ux, uy, L) {
  const cx = x + ux * L * 0.3, cy = y + uy * L * 0.3, r = L * 0.25, d = L * 0.29;
  for (const [c, s] of PETALS) {
    const px = cx + (ux * c - uy * s) * d, py = cy + (uy * c + ux * s) * d;
    P.moveTo(px + r, py); P.arc(px, py, r, 0, Math.PI * 2);
  }
}
function budPath(P, x, y, ux, uy, L) {
  const px = x + ux * L * 0.4, py = y + uy * L * 0.4, r = L * 0.42;
  P.moveTo(px + r, py); P.arc(px, py, r, 0, Math.PI * 2);
}
// Its stamens, gold in the middle of the flower
function heartPath(P, x, y, ux, uy, L) {
  const cx = x + ux * L * 0.3, cy = y + uy * L * 0.3, r = L * 0.085;
  P.moveTo(cx + r, cy); P.arc(cx, cy, r, 0, Math.PI * 2);
}
