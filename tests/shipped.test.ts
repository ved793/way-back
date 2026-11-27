/**
 * What ships, not what we meant to ship.
 *
 * The web deploy and the App Store app share one shell. The static half checks
 * the GitHub Pages workflow, the Capacitor project, the privacy manifest and
 * the paper icon/launch art. The runtime half boots the exact copy of the game
 * that gets bundled inside the iOS app — `ios/App/App/public`, byte-identical to
 * `dist/` because `npx cap sync ios` copies it — after installing a recorder on
 * the page's network primitives (`fetch`, XHR, sendBeacon, WebSocket,
 * EventSource, window.open, form submit) that throws instead of sending and
 * logs the attempt.
 *
 * The page's <script> and <link> tags are resolved relative to
 * capserver://localhost/index.html — the base Capacitor gives a bundled page —
 * and each must exist inside the bundle, so a remote or missing asset fails.
 * The shipped script is then run once, the board must render from the bundled
 * events, and the request log must still be empty. A final check mounts the
 * board and scores a guess with no network helpers at all, which shows the
 * score path is local.
 */
import { describe, expect, it } from 'vitest';
import type { AppDeps } from '../src/ui/deps';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { EVENTS } from '../src/data/events';

const root = process.cwd();
const read = (path: string): string => readFileSync(join(root, path), 'utf8');
const BUNDLE = join(root, 'ios/App/App/public');
const DIST = join(root, 'dist');

function listFiles(dir: string): string[] {
  const found: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) found.push(...listFiles(full));
    else found.push(relative(root, full).split(sep).join('/'));
  }
  return found;
}

/** Resolve a page URL to a file inside the bundle, or null if it leaves it. */
function bundledFile(url: string, base = 'capserver://localhost/'): string | null {
  let parsed: URL;
  try {
    parsed = new URL(url, base);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'capserver:' || parsed.host !== 'localhost') return null;
  const file = resolve(BUNDLE, `.${decodeURIComponent(parsed.pathname)}`);
  return file === BUNDLE || file.startsWith(BUNDLE + sep) ? file : null;
}

describe('GitHub Pages deploy', () => {
  const workflow = read('.github/workflows/pages.yml');

  it('runs on a push to main and can be started by hand', () => {
    expect(workflow).toMatch(/^on:/m);
    expect(workflow.match(/^\s{4}branches:/gm)).toHaveLength(1);
    expect(workflow).toMatch(/push:\s*\n\s{4}branches:\s*\['main'\]/);
    expect(workflow).toMatch(/workflow_dispatch:/);
  });

  it('gives the Pages actions the permissions and concurrency they need', () => {
    expect(workflow).toMatch(/^ {0}permissions:\n {2}contents: read\n {2}pages: write\n {2}id-token: write$/m);
    expect(workflow).toMatch(/concurrency:\s*\n\s+group: pages\n\s+cancel-in-progress: false/);
  });

  it('builds with a relative base so it works under /<repo>/', () => {
    expect(read('vite.config.ts')).toMatch(/base: '\.\/'/);
    const html = read('dist/index.html');
    for (const match of html.matchAll(/<(?:script[^>]*src|link[^>]*href)="([^"]+)"/g)) {
      // Relative (no leading slash, no scheme) is what survives a subpath.
      expect(/^(?:\.{0,2}\/)?[^/][^:]*$/.test(match[1]!), match[1]).toBe(true);
    }
  });
});

