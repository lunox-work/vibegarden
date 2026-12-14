// 1. A brochure site in Astro: a handful of pages from src/pages, a blog
// with a post page by its slug, a press page nothing links to, and the
// site's own 404 page, which is not a page of the tree. No sign-in: one
// journey, the Visitor's.
import { serveSite, writeApp } from "./site.mjs";

const routes = [
  { path: "/", title: "Home", links: ["/about", "/pricing", "/blog", "/contact"], file: "index" },
  { path: "/about", title: "About", links: ["/", "/contact"], file: "about" },
  { path: "/pricing", title: "Pricing", links: ["/contact"], file: "pricing" },
  { path: "/contact", title: "Contact", links: ["/"], file: "contact" },
  { path: "/blog", title: "Blog", links: ["/blog/hello-garden", "/blog/second-season"], file: "blog/index" },
  { path: "/blog/:slug", title: "A post", links: ["/blog"], file: "blog/[slug]" },
  { path: "/press", title: "Press", links: ["/"], file: "press" },
  { path: "/404", title: "Not found", status: 404, file: "404" },
];

const astro = (title) => `---\nimport Layout from "../layouts/Layout.astro";\n---\n<Layout title="${title}"><h1>${title}</h1></Layout>\n`;

export default {
  name: "brochure",
  title: "Brochure site",
  stack: "Astro, file routes, no sign-in",
  host: "proxy",
  async write(root) {
    await writeApp(root, {
      "package.json": { name: "brochure", private: true, type: "module", dependencies: { astro: "5" } },
      "astro.config.mjs": 'import { defineConfig } from "astro/config";\nexport default defineConfig({});\n',
      "src/layouts/Layout.astro": "---\nconst { title } = Astro.props;\n---\n<html><head><title>{title}</title></head><body><slot /></body></html>\n",
      ...Object.fromEntries(routes.map((r) => [`src/pages/${r.file}.astro`, astro(r.title).replace("../layouts", r.file.includes("/") ? "../../layouts" : "../layouts")])),
    });
  },
  serve: (t) => serveSite(t, { routes, signin: null }),
  signins: [],
  expected: {
    guest: {
      opened: ["/", "/about", "/blog", "/blog/:slug", "/contact", "/pricing"],
      pending: [],
      fallen: {},
      sapling: ["/press"],
    },
  },
};
