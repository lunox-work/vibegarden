# Reading the tree

What a live garden draws, and what each mark on the tree means. The rules the viewer keeps are in [viewer rules](../viewer-rules.md).

## As it grows

The page is there at once, saying "Reading the code…", and the tree appears as soon as your routes are read, with every page named and open to a click. Then, while your app runs, the garden opens each page in a browser in the background and takes its picture at desktop size, one journey at a time: Visitor's first, then each signed-in user's, so a sign-in that is slow or fails holds up only its own pages. The tree is the whole sitemap from the start, in bare wood; as each page's picture is taken its branch comes into leaf. A page being pictured shows its leaves in outline, and the garden says how far it has got ("Taking pictures of the pages… 3 of 13", then "Taking pictures of Member’s pages… 3 of 13"). A user whose turn hasn't come says **Waiting its turn**; one whose pictures took too long or kept failing says **Stopped** and why, with **Try again**.

The picture browser only looks: it clicks nothing and can't save data on this computer. When a page's code changes, its picture is taken again. The pictures stay in the output folder, so a restarted dev server shows them at once.

## The marks

- **Leaves**: the page's picture is saved. A page still bare hasn't been opened yet, or sent the browser somewhere else.
- **A solid coloured line** runs through a branch when a person can click their way to that page from where a visit starts, by the links the browser saw. A page in leaf without one opens only by its address. Dashed lines lead to pending pages. Hover a route line to see its source and the pages it leads to on that branch; click the line to open the source page.
- **A dot** at the tip of each branch, with the page's name beside it: filled once the browser has opened the page, hollow while it is pending, and in its line's colour when a person can click their way there. Hover it to see the page's picture and when its code last changed.
- **A vein of warm light** inside a branch for a day after the code behind the page changed (an API route it calls, a Supabase edge function, a table it reads). The hover card says when, under "Code behind it".
- **The favicon tag** on the trunk: click it for the app name and the repository's first commit date.

A page the browser hasn't opened is **pending**, and says why where its picture would be, then what to do next ("Next: Sign in once with vibegarden signin member: the garden then pictures this journey's pages."). In a live garden that is a **Sign in** button instead of a command.

## When a page last changed

Hovering a page on the tree shows when its code last changed beside its picture ("Changed 5 min ago", by Claude Code, Lovable or whoever committed it, or "Not committed yet"); an open page's **Changes** have that change's words and its commit, where it is one of the changes shown. The times come from the repository's git history, read when the garden starts; a file only one page uses counts for that page, a shared one for none.

When the code behind a page changes (an API route it calls, a Supabase edge function, a table it reads), a thin vein of warm light runs inside that page's branch for a day, and the hover card says when it changed, under "Code behind it". The page's **Changes** name the route, function or table.

## On the ground

A page the garden tried and couldn't open (it got an error, or a signed-in user who gets into the rest was sent to sign in there) breaks off the tree and lies on the ground beside it: a **Stuck page**. Hover it for a card that says why, with the button that mends it: **Sign in again** opens a Chrome window on that page for you to sign in, keeps the sign-in, and takes every page that failed again; **Try again** takes its picture again. Once a page opens, its branch rises back onto the tree.

A page that opens but that no page links to, often a new feature not in the navigation yet, grows as a sapling by the trunk, a young tree of its own with the pages under it. These are **Helper pages**: pages in your app that you can't click your way to, and that show up only when they're needed, like when someone forgets their password. They stand round the trunk's foot in plots, like with like (sign-in pages together, legal pages together, a path's pages together). Hover a plot to read what it holds. Click it, or a sapling on it, to turn it to the front and grow its saplings into trees with every page a button; a sapling's card's **Ask an agent** asks for a link to it, and once there is one it is planted on the tree.

## Whose view

With more than one journey, the garden opens directly on the last journey you chose if it has pages to show, else on the first that has, with a person round the tree for each user. Past a phone's width, switch with the app menu at the top left, **See the app as**, or click a person around the tree; on a phone, use **Person**, and **State** when that person has several journeys. Switching from an open page keeps it open when the destination journey has that route. A user who needs a sign-in stands greyed out under a padlock: click them to sign in ([sign-in](sign-in.md)).

## Getting about

Search is centered above the tree and finds any page by its name or address. Click a page on the tree, or pick it in search, to open it: while your app runs, that is your app itself, live in a frame (marked **Live**), scrolling and clicking as it does in a browser, laid out at the size you pick, and signed in as the journey whose tree it is. What you do there saves, as it does in your app. Without a running app, the page shows its picture. The top left shows whose view it is, and the arrow at the far left goes back to the sitemap; Esc also returns to the tree, and **f** fits the tree to the window. The browser’s Back and Forward retrace your steps, each with an address you can share.

Past a phone's width, **Changes** is the column on the left, on the tree and beside an open page; the button at the right of the bar over it folds it away and back. On a phone it opens as a sheet from the **Changes** button ([changes](changes.md)).

The sun/moon button at the top right (in the footer on a phone) switches to night mode, the same garden after dark; the viewer follows your system setting until you choose, and remembers the choice in this browser.

From 1 December to 6 January the tree is a Christmas fir, with a star on top, small lights and a little snow behind it. It reads the same way: needles where a page has its picture, a bare bough where it is pending. Each page hangs from its bough as a bauble, and the helper pages wait under the tree as presents, one for each group and bigger the more pages it holds: click one to unwrap it and watch its young trees grow. The people round it dress up as well. The star switch beside the sun/moon brings the usual tree back, and the choice is remembered in this browser.

For two weeks either side of Chinese New Year it is a plum tree in flower, hung with red pockets. The star and lantern switches turn either on or off, from December until the Lantern Festival.
