# Changed pages side by side

Status: Built
Since then: a page's own button in Changes, and the last change's message, open it in one click, in place of **Open the page**, and it says which change it shows: [See what changed](2026-12-16-see-changes-design.md).

**Open the page** in Changes opens the same address in two read-only HTML views, Before and After. Both render at the same viewport size. Outlines on both sides show where pixels differ in the visible viewport. On a narrow screen the panels stack. Ordinary page opens still use the ordinary page viewer.

The local host resolves the selected entry against the history it built. A commit is compared with its first parent. An archived prompt is compared by applying its two file overlays to the same base commit. A shell-only prompt can use the first parent and the commit attributed to it. If an exact starting revision or an archived file is missing, the affected side says why.

The host starts the app versions on loopback from temporary worktrees, then opens them as a visitor in a guarded browser. It freezes each rendered document into sandboxed HTML with embedded assets, and compares the visible viewport of the frozen documents. No sign-in is shared with the historical apps. The host fixes the viewport, browser clock and comparison thresholds for both sides. The clock uses the selected change’s timestamp. External data and machine-installed dependencies may still affect what a historical app can render. The host reuses a successful comparison while it runs.
