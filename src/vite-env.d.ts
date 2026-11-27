/// <reference types="vite/client" />

interface Window {
  readonly __wayback?: { readonly dateKey: string; snapshot(): import('./core/game').GameSnapshot };
}
