// Small helpers shared by the CLI and its modules

// The only hosts the CLI will point a browser at, or let a test write to
export const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

export function isLocalUrl(url) {
  try { return LOCAL_HOSTS.has(new URL(url).hostname); } catch { return false; }
}

// An error's first line: Playwright errors carry a call log after it
export const firstLine = (error) => String(error?.message ?? error).split("\n")[0];
