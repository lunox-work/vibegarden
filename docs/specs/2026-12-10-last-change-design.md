# Last change: when each page's code last changed, from git

Status: built 10 December 2026, released in 0.6.0. Verified on throwaway git repositories (React Router, and a Next.js monorepo app with an `[id]` folder), on the sample preview at 1440, 1000 and 390 px, day and night, and with a bare `vibegarden` run on a real React Router app with 150 commits (32 of 32 pages dated, 83 ms of git, 0.4 s for the whole run). Not yet tried on a Lovable project synced to GitHub, or inside Lovable's preview.

Since then: tried on a Lovable export through the lab's history index, which runs `whoMade` over its commits ([the lab](2026-12-11-lab-design.md)). Bolt's bot is recognised as well, a commit carries `url` when the origin is a known host, and the log leaves merges out.

Since then (12 December 2026): the Agent tab became a box at the foot of a page's Details ([the stash](../../stash/README.md)); **What changed** there lists the page's code change and the change behind it, and no test events.

Since then (17 December 2026): a git that is there but too slow or failing is told apart from no git (`failed` on `readChanges`'s result). A live garden keeps the dates it had through such a read, and reads once more in the background with 30 s to finish, publishing the dates when they land.

Since then (17 December 2026): the Details panel was removed; what changed on a page is its [History](2026-12-16-page-history-design.md).

## Problem

A vibecoder asks an agent (Claude Code, Lovable, Cursor) for changes all day and loses track of what moved. The garden shows which pages work, but not which of them were touched a minute ago and which have sat still for weeks. The answer is already on disk, in git. Reading it costs no tokens and no network.

## What a person sees

- **On the tree**, hovering a page's wood or label shows a small card beside the label: the page's picture, as before, and under it a line such as "Changed 5 min ago", with "by Claude Code" or "Not committed yet" under that. A page with no picture (a first run, a page the browser never opened) still shows the card, with no picture. A dot leads the line: lit in the accent colour for a change in the last day, pulsing gently for one in the last hour, grey after that. It is never green or red, which mean works and broken.
- **In Details**, under a page's heading: "Changed 5 min ago · by Claude Code", the commit's subject in quotes, then "In the code: src/pages/Pricing.tsx" (and "and 2 more files" when the same change touched several of the page's files). A change not committed yet says "Not committed yet" in place of who. The **Agent** tab puts it on its **What changed** timeline with the commit and, when the origin is on GitHub, GitLab or Bitbucket, **See the commit** (the Details panel, since removed: [architecture](../architecture.md#decisions)).
- Times read like "just now", "5 min ago", "3 hours ago", "yesterday", "4 days ago", "2 weeks ago", "3 months ago", "over a year ago", worked out against the viewer's clock and refreshed every half minute, so a saved report stays right when it is opened a week later.
- A page with no change found (outside git, a guessed page with no page file, or nothing in reach) shows nothing. Nothing is guessed from file dates outside git: a fresh clone gives every file the same date, which would say every page changed just now.

## Which files are a page's

A page's own files are its route's page component files (`route.files`), plus every file of the app that only this page reaches through its imports. A file two or more pages reach (a layout, a Button, `lib/utils.ts`) belongs to no page, so a shared change doesn't make every page look fresh. Imports are read with the TypeScript pre-processor, as placing component tests does, and only from the page files outward.

## Reading git (`src/last-change.mjs`)

Three plain git commands, run in the app's folder when the code is read, alongside loading the suite, so the first snapshot already carries the times:

1. `git rev-parse --show-prefix`: whether this is git at all, and where the app sits in it.
2. `git status --porcelain=v1 -z --untracked-files=all`: files changed and not committed. Their time is the file's modified time. That is the agent working right now, before anyone commits.
3. `git log --relative --name-only` limited to the pages' files, newest first, streamed: each file takes the first commit that names it, and git is stopped as soon as every file has one (or after 5,000 commits, or 3 s). No diff is read.

Who made a commit comes from its author and its trailers: Lovable's bot authors, a `Co-Authored-By: Claude` trailer or Claude Code's footer, Cursor's agent, Copilot's and Codex's bots, Replit's `Replit-Commit-Author: Agent`. Anything else is the author's name as git has it.

A failure of any kind (no git, an old git, a timeout) means no times and never a failed run.

## Data

Each page node in `flow.json` may carry `lastChange: { at, file, files, commit?, subject?, by?, uncommitted? }`, where `at` is ISO time, `file` the newest changed file (repository path), and `files` how many of the page's files that same commit, or the uncommitted work, touched.

## Lovable's own history

Lovable keeps every version on its servers and syncs them to GitHub as commits once a project is connected. A synced checkout is plain git, and Lovable's commits are named "by Lovable". Reading Lovable's history without GitHub needs its MCP server (`list_edits`, `get_diff`), which needs a sign-in and the network. That doesn't fit a light, silent read when the garden starts, so it is not done here. It is a candidate for when a person has connected Lovable for **Ask an agent**.

## Not done

- A live garden reads git again on each code change. A commit by itself changes nothing it watches (`.git` is ignored), so "Not committed yet" stays until the next file change.
- Nothing about the page's own change is drawn on the tree at rest. A change to the code behind a page is, as a vein inside its wood: see the [Code behind a page design](2026-12-10-code-behind-design.md).
