// ---------- Start -------------------------------------------------------------------------------
// Wide screens open with the directory; narrower ones with the tree alone
setPanel("pagesPanel", !medium());
setPanel("detailPanel", false);
const viewerResize = new ResizeObserver(resize);
viewerResize.observe(stage);
viewerResize.observe($("summary"));
viewerResize.observe($("replay"));
resize();
setRole(role);
setupTraffic();
requestAnimationFrame(frame);
setupDev();
connectLive();
openLinkedChange();
openFromHash();
devRestore();
