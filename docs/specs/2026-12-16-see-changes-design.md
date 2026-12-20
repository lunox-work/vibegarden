# See what changed: the last change as a message, and Changes by page

Status: built 16 December 2026, released in 0.6.0. It changes how [Changes](2026-12-14-changes-design.md) reads and how a [change on a page](2026-12-15-changed-page-comparison-design.md) is reached; what a change is, and where it comes from, stays as it was.
Since then: a change is listed, and named in the message, once a page of it can be opened ([only what has loaded](2026-12-16-loaded-only-design.md)). A question, and a change with nothing to show, is no longer listed.

Since then: an open page has its own timeline down its left, which a page opened from Changes opens on: [a page's history](2026-12-16-page-history-design.md), now [the same list, filtered](2026-12-17-one-list-design.md).

## Why

Someone who builds by prompting can see what an agent did to a page, before and after, by clicking on it. That is the point of Changes, and nothing said so: the pages were a number beside a log, and the comparison was four clicks down (the change, the page under it, **Open the page**), past file names and line counts. Every row weighed the same, 1,300 of them on the lab's app, each repeating "5 months ago" and git's mark. With the list closed, nothing said anything had changed at all.

## The last change, as a message

While Changes is closed on the tree, a message hangs from its button, its tail pointing at it: who made the newest change that changed a page, when, the pages by name, and what a click does.

> **Lovable** · 1 min ago
> Edited **Home** and **Super Admin**
> See before and after ›

- A click anywhere on it opens that change on its first page, before and after; a click on a page's name, on that page. Pointing at a name lights the page's node on the tree, as in the list.
- It names two pages, or one and "4 more pages", which opens Changes at that change.
- **Once seen it is one quiet line** ("Lovable edited Home · 3 min ago"), still there and still a click away: after it is opened, folded with its ×, or Changes has been open. A newer change brings the message back, and the button carries how many are new when there is more than one. What was seen last is kept in this browser (`vibegarden:changes-seen`).
- It says "Edited" and the pages, not a number of edits: git knows files and lines, not how many edits a person would count.
- It says nothing of a prompt that changed no page.

## The list

- **Days.** Changes are under the day they were made ("Today", "Yesterday", "Tuesday", "25 August"), which stays at the top while its changes scroll under it. A change older than a day says its time alone.
- **Who, once.** Changes in a row by the same maker, on the same day, are under one name and mark. The mark is the maker's (Claude Code's spark, else the first letter of the name), where it was GitHub's or git's: who made it is what a person asks, not where it is kept.
- **The person's side and the agent's.** A prompt is the person's, dark, at the right. What was done about it is a card at the left. A commit no prompt made is a card with its subject.
- **Pages are the buttons.** Each card carries the pages it changed by name, three at most and then "4 more pages". A click on one opens it before and after: one click where there were four. A line under the heading says so.
- **The newest is the largest.** The last change that changed a page shows the picture of its first page, as the page is now, over **See before and after**. Only the newest can: a picture is of today's page, and would misrepresent what an older change left. A picture older than the change is left out.
- **The code is last.** A click on a card's words opens the rest: every page, then who and the commit, **See the commit**, the files with their lines, and the code behind. It was first; it is for the few who ask.

## On the page

Over Before and After: who made the change and when, its words, and its other pages, each a click away, so the page says which change it shows.

A saved garden and a builder's preview have no Before and After: the pages open as they are now, and the words say "Open the page".

## Left for later

- A small before and after on every card. Each takes the host about ten seconds to make, so it wants making in the background and keeping.
- Opening Changes closed at first, so the message is the first thing a person meets.
