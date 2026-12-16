// ---------- Start -------------------------------------------------------------------------------
// Every screen opens on the tree alone: Details waits behind its button
setPanel("detailPanel", false);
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
setupTraffic();
setupCompose();
requestAnimationFrame(frame);
setupDev();
connectLive();
borrowWatch();
sheetFromHash();
followAddress();
devRestore();
