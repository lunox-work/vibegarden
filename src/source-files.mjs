// What counts as the app's own code: the files the scan reads for pages and
// journeys, and the files whose edits the Claude Code hook holds to
// recording. node: free and dependency free, so the hook starts fast
// A script file: .js, .ts, .jsx, .tsx and their module forms
export const SOURCE = /\.[cm]?[jt]sx?$/;
// Test sources hold example paths, not screens, so they are not read
export const TEST_FILE = /\.(?:test|spec|stories|e2e|cy)\.[cm]?[jt]sx?$|(?:^|\/)(?:__tests__|__mocks__|e2e|cypress)\//;
// Generated route trees repeat the route files they are built from, folder
// names and all
export const GENERATED = /\.gen\.[cm]?[jt]sx?$/;
// Test runners' configs are not app code (a storageState there is not sign-in code)
const RUNNER_CONFIG = /(?:^|\/)(?:playwright|cypress|vitest|jest)\.config\.[cm]?[jt]s$/;
// A path relative to the app's folder, with forward slashes
export const isSource = (f) => SOURCE.test(f) && !f.endsWith(".d.ts") && !TEST_FILE.test(f) && !GENERATED.test(f) && !RUNNER_CONFIG.test(f);
// Folders that hold no app code: dependencies and hidden folders (.git,
// .next, .vibegarden) anywhere, and build output, except in a folder a
// framework reads pages from by their names, where /vendor or /build is an
// address
const OUTPUT_DIRS = new Set(["dist", "build", "coverage", "vendor", "out", "target"]);
const PAGES_FOLDER = /^(?:src\/)?(?:app|pages|routes)(?:\/|$)/;
// folder: a "/" path relative to the app's folder
export const skippedFolder = (folder) => {
  const at = folder.lastIndexOf("/"), name = folder.slice(at + 1);
  if (name.startsWith(".") || name === "node_modules") return true;
  return OUTPUT_DIRS.has(name) && !PAGES_FOLDER.test(at < 0 ? "" : folder.slice(0, at));
};
// Whether a file, as a "/" path relative to the app's folder, is in one
export const inSkippedFolder = (file) => {
  const parts = file.split("/");
  for (let i = 1; i < parts.length; i++) if (skippedFolder(parts.slice(0, i).join("/"))) return true;
  return false;
};
// Whether a change to a file, as a "/" path relative to the repository,
// can't change the garden: in a folder holding no app code, judged from the
// app's folder (app) when the file is in it, so the folders above the app
// have no say; or a bundler's own copy of a config, written beside it each
// time it is loaded and removed at once (vite.config.ts.timestamp-1-a.mjs).
// The garden's settings are heard wherever they are
const TIMESTAMP_COPY = /\.timestamp-[^/]*\.mjs$/;
export const unheard = (file, app = null) => !/(?:^|\/)\.(?:vibegarden|flow-tree)\//.test(file)
  && (TIMESTAMP_COPY.test(file) || inSkippedFolder(app && file.startsWith(`${app}/`) ? file.slice(app.length + 1) : file));
