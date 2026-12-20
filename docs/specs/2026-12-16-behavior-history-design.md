# Behaviour history

Status: built 16 December 2026, released in 0.6.0.
Since then: the index is always on, and `VIBEGARDEN_COMPARE=0` no longer turns it off ([only what has loaded](2026-12-16-loaded-only-design.md)).
Since then (17 December 2026): the code calls this the logic history (`src/logic-history.mjs`). The setting is still `settings.behavior`, the folder `behavior/`, and people still read **Behaviour**.
Since then: examples also run in the background, several at once, and an answer comes in parts ([Ready and as it comes](#ready-and-as-it-comes)).
Since then: they run beside the before and after index, and a change with no page to show is listed only where an example comes out otherwise ([only what has loaded](2026-12-16-loaded-only-design.md)).

Changes can show a concrete difference in what an app did. One example gives the same request and starting data to the code before and after a prompt or commit. A comparison says what each did and links the result to the change. A person can replay the example, look up when the outcome changed, and keep either result as the outcome they expect.

## What gets checked

The app can opt in through `settings.behavior` in its existing Vibegarden settings. A scenario gives a stable ID, a name, the path to a module exporting a Web Request handler, the method and request path, and named examples. Each example can supply an explicit fixture, a JSON request body or query values. `vary` creates more examples by replacing one query value in the first example in declared order. An observation names an HTTP status, a response header, or a field of the JSON response or an in-memory fixture after the handler runs and can supply words for its values. An optional list of relevant files or folders selects changes alongside the handler file. An app can use the handler it already has or expose a small fixture-backed adapter. A scenario's config and concrete examples are inputs to the comparison.

Only run explicitly configured, self-contained Node-compatible modules. CommonJS and ECMAScript modules and erasable TypeScript supported by the running Node are eligible. The first version expects dependencies in the revision's files and supports fixtures supplied through the handler's second argument. Native app processes, framework-specific server context, browser actions and live databases are outside this version's scope.

## Evidence and storage

Resolve the before and after code with the same recipes as **Open the page**, including archived files for a prompt. Run each variant in fresh processes, with a fixed clock, seeded `Math.random`, UTC and a clean environment. Use Node's permissions with network and writes disabled for the trusted project's historical code. Require Node.js 25 or later for its network permissions support. Confirm each successful outcome in a second process. A comparison covers its declared observations and preserves JSON array order. An unavailable or inconsistent side carries a reason. Show the first distinguishing example in declared order and the number of other cases checked. When none differ, say how many agreed and how many were unavailable.

Store stable results outside the app, by exact revision contents, runtime and scenario input. A manual replay runs the displayed example again and bypasses the cache. A kept example records which concrete result the person selected. Future checks of that same example show whether the later outcome matches the selection. Writes to the result store are atomic.

## Where a result lives

A local live garden can filter Changes to entries matching a named behaviour, including a matched commit with no page. An open entry offers **Behaviour**. Show the example in the app's language and the two outcomes. From there **Find when this changed** checks up to twelve first-parent Git revisions ending at the selected commit or prompt base. Show exact transitions between adjacent comparable revisions. Keep gaps with their reasons and show the range when outcomes on either side differ. Use the same scenario and execution settings across that range. This makes the result a historical reconstruction for that example. Recorded result context stays in this panel, with the existing visual comparison available on the page.

The live host accepts local, token-checked requests for stored scenario IDs and known history entries. Up to four comparisons may be asked for at once; the same one asked for twice runs once. Saved reports and shared preview hosts have no behaviour actions.

## Ready and as it comes

Up to four examples run side by side, each still in two fresh processes. Before and After are prepared together, and **Find when this changed** checks several revisions at once, newest first.

After the before and after index (since replaced: [only what has loaded, again](2026-12-18-loaded-again-design.md)), the garden compares every configured example of the changes it matches, newest change first, so opening one only reads what is kept. The person chose this on 16 December 2026: naming an example in the settings is consent to run it on old versions, in the same restricted worker. What the person asks for goes first. `VIBEGARDEN_COMPARE=0` turns it off with the index. An unavailable outcome isn't kept on disk, and is tried once by each garden.

An answer still being worked out comes in parts over the same request (`src/host/parts.mjs`): one JSON line each, the whole last. A page that doesn't ask for parts gets plain JSON.

- A comparison's part has how many examples are done, and the example to show once none still running could take its place. Nothing shown is taken back.
- A history's part has every row, those still to be checked with no outcome. A transition shows once both its neighbours are known, a range once all between are.
