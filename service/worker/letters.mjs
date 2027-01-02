// Run as the image is built, and stops it where the browser would draw an
// app's own choice of the computer's letters in some other font
import { launchBrowser } from "../../src/browser.mjs";

const WANTED = [["system-ui", 400, "Inter"], ["system-ui", 700, "Inter.*Bold"], ["Inter, sans-serif", 400, "Inter"], ["monospace", 700, "LiberationMono-Bold"]];
const browser = await launchBrowser({ installs: false }), page = await browser.newPage(), cdp = await page.context().newCDPSession(page);
await page.setContent(WANTED.map(([family, weight]) => `<p style="font-family:${family};font-weight:${weight}">Save</p>`).join(""));
await cdp.send("DOM.enable");
await cdp.send("CSS.enable");
const { root } = await cdp.send("DOM.getDocument"), { nodeIds } = await cdp.send("DOM.querySelectorAll", { nodeId: root.nodeId, selector: "p" });
for (const [i, [family, weight, wanted]] of WANTED.entries()) {
  const { fonts } = await cdp.send("CSS.getPlatformFontsForNode", { nodeId: nodeIds[i] }), got = fonts.map((font) => font.postScriptName).join();
  console.log(`${family} ${weight}: ${got}`);
  if (!new RegExp(`^${wanted}`).test(got)) process.exitCode = 1;
}
await browser.close();
