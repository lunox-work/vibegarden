# Edit a page and send it to your agent

How to point at a part of a page, say what should change, and hand it to your coding agent.

## Point at a part and ask

Open a page in the live garden and press **Edit page** in its address bar. The app holds still, and Vibegarden reads the parts on screen: what each part is, where it is, and, when the app says so, where it is in the code. To note something further down, turn Edit page off, scroll, and turn it on again. In a saved garden, Edit page works the same over the page's picture, whose parts were read when it was taken; a live garden doesn't offer it while your dev server is stopped. Move over the page to see each part named, click one, and write what should change there. **Wider part** picks the part around it, such as the whole card around a button. Add as many edits as you like, on one page or several, at any of the screen sizes (**Desktop**, **Tablet** and **Phone**: on a phone three icons, past it one button that steps through them).

Each edit goes into the box under **Changes**, with anything you type there, and one **Send** hands it all to your agent: [where it goes](#send-to-your-agent).

Where a part is in the code comes from the app's development build: React 18's development source, React 19's element stacks mapped through the dev server's source maps, `lovable-tagger`, or `data-lov-id` and `data-component-*` attributes. A part that is a whole shared component, such as a `Button` from a UI kit, names the file and line that use it first and the component's own file second, so a change to one button doesn't land on all of them. Other frameworks get each part's kind, name and place on the screen, which an agent can search for. The request says when its pictures were taken, since the code may have moved since. Edits stay in your browser until you send them or take them out.

## Send to your agent

In beta. Type in the box under **Changes**, or pin edits with **Edit page**, and press **Send**. The box says where it goes, and you can choose:

| You work in | What Send does |
|---|---|
| Claude Code, with a session open in the app's folder | The prompt goes into that session, in the terminal or the desktop app. The garden says when it is working and when it is done. |
| Claude Code, with none open | A terminal opens with the prompt filled in. Press Enter to send it. |
| Codex, Cursor | A new chat opens with the prompt filled in. Press Enter to send it. |
| Lovable, Bolt, Replit or anything else | **Copy prompt** copies it, to paste into the chat. A saved garden always does this. A builder's preview has no box: pin edits with **Edit page** and copy them from there. |

Sending into an open session needs the hooks `npx vibegarden init` adds to `.claude/settings.json` (run it again in an app already set up, then reopen Claude Code). The session's own permissions apply: it still asks before anything it would ask about. Only the garden on your own computer can send, and `npx vibegarden init --no-hook` turns it off.

## Ask an agent from the garden

Start your app's dev server with `VIBEGARDEN_AGENTS=1`. For example, run `VIBEGARDEN_AGENTS=1 npm run dev`, or `VIBEGARDEN_AGENTS=1 npx vibegarden` beside your dev server. For an existing Next.js setup, rerun `vibegarden init` to update a route it generated, then restart the loopback-bound dev server.

Open a page in `/vibegarden`, choose **Ask an agent** over it, and describe the change. **Review request** shows the exact text and destination. Use this on a development checkout you trust.

| Agent | Setup and result |
|---|---|
| Claude Code | Sign in through the installed Claude CLI, then start the dev server from a terminal that can run `claude`. The agent edits the current checkout. **View changes** shows its working-tree diff, which can include edits already in that checkout. |
| Lovable | Connect your Lovable account and enter the existing Lovable project URL or ID. The request runs in that project's chat. The garden shows its response and a diff when Lovable supplies one. |
| Replit | Connect your Replit account and enter the existing editor URL or app ID. Replit Agent accepts the request and the project shows its progress. |
| Bolt | Paste the existing Bolt editor URL. Copy the reviewed request and open the project to send it in Bolt. |
