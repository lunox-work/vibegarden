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
// With more than one journey the viewer opens on the whole garden
if (garden) { setGardenView(true); Object.assign(cam, treeView()); positionPoints(); }
setupTraffic();
setupCompose();
requestAnimationFrame(frame);
setupDev();
connectLive();
borrowWatch();
sheetFromHash();
followAddress();
devRestore();
