# Before and after on pull requests

Status: written 1 January 2027. The comment and its pictures (step 1 of the [order](#order)) are built, as part of `npm run showcase`, and so is the app for our own repositories (step 2), which waits to be registered. The front and worker of steps 3 and 4 are not.

Builds on [showing other projects their own changes](2026-12-29-showcase-design.md), whose script makes the pictures.

## Why

A maintainer reviewing a pull request reads code and guesses what it does to the pages. Vibegarden can show it, but today that means adding it to the project. One maintainer liked the before and after and still declined, because the package, the route and the config would be there for every contributor.

So: the before and after comes to the pull request, and nothing is added to the project.

The app is hosted by us. It comments where a maintainer installed it, and nowhere else.

## The comment

> **Pricing** looks different.
>
> *[before and after, side by side, what changed ringed in blue]*
>
> Also different: Team, Checkout
>
> <sub>Before and after by Vibegarden, at a1b2c3d</sub>

- One comment for a pull request. New commits change that comment; they never add another.
- The whole pull request is compared, from the point it left its base to its newest commit. So what others merged meanwhile isn't shown as its doing.
- Up to three pages have a picture, the likeliest first. Five more are named, then "and 4 more".
- A new page has only an after, and a removed one only a before. (Removed pages aren't looked at yet.)
- A page that only shows again what stands on one before it, as a new link in the menu does, is named and not pictured.
- A page opened with a demo login or sample rows says so beside its name.
- No link, no advice, no score, and no text by a model. The words are Vibegarden's own and the pages' names, with links, mentions and markup taken out.
- If a later push leaves nothing different, the comment says "No page looks different any more."

Pull requests only. Commits pushed straight to a branch are left out at first.

### When there is nothing to show

No comment. The app leaves one line among the pull request's checks, which never blocks a merge (`neutral`, or `success` once it compared):

| Case | The line |
|---|---|
| Pages differ | 3 pages look different |
| None does | No page looks different |
| The change can't touch a page (tests, docs, CI) | No page touched |
| It couldn't be opened | Couldn't open the app: and the engine's own reason |
| It took too long | Stopped after 15 minutes |
| A private repository | Only public repositories for now |
| 30 runs in a day | Resumes tomorrow |
| New commits came while it ran | Newer commits came in |
| Our own fault | Couldn't finish |

"No page looks different" means what a visitor who clicks nothing can see, and the check's details say so.

## The app on our own repositories

One program on one computer, `npm run app`, in `service/`. **It asks GitHub once a minute** which pull requests are open, instead of being told by webhooks, so it needs no server, address or domain.

- `plan.mjs` says what is next, `show.mjs` shows one pull request, `say.mjs` has the words, `github.mjs` signs in as the app.
- One at a time, always in a container, whoever wrote the pull request.
- Nothing is kept in a file: its own checks on GitHub say what was shown before.
- The pictures go to a public repository of ours, written with `vibegarden-bot`'s sign-in, as the app has no right to write files. Taking a repository out doesn't delete them yet.
- `node service/register.mjs` opens GitHub's form filled in, and keeps the key in `~/.config/vibegarden-app`, for this person alone to read.

The key and strangers' code are on one computer here, apart only by the container. That is why it is for our own repositories, and why the next step splits it in two.

## Where it is hosted

Decided 2 January 2027: at `app.vibegarden.prod.site`, from this repository, on AWS. Not built yet.

- **The front** is a function that runs when GitHub calls it, behind CloudFront: `/webhook` for GitHub, `/p/…` for the pictures, which are in a bucket. The queue is a small table.
- **The worker** is one Fargate task for each pull request, which AWS runs in a virtual machine of its own and deletes after. So there is no server to rent or keep busy, and strangers' code is apart from the start, which step 4 asked for.
- **What a task is given:** the pull request's address, and one link that lets it upload its result, for 20 minutes. No role, no key, no token. Its network holds nothing else of ours, and lets out only web traffic.
- **The front checks what comes back** before it writes anything, as `readTaken` does now.
- The app's key and the webhook's secret are in AWS's parameter store, written by hand. Terraform is in `service/infra/`, with no account's number or secret in it.

This replaces the two servers below; their split of duties stays.

## The app's parts, for other projects

Three, each with one job. They live in `service/`, in this repository and outside the npm package, as `scripts/` does, and take over the files above.

**The front** (`service/front/`), small and always on.
1. Takes GitHub's webhooks, checks their signature, and answers at once. GitHub gives up after 10 seconds.
2. Keeps the queue: one row for each pull request, with the commit to show. A newer commit replaces an older one, and a run under way for the older is stopped.
3. Hands jobs to the worker, checks what comes back, and writes the comment and the check.
4. Serves the pictures, each at an address that can't be guessed.

It holds the app's private key. It never runs or reads a project's code.

**The worker** (`service/worker/`), a bigger machine.
1. Asks the front for a job, so nothing needs to reach it from outside.
2. Runs `scripts/showcase/take.mjs` in a container behind the gate, always, whoever wrote the pull request.
3. Draws the side-by-side picture outside the container and sends it back.

It holds one token, which lets it take jobs and return their results and do nothing else on GitHub or here.

**The engine** is what the showcase uses: `scripts/showcase/run.mjs` runs the app in its container behind the gate, and `readTaken` checks what comes out. What `take.mjs` borrows from `test/corpus/` is still to move to `scripts/`.

### Which app in a repository

The one with the most changed files. If the pull request touches only shared packages, the first app that uses one, also through another package. If neither, no page is touched (`scripts/showcase/app-folder.mjs`). A second app touched by the same pull request isn't shown.

### When it runs

On a pull request opened, reopened, marked ready or given new commits. Drafts wait until they are ready. Pull requests by other bots are left out. It waits 30 seconds after a push, so several in a row are one run.

### Limits

Two runs at a time, one for each repository, 15 minutes each, and 30 a day for each repository. Past that the check says "Resumes tomorrow". Runs that gave a picture have typically taken 4 to 6 minutes on a Mac, some far longer.

## Strangers' code

Every job is code anybody could have written.

- **The container** is the showcase's: no capabilities, no install scripts, no environment of ours, its only way out a gate that refuses private addresses, and gone when the job ends.
- **Memory and processor are capped**, which the showcase doesn't do. One job can't starve the other.
- **If something escapes**, it finds the worker's one token. It could spoil the pictures of jobs under way. It can't comment, and can't reach the app's key.
- **What comes out is checked twice**, by the worker and again by the front: pictures are drawn anew, and names are held to a length and stripped.
- **One server is for invited repositories only.** Containers share the machine's kernel. Before anyone may install the app, each job gets a virtual machine of its own that is deleted after it. The job going in and the pictures coming out stay the same, so only the step that starts it changes.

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
- **Opening the app is the weak point.** Of 51 public repositories tried, 17 ended with a picture, 9 looked the same, and 25 failed or couldn't be opened. Some of those were our own network. So on install the app opens the default branch once, and keeps the reason if it can't, for us to mend.

## Names

Looked up on 1 January 2027:

| Name | State |
|---|---|
| `vibegarden` | Taken by a user's account. An app can't have the name of an account that isn't its owner's |
| `vibegarden-app` | Free. For the app, shown as `vibegarden-app` with the Bot label |

**Only a person can do these:**
- register `vibegarden-app` under `lunox-work`, as one of its admins, "Only on this account" at first;
- sign in to the AWS account that holds `prod.site`, and say yes to what Terraform plans there.

## Order

1. **The comment**, made by hand with `npm run showcase`, and the old version taken twice. Nothing hosted.
2. **The app on our own repositories**, built, and to be registered. "Only on this account" allows no others.
3. **Ten projects that agreed.** An app others can install can't be limited to some, so the front keeps a list of who is served and the rest get the check "Not open to everyone yet".
4. **Everyone:** a virtual machine for each job, then the list goes, and the app gets a public page.

**Ready for everyone when**, over at least 50 pull requests in those ten: none has a wrong picture, and 8 of 10 that visibly change a page a visitor can open get a right one. A person judges both against the real pages.

## Left out

- **A GitHub Action.** It needs a workflow file in the project and looks like nobody's. Worth adding later for private repositories, whose code would then never leave them.
- **Comparing preview deployments** (Vercel, Netlify). Quick, with no code to run, but not every project has public ones, and the browser would open sites that aren't on localhost, which Vibegarden's rules forbid.
- **Private repositories, settings, commands in comments, and a price.**
- **Comments on lines of code.** That is a review, and others do it.

## Checks

- **The front**, against a made-up GitHub: a wrong signature refused; the same delivery twice, one run; two pushes, one comment on the newer; an uninstall, its pictures gone; each line of the table above.
- **The worker:** a job whose output holds a link, a huge file or a false name gives nothing. One that never ends is stopped, and leaves no container.
- **The gate**, as `test/showcase.test.mjs` has it now.
- **The old version twice:** an app with a clock and a random picture gives "No page looks different".
- **For real:** a pull request on a repository of ours, from a branch and from a stranger's fork, looked at on GitHub.

## Docs, once it is built

[Words](../words.md) gets the comment and the check's lines. [Development](../development.md) gets how the service is run and released. The README gets one line once anyone can install it.
