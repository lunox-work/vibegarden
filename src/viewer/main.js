// ---------- Start -------------------------------------------------------------------------------
// Every screen opens on the tree alone: Details waits behind its button
setPanel("detailPanel", false);
renderChanges({ fly: false });
const viewerResize = new ResizeObserver(resize);
viewerResize.observe(stage);
viewerResize.observe($("summary"));
viewerResize.observe($("replay"));
resize();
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
