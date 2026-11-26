/** Injected by Vite at build time (see vite.config.ts `define`). */
declare const __BUILD_DATE__: string;

/** The UTC day this bundle was built on. Boards before this date have no build. */
export const BUILD_DATE: string = __BUILD_DATE__;
