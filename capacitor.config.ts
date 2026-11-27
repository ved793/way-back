import type { CapacitorConfig } from '@capacitor/cli';

/**
 * The iOS App Store shell. `npx cap sync ios` copies the Vite build into the
 * Xcode project, so the whole game — events, styles, the lot — ships inside the
 * app bundle and plays with no network at all. There is no Capacitor server
 * here on purpose: the web view loads local files (the custom scheme), never
 * the remote dev server.
 */
const config: CapacitorConfig = {
  appId: 'ca.fatelabs.wayback',
  appName: 'WAY BACK',
  webDir: 'dist',
  backgroundColor: '#f3e9d2',
  ios: {
    contentInset: 'always',
    backgroundColor: '#f3e9d2',
    limitsNavigationsToAppBoundDomains: true,
  },
};

export default config;
