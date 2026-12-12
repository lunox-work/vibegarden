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
// Folders that hold no app code: dependencies, build output. Hidden folders
// (.git, .next, .vibegarden) are left out as well wherever files are walked
export const SKIP_DIRS = new Set(["node_modules", "dist", "build", "coverage", "vendor", "out", "target"]);
