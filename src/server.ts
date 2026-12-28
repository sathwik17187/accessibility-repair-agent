import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CrawlerAgent } from './agents/crawler.js';
import { CrawlConfigSchema, type CrawlEvent, type CrawlManifest } from './types/crawler.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const RUNS_DIR = path.join(ROOT_DIR, 'runs');

interface RunRecord {
  runId: string;
  status: 'running' | 'completed' | 'failed';
  targetUrl: string;
  startedAt: string;
  events: CrawlEvent[];
  listeners: Set<http.ServerResponse>;
  manifest: CrawlManifest | null;
  error?: string;
}

const runs = new Map<string, RunRecord>();

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
};

function sendJson(res: http.ServerResponse, status: number, data: unknown) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data, null, 2));
}

async function readBody(req: http.IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks).toString('utf8');
}

function broadcastEvent(record: RunRecord, event: CrawlEvent) {
  record.events.push(event);
  const payload = `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`;
  for (const res of record.listeners) {
    res.write(payload);
  }
}

function serveDemoTarget(pathname: string, res: http.ServerResponse): boolean {
  if (pathname === '/demo-target' || pathname === '/demo-target/') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(`<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>ShopEase Demo — Home</title></head>
<body>
  <header>
    <nav aria-label="Main navigation">
      <a href="/demo-target">Home</a>
      <a href="/demo-target/checkout">Checkout</a>
      <a href="/demo-target/settings">Settings</a>
    </nav>
  </header>
  <main>
    <h1>Welcome to ShopEase</h1>
    <p>Explore our sample multi-page target for the Crawler Agent.</p>
    <button type="button" aria-haspopup="dialog" data-modal-target="promo-modal" onclick="document.getElementById('promo-modal').showModal()">Open Promo Modal</button>
    <dialog id="promo-modal" aria-label="Special Offer">
      <h2>20% Off Today</h2>
      <p>Use code ACCESS20 at checkout.</p>
      <button type="button" onclick="document.getElementById('promo-modal').close()">Close</button>
    </dialog>
    <section>
      <h2>Newsletter</h2>
      <form action="/demo-target/subscribe" method="POST">
        <label for="nl-email">Email address</label>
        <input id="nl-email" name="email" type="email" required placeholder="you@example.com" />
        <button type="submit">Subscribe</button>
      </form>
    </section>
  </main>
</body>
</html>`);
    return true;
  }

  if (pathname === '/demo-target/checkout') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(`<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>ShopEase Demo — Checkout</title></head>
<body>
  <header><nav aria-label="Main navigation"><a href="/demo-target">Home</a></nav></header>
  <main>
    <h1>Checkout</h1>
    <form id="checkout-form" action="/demo-target/order" method="POST">
      <label for="full-name">Full Name</label>
      <input id="full-name" name="fullName" type="text" required />
      <input name="coupon" type="text" placeholder="Coupon code (unlabeled)" />
      <label for="shipping">Shipping Method</label>
      <select id="shipping" name="shipping">
        <option value="standard">Standard</option>
        <option value="express">Express</option>
      </select>
      <button type="submit">Place Order</button>
    </form>
  </main>
</body>
</html>`);
    return true;
  }

  if (pathname === '/demo-target/settings') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(`<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>ShopEase Demo — Settings</title></head>
<body>
  <header><nav aria-label="Main navigation"><a href="/demo-target">Home</a></nav></header>
  <main>
    <h1>Account Settings</h1>
    <div role="tablist" aria-label="Settings sections">
      <button role="tab" aria-selected="true" onclick="document.getElementById('tab-panel').textContent='Profile preferences loaded'">Profile</button>
      <button role="tab" aria-selected="false" onclick="document.getElementById('tab-panel').textContent='Notification preferences loaded'">Notifications</button>
    </div>
    <div id="tab-panel" role="tabpanel">Profile preferences loaded</div>
  </main>
</body>
</html>`);
    return true;
  }

  return false;
}

