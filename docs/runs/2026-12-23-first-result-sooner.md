# The first before and after, sooner (2026-12-23)

What the first change to show something waits for, read from the work log of a real app's newest 6 days (Visitor) on a Mac at a load of about 20, with other sessions' tests running. It came after 94 s. At a load of 5 it comes after 27 to 30 s. About 40 of the 94 s were the work waiting on itself:

| | |
|---|---|
| Two versions' packages were installed before the first copy started, which needed only its own | 10 s |
| A third version's packages were installed before the second copy started, which the first result needed | 11 s |
| Pages with both sides in waited for the last page of their version, and four pages shared two ready tabs | up to 19 s |

No wait a page needs was made shorter. What changed is the order:

- **A page is compared as soon as both its sides are in** (`kept` in `visitOne`).
- **Where every version left needs packages of its own, a version's are installed only once the one before it is up** (`mayInstall`), beside its pages. A copy that has started gives its turn back at once, not after its pages.
- **Four tabs are kept ready, one for each page opened at once**, and a comparison's two pictures take theirs from them. Without the second part the tabs being opened ahead held up the pictures: 0.9 → 6.2 s in all on the made-up app.

`npm run bench`, old code (a7605d1) and new in turn, at loads of 2 to 6. Medians, with the fastest and slowest run:

| | before | after | |
|---|---|---|---|
| Made-up app, Visitor: first to show | 8.4 s (8.4–8.6) | 7.5 s (7.3–7.6) | faster |
| all of it | 10.3 s (10.2–10.5) | 10.3 s (10.1–10.6) | the same |
| Made-up app, Member: first to show | 6.4 s (6.4–6.7) | 5.8 s (5.7–5.9) | faster |
| all of it | 10.6 s (10.5–10.8) | 10.5 s (10.5–10.6) | the same |
| Real app, Visitor, before the pictures took ready tabs: first to show | 27.3 s (26.5–27.3) | 17.7 s (17.5–19.4) | faster |
| all of it | 61.0 s (60.2–61.0) | 56.4 s (55.2–59.8) | faster |
| Real app, Visitor, as it is now: first to show | 29.8 s (29.3–35.8) | 21.5 s (19.4–32.5) | not clear |
| all of it | 70.3 s (68.8–89.6) | 65.5 s (65.3–94.2) | not clear |

Four rounds on the made-up app, three on the real one. The last round of the last pair met other work on the machine, on both sides.

On the busy machine, one run each before the pictures took ready tabs: the first to show at 65 s, from 94 s, and all of it in 164 s, from 219 s.

Every change came to the same result in every run, and in the busy pair 64 of 64 sides were copied the same.

## Not done

- The first version still waits for its own packages: 14 to 18 s of the busy runs.
- A shorter list of what the first result needs: here the likeliest change was the first to show, so its order was right.
- Next.js, and a real app behind a sign-in.
