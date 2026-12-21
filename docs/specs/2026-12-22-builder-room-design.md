# Room in a builder's preview: one left panel at a time

Status: built 22 December 2026 on the `lovable-ui` branch, not released. Not yet seen in a browser: checked by unit tests and a parse of the viewer's script only.

## Why

In Lovable the garden opens in the preview, to the right of Lovable's chat. Past a phone the viewer laid itself out like an app builder of its own, so the person saw three columns in an 844 px preview of a 1200 px window: Lovable's chat, the garden's Changes and the tree. Both left panels listed the same edit, both had a prompt box at the same height (the garden's said "Coming soon"), the bar's Timeline and fold icons sat 50 px under Lovable's own history and panel icons, the tree had about 45% of the window, and before and after shrank to two pictures about 245 px wide. Lovable's floating edit toolbar covered the bottom of the garden.

Three layouts were mocked up (Changes folded while the chat is open, Changes on the right, Changes as a strip along the bottom). This is the first, chosen on 21 December.

## What it does

Only in a builder's preview (the host's `preview: true`, now also handed to the viewer as `LIVE.preview`). Outside one nothing changes.

- **One left panel at a time.** With nothing kept from the column's button, the column waits folded while the preview is narrower than 1000 px (`ROOM_WIDE`) and is there once it is wider (`changesWanted` in `changes.js`). Crossing the line while the garden is open folds or opens it (`followRoom` in `room.js`), unless the person chose with the button, whose choice is kept as before.
- **The tip that makes room.** Once per project (`vibegarden:room-tip` in the preview's storage), 1.6 s after the garden opens, when it is narrower than the line and inside the builder's page, a card stands under the bar at the pane's top left. A small window shows the move three times: the chat slides away to the left and the garden widens into its place, with an ochre arrow pointing at the edge the chat is behind, and that edge glows twice. Its words name the builder where the address shows it (Lovable today), and **Got it** puts it away for good. If the person hides the chat while it shows, the preview grows past the line, the column comes back and the card says "Room to grow" before it goes by itself. It isn't shown on an open page. With reduced motion nothing moves: the picture shows the chat with the arrow, and the edge stays lit while the card is up.
- **No second prompt box.** The list's "Type a prompt" box is hidden: asking is the builder's chat's.
- **Tools with names.** Past a phone the bar's two tools say **Timeline** and **Changes** in place of their icons, so they never pass for the builder's icons above them.
- **Clear of Lovable's toolbar.** In Lovable the tree is framed, and an open page ends, 56 px (`ROOM_FLOOR`) above the bottom, where Lovable's edit toolbar floats.
- **A smaller sharing notice.** The footer's "Anyone with this preview link can see this garden." becomes a small **Shared preview** tag, with the sentence as its tooltip and for a screen reader.

## Decisions

- The line is 1000 px: in the Lovable tests' screenshots the preview was about 844 px with the chat open and about 1190 px with it hidden. It is one constant to tune.
- The garden can't hide Lovable's chat or see whether it is open: the preview is a frame on another origin. It reads only its own width, so the tip asks once and then lets the width speak.
- Green stays the leaves': the tip's picture is in ink and paper, and its arrow and edge in the tape's ochre.

## Not built

- The latest change as a card at the pane's bottom left while the column is folded, and Changes as a drawer from the right. The bar's **Changes** opens the column as before.
- Which Lovable control hides the chat isn't confirmed. The tip says "the panel button at its top", which matches the panel icon beside Lovable's history clock in the test screenshots.

## Words

The rows "preview mode" and "the room tip, in a builder's preview" in [Words people see](../words.md).
