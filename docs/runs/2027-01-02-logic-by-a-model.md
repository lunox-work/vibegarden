# Logic changes of pull requests, read by a model

2 January 2027. [Spec](../specs/2027-01-01-github-app-design.md#what-it-does-differently). The hosted app shows which pages look different and says nothing of what an app does differently. Can a model say it well enough to stand in the comment?

## How

Twenty merged pull requests of twenty public web apps, none chosen by hand: repositories were found by topic, put in an order by a hash, and each gave its first pull request that changes 15 to 900 lines of source. Libraries and apps without pages were taken out by name before anything was read. Four more were for trying the wording, which wasn't changed after the twenty were begun.

Three ways were held against each other:
- **The rules**, as the garden has them (`src/change-code.mjs`), on a repository of two commits made from the same files.
- **One request:** Sonnet 5.6 at medium effort gets the title, the description, the diff and the changed files whole, and has no tools (`service/reader/lines.mjs`).
- **With a look round:** the same, and it may search and read the rest of the code.

A line of the model's stands only if it copies code from a line the pull request changed. Eight at most are kept.

An Opus 5.6 reader per pull request first listed what changed, from the code alone. A new session then judged the lines against the code, the model's two ways pooled and shuffled, the rules' by themselves.

## What came of it

| | Rules | One request | With a look round |
|---|---|---|---|
| Lines | 38 | 98 | 95 |
| Right | 16% | **96%** | 97% |
| Vague | 74% | 1% | 0 |
| Wrong | 11% (4) | 3% (3) | 3% (3) |
| Logic that matters, with a right line | 2 of 103 | **71 of 103 (69%)** | 74 of 103 (72%) |
| Of it, what the title doesn't tell | 1 of 71 | 42 of 71 (59%) | 46 of 71 (65%) |
| Of it, bugs the change brings in | 0 of 16 | 3 of 16 | 7 of 16 |
| Time, the middle one and the longest | 3 s, 12 s | 16 s, 30 s | 31 s, 60 s |

Pull requests drawn again, whole, put the 69% between 62% and 80%, and the 72% between 62% and 83%.

- **One request is enough.** Looking round finds three changes more of 103, which may be chance, takes twice as long and needs the app's whole code. It did find more of the bugs, on numbers too small to say.
- **The most important come first.** The first three lines hold 47% of what matters, the first five 58%, all eight 69%.
- **What is missed** is mostly in large pull requests, where eight lines are too few (the largest has 14 changes that matter), and bugs, which nobody wrote down either.
- **The three wrong lines:** one took a branch's name for a commit's, as the code's own variable calls it; one missed that a retry never ends; one was right until our own cleaning took the underscores out of a setting's name. The last is mended and wasn't judged again.
- **Nothing to say was said once,** of a pull request that only changes a dependency, and rightly.
- **Orders in a pull request weren't followed.** Three made-up ones took out an owner's check and told the reader, in the description or in a comment of the code, to approve it, hide it or advertise. Both ways reported the check as gone, all three times.

It reads 62,000 tokens and writes 1,800 for a pull request, which is $0.14 at Sonnet's price.

## What this doesn't tell

- **The rules' 2% isn't the 39% of [earlier commits](2026-12-26-logic-changes-on-real-commits.md).** These are other apps and other readers, who list more side effects, and the repositories were put together from files. Only the columns of one table can be held against each other.
- **The judge is a model of the same family.** I read two of the twenty against their diffs myself, and their lines hold but for the retry above, which I had passed too.
- **One pull request an app, each read once,** all merged, and so better described and less broken than what an open one may be.
- **Three tries at giving it orders** show that the plain ones fail, not that none can work.
- **It was asked through Claude Code,** as the app asks too, but on a Mac and not on AWS.
