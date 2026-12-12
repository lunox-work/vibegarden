# Vibegarden product

What's documented:
- The ideal user joruney
- What has been built
- Whats core that is still missing
- Key limitations thats needs improvements

Detail: [specs](docs/specs/), [architecture](docs/architecture.md), [known issues](docs/known-issues.md).

## How to run the app

```
npm run lunox
```

This will boot up vibegarden using sample repo at http://127.0.0.1:5240/vibegarden/

you'd need to first run:

```
npm run lab -- --repo https://github.com/<owner>/<repo>.git
```

to replace, run the following:

```
npm run lab -- stop
rm -rf lab ~/.vibegarden/lovable-app
npm run lab -- --repo https://github.com/<owner>/<repo>.git
```


## Legend

How things are generated:
- No emoji = deterministic, or minimal and part of cli
- With 🤖 = requires token

Status
- No emoji - feature shipped
- with ⚠️ - there is gaps in the feature
- with ❌ - not built yet

## One line

Vibegarden is a visual system to manage product for vibecoder

## Who it is for

Vibecoders: someone who build web apps by prompting an agent (Claude Code, Lovable, Bolt, Replit, etc), and never read the code

## Ideal user journey

- **1: One click install**
   - `npx vibegarden init` creates single-page application at `/vibegarden` on the app's own dev server
     - Sees a tree that represent the product sitemap paths
     - 1.1 ⚠️ On the background, get screenshot of the sitemaps and stream them into the view
     - 1.2 🤖 ⚠️ On the background, find all the backend changes and stream them into the view
     - 1.3 ❌ On the background, get the UI screenshot of the historials
     - 1.4 🤖 ❌ On the background, find all the historical backend changes
   - ⚠️ Injects a bubble on the bottom right of every page in their localhost/preview/non-production environment
     - This is a entrypoint for the vibecoder to always comeback to the `/vibegarden`
- **2A: Prompt as usual in the agent, get before and after**
   - 🤖 If its create new changes to the code, agent records the app before the edit and after, ends with a **See it** address
   - ⚠️ No additional instruction needed. e.g for claude code, use a note in `AGENTS.md`, and the hooks hold the agent to it
- **2B. Navigate historical changes**
   - ❌ Left sidebar should show all the historical user prompts along with the date
     - ❌ (Global) - expanding the prompt entry should list the paths that are changed by that prompt
     - ❌ (Path) - expanding the prompt entry should list the UI and backend changes that are made by prompt
   - When selected, the main content view should show
     - (Global) - show the tree itself
     - ⚠️ (Path) - show the before+after with a large bounding box covering areas that contain changes
     - ❌ (Changes) - show the before + after filtered with bounding box of that specific change
- **2C. Vibecoding from the `vibegarden`**
   - ⚠️ On the right sidebar, it should show the agent helpers. Such as entrypoint files, graph of important functions, co-changes required and generally what would come in as an input token to help the agent save token and get all the context it needs to does the job
   - 🤖 ⚠️ From here, vibecoder should also be able to enter a prompt that would be passed on to the coding agent, and visualize the changes here

## Technical limits

- Screenshots
  - Sign-in: Supabase / Firebase login can't be saved
  - Meaning: Signed-in pages: no screenshots, no recordings
  - Shared header / layout change → no retake