export function createServer() {
  return http.createServer(async (req, res) => {
    const reqUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const pathname = reqUrl.pathname;

    if (serveDemoTarget(pathname, res)) {
      return;
    }

    if (req.method === 'POST' && pathname === '/api/crawl') {
      try {
        const rawBody = await readBody(req);
        const parsed = CrawlConfigSchema.parse(JSON.parse(rawBody || '{}'));
        const runId = `crawl-${Date.now()}`;
        const record: RunRecord = {
          runId,
          status: 'running',
          targetUrl: parsed.targetUrl,
          startedAt: new Date().toISOString(),
          events: [],
          listeners: new Set(),
          manifest: null,
        };
        runs.set(runId, record);

        const agent = new CrawlerAgent();
        void agent
          .run(parsed, {
            runId,
            onEvent: (event) => broadcastEvent(record, event),
          })
          .then(async (manifest) => {
            record.status = 'completed';
            record.manifest = manifest;
            const runDir = path.join(RUNS_DIR, runId);
            await fs.mkdir(runDir, { recursive: true });
            await fs.writeFile(
              path.join(runDir, '01-crawl-manifest.json'),
              JSON.stringify(manifest, null, 2),
              'utf8'
            );
            for (const listener of record.listeners) {
              listener.end();
            }
            record.listeners.clear();
          })
          .catch((err) => {
            record.status = 'failed';
            record.error = err instanceof Error ? err.message : String(err);
            broadcastEvent(record, {
              type: 'crawl:error',
              runId,
              url: parsed.targetUrl,
              message: record.error,
              timestamp: new Date().toISOString(),
            });
            for (const listener of record.listeners) {
              listener.end();
            }
            record.listeners.clear();
          });

        sendJson(res, 202, { runId, status: 'running' });
      } catch (err) {
        sendJson(res, 400, {
          error: err instanceof Error ? err.message : 'Invalid crawl configuration',
        });
      }
      return;
    }

    const eventsMatch = pathname.match(/^\/api\/crawl\/([^/]+)\/events$/);
    if (req.method === 'GET' && eventsMatch) {
      const runId = decodeURIComponent(eventsMatch[1]);
      const record = runs.get(runId);
      if (!record) {
        sendJson(res, 404, { error: `Run "${runId}" not found` });
        return;
      }

      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
      });

      for (const pastEvent of record.events) {
        res.write(`event: ${pastEvent.type}\ndata: ${JSON.stringify(pastEvent)}\n\n`);
      }

      if (record.status !== 'running') {
        res.end();
        return;
      }

      record.listeners.add(res);
      req.on('close', () => {
        record.listeners.delete(res);
      });
      return;
    }

    const runMatch = pathname.match(/^\/api\/crawl\/([^/]+)$/);
    if (req.method === 'GET' && runMatch) {
      const runId = decodeURIComponent(runMatch[1]);
      const record = runs.get(runId);
      if (!record) {
        sendJson(res, 404, { error: `Run "${runId}" not found` });
        return;
      }
      sendJson(res, 200, {
        runId: record.runId,
        status: record.status,
        targetUrl: record.targetUrl,
        startedAt: record.startedAt,
        error: record.error ?? null,
        manifest: record.manifest,
      });
      return;
    }

    if (req.method === 'GET' && pathname === '/api/runs') {
      const list = Array.from(runs.values())
        .map((r) => ({
          runId: r.runId,
          status: r.status,
          targetUrl: r.targetUrl,
          startedAt: r.startedAt,
          totalRoutes: r.manifest?.summary.totalRoutes ?? 0,
        }))
        .reverse();
      sendJson(res, 200, { runs: list });
      return;
    }

    // Serve static frontend files from public/
    const safePath = pathname === '/' ? '/index.html' : pathname;
    const filePath = path.join(PUBLIC_DIR, path.normalize(safePath).replace(/^(\.\.[/\\])+/, ''));
    try {
      const content = await fs.readFile(filePath);
      const ext = path.extname(filePath);
      res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
      res.end(content);
    } catch {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not found');
    }
  });
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const port = Number(process.env.PORT || 4173);
  const server = createServer();
  server.listen(port, '127.0.0.1', () => {
    console.log(`Crawler Agent UI & API running at http://127.0.0.1:${port}`);
    console.log(`Built-in demo target available at http://127.0.0.1:${port}/demo-target`);
  });
}
