export const CURTAIN_ID = 'wayback-loader';

interface LoaderBridge {
  done(): void;
  state(): string;
}

/** Ask the loading curtain to sweep away. Safe to call more than once. */
export function dismissCurtain(doc: Document = document, win: Window = window): void {
  const curtain = doc.getElementById(CURTAIN_ID);
  if (!curtain) return;
  curtain.classList.add('loader--ready');
  const bridge = (win as unknown as { WAYBACK_LOADER?: LoaderBridge }).WAYBACK_LOADER;
  if (bridge) bridge.done();
  else {
    curtain.setAttribute('data-state', 'done');
    curtain.setAttribute('hidden', '');
  }
  curtain.setAttribute('aria-busy', 'false');
}
