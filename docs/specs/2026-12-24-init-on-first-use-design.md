# Init on first use

Status: built 24 December 2026, released in 0.6.14.

## Why

`vibegarden init` gives the better garden (the app's own address, the bubble, the line in Claude Code), and few people run a second command. It should be there without one.

## Decisions

- **On first use, not on install.** Installing a skill only copies files, often with no app in sight. An npm `postinstall` is blocked by pnpm, Bun and many companies, would run again from `init`'s own install, and a package that edits its host's source while installing looks like an attack.
- **Without asking.** The first bare `vibegarden` at a person's terminal runs `init`, says so first with the way out (`--no-init`), and lists the files it changed, the lockfile among them. A one-key question was considered and turned down.
- **Never where nobody is there to see it.** A script, a pipe, CI and `--json` stay read-only, so a build never edits a repository. An agent's `--live` does too.
- **Never in an app builder's shell** (Replit, Bolt). Its preview is open to others, so the skill asks there.
- **Not with `--config`.** Once set up, the run opens the garden in the app's dev server, which takes no role config, so the person's roles would be dropped.
- **Once.** That `init` ran is kept in `~/.vibegarden/.sessions/.set-up/`, by the app folder's real path, and never in the app. An app whose person took Vibegarden out must not have it put back. A run that failed changed nothing and isn't kept, so the next one tries again.
- **The skill runs `init --once`.** It is pre-approved beside the read-only commands. A plain `init` still asks, since it would put back what a person took out.
- **A failure never costs the garden.** It is said, and the garden opens beside the app as before.
