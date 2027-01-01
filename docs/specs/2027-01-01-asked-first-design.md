# What is the person's own is asked for first

Status: built 1 January 2027.

## Why

A maintainer closed a pull request that added Vibegarden to their repository. Even with `--no-init`, it kept a copy of each contributor's Claude Code prompts, commands and edits, and gave older versions of the app their `.env` files. They wanted contributors to opt in to each.

They were right about who is asked. Whoever sets Vibegarden up has chosen it. Somebody who clones a repository that has it has not.

## What holds

| Who | Prompts saved | `.env` files in older versions |
|---|---|---|
| ran `vibegarden init` in the app (a first bare `vibegarden` too) | on, and init says so | on, and init says so |
| has it because the repository does, or ran with `--no-init` | off until they turn it on | off until they turn it on |
| has answered in the garden | as they said | as they said |

- **Each on its own.** Turning one on never turns the other on. "Not now" is kept as an answer, so it is asked once.
- **Kept on the person's computer**, beside the sign-ins (`~/.vibegarden/.sessions/.allowed/`), never in the repository: nobody can answer for somebody else by committing it. A git worktree has the answer given for its repository.
- **`init` run by hand is the go-ahead.** `init --once` and a bare run that find Vibegarden already there are not: the mark they leave says `found`. A mark left before this was built says nothing of who set it up, and counts as the person's own, so nobody's garden changes under them.
- **`VIBEGARDEN_PROMPTS` and `VIBEGARDEN_OLD_ENV`**, `1` or `0`, go over all of it. The switch then says so and can't be moved.
- **Asked only where there is something to use**: an app with a `.env` file (an example isn't one), Claude Code sessions of the app.

## Off is off

- **Prompts.** No transcript is read for the history, and the prompts copied before aren't shown. They stay in the output folder until the person deletes it, and are shown again when it is turned back on.
- **`.env` files.** They aren't linked into a version. Nor does it get what they set through the environment: Next.js reads them into its own process, which is where the garden runs, so those names are taken out of what the version's dev server starts with (`versionEnv`). One that is in the repository at that version is the version's own, and stays.
- **Nothing is said that wasn't seen.** A before and after made without the files says so under it, with the way to turn them on. What opened without them is kept apart from what opened with them, so turning them on opens the pages again.

Turning `.env` on or off stops the versions that are running, and answers once they have ended.

## Where it is asked

A box over the list of Changes, open by itself until it is answered. After that, **Privacy** in the menu under the app's name; on a phone, in the head of Changes.

This adds something for a person to answer, which features here otherwise never do. Charlie chose it on 1 January 2027, for those who didn't set it up only.

## Left as it is

- What isn't committed is still saved for the history, whoever it is.
- The Claude Code hook reads the session it runs in to say what the turn changed. It keeps no prompt.
- An app builder's preview runs versions with the sandbox's `.env` files, and reads no prompts. It is set up for that preview by hand, and its visitors can't change it.
- Each version's copy of an SQLite file the app keeps.
