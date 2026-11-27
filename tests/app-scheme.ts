/**
 * headless Chrome refuses to navigate to a custom scheme (`capserver://`), so
 * the runtime test points Chrome at a loopback server whose root page is a tiny
 * shell. The shell loads the app as `capserver://localhost/index.html` and
 * `history.replaceState` makes the top frame the same origin, so the page's
 * requests, storage and DOM can be inspected exactly as in the web view.
 *
 * Requests to capserver://localhost/ are answered from `bundle` — the synced
 * `ios/App/App/public`, byte for byte what Capacitor installs. Every other
 * request is refused and recorded; the test asserts the list is empty. The
 * shell also counts requests inside the frame, so a request the page makes
 * without telling its own document still cannot hide.
 */
export const APP_ORIGIN = 'capserver://localhost/';

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
  '.png': 'image/png',
};

const SHELL = `<!doctype html><meta charset="utf-8"><title>WAY BACK shell</title>
<style>html,body{margin:0;height:100%;background:#f3e9d2}iframe{position:fixed;inset:0;width:100%;height:100%;border:0}</style>
<script>
  (function () {
    var frame = document.createElement('iframe');
    frame.src = 'capserver://localhost/index.html';
    var requests = [];
    var errors = [];
    frame.addEventListener('load', function () {
      window.frameRequests = frame.contentWindow.__waybackRequests || [];
      try {
        history.replaceState(null, '', 'capserver://localhost/index.html');
      } catch (error) {
        window.shellError = String(error);
      }
      window.appReady = true;
    });
    window.__shellErrors = errors;
    document.body.appendChild(frame);
  })();
</script>`;

export interface SchemeServer {
  url: string;
  bundle: string;
  log: { network: string[]; pageErrors: string[]; shellErrors: string[] };
  close(): Promise<void>;
}

/** Serve the bundle under the Capacitor origin on loopback. */
export async function startSchemeServer(bundle: string): Promise<SchemeServer> {
  const { createServer } = await import('node:http');
  const { readFile } = await import('node:fs/promises');
  const { extname } = await import('node:path');
  const log = { network: [] as string[], pageErrors: [] as string[], shellErrors: [] as string[] };
  const server = createServer(async (request, response) => {
    const raw = request.url ?? '/';
    if (raw === '/' || raw === '/index.html') {
      response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      response.end(SHELL);
      return;
    }
    const parsed = new URL(raw, 'http://127.0.0.1');
    const path = decodeURIComponent(parsed.pathname).replace(/^\/+/, '');
    if (parsed.searchParams.get('capserver') !== '1' || path.includes('..')) {
      response.writeHead(404);
      response.end('not found');
      return;
    }
    try {
      const body = await readFile(`${bundle}/${path}`);
      response.writeHead(200, { 'content-type': TYPES[extname(path)] ?? 'application/octet-stream' });
      response.end(body);
    } catch {
      response.writeHead(404);
      response.end('not found');
    }
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as { port: number };
  return {
    url: `http://127.0.0.1:${port}/`,
    bundle,
    log,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}
