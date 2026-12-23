# A tab kept ready for the next page (2026-12-23)

In a version's before and after, each page is opened in a browser tab of its own. Opening one was the slowest part: about 10 s, summed over the pages, of a run that took 15 s. The likely cause is that Chromium starts a new tab's process just as another tab is being closed.

Two tabs are now opened ahead (`src/ready-tab.mjs`), with nothing loaded in them, so a page takes one that is there.

`npm run bench` on the made-up app, old code (6c6e728) and new in turn, three rounds, on a Mac at a load of 3 to 5. Medians, with the fastest and slowest run:

| | Before | After | Change |
|---|---|---|---|
| Visitor, all of it | 15.1 s (14.5–16.0) | 11.7 s (11.7–12.6) | 22% less |
| Visitor, first to show | 11.8 s (11.1–12.6) | 9.6 s (9.6–10.4) | 19% less |
| Member, all of it | 14.9 s (14.7–15.1) | 10.8 s (10.6–11.1) | 27% less |
| Member, first to show | 8.1 s (7.8–8.2) | 6.5 s (6.4–6.6) | 20% less |

Waiting for a tab went from 10.6 s to 3.5 s (Visitor) and from 10.0 s to 2.5 s (Member). A picture of each side takes longer (0.3 to 1.2 s, and 0.7 to 2.8 s), most likely because the next tabs open meanwhile. Every change came to the same result with both.

Timed on the made-up app alone, not yet on a real one.