describe('Capacitor iOS shell', () => {
  const config = read('capacitor.config.ts');
  const plist = read('ios/App/App/Info.plist');
  const manifest = read('ios/App/App/PrivacyInfo.xcprivacy');
  const pbxproj = read('ios/App/App.xcodeproj/project.pbxproj');
  const pkg = JSON.parse(read('package.json')) as { scripts: Record<string, string>; dependencies: Record<string, string>; devDependencies: Record<string, string> };

  it('pins the App Store identity and bundles dist/', () => {
    expect(config).toMatch(/appId: 'ca\.fatelabs\.wayback'/);
    expect(config).toMatch(/appName: 'WAY BACK'/);
    expect(config).toMatch(/webDir: 'dist'/);
    expect(plist).toMatch(/<key>CFBundleDisplayName<\/key>\s*<string>WAY BACK<\/string>/);
    expect(pbxproj.match(/PRODUCT_BUNDLE_IDENTIFIER = ca\.fatelabs\.wayback;/g)).toHaveLength(2);
    expect(pkg.scripts['ios:sync']).toBe('npm run build && npx cap sync ios');
    expect(pkg.scripts['ios:open']).toBe('npx cap open ios');
    for (const name of ['@capacitor/core', '@capacitor/cli', '@capacitor/ios']) {
      const spec = pkg.dependencies[name] ?? pkg.devDependencies[name];
      expect(spec, name).toMatch(/^\d+\.\d+\.\d+$/);
    }
  });

  it('never points the web view at a remote server', () => {
    expect(config).not.toMatch(/\bserver\s*:/);
    expect(config).not.toMatch(/https?:\/\//);
    expect(config).not.toMatch(/localhost/);
    expect(plist).not.toMatch(/NSAppTransportSecurity/);
    expect(plist).not.toMatch(/NSAllowsArbitraryLoads/);
    expect(config).toMatch(/limitsNavigationsToAppBoundDomains: true/);
  });

  it('ships the Xcode project and workspace the owner opens', () => {
    for (const path of [
      'ios/App/App.xcworkspace',
      'ios/App/App.xcodeproj/project.pbxproj',
      'ios/App/App/AppDelegate.swift',
      'ios/App/App/SceneDelegate.swift',
      'ios/App/App/PrivacyInfo.xcprivacy',
    ]) {
      expect(existsSync(join(root, path)), path).toBe(true);
    }
    expect(read('ios/App/App.xcworkspace/contents.xcworkspacedata')).toMatch(/group:App\.xcodeproj/);
    expect(pbxproj).toMatch(/PrivacyInfo\.xcprivacy in Resources/);
    expect(pbxproj).toMatch(/PrivacyInfo\.xcprivacy.*path = PrivacyInfo\.xcprivacy/);
    expect(plist).toMatch(/<key>UILaunchStoryboardName<\/key>\s*<string>LaunchScreen<\/string>/);
    expect(read('ios/App/App/Base.lproj/LaunchScreen.storyboard')).toMatch(/image="Splash"/);
    expect(read('ios/App/App/SceneDelegate.swift')).toMatch(/CAPBridgeViewController\(\)/);
  });

  it('declares no data collection, no tracking and no SDKs', () => {
    expect(manifest).toMatch(/<key>NSPrivacyTracking<\/key>\s*<false\/>/);
    expect(manifest).toMatch(/<key>NSPrivacyTrackingDomains<\/key>\s*<array\/>/);
    expect(manifest).toMatch(/<key>NSPrivacyCollectedDataTypes<\/key>\s*<array\/>/);
    expect(manifest).toMatch(/<key>NSPrivacyAccessedAPITypes<\/key>\s*<array\/>/);
    expect(plist).not.toMatch(/NSUserTracking/);
    expect(plist).not.toMatch(/NSLocationWhenInUseUsageDescription|NSLocationAlways/);
    expect(plist).not.toMatch(/NSCameraUsageDescription|NSMicrophoneUsageDescription|NSContactsUsageDescription|NSPhotoLibraryUsageDescription/);
    expect(plist).not.toMatch(/NSHealthShareUsageDescription|NSMotionUsageDescription/);
  });

  it('ships a full-bleed paper icon and launch image', () => {
    const png = (path: string) => {
      const bytes = readFileSync(join(root, path));
      expect(bytes.readUInt32BE(0), `${path} is a PNG`).toBe(0x89504e47);
      return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
    };
    // App Store icons must be 1024×1024 with no transparency channel.
    expect(png('ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png')).toEqual({ width: 1024, height: 1024 });
    expect(readFileSync(join(root, 'ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png')).readUInt8(25)).toBe(2);
    expect(png('ios/App/App/Assets.xcassets/Splash.imageset/splash-2732x2732.png')).toEqual({ width: 2732, height: 2732 });
    expect(read('ios/App/App/Assets.xcassets/Splash.imageset/Contents.json')).toMatch(/splash-2732x2732\.png/);
    expect(read('ios/App/App/Assets.xcassets/AppIcon.appiconset/Contents.json')).toMatch(/AppIcon-512@2x\.png/);
    // The launch storyboard paints the paper colour, not the default black.
    const launch = read('ios/App/App/Base.lproj/LaunchScreen.storyboard');
    expect(launch).toMatch(/red="0\.9529411765" green="0\.9137254902" blue="0\.8235294118"/);
  });

  it('keeps the UI clear of the notch and Dynamic Island', () => {
    expect(read('index.html')).toMatch(/viewport-fit=cover/);
    expect(read('src/ui/styles/app.css')).toMatch(/padding:[^;]*env\(safe-area-inset-top\)[^;]*env\(safe-area-inset-bottom\)/);
    expect(read('src/ui/styles/app.css')).toMatch(/min-height: 100dvh/);
    expect(read('src/ui/styles/loader.css')).toMatch(/inset: 0/);
  });
});

describe('the bundled app', () => {
  const distHtml = read('dist/index.html');

  it('bundles the same build as dist/, every event and every citation', () => {
    expect(readFileSync(join(BUNDLE, 'index.html'), 'utf8')).toBe(distHtml);
    const refs = [...distHtml.matchAll(/<(?:script[^>]*src|link[^>]*href)="([^"]+)"/g)].map((match) => match[1]!);
    expect(refs.length).toBeGreaterThanOrEqual(2);
    for (const ref of refs) {
      const file = bundledFile(ref);
      expect(file, `${ref} resolves inside the bundle`).not.toBeNull();
      expect(existsSync(file!), ref).toBe(true);
    }
    const files = listFiles(BUNDLE);
    const appScripts = files.filter((file) => file.startsWith('ios/App/App/public/assets/') && file.endsWith('.js'));
    const scripts = appScripts.map((file) => read(file)).join('\n');
    for (const event of EVENTS) {
      expect(scripts, `${event.id} label is bundled`).toContain(event.label);
      expect(scripts, `${event.id} citation is bundled`).toContain(event.source);
    }
    expect(distHtml).not.toMatch(/rel="modulepreload"/);
    expect(appScripts).toHaveLength(1);
  });

  it('ships every dist/ file unchanged, plus only Capacitor\'s own bridge files', () => {
    const inside = (from: string) => (file: string) => relative(from, join(root, file)).split(sep).join('/');
    const dist = listFiles(DIST).map(inside(DIST));
    const shipped = listFiles(BUNDLE);
    for (const file of dist) {
      expect(existsSync(join(BUNDLE, file)), file).toBe(true);
      if (existsSync(join(BUNDLE, file))) {
        expect(readFileSync(join(BUNDLE, file)).equals(readFileSync(join(DIST, file))), file).toBe(true);
      }
    }
    const extra = shipped.map(inside(BUNDLE)).filter((file) => !dist.includes(file));
    // Capacitor writes its own bridge shims into the copied folder. Nothing it
    // adds may be a script that loads (those would be a third-party include).
    expect(extra.filter((file) => !/^cordova(_plugins)?\.js$/.test(file))).toEqual([]);
    for (const shim of extra.filter((file) => file.endsWith('.js'))) {
      expect(read(`ios/App/App/public/${shim}`), shim).not.toMatch(/https?:\/\//);
    }
  });
});

/** Records every way a page could reach the network. */
interface Recorder {
  requests: string[];
  restore(): void;
}

function recordNetwork(): Recorder {
  const win = globalThis.window as unknown as Record<string, unknown>;
  const requests: string[] = [];
  const record = (kind: string) => (...args: unknown[]): never => {
    const first = args[0];
    const target = typeof first === 'string' ? first : String((first as { url?: string })?.url ?? first);
    requests.push(`${kind} ${target}`);
    throw new Error(`WAY BACK tried to reach the network: ${kind} ${target}`);
  };
  const restored: (() => void)[] = [];
  const swap = (owner: Record<string, unknown>, key: string, value: unknown) => {
    const before = owner[key];
    const had = key in owner;
    owner[key] = value;
    restored.push(() => {
      if (had) owner[key] = before;
      else delete owner[key];
    });
  };
  swap(win, 'fetch', record('fetch'));
  swap(win, 'XMLHttpRequest', function Blocked() {
    throw new Error('WAY BACK must not construct an XMLHttpRequest');
  });
  swap(win, 'WebSocket', record('WebSocket'));
  swap(win, 'EventSource', record('EventSource'));
  swap(win, 'open', record('window.open'));
  const nav = win.navigator as Record<string, unknown>;
  if (nav && typeof nav === 'object') swap(nav, 'sendBeacon', record('sendBeacon'));
  const forms = win.HTMLFormElement as { prototype: HTMLFormElement } | undefined;
  const submit = forms?.prototype?.submit;
  if (forms && typeof submit === 'function') {
    forms.prototype.submit = function blockedSubmit(this: HTMLFormElement) {
      requests.push(`form submit ${this.action}`);
      throw new Error(`WAY BACK tried to submit a form to ${this.action}`);
    };
    restored.push(() => {
      forms.prototype.submit = submit;
    });
  }
  return {
    requests,
    restore: () => {
      for (const undo of restored.reverse()) undo();
    },
  };
}

/** Elements with a URL: any one of these loading a remote URL is a request. */
function resourceUrls(html: string): { tag: string; url: string }[] {
  const urls: { tag: string; url: string }[] = [];
  const pattern = /<(script|link|img|iframe|source|video)\b[^>]*?(?:\ssrc|\shref|\sposter)="([^"]*)"/gi;
  for (const match of html.matchAll(pattern)) urls.push({ tag: match[1]!.toLowerCase(), url: match[2]! });
  return urls;
}

