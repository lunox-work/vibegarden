// ---------- Start -------------------------------------------------------------------------------
renderChanges({ fly: false });
const viewerResize = new ResizeObserver(resize);
viewerResize.observe(stage);
viewerResize.observe($("summary"));
viewerResize.observe($("replay"));
resize();
setRole(role);
setupTraffic();
setupCompose();
setupHistory();
requestAnimationFrame(frame);
setupDev();
connectLive();
borrowWatch();
sheetFromHash();
followAddress();
devRestore();
