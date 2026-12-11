# A test suite that lives with the app, runs the same way twice, and can fail a build

Status: built 2026-12-06 (uncommitted). The writes guard covers every local address, not only the app's origin; known gaps are in docs/known-issues.md.

## Problem

Vibegarden draws an app's tests and says what broke since the last run, but three things stop it from maintaining a suite people can rely on:

1. **The suite is not in the app's repository.** The agent writes `tests.generated.json` into `~/.vibegarden/<repo>/` and replaces it on every run. Nobody reviews it in a diff, a second machine or CI never sees it, and a regenerated file can rename ids, which history reads as one test removed and another added.
2. **It cannot fail a build.** Broken tests exit 0; only a crash exits 1.
3. **Runs are not repeatable.** The browser's clock, timezone, locale and motion follow the machine. Tests share the local app's data with nothing to reset it. A test marked `writes: false` can still save data (known issue from the first real run). A test that passes on its retry shows as Works and is not a change, so flakiness hides.

## Design

### 1. The suite lives in `<repo>/.vibegarden/`

| File | Who writes it | Read by the CLI |
|---|---|---|
| `<repo>/.vibegarden/tests.generated.json` | the agent (the skill), edited in place | yes, when present |
| `<repo>/.vibegarden/tests.json` | the user | yes, when present and `--tests` is not given |

- The CLI still never writes into the scanned repository. The agent does, the way it edits any other file, and the change shows up in `git diff` for review.
- When `<repo>/.vibegarden/tests.generated.json` exists it is the agent's file. Otherwise the CLI falls back to `<out>/tests.generated.json`, so existing setups keep working, and the summary says where the tests came from.
- `--tests <file>` still overrides the user file.
- The skill keeps ids stable: it edits the file in place, adds and fixes tests, and removes a test only when its page or behavior is gone. A rename is a removal plus an addition, and the report says so.
- Role configs stay outside the repository: they point at session files with credentials.

### 2. `--strict`: a run that can fail a build

`--strict` makes the exit code mean something. It exits 1 when any of these is true, and the summary ends with one line saying which:

- a test is broken,
- a test failed once and passed on retry (flaky),
- a test file has problems,
- a test's checks changed after it was broken (Check changed),
- the run is partial: the app was unreachable, a journey that should run couldn't get in, or `--only` was given.

Without `--strict` the exit code is unchanged (0 unless the tool crashed), so the skill and people at a terminal see no difference. `--strict` also implies `--no-open`. Pending tests do not fail a strict run; they are visible in the summary and the tree.

CI has no history on a fresh runner, so a strict run there judges results, not changes. That is enough to gate a merge.

### 3. Repeatable runs

**Pinned browser.** Every test and the crawl get the same context: viewport 1280×800 (as today), `timezoneId` UTC, `locale` en-US, `colorScheme` light, `reducedMotion` reduce, service workers blocked. The suite file can override them:

```json
{ "version": 1, "settings": { "timezone": "Asia/Jakarta", "locale": "id-ID", "now": "2026-01-15T09:00:00Z", "reads": ["POST /graphql"] } }
```

`settings` merge like page settings: the user file wins field by field.

**Clock (opt-in).** `settings.now` installs Playwright's clock at that time for every test, so dates the app shows are the same on every run. Off by default, because a client clock far from the server's can break sessions.

**Writes guard.** A test not marked `writes: true` may not save data. Every non-GET/HEAD/OPTIONS request to a local address (the app, or its API on another port) that no `fail` step fakes is aborted and recorded. If it also made a check fail, the blocked write is still what the test reports: it is the cause. The test fails with a plain sentence: "Tried to save data (POST /api/articles), but this test isn't marked as saving data". `settings.reads` lists requests that read through POST (GraphQL queries, session refresh): `"METHOD /path"` or `"/path"` for any method, with `*` matching within a segment and `**` across segments. The guard applies with or without `--allow-writes`: that flag lets tests marked `writes: true` run; it never unmarks the others. Requests to hosted services are not guarded (see known issues).

**Data reset.** `--reset <command>` runs a shell command in the scanned repository (for example `npm run db:reset`) once before the tests and after every attempt of a test that saves data, so each test starts from the same data. It has a 2-minute limit. A failing reset stops the run with its output's last lines. It is a CLI flag, never a suite setting: a committed file must not be able to run commands.

**Flakiness shown.** A test that passed only on its retry stays Works with "Failed once, then passed", and now also:

- the summary lists it under "Failed once, then passed:",
- `COVERAGE.md` lists it,
- `--strict` fails on it.

## Not in this change

- JUnit or other CI report formats.
- `--repeat N` to run the suite several times and compare.
- Blocking third-party requests.
- Guarding writes during the crawl (the crawl clicks controls; it does not fill forms).
- A `tick` step to fast-forward the clock.
- Importing an existing Playwright suite (`--tests`), still "Later" in the recorded-leaves spec.
