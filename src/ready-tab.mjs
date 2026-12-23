// A browser tab opened before a page needs it. Chromium can take most of a
// second to start the process of a new one just after another was closed,
// which is when the next page of a version wants its own, or a
// comparison the two its pictures are taken in. Each tab is a
// context of its own, with nothing loaded in it: whoever takes it sets it up
// (its guard, routes and scripts hold from the page it loads next) and closes
// it. Those never taken go with their browser. READY: one for each page a
// version opens at once (TABS in visual-history.mjs): with fewer, the others
// of a version's first pages wait, up to 15 s on a busy machine
export const READY = 4;
const kept = new WeakMap();

async function open(browser, options) {
  const context = await browser.newContext(options);
  try { return { context, page: await context.newPage() }; }
  catch (error) { await context.close().catch(() => {}); throw error; }
}

// { context, page }. options: the context's, always the same for a browser.
// ahead: another is opened in this one's place, for the page after
export async function takeTab(browser, options, { ahead = false } = {}) {
  const tabs = kept.get(browser) ?? [];
  kept.set(browser, tabs);
  const had = tabs.shift();
  while (ahead && tabs.length < READY) tabs.push(open(browser, options).catch(() => null));
  const tab = await had;
  if (tab && !tab.page.isClosed()) return tab;
  await tab?.context.close().catch(() => {});
  return open(browser, options);
}
