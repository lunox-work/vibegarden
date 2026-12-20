# Run: first real app, 2026-12-05

The first real run of scenario leaves, against a throwaway copy of a small article-editing web app with Google sign-in.

## Setup

- The copy lived in the ignored `out/` folder, with a local Postgres container, a sanitised env file, and optional integrations switched off. Its database URLs were replaced with a local one. The original checkout stayed clean.
- Four journeys: guest, and three signed-in roles. Member and owner used one test account, and collaborator used a second. Both accounts were created for this run in the copy's local database and allowlist, against the skill's "do not create accounts" rule. Whether the skill may do this is still open; see [known issues](../known-issues.md).
- Sessions were saved under `out/auth/` (0600). Three articles were seeded. The setup scripts lived in a session scratchpad and are gone.
- 90 scenarios were written from source, for about 32 distinct cases (see the context-roles issue in [known issues](../known-issues.md)).

## Result

77 passed, 3 failed, 10 not run (writes, no `--allow-writes`), 3 missing. No scenario flaked across two runs. Dense count badges did not crowd on this 7-page tree at wide or narrow widths.

### Bug found in the app

After a failed save, the inline field editor calls `focus()` on its input while the input is still `disabled` during the save. Focus falls to `<body>`, so Escape (handled on the input) and typing do nothing until the user clicks back. A Playwright probe confirmed it. The fix is to focus after the saving state clears. It failed once per signed-in role, three times in all.

### Vibegarden fixes made during the run (it was called Flow Tree then)

- A page that loads with a selected tab (the article editor's "Write") was typed as an interface state. Since states are not drawn, `/articles/new` and `/articles/:id` showed as source-only. An arrival is now always a page.
- `/` → `/articles` and `/articles/ideas` → `/trend` showed as source-only. A redirecting route is now observed, with a "Redirects to …" reason and a Redirect edge.

### Other notes

- The trend page's boundary scenario is missing on purpose: with the crawler off there are no ideas, so there is nothing real to test.
- Pattern routes such as `/articles/:id` worked through concrete `goto` ids.

## Earlier: the guest run, 2026-12-04

The source scan found seven app routes after filtering relative API fragments: `/`, `/articles`, `/articles/:id`, `/articles/ideas`, `/articles/new`, `/profile` and `/trend`. The guest crawl saw the sign-in state and found an auth gate on six concrete routes. The packed tarball, installed into an isolated prefix, ran the same way, and the generated artifacts contained none of the env file's secret values.
