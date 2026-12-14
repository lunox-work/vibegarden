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
// With more than one journey the viewer opens on the whole garden
if (garden) { setGardenView(true); Object.assign(cam, treeView()); positionPoints(); }
setupTraffic();
requestAnimationFrame(frame);
setupDev();
connectLive();
borrowWatch();
sheetFromHash();
openFromHash();
devRestore();
