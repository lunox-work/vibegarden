/** Serve a read-only garden from a Next.js dev server in an app builder's preview. */
export declare function GET(request: Request): Promise<Response>;
export declare const HEAD: typeof GET;
/** Prefer declaring this value directly in the route file for static analysis. */
export declare const dynamic: "force-dynamic";
