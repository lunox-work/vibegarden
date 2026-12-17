// next.config's part of the garden:
//
//   import { withVibegarden } from "vibegarden/next/config";
//   export default withVibegarden(nextConfig);
//
// In next dev alone: the garden's own requests can be someone made up
// (src/stand-in-server.mjs). In a build the config comes back as it was
const { join } = require("node:path");
const LOADER = join(__dirname, "stand-in-loader.cjs");

exports.withVibegarden = (config) => async (phase, context) => {
  const given = typeof config === "function" ? await config(phase, context) : await config;
  if (phase !== "phase-development-server" || process.env.VIBEGARDEN_HISTORICAL === "1") return given;
  try {
    const { prepareNext } = await import("../stand-in-next.mjs");
    return await prepareNext(given ?? {}, { dir: process.cwd(), loader: LOADER });
  } catch { return given; }
};
