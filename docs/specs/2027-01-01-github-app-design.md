# Before and after on pull requests

Status: written 1 January 2027. The comment and its pictures (step 1 of the [order](#order)) are built, as part of `npm run showcase`, and so is the app (step 2), with its pages and sign-in. It is on AWS and waits to be registered.

Since then (2 January 2027): the comment also says [what the app does differently](#what-it-does-differently), read from the code by a model. It is built and [tried](../runs/2027-01-02-logic-by-a-model.md), and not on AWS yet. It reads our own repositories alone ([whose](#whose)).

Builds on [showing other projects their own changes](2026-12-29-showcase-design.md), whose script makes the pictures.

## Why

A maintainer reviewing a pull request reads code and guesses what it does to the pages. Vibegarden can show it, but today that means adding it to the project. One maintainer liked the before and after and still declined, because the package, the route and the config would be there for every contributor.

So: the before and after comes to the pull request, and nothing is added to the project.

The app is hosted by us. It comments where a maintainer installed it, and nowhere else.

## The comment

> **Pricing** looks different.
>
> *[before and after, side by side, what changed ringed in the landing page's blue]*
>
> Also different: Team, Checkout
>
> **What it does differently**, read from the code by AI
>
> - Free delivery starts at $50, was $75.
> - A cart left for a week is now emptied.
>
> <sub>Before and after at a1b2c3d, as a visitor who clicks nothing sees it. The list can be wrong or miss something. A new push updates this comment.</sub>

Where more than one page differs, a heading says how many. The check's own page has the same pictures and lines, and leads to the app's Pull requests page.

- One comment for a pull request. New commits change that comment; they never add another.
- The whole pull request is compared, from the point it left its base to its newest commit. So what others merged meanwhile isn't shown as its doing.
- Up to three pages have a picture, the likeliest first. Five more are named, then "and 4 more".
- A new page has only an after, and a removed one only a before. (Removed pages aren't looked at yet.)
- A page that only shows again what stands on one before it, as a new link in the menu does, is named and not pictured.
- A page opened with a demo login or sample rows says so beside its name.
- No link, no advice and no score. Links, mentions and markup are taken out of whatever comes from the pull request.
- What was seen and what was read stay apart: the pictures and their words are the browser's, and only the lines under **What it does differently** are a model's, which that heading always says.
- If a later push leaves nothing different, the comment says "No page looks different any more."

Pull requests only. Commits pushed straight to a branch are left out at first.

### What it does differently

Pictures don't show a limit, a check or who may do what. The garden's own rules for that find little: on twenty pull requests they had a right line for 2 of 103 changes that matter, and a model for 71 ([run](../runs/2027-01-02-logic-by-a-model.md)). So here a model reads the pull request. This is the hosted app alone: the garden on a person's computer still calls none.

- **What it is given:** the title, the description, the diff, and the changed files as they are after it, with keys blanked out. Locks and generated files are left out. A diff over 400,000 characters isn't read, rather than read in part.
- **What it is:** Sonnet 5.6, one request, no tools. Letting it search the rest of the code was tried: twice the time, for no gain that could be told from chance.
- **What may come of it:** eight lines at most, the most important first. The first five are shown and the rest folded. A line stands only if it copies code from a line the pull request changed (`service/reader/lines.mjs`); the code itself isn't shown.
- **Where no page could be pictured, or none looks different,** the lines make the comment by themselves. Of 51 repositories tried, 25 couldn't be opened, and they can all be read.
- **Where the reading fails or is late,** the comment goes out without it and says nothing of it; why is in the front's log. Pictures that are there first wait for it, four minutes from its start at most. It usually takes half a minute, and they take longer.
- **Only public repositories.** A private one's code never reaches the model.

#### Whose

Our own, and no others for now. The model is asked through Claude Code with the sign-in of the person who owns them. Anthropic allows that for one's own work, in scripts too, and [doesn't allow it on behalf of others](https://code.claude.com/docs/en/legal-and-compliance) (read on 2 January 2027). So whose pull requests are read is a list apart from whose are shown (`reads` beside `allowed` in `service/infra/main.tf`), and the plan refuses any name on it but `lunox-work`.

Before anybody else's are read, `service/reader/model.mjs` has to ask with a key of Anthropic's API, or through AWS (Bedrock), whose terms a person accepts first. Until then theirs get the pictures alone.

### When there is nothing to show

Neither a picture nor a line: no comment. The app leaves one line among the pull request's checks, which never blocks a merge (`neutral`, or `success` once it compared):

| Case | The line |
|---|---|
| Pages differ | 3 pages look different |
| None does | No page looks different |
| The change can't touch a page (tests, docs, CI) | No page touched |
| It couldn't be opened | Couldn't open the app: and the engine's own reason |
| It took too long | Stopped after 15 minutes |
| A private repository | Only public repositories for now |
| 30 runs in a day | Today's 30 runs are used |
| Somebody not on the list yet | Not open to everyone yet |
| New commits came while it ran | Newer commits came in |
| Our own fault | Couldn't finish |

"No page looks different" means what a visitor who clicks nothing can see, and the check's details say so.

## The app's pages

For whoever installed it, at `app.vibegarden.prod.site`. The order is the one people know from CodeRabbit, and there is as little of it as works.

1. **Continue with Google.** The only way in. Anybody can sign in, and Google must have verified the address.
2. **Connect GitHub.** It says which repositories are theirs to see. Connecting lets nobody in by itself, and asks for no right of its own.
3. **Choose repositories**, on GitHub's own page for the app.
4. **Try one:** an open pull request, or skip.

Inside are three pages, in a frame like CodeRabbit's: where to go at the left, the page in a panel, small type, thin lines. They are light or dark as the person's computer is. Blue is kept for what a pull request changed. Their look is `service/app/src/app.css`, apart from what a visitor sees.

- **Getting about:** the sidebar folds to its icons and stays as it was left. The search at the top right of each page, or ⌘K (Ctrl K), goes over the pages, pull requests and repositories by name. Account and sign out open over the person's name. A pull request being opened is counted beside Pull requests.
- **What moves, and what doesn't:** a mark slides to the chosen page or view, the page slides when the sidebar folds, and the after is laid down beside its before the first time a picture is seen. What is opened from the keyboard, the search above all, is there at once. What closes goes faster than it came.
- **The garden:** pixels drawn by `service/app/src/garden.jsx`, over the pull requests, in setting up and while the app loads: a wood by moonlight, or by day where the page is light, with what is further off nearer the colour of the sky. Over the pull requests its left is a clearing, for the words. It grows the first time it is seen and is simply there after that. Wind crosses it, and a pull request that ends, or a step of setting up that is done, sends a gust and lights out of the grass. It stands still for whoever asked for less motion, and isn't drawn while nobody can see it.

- **Repositories:** under each organization or account they come by, marked as on GitHub: a square picture and a building for an organization, a round one and a person for somebody's own. It says whether all of its repositories are there or those chosen, or that it's paused, and has a way to its own settings on GitHub. Only its owner, or whoever runs one of its repositories, is offered that; to others it says its owners manage it. GitHub sends them back here, not through setting up again, and what came or went is said and marked.
  - Each repository is a tile, all of one size, with a switch, how its last pull request stands, and a tree of its own: a sprout until a pull request of it was opened, grown from then on, swaying while one is being opened, and grey while it is off. Those with no pull request come after. Off, its new pull requests are passed over; one asked for by hand is still shown. Whoever can't push to one sees the switch and can't turn it.
  - Those that can't be shown yet, private or not open to everyone, are named in a sentence at its foot. Past twenty repositories there is a search over them.
- **Pull requests:** how many of them look different, then the newest 50, or only those that look different, each in the check's own words, with its pictures, cut out of the paper they have in the comment. Up to four pages of one stand two in a row; the others are named, and come after them enlarged. Enlarged, the after slides over the before, or the two stand side by side, as it was left, and the last page of one leads on to the next pull request. Which are shown is in the address, so a reload and the way back keep it. A link to one goes to it, or says it isn't among the newest.
- **Account:** sign out, disconnect GitHub, delete the account.

**A page opens with what it showed last,** kept in that browser until they sign out, and what is new comes in its place. What was kept is only shown: every change still asks GitHub. It asks again by itself when the page is looked at again or the connection is back, and speaks of a failure only when several have followed each other. Somebody signed out meanwhile is asked to sign in, and comes back to where they were.

**GitHub decides who sees what.** Each request asks GitHub, as that person, which of the app's repositories they can open, and remembers it for a minute. Only somebody who can push to a repository can switch it or ask for one. A repository that isn't theirs is answered like one that doesn't exist.

Left out: teams, billing, reports, and settings beyond the switch.

## The app's parts

At `app.vibegarden.prod.site`, on AWS, from this repository. In `service/`, outside the npm package, as `scripts/` is.

**The front** (`service/front/`), two functions that run only when something happens.
1. `web` takes GitHub's webhooks, checks their signature and puts a message in a queue. It can read the webhook's secret and nothing else.
2. `work` takes the messages: starts a run, stops one for a newer commit, checks what comes back (`result.mjs`), and writes the comment and the check. It alone can read the app's key. It never runs or reads a project's code.

**The reader** (`service/reader/`), a function of its own that `work` starts beside each run, since it reads what strangers wrote.
- It gets the public diff and files from GitHub, asks the model, and leaves its lines in the bucket, where `work` finds them when the pictures come.
- It can read one secret, the sign-in it asks with, and write only under `read/`. It has no key of the app's, and can write nothing on GitHub. No other part can read that sign-in, and the worker, which runs the code, can't ask the model.
- It asks through Claude Code (`claude -p`), with no tools and none of AWS's keys in its environment. That is too big for a plain function, so it is an image, built by GitHub beside the worker's. The sign-in is a token from `claude setup-token`, which lasts a year and uses its owner's plan.

**The app** (`service/app/`), a third function, with its own packages.
- It has the pages (React, built by Vite), the sign-in (Better Auth) and what the pages ask for (`server/api.mjs`).
- People and their sessions are in a Postgres database of its own. Tokens from Google and GitHub are encrypted there.
- It can't read the app's key, so it can write nothing on GitHub. What it may change is a repository's switch and the queue.

**The worker** (`service/worker/`), a Fargate task for each pull request, which AWS runs in a virtual machine of its own and deletes after. It opens the app at both versions, draws the pictures and sends one file back.

- It is given the pull request's address and a form that takes that one file, up to 24 MB, for 25 minutes. No role, no key, no token.
- Its network holds nothing else of ours. Nothing comes in, and only web traffic goes out.

**The bucket** has the pictures, each at an address that can't be guessed; what is known of each pull request; and, for a day or two, what runs sent and how many there were. Every step may come twice and is done once.

**The address** is API Gateway's: `/webhook` for GitHub and `/p/…` for the pictures, which `web` hands out, and everything else for the app. (Not CloudFront's: this account may not add to it until AWS has verified it.)

The whole of it is in `service/infra/`, and `service/deploy.mjs` puts it there, only in the account that has `prod.site`. The worker's image is built by GitHub when `main` changes, and handed to AWS with no key kept anywhere. It has Inter for an app that names the computer's own letters (`system-ui`), as there is no Mac's or Windows's to give it, and Liberation Mono for code; the build stops where they don't take.

**The engine** is what the showcase uses: `scripts/showcase/run.mjs` runs the app in its container behind the gate, and `readTaken` checks what comes out. What `take.mjs` borrows from `test/corpus/` is still to move to `scripts/`.

### Which app in a repository

The one with the most changed files. If the pull request touches only shared packages, the first app that uses one, also through another package. If neither, no page is touched (`scripts/showcase/app-folder.mjs`). A second app touched by the same pull request isn't shown.

### When it runs

On a pull request opened, reopened, marked ready or given new commits. Drafts wait until they are ready. Pull requests by other bots are left out. It waits 30 seconds after a push, so several in a row are one run.

### Limits

One run at a time, as the AWS account's other apps share its allowance of 6 processors and a run takes 2. 15 minutes each, and 30 a day for each repository. Past that the check says so, and a push tomorrow is shown again. Runs that gave a picture have typically taken 4 to 6 minutes on a Mac, some far longer.

## Strangers' code

Every job is code anybody could have written.

- **Each runs on a machine of its own** that is gone after it. No job meets another's, and there is nothing there to take.
- **If something gets out of the app**, it can spoil the picture of its own pull request, and no other. It can't comment, and can't reach the app's key.
- **What comes back is checked** before anything is written: pictures must be plain PNGs of a sane size, and names are held to a length and stripped.
- **By hand, on a person's computer**, the showcase keeps its container and gate.

## What the app may do

| Permission | Why |
|---|---|
| Pull requests: write | The comment, and hearing of new commits |
| Checks: write | The line among the checks |

Not **Contents**. Public code can be read without it, and so the app can't read a private repository's code even where it is installed on one.

It never asks for a project's secrets. An app that needs them to open is opened as Vibegarden does now, with stand-ins, or says why it couldn't be.

**What is kept:** pictures while the app is installed, and a line for each run for 30 days. Uninstalling, or taking a repository out, deletes its pictures. Old comments then lose them, and the app's page says so.

## Getting it right

A wrong picture costs more than none: a maintainer would see a change nobody made.

- **The old version is taken twice.** What differs between its own two pictures (a clock, a carousel, a chart still moving) isn't the pull request's, and is left out. So is the version or commit an app writes on its own pages.
- **Known faults are mended first:** a page that grew stretching a fixed sidebar, and a tight line wrapping its last word.
- **Opening the app is the weak point.** Of 51 public repositories tried, 17 ended with a picture, 9 looked the same, and 25 failed or couldn't be opened. Some of those were our own network. The reason is in the check, and in the front's log for us to mend. (Opening the default branch once on install, to know before the first pull request, isn't built.)

## Names

Looked up on 1 January 2027:

| Name | State |
|---|---|
| `vibegarden` | Taken by a user's account. An app can't have the name of an account that isn't its owner's |
| `vibegarden-app` | Free. For the app, shown as `vibegarden-app` with the Bot label |

**Only a person can do these:**
- register `vibegarden-app` under `lunox-work`, as one of its admins, "Only on this account" at first;
- say yes to what `node service/deploy.mjs plan` lists, before it is applied;
- make the client Google signs people in with, and the database, and put both in AWS ([Development](../development.md));
- run `claude setup-token` and put what it gives in AWS, again each year.

## Order

1. **The comment**, made by hand with `npm run showcase`, and the old version taken twice. Nothing hosted.
2. **The app on our own repositories**, built, and to be registered. "Only on this account" allows no others.
3. **Ten projects that agreed.** An app others can install can't be limited to some, so the front keeps a list of who is served and the rest get the check "Not open to everyone yet".
4. **Everyone:** the list goes, a larger allowance from AWS, and the app gets a public page.

**Ready for everyone when**, over at least 50 pull requests in those ten: none has a wrong picture, and 8 of 10 that visibly change a page a visitor can open get a right one. A person judges both against the real pages.

## Left out

- **A GitHub Action.** It needs a workflow file in the project and looks like nobody's. Worth adding later for private repositories, whose code would then never leave them.
- **Comparing preview deployments** (Vercel, Netlify). Quick, with no code to run, but not every project has public ones, and the browser would open sites that aren't on localhost, which Vibegarden's rules forbid.
- **Private repositories, settings beyond the switch, commands in comments, and a price.**
- **Comments on lines of code.** That is a review, and others do it.

## Checks

- **The front**, against a made-up GitHub: a wrong signature refused; the same delivery twice, one run; two pushes, one comment on the newer; an uninstall, its pictures gone; each line of the table above.
- **The worker:** a result with anything but plain pictures and a few words gives nothing. A run that never ends is stopped.
- **The reader:** a line on code that wasn't changed, or of a file that wasn't, is left out; no link, mention or key gets through; a diff that is too long isn't read; Claude Code gets the sign-in and nothing else of ours (`test/service-reader.test.mjs`). Lines come with pictures or alone, late or never, without holding the comment up for good, and only for whom `reads` names (`test/service.test.mjs`).
- **The sign-in**, on a real Postgres with Google and GitHub made up: GitHub alone lets nobody in, and a deleted account leaves nothing.
- **What the pages ask for:** never a repository that isn't theirs, and no change from another site.
- **The gate**, as `test/showcase.test.mjs` has it now.
- **The old version twice:** an app with a clock and a random picture gives "No page looks different".
- **For real:** a pull request on a repository of ours, from a branch and from a stranger's fork, looked at on GitHub.

## Docs, once it is built

[Words](../words.md) gets the comment and the check's lines. [Development](../development.md) gets how the service is run and released. The README gets one line once anyone can install it.
