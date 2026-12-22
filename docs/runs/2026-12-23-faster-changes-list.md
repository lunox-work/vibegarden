# 2026-12-23: the list of changes, sooner

Measured on this repository: 530 commits, 773 changes, 1.4 GB of Claude Code sessions, frozen in a copy so that old and new code read the same bytes. Load averages 3 to 7.

| through the engine, pictures off, two runs each | before | after |
|---|---|---|
| the whole list, from an empty output folder | 5.8 and 6.1 s | 3.1 s |
| the whole list, started again | 5.9 and 6.0 s | 1.3 s |
| the newest 20 | 0.7 to 0.9 s | 0.7 to 0.8 s |

| one step | before | after |
|---|---|---|
| copying the sessions, nothing changed | 3.1 s | 7 ms |
| the same, one 74 MB session changed | 3.1 s | 0.1 s |
| the first copy | 3.1 s | 1.9 s |
| building the list | 2.3 s | 0.8 s |
| building it again with no commit since | 2.3 s | 0.2 s |

`changes.json`, `sessions/` and `blobs/` came out the same byte for byte.

## What it was

- A shell command's words were each compared with every path the history holds (`namedFiles`).
- Every session was read and split into lines again at each start and each prompt.
- git was asked for the same log and the same files at each rebuild.

## Dropped

Splitting a command into words without the pattern's backtracking: the same words over 219,719 real and random commands, and no faster.

## Not measured

The lab's app has no sessions on a copy, and its list was already built in 0.2 s. A repository under a monorepo, and a machine whose disk cache is cold.
