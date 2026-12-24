# Edits before they are committed, on real apps

24 December 2026, on a laptop under heavy load from other work (load average near 120). [Spec](../specs/2026-12-24-uncommitted-changes-design.md).

## What was tried

| App | Surface | Who edited | Listed as | Compared |
|---|---|---|---|---|
| Vite + React, 180 files, 126 changes | a bare `vibegarden` | by hand (headline) | Not committed yet | Home "ready" 8 s after the comparison began |
| the same, 3 files uncommitted already | a bare `vibegarden` | another agent, from a session started in a parent folder | Not committed yet | 14 pages, all alike: the change shows only after a click, which the garden never makes |
| a clone of the same, with the hook | a bare `vibegarden` | Claude Code run with `-p`: `sed` through the shell | its prompt, uncommitted | Home "ready" |
| the same, next prompt | | Claude Code's Edit tool (no checkpoint is kept with `-p`: the hook's copy stood in) | its prompt, on top of the one before | Home "ready" |
| the same | | by hand, after the agent, in its file and another | Not committed yet, before as the agent left it | Home "ready" |
| the same, committed | | | both prompts landed in the commit; the commit lists the hand edit alone | 8 s from the commit to the list |
| the same | the Vite plugin in its dev server | by hand | Not committed yet | 2 s from the save to the list |
| Next.js 16, 46 commits | a bare `vibegarden` | by hand (headline) | Not committed yet | Home "ready", 36 s from the save |

## Timings

A save that finds nothing new is one `git status`, then a look at each uncommitted file's size and time: median 53 ms on a repository of 180 files, 66 ms on one of 400, 112 ms on one of 665 with a dozen files uncommitted. It runs every five seconds while nothing else does, and 1.5 s after the hosts last heard a file.
