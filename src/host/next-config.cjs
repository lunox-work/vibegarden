// next.config's part of the garden:
//
//   import { withVibegarden } from "vibegarden/next/config";
//   export default withVibegarden(nextConfig, { bubble: true });
//
// In next dev alone: /vibegarden is answered here, with no route in the app;
// the garden's own requests can be someone made up (src/stand-in-server.mjs);
// and with bubble: true the app's pages get the bubble, with no line in its
// layout. Left out, they don't: an app set up before this has the line in its
// layout, and one whose person took that line out keeps it out. In a build
// the config comes back as it was
const { join } = require("node:path");
const LOADER = join(__dirname, "stand-in-loader.cjs");

// The garden's own requests (its stream, its pictures' files, this
// browser's sign-in asked for again and again) are kept out of next dev's
// request log, which is the person's. Only where Next knows the setting
// (logging.incomingRequests, 15.2 on), and never over a choice of the app's:
// logging turned off, or its request log turned off, stays as it is
const QUIET = /^\/vibegarden(?:[/?]|$)/;
exports.quietLog = (config, [major, minor] = [0, 0]) => {
  if (!(major > 15 || (major === 15 && minor >= 2))) return config;
  const { logging } = config;
  if (logging === false || (logging != null && typeof logging !== "object")) return config;
  const asked = logging?.incomingRequests;
  if (asked === false || (asked != null && asked !== true && typeof asked !== "object")) return config;
  const ignore = Array.isArray(asked?.ignore) ? asked.ignore : [];
  return { ...config, logging: { ...logging, incomingRequests: { ...(asked === true ? {} : asked), ignore: [...ignore, QUIET] } } };
};

exports.withVibegarden = (config, { bubble = false } = {}) => async (phase, context) => {
  const given = typeof config === "function" ? await config(phase, context) : await config;
  if (phase !== "phase-development-server" || process.env.VIBEGARDEN_HISTORICAL === "1") return given;
  // /vibegarden answered before Next routes it (ahead.mjs): first, so the
  // stand-in's own wrapper goes round it and takes its cookie off first
  try {
    const [{ answerAhead }, { passBubble }] = await Promise.all([import("./ahead.mjs"), import("./inject.mjs")]);
    answerAhead(async (req, res) => (await import("./next.mjs")).answerNode(req, res), {
      // A compressed page can't be added to: this one is asked for as it is
      page: bubble === true ? (req, res) => { if (passBubble(req, res)) delete req.headers["accept-encoding"]; } : null,
    });
  } catch { /* an app with the route still has that, behind its middleware */ }
  let quiet = given ?? {};
  try {
    const { prepareNext, nextVersion } = await import("../stand-in-next.mjs");
    quiet = exports.quietLog(quiet, nextVersion(process.cwd()));
    return await prepareNext(quiet, { dir: process.cwd(), loader: LOADER });
  } catch { return given == null ? given : quiet; }
};
