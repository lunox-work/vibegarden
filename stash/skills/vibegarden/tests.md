# Writing tests

A test is one e2e-style case on one page, drawn as a leaf on that page's branch. You keep them in the app's `.vibegarden/tests.generated.json`, edited in place; the CLI reads it (never writes it) and runs them in a browser and records each as passed, failed or not run. A kind the page requires that no test covers shows up as a missing leaf.

## What each page needs

Set each page's `type` from its code, and `gated: true` when it needs sign-in.

| Type | Use for | Required kinds |
|---|---|---|
| `form` | creates or edits data | happy, invalid, boundary, failure, recovery |
| `list` | an index of records | happy, empty, boundary, failure |
| `detail` | a `/:id` route | happy, access, failure |
| `static` | landing, about, docs | happy |

A guest on a gated page, or any role the crawl saw stopped at sign-in there, needs only an `access` test on that page.

| Kind | Proves | Write it from |
|---|---|---|
| `happy` | the page's main job completes | the submit handler, the success redirect or message |
| `empty` | the no-data state makes sense | the empty-list branch in the component |
| `boundary` | limits hold | `maxLength`, schema limits (zod, yup, DB columns), pagination size |
| `invalid` | bad input is stopped with a message | required fields and validators, and their exact messages |
| `failure` | server errors are shown | the API call's error branch; use a `fail` step |
| `access` | the wrong person is turned away | the auth guard, owner checks, not-found handling |
| `recovery` | after an error the user gets back | `fail`, see the error, `unfail`, retry; or a kept draft |

Use `custom` with a `label` for anything else worth keeping. Write more than one test of a kind when the code has distinct cases, for example two different validators.

## File

```json
{
  "version": 1,
  "pages": {
    "/articles/new": { "type": "form", "gated": true }
  },
  "tests": [
    {
      "id": "articles-new.invalid.empty-title",
      "page": "/articles/new",
      "role": "member",
      "kind": "invalid",
      "title": "Empty title is rejected",
      "writes": false,
      "steps": [
        { "goto": "/articles/new" },
        { "fill": { "label": "Body" }, "value": "Some text" },
        { "click": { "role": "button", "name": "Save" } }
      ],
      "expect": [
        { "visible": { "text": "Title is required" } },
        { "url": "/articles/new" }
      ],
      "evidence": [{ "file": "apps/web/src/articles/new.tsx", "line": 42 }]
    }
  ]
}
```

- `pages` is keyed by route path, as `crawl.json` lists them, and applies to every role.
- `id` is stable and unique: `<page>.<kind>.<case>`. The user's own file overrides a test with the same id, so keep ids unchanged between runs.
- `role` is the journey that walks the test: `guest` for a signed-out visitor, `member` for a signed-in one, or another role's name from the role config or a saved sign-in.
- `title` is the sentence shown for the test ("Empty title is rejected"). `label` is only for a `custom` test: a few words naming what it covers, in place of a kind ("Billing period").
- `page` may be a pattern such as `/articles/:id`, but the `goto` must be a concrete path. Take a real id from `crawl.json` or seed data. A `goto` that still has `:id` in it is not run.
- `writes: true` when any step would create, change or delete data on the server. Those run only with `--reset` or `--allow-writes`, against a local URL. A `fail` step is not a write. Every other test is stopped from saving: any request but GET, HEAD or OPTIONS to a local address (the app, or its API on another port) or to a host in `settings.writeHosts`, that no `fail` step fakes and `settings.reads` doesn't list, is dropped in the browser, and the test is broken with "Tried to save data (POST /api/articles), but this test isn't marked as saving data" (with "on abc.supabase.co" for a listed host). A save to a listed host is never sent, even from a test marked `writes: true` in a run that lets tests save data: that test stays pending with "Didn't run to the end: it saves to abc.supabase.co, and tests only save on this computer". A save to any other host still goes through, and the run's summary names the host so you can list it. Mark the test, don't loosen its checks.
- Never put `waive` in the generated file. Only the user can waive a kind.

## Settings

Optional, at the top level of either file. The user's file wins field by field. A bad value is reported as a file problem and not used.

```json
{ "version": 1, "settings": { "timezone": "Asia/Jakarta", "locale": "id-ID", "now": "2026-01-15T09:00:00Z", "reads": ["POST /graphql", "/api/auth/**"], "writeHosts": ["abc.supabase.co"] } }
```

