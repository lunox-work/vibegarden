export declare function withVibegarden<T>(config: T, options?: {
  /** The bubble on the app's pages, bottom right, that opens the garden; off unless asked for */
  bubble?: boolean;
}): (phase: string, context: { defaultConfig: unknown }) => Promise<any>;
