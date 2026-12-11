/** Serve the garden from a loopback-bound Next.js dev server. */
export declare function GET(request: Request): Promise<Response>;
export declare const HEAD: typeof GET;
export declare const POST: typeof GET;
/** Prefer declaring this value directly in the route file for static analysis. */
export declare const dynamic: "force-dynamic";
