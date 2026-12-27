# Finding a pinned part again, on real pages

27 December 2026. For step 2A of [change lines](../specs/2026-12-26-change-lines-design.md): what a person pinned with **Edit page** is found again on a version's frozen page (`partAt` in `src/change-asked.mjs`), so that what changed there can stand under their words.

**What was held against what.** 294 frozen pages in 29 stores left from judging visual changes on public apps, some of them the same app in two runs. On each, every part **Edit page** would offer (23,470) was looked for by its words and size, without its place, which is all there is where the page was picked at another width.

| | First try | With two guards |
|---|---|---|
| Pages | 116 | 294 |
| Found | 4,671 of 9,380 | 9,786 of 23,470 |
| Another part than the one picked | 104 (2.2%) | 49 (0.5%) |

The limit in the spec is 1 in 50 for what is said to be **Seen on the page**. The first try counted a page a few pixels lower in one reading as wrong; the second doesn't, so the two columns are not quite the same measure.

**The guards.** The same words elsewhere on the page were nearly every mistake. A part whose name was on the page more than once as it was picked is no longer found by its name, and one of quite another size is not it.

**What is left:** 26 of the 49 are one heading whose letters are animated apart, on one app's pages; most others are a name that stands once in what is kept and twice on the page.

**Not found is the common case**, more than half: an icon with no name, a box with only a layout, a name that is there twice. Those edits have the person's words alone, unless their place was measured at 1280 px.

**Not measured:** edits really sent to an agent, from the prompt to the lines under it. That chain is covered by tests alone (`test/change-asked.test.mjs`, `test/send.test.mjs`, `test/visual-history.test.mjs`).
