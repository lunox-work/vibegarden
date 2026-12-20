# Contributing to Vibegarden

Vibegarden draws a web app's pages as a tree from its repository, with a picture of each page and when its code last changed. It runs on your own computer, against your app on `localhost`.

Thank you for helping. This page says how to set up, how to see your change, and what a pull request needs.

## Set up

You need Node 20 or later and git.

```sh
git clone https://github.com/lunox-work/vibegarden.git
cd vibegarden
npm ci
npx playwright install chromium
```

`npm ci` also runs the `prepare` script, which turns on the repository's git hooks (`.githooks/`): a commit runs `npm run test:unit` first, and a push to `main` runs `npm test`. Keep them on. If a hook fails, its whole output is in `.git/vibegarden-pre-commit.log` or `.git/vibegarden-pre-push.log`.

Most checks open a real browser. Playwright's Chromium is enough; an installed Chrome works too.

To use your checkout as the `vibegarden` command and skill on your computer, run `npm run install:local`.

## See your change

None of these need anything outside this repository.

| Command | What it does | What it needs |
|---|---|---|
| `npm run preview` | Writes the sample garden to `out/preview/sample.html`, to look at viewer changes by eye, including states a real app can't give | Chromium |
| `npm run test:unit` | The fast checks: the test files listed in `package.json`. The commit hook and CI on a pull request run these | Chromium |
| `npm test` | Every test in `test/*.test.mjs`, real-browser tests included. A few minutes. CI runs it on `main` after each merge | Chromium |
| `npm run test:apps` | The whole run on six small apps in `test/apps/`, then their report. A few minutes. `npm run test:apps -- spa` runs one | Chromium |
| `npm run test:demo` | Demo logins on the small apps in `test/demo/apps.mjs`, one per sign-in service and pattern. `npm run test:demo -- <name>` runs one | Chromium, and the apps' libraries, which it installs once into `out/demo/packages` from the npm registry |
| `node --test test/<name>.test.mjs` | One test file, while you work | Some files need Chromium |

To try a change on an app of your own, run `vibegarden` in that app's folder after `npm run install:local`.

`npm run lab` and `npm run try` need the maintainers' private lab, a real app kept out of this repository. You can skip them. If your change needs them, say so in the pull request and a maintainer will run them.

## Find your way around

- [AGENTS.md](AGENTS.md): the rules for working in this repository, for people and coding agents alike. Read its Rules section before you start.
- [docs/architecture.md](docs/architecture.md): the pipeline, the modules, the viewer's parts and the lasting decisions.
- [docs/development.md](docs/development.md): every development command and test, in more detail.
- [docs/words.md](docs/words.md): the words people see in the viewer, the CLI and the skill. Use them, and add new ones there.
- [docs/specs/](docs/specs/): dated design records (`YYYY-MM-DD-<topic>-design.md`), each with a Status line. Write one before a sizeable feature, and open an issue first to talk it over.
- [docs/known-issues.md](docs/known-issues.md): open problems, a good place to start.

## Pull requests

- Keep them small: one change, explained in a few lines. Split unrelated changes.
- CI runs `npm run test:unit` and the logic tests on every pull request. The whole suite and the app suite run on `main` after the merge.
- If you change what the app suite expects (which pages a journey opens, leaves pending, drops or puts on saplings), say which expectations changed and why. Change them only for intended changes.
- For viewer changes that affect layout or interaction, check the sample preview at 1440, 1000 and 390 px wide.
- Keep the README and the skill (`skills/vibegarden/`) in step with the CLI's options and output.
- Don't edit `LUNOX.md`. A person keeps it by hand. If it looks wrong, say so in an issue.

## Report a bug or ask for a feature

Open an [issue](https://github.com/lunox-work/vibegarden/issues/new/choose). For a security problem, don't open an issue: see [SECURITY.md](SECURITY.md).

Everyone taking part follows the [code of conduct](CODE_OF_CONDUCT.md).

## License

Vibegarden is under the [Apache License 2.0](LICENSE). By sending a contribution you agree it is under the same license (section 5 of the license). There is no contributor license agreement to sign.
