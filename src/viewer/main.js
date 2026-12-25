// ---------- Start -------------------------------------------------------------------------------
renderChanges({ fly: false });
const viewerResize = new ResizeObserver(resize);
viewerResize.observe(stage);
viewerResize.observe($("summary"));
viewerResize.observe($("replay"));
resize();
// The panels stand where they start, with the footer measured: only what
// happens from here on moves them (data-starting in viewer.css)
void $("changesPanel").offsetWidth;
app.removeAttribute("data-starting");
setRole(role);
// The bar's address (and its Live mark) are in place from the first frame,
// not the search field it swaps for a moment later
if (LIVE?.frame) updateSearchMode();
setupTraffic();
setupCompose();
setupHistory();
// Known before a page is opened, so its live app is asked for at once
askFrame();
setupShell();
setupRoom();
requestAnimationFrame(frame);
setupDev();
connectLive();
borrowWatch();
sheetFromHash();
followAddress();
devRestore();
