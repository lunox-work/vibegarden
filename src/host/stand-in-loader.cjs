// The Turbopack and webpack loader that puts the garden's line in front of
// the app's sign-in and database libraries (src/stand-in-transform.mjs)
const { relative } = require("node:path");
module.exports = function standInLoader(source) {
  const done = this.async(), { dir } = this.getOptions?.() ?? {};
  import("../stand-in-transform.mjs").then(({ withStandIn }) => {
    const key = dir ? relative(dir, this.resourcePath).replace(/\\/g, "/") : null;
    done(null, withStandIn(source, { key }) ?? source);
  }).catch(() => done(null, source));
};