describe('the bundled app at runtime', () => {
  it('loads only bundled files and boots from them with zero network requests', async () => {
    document.body.innerHTML = '<main id="app"></main>';
    const origin = 'capserver://localhost/index.html';
    // The build dereferences `document.baseURI` at module scope; the web view
    // base is the app's own index.html, so point the document there first.
    Object.defineProperty(document, 'baseURI', { value: origin, configurable: true });
    const recorder = recordNetwork();
    try {
      // The page's own resource tags, resolved exactly as the web view
      // resolves them: relative to capserver://localhost/index.html.
      const urls = resourceUrls(readFileSync(join(BUNDLE, 'index.html'), 'utf8'));
      expect(urls.map((entry) => entry.tag)).toEqual(expect.arrayContaining(['script', 'link']));
      const files: string[] = [];
      for (const { tag, url } of urls) {
        const resolved = new URL(url, origin);
        expect(resolved.protocol, `${tag} ${url} stays in the app`).toBe('capserver:');
        expect(resolved.host, `${tag} ${url} stays in the app`).toBe('localhost');
        const file = bundledFile(resolved.href, origin);
        expect(file, `${tag} ${url} is inside the bundle`).not.toBeNull();
        expect(existsSync(file!), `${tag} ${url} exists in the bundle`).toBe(true);
        files.push(basename(file!));
        if (tag === 'script') {
          // Run the real shipped script, as WKWebView would. happy-dom would
          // also execute an inline <script> the moment it enters the document,
          // so evaluate it here instead and keep exactly one run.
          (globalThis.window as unknown as { eval(source: string): unknown }).eval(readFileSync(file!, 'utf8'));
        }
      }
      expect(files).toEqual(expect.arrayContaining([expect.stringMatching(/^index-.+\.js$/), expect.stringMatching(/^index-.+\.css$/)]));

      for (let i = 0; i < 100 && !document.querySelector('.timeline svg'); i += 1) {
        await new Promise((ready) => setTimeout(ready, 10));
      }
      expect(document.querySelector('.timeline svg'), 'the timeline renders from the bundle').toBeTruthy();
      expect(document.querySelector('[data-testid="event-card"]'), 'round 1 shows a bundled event').toBeTruthy();
      expect(document.querySelector('[data-testid="timeline"]'), 'the timeline is interactive').toBeTruthy();
      expect(recorder.requests, recorder.requests.join('\n')).toEqual([]);

      // The About dialog reads the privacy promise that ships with the app.
      document.querySelector<HTMLButtonElement>('.js-about')!.click();
      const about = document.querySelector('[data-testid="about-dialog"]');
      expect(about, 'About dialog opens').toBeTruthy();
      expect(about!.textContent ?? '').toMatch(/no cookies, no analytics and no third-party scripts/i);
      expect(about!.textContent ?? '').toMatch(/^[\s\S]*localStorage/);
      document.querySelector<HTMLElement>('[data-testid="about-dialog"] button[type="button"]')!.click();
      expect(document.querySelector('[data-testid="about-dialog"]')).toBeNull();

      // A pending guess is scored locally, with the recorder still armed.
      const timeline = document.querySelector<HTMLElement>('[data-testid="timeline"]')!;
      timeline.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
      timeline.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      const reveal = document.querySelector('[data-testid="reveal"]');
      expect(reveal, 'round 1 is scored').toBeTruthy();
      expect(reveal!.textContent ?? '').toContain('Source:');
      expect(recorder.requests, recorder.requests.join('\n')).toEqual([]);
    } finally {
      recorder.restore();
    }
  });

  it('refuses rather than follows a request, and keeps the board playable', async () => {
    let recorder = recordNetwork();
    try {
      // The recorder must fail closed: a request is a thrown error, recorded.
      expect(() => fetch('https://example.com/track')).toThrow(/tried to reach the network/);
      expect(() => navigator.sendBeacon('https://example.com/b', 'x')).toThrow();
      expect(recorder.requests).toEqual([
        'fetch https://example.com/track',
        'sendBeacon https://example.com/b',
      ]);
    } finally {
      recorder.restore();
    }
    // With the net back to normal, the mounted board still accepts a guess and
    // scores it locally: the score path never needed a server.
    // The previous test booted the real bundle into this document. Re-record
    // nothing here: the point is that the board works without the net at all.
    document.body.innerHTML = '<main id="app"></main>';
    const root = document.getElementById('app')!;
    const { mountApp } = await import('../src/ui/app');
    const { EVENTS: shippedEvents } = await import('../src/data/events');
    const { BUILD_DATE } = await import('../src/data/build');
    const memory = new Map<string, string>();
    const deps: AppDeps = {
      events: shippedEvents,
      buildDate: BUILD_DATE,
      now: () => new Date(`${BUILD_DATE}T12:00:00Z`),
      readParams: () => [],
      copy: async () => false,
      storage: {
        getItem: (key: string) => memory.get(key) ?? null,
        setItem: (key: string, value: string) => void memory.set(key, value),
        removeItem: (key: string) => void memory.delete(key),
      },
    };
    mountApp(root, deps);
    const timeline = document.querySelector<HTMLElement>('[data-testid="timeline"]');
    expect(timeline, 'the board mounts without the net').toBeTruthy();
    // Each round: step the ghost, press Enter to place. That is the keyboard
    // path a player uses (the key handler is on the timeline element itself);
    // every step is local.
    const placeRound = () => {
      timeline!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
      timeline!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    };
    placeRound();
    expect(document.querySelector('[data-testid="reveal"]'), 'round 1 is scored without the net').toBeTruthy();
    const advance = () => document.querySelector<HTMLButtonElement>('.instrument button:not([disabled])')!.click();
    // Round 2 is placed after the round 1 reveal, and so on; round 5 is the
    // last, and placing it lands straight on the finished screen.
    for (let round = 2; round <= 5; round += 1) {
      advance();
      placeRound();
    }

    const finished = document.querySelector('.finished');
    expect(finished, 'the board finishes').toBeTruthy();
    expect(finished!.querySelector('.finished__score')!.textContent ?? '').toMatch(/\d/);
    expect(finished!.querySelectorAll('.finished__table tbody tr')).toHaveLength(5);
    // The finished score is persisted locally and nowhere else.
    const saved = JSON.parse(memory.get('way-back/state/v1') ?? '{}') as { daily?: Record<string, unknown> };
    expect(Object.keys(saved.daily ?? {})).toHaveLength(1);
  }, 20000);
});