| Setting | Default | Effect |
|---|---|---|
| `timezone` | `UTC` | The browser's IANA time zone, for every test and the crawl |
| `locale` | `en-US` | The browser's language |
| `now` | the real time | Every test's clock starts at this date and time, then runs on, so the app's timers still fire. Set it when the app shows dates a check reads. The crawl keeps the real time |
| `reads` | none | Requests that read through POST and must pass the writes guard: `"/path"` for any method or `"METHOD /path"` (uppercase, one space). Matched against the whole path without the query, on local addresses and listed hosts alike; `*` stays within one segment, `**` crosses segments |
| `writeHosts` | none | Host names the writes guard covers besides local addresses, such as the app's hosted backend: `["abc.supabase.co"]`. A host name only, without `https://`, a port or a path. Tests and the crawl never save there |

The rest is fixed: 1280×800, light color scheme, reduced motion, no service workers.

## Steps

| Step | Shape |
|---|---|
| `goto` | `{ "goto": "/path" }` |
| `click` | `{ "click": <target> }` |
| `fill` | `{ "fill": <target>, "value": "text" }`, or `"value": { "repeat": "a", "times": 201 }` for long input |
| `select` | `{ "select": <target>, "value": "Option" }` |
| `press` | `{ "press": "Enter" }`, optionally `"on": <target>` |
| `wait` | `{ "wait": <target> }` until visible, or `{ "wait": 500 }` (up to 5000 ms) |
| `fail` | `{ "fail": { "url": "**/api/articles", "method": "POST", "status": 500 } }`; `"status": "abort"` drops the request |
| `unfail` | `{ "unfail": "**/api/articles" }` |

A target is exactly one of `{ "role": "button", "name": "Save" }`, `{ "label": "Title" }`, `{ "text": "Publish" }` or `{ "placeholder": "Search" }`, with an optional `"nth": 0` when several match. Prefer role and name, then label: they are what a user sees. No CSS selectors, no code. Names, labels, text and placeholders match when the element's text contains them, ignoring case: "Save" also matches "Save draft", so write enough words to name one thing.

## Expectations

| Check | Shape |
|---|---|
| visible / hidden | `{ "visible": <target> }` |
| url | `{ "url": "/articles/:id" }` (`:param` matches one segment) |
| enabled / disabled | `{ "disabled": <target> }` |
| count | `{ "count": <target>, "equals": 3 }`, or `min` / `max` |

`hidden` holds when nothing matches or the match isn't showing. Every check is retried for 3 seconds. Expect what the code promises: the exact message, the redirect target, the disabled button. An expectation the app does not meet is a finding. Report it; do not soften the expectation to make it pass.

## Behaviors

A behavior is something a page does that a test can exercise but that is not itself a test. Some users never see it directly: autosave, background retries, session expiry. On `/articles/new`, "Recover a draft after a network drop" is a test. "Save drafts locally while offline" is a behavior. Each behavior is a ring in the end-on view under its page's Details (**Layers of your page**), and is listed in `COVERAGE.md`. Its result comes from the tests that link to it:
- **failed** (shown as broken): any linked test failed.
- **proven** (shown as works): a linked test passed and none failed.
- **untested** (shown as pending): nothing linked to it ran.

Look in the page's code and the hooks and clients it uses for:
- autosave and debounced saves
- retry settings, for example a data library's retry option or a fetch wrapper
- polling and refetch intervals
- `beforeunload` and other unsaved-changes guards
- session refresh, expiry and 401 handling
- offline handling and local drafts
- optimistic updates that roll back

Write a behavior only where the code shows it, and give the file and line. Do not list a library's defaults as the page's behavior unless the page relies on them.

```json
{
  "behaviors": [
    {
      "id": "articles-new.local-drafts",
      "page": "/articles/new",
      "title": "Save drafts locally while offline",
      "trigger": "Typing while the network is down",
      "unseen": true,
      "evidence": [{ "file": "apps/web/src/articles/useDraft.ts", "line": 31 }]
    }
  ],
  "tests": [
    { "id": "articles-new.recovery.network-drop", "behaviors": ["articles-new.local-drafts"] }
  ]
}
```

- `id`, `page`, `title`, `trigger` and at least one `evidence` location are required. Ids follow `<page>.<behavior>`.
- Set `unseen: true` when the behavior happens out of the user's sight.
- In each test that exercises a behavior, list its id in `"behaviors"`. A test can link only behaviors on its own `page`.
- Behaviors apply to every role. A behavior no test exercises shows as a pending ring in the end-on view under Details (**Layers of your page**). Write a test for it when one can run, for example a `fail` step for a retry.
- The user's file overrides a behavior with the same id.
