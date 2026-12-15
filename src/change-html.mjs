import { randomUUID } from "node:crypto";
import { contextOptions, launchBrowser } from "./browser.mjs";
import { guardWrites } from "./guard.mjs";
import { comparisonVersions, withChangeCopy } from "./change-copy.mjs";
import { differingAreas } from "./change-regions.mjs";

const viewport = { width: 1280, height: 800 };
const csp = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; media-src data:; form-action 'none'; base-uri 'none'";

async function freeze(page, address, at) {
  const assets = new Map(), receiving = [];
  page.on("response", (response) => {
    const type = response.headers()["content-type"]?.split(";")[0];
    if (!/^(image\/|font\/|application\/(?:font|x-font))/.test(type ?? "") || receiving.length >= 100) return;
    receiving.push(response.body().then((body) => {
      if (body.length <= 2_000_000) assets.set(response.url(), `data:${type};base64,${body.toString("base64")}`);
    }).catch(() => {}));
  });
  await page.clock.setFixedTime(new Date(Number.isFinite(Date.parse(at)) ? at : "2020-01-01T12:00:00Z"));
  await page.addInitScript(() => {
    let seed = 1;
    Math.random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  });
  const response = await page.goto(address, { waitUntil: "load", timeout: 12000 });
  if (!response?.ok()) throw new Error("The browser couldn’t open this page.");
  if (new URL(page.url()).pathname.replace(/\/$/, "") !== new URL(address).pathname.replace(/\/$/, "")) {
    throw new Error("This version sent the browser to a different page.");
  }
  await page.waitForLoadState("networkidle", { timeout: 4000 }).catch(() => {});
  await page.evaluate(() => Promise.race([document.fonts.ready, new Promise((done) => setTimeout(done, 1500))]));
  const { html, rules } = await page.evaluate(() => {
    for (const animation of document.getAnimations()) {
      if (animation.effect?.getTiming().iterations === Infinity) animation.cancel();
      else try { animation.finish(); } catch {}
    }
    const originals = [...document.querySelectorAll("*")];
    if (originals.length > 5000) throw new Error("This page is too large to compare.");
    const root = document.documentElement.cloneNode(true);
    const copies = [root, ...root.querySelectorAll("*")];
    const rules = [], styles = new Map();
    const skip = "script,style,link,meta,base,iframe,object,embed,template,noscript";
    function styleOf(source, pseudo) {
      const style = getComputedStyle(source, pseudo);
      return [...style].filter((key) => !key.startsWith("-webkit-") && !key.startsWith("--") && !key.startsWith("animation") && !key.startsWith("transition"))
        .map((key) => [key, style.getPropertyValue(key)]).filter(([, value]) => value)
        .map(([key, value]) => `${key}:${value};`).join("");
    }
    for (let i = 0; i < originals.length; i++) {
      const source = originals[i], copy = copies[i];
      if (source.closest(skip)) { copy.remove(); continue; }
      if (source.closest("head")) {
        if (source.tagName !== "HEAD") copy.remove();
        continue;
      }
      for (const { name } of [...copy.attributes]) {
        if (/^(?:href|xlink:href)$/i.test(name) && copy.namespaceURI === "http://www.w3.org/2000/svg" && copy.getAttribute(name)?.startsWith("#")) continue;
        if (/^on|^(?:href|xlink:href|src|srcset|poster|action|formaction|ping|autofocus|srcdoc|nonce|integrity)$/i.test(name)) copy.removeAttribute(name);
      }
      copy.removeAttribute("style");
      const style = styleOf(source);
      if (!styles.has(style)) {
        styles.set(style, styles.size);
        rules.push(`[data-vg-style="${styles.get(style)}"]{${style}}`);
      }
      copy.setAttribute("data-vg-style", String(styles.get(style)));
      if (source instanceof HTMLImageElement && source.currentSrc) copy.setAttribute("src", source.currentSrc);
      if (source instanceof HTMLInputElement) {
        if (source.type !== "password") copy.setAttribute("value", source.value);
        copy.toggleAttribute("checked", source.checked);
      }
      if (source instanceof HTMLTextAreaElement) copy.textContent = source.value;
      if (source instanceof HTMLOptionElement) copy.toggleAttribute("selected", source.selected);
      for (const pseudo of ["::before", "::after"]) {
        if (["none", "normal"].includes(getComputedStyle(source, pseudo).content)) continue;
        copy.setAttribute("data-vg-pseudo", String(i));
        rules.push(`[data-vg-pseudo="${i}"]${pseudo}{${styleOf(source, pseudo)}}`);
      }
    }
    function fonts(sheet) {
      try {
        for (const rule of sheet.cssRules) {
          if (rule.type === CSSRule.FONT_FACE_RULE) rules.push(rule.cssText.replace(/url\(["']?([^"'()]+)["']?\)/g, (_, url) => `url("${new URL(url, sheet.href ?? document.baseURI).href}")`));
          if (rule.styleSheet) fonts(rule.styleSheet);
        }
      } catch {}
    }
    for (const sheet of document.styleSheets) fonts(sheet);
    return { html: root.outerHTML, rules: rules.join("\n") };
  });
  await Promise.all(receiving);
  const replaced = (value) => value.replace(/https?:\/\/[^\s"'()<>]+/g, (url) => assets.get(url.replaceAll("&amp;", "&").replaceAll("&quot;", '"')) ?? url);
  const frozen = "<!doctype html>" + replaced(html).replace(/<head[^>]*>/i, (head) =>
    head + `<meta http-equiv="Content-Security-Policy" content="${csp}"><style>${replaced(rules).replace(/<\/style/gi, "<\\/style")}</style>`);
  if (frozen.length > 16_000_000) throw new Error("This page is too large to compare.");
  return frozen;
}

async function renderVersion(browser, options, version, path) {
  if (version.reason) return version;
  try {
    const html = await withChangeCopy({ ...options, version }, async (url) => {
      const context = await browser.newContext({ ...contextOptions(), viewport });
      try {
        await guardWrites(context, {}, { blocked: [] });
        await context.route("**/*", (route) => {
          const request = route.request(), target = new URL(request.url());
          if ((request.isNavigationRequest() && target.origin !== url.origin) || !["GET", "HEAD", "OPTIONS"].includes(request.method())) return route.abort("blockedbyclient");
          return route.fallback();
        });
        return await freeze(await context.newPage(), new URL(path, url).href, options.at);
      } finally { await context.close(); }
    });
    return { html, ...(!Object.hasOwn(version, "files") ? { revision: version.rev.slice(0, 8) } : {}) };
  } catch (error) {
    return { reason: error.message.startsWith("page.") ? "The browser couldn’t finish opening this page." : String(error.message).split("\n")[0] };
  }
}

async function regions(browser, before, after) {
  const context = await browser.newContext({ ...contextOptions(), viewport });
  try {
    const page = await context.newPage();
    const pictures = [];
    for (const side of [before, after]) {
      await page.setContent(side.html);
      const png = await page.screenshot({ animations: "disabled", timeout: 10000 });
      pictures.push(png.toString("base64"));
    }
    await page.goto("about:blank");
    const pixels = await page.evaluate(async ({ pictures, viewport }) => {
      const canvas = document.createElement("canvas");
      Object.assign(canvas, viewport);
      const context = canvas.getContext("2d", { willReadFrequently: true });
      const data = [];
      // Canvas decodes the two PNGs in a fresh document without the app's CSS.
      for (const png of pictures) {
        const image = new Image();
        image.src = "data:image/png;base64," + png;
        await image.decode();
        context.drawImage(image, 0, 0);
        const bytes = context.getImageData(0, 0, viewport.width, viewport.height).data;
        const chunks = [];
        for (let i = 0; i < bytes.length; i += 8192) chunks.push(String.fromCharCode(...bytes.subarray(i, i + 8192)));
        data.push(btoa(chunks.join("")));
      }
      return data;
    }, { pictures, viewport });
    return differingAreas(...pixels.map((data) => Buffer.from(data, "base64")), viewport.width, viewport.height);
  } finally { await context.close(); }
}

export function createChangeHtml({ history, repo, app, out }) {
  const token = randomUUID();
  const controller = new AbortController();
  const { signal } = controller;
  let running, saved;
  return {
    token,
    close() { controller.abort(); },
    async compare({ header, search, graph }) {
      if (header !== token) return { status: 403, body: {} };
      const id = search.get("id"), path = search.get("path"), role = search.get("role");
      const entry = (await history())?.changes.find((change) => change.id === id);
      if (!entry || !Object.hasOwn(entry.byPage ?? {}, path) || !path?.startsWith("/") || /^\/[\\/]/.test(path)) return { status: 404, body: {} };
      const unavailable = (reason) => ({ status: 200, body: { viewport, before: { reason }, after: { reason } } });
      if (role !== "guest") return unavailable("Historical pages open as a visitor. This page needs its own user journey.");
      const node = graph?.nodes.find((n) => n.type === "page" && n.role === role && n.path === path);
      const observed = /[:*\[\]]/.test(path) ? node?.evidence?.find((e) => e.kind === "browser" && e.url)?.url : null;
      let address = path;
      if (observed) {
        const url = new URL(observed);
        address = url.pathname;
      }
      if (/[:*\[\]\\]/.test(address) || address.startsWith("//")) return unavailable("The browser has no concrete address for this page.");
      const key = JSON.stringify([entry.recipe, entry.at, address, role]);
      if (saved?.key === key) return saved.result;
      if (running?.key === key) return running.result;
      if (running) return { status: 409, body: {} };
      const result = (async () => {
        const versions = await comparisonVersions(repo, entry.recipe);
        if (versions.before.reason && versions.after.reason) return unavailable(versions.before.reason);
        const browser = await launchBrowser({ installs: false }).catch(() => null);
        if (!browser) return unavailable("The browser for historical pages is unavailable.");
        const close = () => { browser.close().catch(() => {}); };
        signal.addEventListener("abort", close, { once: true });
        try {
          signal.throwIfAborted();
          const options = { repo, app, out, signal, at: entry.at };
          const before = await renderVersion(browser, options, versions.before, address);
          signal.throwIfAborted();
          const after = await renderVersion(browser, options, versions.after, address);
          const boxes = before.html && after.html ? await regions(browser, before, after).catch(() => null) : null;
          const response = { status: 200, body: { viewport, before, after, boxes } };
          if (boxes !== null) saved = { key, result: response };
          return response;
        } finally {
          signal.removeEventListener("abort", close);
          await browser.close();
        }
      })();
      running = { key, result };
      try { return await result; } finally { running = null; }
    },
  };
}
