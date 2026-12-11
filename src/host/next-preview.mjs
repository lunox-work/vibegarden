// The Next.js route for an app builder's preview (Lovable, Bolt, Replit),
// served from the builder's own domain. One file,
// app/vibegarden/[[...path]]/route.ts:
//
//   export { GET, HEAD } from "vibegarden/next/preview";
//   export const dynamic = "force-dynamic";
//
// Any host may read the garden; nothing can act on it (no POST, no agent
// actions), and the footer says who can see it. 404 outside development.
import { nextHandlers } from "./next.mjs";

export const dynamic = "force-dynamic";
export const { GET, HEAD } = nextHandlers({ preview: true });
