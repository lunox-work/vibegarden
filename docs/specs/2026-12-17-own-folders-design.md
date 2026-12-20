# Each project keeps its own folders, whatever it is called

Status: built 17 December 2026, released in 0.6.2.

## Why

A project's output folder was `~/.vibegarden/<name>`, and its saved sign-ins `~/.vibegarden/.sessions/<name>`, named after its folder alone. Two projects in folders of the same name (`~/work/app` and `~/clients/app`, or two clones of one template) shared both. One app's tree showed the other's pictures and titles as its own, as current, and never took them again; and one app's saved sign-in was used on the other.

## What it is

**The first project to use a name keeps it.** `~/.vibegarden/.sessions/.owners/<name>`, beside the saved sign-ins, holds the real path of the project that uses the plain name. A project that finds its own path there, or no file at all, uses the plain name (and writes the file when there was none). A project that finds another's path, of a folder that is still there, uses `<name>-<8 hex>`, the hex from its own real path, so it is the same on every run.

**Nobody's folders move.** Output and sign-in folders that were there before this change have no owner file. The first project to use one after the change writes it and keeps the folder as it was. The one project in a pair that shared a folder and comes second starts on folders of its own: its pictures are taken again, and its sign-ins are asked for again, since the ones in the shared folder may have been the other app's.

**A moved project keeps its folders.** An owner file naming a folder that is gone is taken over by the next project of that name.

**One answer for all three.** The output folder, the saved sign-ins and the sign-in window's Chrome profile take the name from the same lookup (`homeName` in `src/suite-paths.mjs`), done once a project in each process, so one project never gets one plain and one with a suffix. Two apps in one monorepo still share their saved sign-ins, as a browser shares a localhost's cookies across ports ([known issues](../known-issues.md)).

**What doesn't change.** `--out` writes where it says. `VIBEGARDEN_SESSIONS` moves the sign-ins as before, and the owner files with them, so a test that sets it writes nothing in the home folder. Reading or writing the owner file can fail (a read-only home): then the plain name is used, as before.

## Not done

- Moving pictures from a shared folder to the project they belong to. Which project took which picture isn't recorded, so the second project takes its own again.
- Removing a suffixed folder of a project that is gone: they are left, like any output folder.
