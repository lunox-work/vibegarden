// Declared by shape, not with Vite's Plugin type: a linked install (npm link,
// file:) would otherwise bring its own copy of Vite's types, which the app's
// copy refuses as a different type
/** /vibegarden in the app's Vite dev server. Builds never include it. */
export default function vibegarden(options?: {
  /** Where screenshots, clips and history are; ~/.vibegarden/<repo> by default */
  out?: string;
  /** For an app builder's preview (Lovable, Bolt, Replit): answer any host, read-only, no agent actions */
  preview?: boolean;
  /** The bubble on the app's pages, bottom right, that opens the garden; on by default */
  bubble?: boolean;
}): { name: "vibegarden"; apply: "serve"; configureServer(server: any): Promise<void>; transformIndexHtml(): any[] };
