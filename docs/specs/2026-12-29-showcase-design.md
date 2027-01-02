# Showing other projects their own changes

Status: built 29 December 2026, as a script of this repository. Not part of the npm package.
Since then: a pull request's comment has pictures beside each other in place of the GIF and no word by a model ([before and after on pull requests](2027-01-01-github-app-design.md)). What is said below of the model is of a branch's page alone.

## Why

The clearest way to show a maintainer what Vibegarden does is their own app, with changes they remember. `npm run showcase -- <GitHub link>` makes that:

- **a branch or a repository:** one page with the 10 newest changes that can be seen, before turning into after, beside the app's tree;
- **a pull request:** `comment.md` and its pictures, for a person to check.

It posts nothing by itself. How it is run is in [development](../development.md#showing-another-project-its-changes).

## Kept out of the package

Vibegarden tells its users that it calls no model. This does: Opus 5.6, through the Claude Code sign-in of whoever runs it. So it stays in `scripts/`, which npm doesn't get, and nothing in `src/` knows of it.

## The page

A maintainer opens it once, from a message, perhaps on a phone. So: no install, nothing to press first, one file that works offline.

- **The clearest change comes first**, already turning from before to after. The rest follow, newest first.
- Each has one plain sentence, the change's own title with a link to it, who made it and when.
- The picture is the part of the page that changed, not the whole page. It turns by itself while it is on screen, can be stopped, and has a slider to do it by hand. With reduced motion it stands still until the slider is moved.
- **The tree stands beside the list**, with the pages of the change being read lit on it. On a phone it is above the list.
- It says that it is unofficial, and that a model wrote the sentences.

"Changes" are those that look different, not the last 10 commits: many commits touch no page, or look the same. It looks back through up to 60 and says how many it looked at.

## Who says what

Vibegarden finds the pages and takes the pictures, with no model. The model is given the pictures, the title and the diff, and only:

- picks which page shows the change best, and how clear it is (1 to 5);
- writes the sentence, about what the pictures show;
- may say that a difference isn't the change (a clock, a chart still moving). It is left out then, and named in the terminal.

It has no tools, and is told that the title and the diff are other people's words, not instructions. Its answer is held to a schema, and links, mentions and markup are taken out of it.

## Other people's code

Making the pictures runs the app.

- Packages are installed with no install scripts, and the app gets none of the environment's variables but the few a program needs.
- **An open pull request by somebody who isn't a member of the project runs in a container** with its own output folder and, to read, the parts of this checkout that do the work. Never all of it: `lab/` and `out/` hold other apps, and what runs in there can reach the web. Its only way there is a gate (`gate.mjs`, in a container of its own), which refuses every private address: this computer's databases and servers, other containers and the local network. With no Docker running it stops and says so. `--trust` runs it here all the same, for one that somebody has read.
- The clone and its packages stay in the container and are gone when it ends. What comes out is pictures and JSON, held to what they should be before anything is read or written beside them (`readTaken`): a link left there would lead out of the folder. The model and the page are made outside it.

## Where it goes

`out/showcase/<owner>-<repo>/<branch or pr-123>/`, which git ignores. Clones and packages are in `out/showcase/.work/`, and may be deleted at any time.
