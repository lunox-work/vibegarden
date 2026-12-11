# Vibegarden in Claude Code and in app builders

Status: approved 2026-12-09; vibegarden 0.1.0 published to npm the same day.

## Problem

The skill only ever reached Codex on this machine. `npm run install:local` copied it into Codex's skills folder and linked the CLI. Nothing else could use it:

1. **Claude Code doesn't see it.** Claude Code reads skills from `~/.claude/skills` or a repository's `.claude/skills`.
2. **Nobody else can install the command.** The skill drives `vibegarden`, which was not on npm. App builders install packages only from a registry.
3. **Builders can't import the skill.** Lovable and Bolt import skills from a public GitHub repository or an uploaded zip, and this repository is private.
4. **Builders have no local browser and often no shell.** Lovable's agent can't run commands. Bolt runs in a WebContainer, where Chromium can't start. Their previews are served from the builder's own domains, and the live garden answers only on localhost, so `/vibegarden` returns 403 there.

## What the builders support (December 2026)

| Tool | Skills | Getting one in | Shell |
|---|---|---|---|
| Claude Code, Codex, Cursor, Gemini CLI and about 80 others | Agent Skills (`SKILL.md`) | A folder, or `npx skills add <repo>` | yes |
| Lovable | Agent Skills, loaded when a request matches the description | Import from a public GitHub repository or `SKILL.md` link, or a zip | no |
| Replit | Agent Skills in the project's `/.agents/skills` | `npx skills add`, or the Skills pane | yes |
| Bolt | Skills, by description match or `/$name` | Add skill → From GitHub (public), or a `.md`/`.zip` upload. Not linked: re-import to update | WebContainer, no Chromium |
| Emergent | none documented | instructions pasted into its chat | yes |

## Decisions

- **One skill, one reference file for builders.** `SKILL.md` starts with a short "where you are" step. A local agent goes on as before. An agent that can't run commands, or that works in a builder's preview, reads `builders.md`. Two skills would compete on their descriptions, which is all a builder reads to pick one. Instructions in AGENTS.md would load on every message and count against Lovable's 10,000-character limit.
- **Distribution: npm and this repository.** The package is `vibegarden` on npm, owned by the maintainer's npm account. The skill folder ships in this repository. The engine itself is readable in `node_modules`, since the package ships unbundled JavaScript under Apache-2.0.
- **Builders get the live garden and written tests.** The agent adds the devDependency and the dev-server integration in preview mode, so `/vibegarden` shows in the builder's preview from routes and existing tests. Writing `.vibegarden/tests.generated.json` is offered, not done unasked, since it is the one step that spends the builder's credits on every run. Those tests stay pending until something with a browser runs them: a local checkout, or a builder with a shell where Chromium installs.
- **Preview mode is opt-in and read-only.** `vibegarden({ preview: true })` and the `vibegarden/next/preview` route answer `GET` and `HEAD` from any host. They never accept agent actions, whatever `VIBEGARDEN_AGENTS` says. The footer says who can see the garden. Without the option, the loopback-only check is unchanged. A dev preview already serves the app's source to anyone with its link, so preview mode adds test titles, test files and run results to what that link shows. It still never runs in a build (Vite `apply: "serve"`, Next's `NODE_ENV` check).
- **`vibegarden init --preview`** writes the same preview setup for builders with a shell (Replit, Emergent). Agents in Lovable and Bolt make the same edit by hand from `builders.md`.
- **The local installer links instead of copying.** `npm run install:local` symlinks `skills/vibegarden` into `~/.claude/skills` and into Codex's folder (`$CODEX_HOME/skills`, else `~/.agents/skills`, else `~/.codex/skills`), so a checkout's edits reach both. An existing folder is replaced only with `--force`. Everyone else installs the skill from this repository.
- **Deterministic engine, agent-written tests.** Nothing in the engine calls a model. Routes, existing tests, reports, the live garden, crawls and test runs repeat exactly. Tokens are spent only by the user's own agent: writing or updating tests, and wiring a builder project.

## Words people see

| In the data | Shown as | Notes |
|---|---|---|
| preview notice | "Anyone with this preview link can see this garden." | In the live footer whenever the host runs in preview mode |

## Out of scope

- Skill support in Emergent (the README gives a prompt to paste instead).
- A hosted, shared garden.
- Running tests in a builder's cloud.
- Syncing the public skill repository automatically.

## Testing

- Host: preview mode answers `GET` on a foreign Host and address, refuses `POST` and agent routes with `VIBEGARDEN_AGENTS=1`, and shows the notice. Strict mode is unchanged.
- Next: `vibegarden/next/preview` answers a foreign Host in development and 404s outside it.
- Init: `--preview` writes the Vite option and the preview Next route.
- Installer: run against a temporary home, it creates both links and refuses to replace a folder without `--force`.
- After 0.1.1 is published: one throwaway project each in Lovable, Bolt and Replit. Bolt's WebContainer (file watching, the home folder) is the largest unknown.
