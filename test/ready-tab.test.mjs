// A tab opened before a page needs it (src/ready-tab.mjs)
import assert from "node:assert/strict";
import { test } from "node:test";
import { READY, takeTab } from "../src/ready-tab.mjs";

// A browser that counts what it opens; fails: which of its contexts can't
function browserOf({ fails = [] } = {}) {
  const made = [];
  return { made, newContext: async (options) => {
    const n = made.length, context = { n, options, closed: false, close: async () => { context.closed = true; } };
    made.push(context);
    context.newPage = async () => { if (fails.includes(n)) throw new Error("no"); return (context.page = { n, gone: false, isClosed() { return this.gone; } }); };
    return context;
  } };
}

test("a tab is ready for the next page, each taken once, and none is opened where no page follows", async () => {
  const alone = browserOf();
  await takeTab(alone, {});
  assert.equal(alone.made.length, 1);
  const browser = browserOf(), options = { viewport: 1 };
  const taken = [];
  for (let i = 0; i < 4; i++) taken.push((await takeTab(browser, options, { ahead: true })).context);
  assert.equal(new Set(taken).size, 4);
  assert.equal(browser.made.length, 4 + READY, "as many as were taken, and those ready");
  assert.ok(browser.made.every((c) => c.options === options));
  await takeTab(browser, options);
  assert.equal(browser.made.length, 4 + READY, "the last page takes one that is there");
});

test("one that couldn't be opened, or has gone meanwhile, is opened again as the page asks", async () => {
  const browser = browserOf({ fails: [0] });
  // The first is opened ahead, and fails
  const first = takeTab(browser, {}, { ahead: true });
  const tab = await first;
  assert.ok(tab.page && tab.context.n !== 0);
  assert.ok(browser.made[0].closed, "its context isn't left open");
  const next = browserOf();
  await takeTab(next, {}, { ahead: true });
  await new Promise((done) => setImmediate(done));
  // Those opened ahead come first
  const [waiting] = next.made, before = next.made.length;
  for (const c of next.made) c.page.gone = true;
  const got = await takeTab(next, {});
  assert.equal(got.page.isClosed(), false);
  assert.equal(got.context.n, before, "a new one");
  assert.ok(waiting.closed, "and the one that had gone is closed");
});
