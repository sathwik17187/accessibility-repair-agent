import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CrawlerAgent } from './agents/crawler.js';
import { loadAuditReport, loadManifestForRun, runAudit } from './agents/auditor.js';
import { loadSimulationReport, runSimulation } from './agents/simulator.js';
import { loadRootCauseReport, runRootCauseAnalysis } from './agents/rootCause.js';
import { loadRepairReport, runRepairAgent } from './agents/repair.js';
import { loadEvaluationReport, runEvaluator } from './agents/evaluator.js';
import { loadObservatoryReport, runObservatory } from './agents/observatory.js';
import { runPipeline, type PipelineResult } from './harness/orchestrator.js';
import { TelemetryLogger } from './harness/telemetry.js';
import { ObservatoryConfigSchema } from './types/telemetry.js';
import { CrawlConfigSchema, type CrawlEvent, type CrawlManifest } from './types/crawler.js';
import {
  AuditConfigSchema,
  isValidRunId,
  resolveSafeRunDir,
  type AuditEvent,
  type AuditFindingsReport,
} from './types/auditor.js';
import {
  SimulationConfigSchema,
  type SimulationEvent,
  type SimulationReport,
} from './types/simulator.js';
import {
  RootCauseConfigSchema,
  type RootCauseEvent,
  type RootCauseReport,
} from './types/rootCause.js';
import {
  RepairConfigSchema,
  type RepairEvent,
  type RepairReport,
} from './types/repair.js';
import {
  EvaluationConfigSchema,
  type EvaluationEvent,
  type EvaluationReport,
} from './types/evaluator.js';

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

interface AuditRecord {
  runId: string;
  status: 'running' | 'complete' | 'partial' | 'failed';
  startedAt: string;
  events: AuditEvent[];
  listeners: Set<http.ServerResponse>;
  report: AuditFindingsReport | null;
  error?: string;
}

interface SimRecord {
  runId: string;
  status: 'running' | 'complete' | 'partial' | 'failed';
  startedAt: string;
  events: SimulationEvent[];
  listeners: Set<http.ServerResponse>;
  report: SimulationReport | null;
  error?: string;
}

interface RootCauseRecord {
  runId: string;
  status: 'running' | 'complete' | 'partial' | 'failed';
  startedAt: string;
  events: RootCauseEvent[];
  listeners: Set<http.ServerResponse>;
  report: RootCauseReport | null;
  error?: string;
}

interface RepairRecord {
  runId: string;
  status: 'running' | 'complete' | 'partial' | 'failed';
  startedAt: string;
  events: RepairEvent[];
  listeners: Set<http.ServerResponse>;
  report: RepairReport | null;
  error?: string;
}

interface EvaluationRecord {
  runId: string;
  status: 'running' | 'improved' | 'unchanged' | 'regressed' | 'partial' | 'failed';
  startedAt: string;
  events: EvaluationEvent[];
  listeners: Set<http.ServerResponse>;
  report: EvaluationReport | null;
  error?: string;
}

const runs = new Map<string, RunRecord>();
const audits = new Map<string, AuditRecord>();
const simulations = new Map<string, SimRecord>();
const rootCauses = new Map<string, RootCauseRecord>();
const repairs = new Map<string, RepairRecord>();
const evaluations = new Map<string, EvaluationRecord>();
const pipelines = new Map<
  string,
  { runId: string; status: 'running' | 'complete' | 'partial' | 'failed'; result: PipelineResult | null; error?: string }
>();

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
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

function broadcastAuditEvent(record: AuditRecord, event: AuditEvent) {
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

/**
 * Separate test routes for Agent 2 (never linked from /demo-target so Crawler tests stay at 3 routes).
 */
function serveAuditFixtures(pathname: string, res: http.ServerResponse): boolean {
  const sendHtml = (html: string, status = 200) => {
    res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(html);
    return true;
  };

  if (pathname === '/audit-fixtures' || pathname === '/audit-fixtures/') {
    return sendHtml(`<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>Audit Fixtures Index</title></head>
<body>
  <main>
    <h1>Audit Fixtures</h1>
    <nav aria-label="Fixture pages">
      <ul>
        <li><a href="/audit-fixtures/focus-no-outline">Focus: outline removed (violation)</a></li>
        <li><a href="/audit-fixtures/focus-box-shadow">Focus: box-shadow ring (pass)</a></li>
        <li><a href="/audit-fixtures/focus-within-parent">Focus: :focus-within on parent (pass)</a></li>
        <li><a href="/audit-fixtures/focus-after">Focus: ::after indicator (pass)</a></li>
        <li><a href="/audit-fixtures/focus-default">Focus: browser default (pass)</a></li>
        <li><a href="/audit-fixtures/focus-text-input">Focus: empty text input outline removed (needs-review)</a></li>
        <li><a href="/audit-fixtures/placeholder-bad">Placeholder-only label (needs-review)</a></li>
        <li><a href="/audit-fixtures/placeholder-good">Proper label + placeholder (pass)</a></li>
        <li><a href="/audit-fixtures/generic-link-bad">Generic link text (needs-review)</a></li>
        <li><a href="/audit-fixtures/generic-link-good">Descriptive link text (pass)</a></li>
        <li><a href="/audit-fixtures/alt-bad">Suspicious alt text (needs-review)</a></li>
        <li><a href="/audit-fixtures/alt-good">Descriptive alt text (pass)</a></li>
        <li><a href="/audit-fixtures/modal-hidden-input">Modal with unlabeled input (state replay)</a></li>
        <li><a href="/audit-fixtures/unlabeled-no-placeholder">Truly unlabeled input (axe label, WCAG 4.1.2 critical)</a></li>
        <li><a href="/audit-fixtures/broken-page">Broken page (HTTP 500)</a></li>
      </ul>
    </nav>
  </main>
</body>
</html>`);
  }

  if (pathname === '/audit-fixtures/focus-no-outline') {
    return sendHtml(`<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>Focus No Outline</title>
<style>button:focus, button:focus-visible { outline: none; box-shadow: none; }</style>
</head>
<body><main><h1>Focus Removed</h1><button id="bad-focus-btn" type="button">Action</button></main></body>
</html>`);
  }

  if (pathname === '/audit-fixtures/focus-box-shadow') {
    return sendHtml(`<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>Focus Box Shadow</title>
<style>button { border: 1px solid #333; padding: 8px 16px; } button:focus, button:focus-visible { outline: none; box-shadow: 0 0 0 3px #2563eb; }</style>
</head>
<body><main><h1>Focus Box Shadow</h1><button id="shadow-focus-btn" type="button">Action</button></main></body>
</html>`);
  }

  if (pathname === '/audit-fixtures/focus-within-parent') {
    return sendHtml(`<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>Focus Within Parent</title>
<style>
  .wrap { padding: 12px; border: 2px solid transparent; display: inline-block; }
  .wrap:focus-within { border-color: #2563eb; background: #eff6ff; }
  button:focus, button:focus-visible { outline: none; }
</style>
</head>
<body><main><h1>Focus Within Parent</h1><div class="wrap"><button id="parent-focus-btn" type="button">Action</button></div></main></body>
</html>`);
  }

  if (pathname === '/audit-fixtures/focus-after') {
    return sendHtml(`<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>Focus After Pseudo</title>
<style>
  button { position: relative; padding: 8px 16px; }
  button::after { content: ''; position: absolute; inset: -4px; border: 2px solid #2563eb; opacity: 0; pointer-events: none; }
  button:focus, button:focus-visible { outline: none; }
  button:focus::after, button:focus-visible::after { opacity: 1; }
</style>
</head>
<body><main><h1>Focus After</h1><button id="after-focus-btn" type="button">Action</button></main></body>
</html>`);
  }

  if (pathname === '/audit-fixtures/focus-default') {
    return sendHtml(`<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>Focus Browser Default</title></head>
<body><main><h1>Browser Default Focus</h1><button id="default-focus-btn" type="button">Action</button></main></body>
</html>`);
  }

  if (pathname === '/audit-fixtures/focus-text-input') {
    return sendHtml(`<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>Focus Text Input</title>
<style>input { border: 1px solid #666; padding: 8px; } input:focus, input:focus-visible { outline: none; box-shadow: none; }</style>
</head>
<body><main><h1>Text Field Focus</h1><label for="plain-input">Name</label><input id="plain-input" type="text" /></main></body>
</html>`);
  }

  if (pathname === '/audit-fixtures/placeholder-bad') {
    return sendHtml(`<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>Placeholder Only</title></head>
<body><main><h1>Search</h1><input id="search-box" type="text" placeholder="Search products" /></main></body>
</html>`);
  }

  if (pathname === '/audit-fixtures/placeholder-good') {
    return sendHtml(`<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>Labeled With Placeholder</title></head>
<body><main><h1>Search</h1><label for="search-box">Search products</label><input id="search-box" type="text" placeholder="e.g. headphones" /></main></body>
</html>`);
  }

  if (pathname === '/audit-fixtures/generic-link-bad') {
    return sendHtml(`<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>Generic Link Bad</title></head>
<body><main><h1>Guide</h1><p>To read the full guide, <a id="bad-link" href="/audit-fixtures/generic-link-good">click here</a>.</p></main></body>
</html>`);
  }

  if (pathname === '/audit-fixtures/generic-link-good') {
    return sendHtml(`<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>Generic Link Good</title></head>
<body><main><h1>Guide</h1><p><a id="good-link" href="/audit-fixtures">Read the accessibility audit fixtures guide</a>.</p></main></body>
</html>`);
  }

  if (pathname === '/audit-fixtures/alt-bad') {
    return sendHtml(`<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>Suspicious Alt Bad</title></head>
<body><main><h1>Gallery</h1><img id="bad-img" alt="image123.png" src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='64' height='64'%3E%3Crect width='64' height='64' fill='%232563eb'/%3E%3C/svg%3E" width="64" height="64" /></main></body>
</html>`);
  }

  if (pathname === '/audit-fixtures/alt-good') {
    return sendHtml(`<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>Suspicious Alt Good</title></head>
<body><main><h1>Gallery</h1><img id="good-img" alt="Blue square status swatch" src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='64' height='64'%3E%3Crect width='64' height='64' fill='%232563eb'/%3E%3C/svg%3E" width="64" height="64" /></main></body>
</html>`);
  }

  if (pathname === '/audit-fixtures/modal-hidden-input') {
    return sendHtml(`<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>Modal Hidden Input Fixture</title></head>
<body>
  <main>
    <h1>Promo Page</h1>
    <button id="open-modal-btn" type="button" aria-haspopup="dialog" data-modal-target="secret-modal" onclick="document.getElementById('secret-modal').showModal()">Open Promo Modal</button>
    <dialog id="secret-modal" aria-label="Promo Code">
      <h2>Enter Promo</h2>
      <input id="modal-unlabeled-code" name="modalCode" type="text" />
      <button type="button" onclick="document.getElementById('secret-modal').close()">Close</button>
    </dialog>
  </main>
</body>
</html>`);
  }

  if (pathname === '/audit-fixtures/unlabeled-no-placeholder') {
    return sendHtml(`<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>Unlabeled Input Fixture</title></head>
<body>
  <main>
    <h1>Unlabeled Form</h1>
    <form action="/audit-fixtures" method="POST">
      <label for="full-name">Full Name</label>
      <input id="full-name" name="fullName" type="text" />
      <input id="coupon-bare" name="coupon" type="text" />
      <label for="shipping">Shipping Method</label>
      <select id="shipping" name="shipping">
        <option value="standard">Standard</option>
      </select>
      <button type="submit">Submit</button>
    </form>
  </main>
</body>
</html>`);
  }

  if (pathname === '/audit-fixtures/broken-page') {
    return sendHtml('<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Error</title></head><body><h1>500</h1></body></html>', 500);
  }

  if (pathname === '/sim-fixtures/keyboard-trap') {
    return sendHtml(`<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>Sim Fixture — Keyboard Trap</title></head>
<body>
  <main>
    <h1>Keyboard Trap Fixture</h1>
    <button id="before-btn" type="button">Before</button>
    <input id="trapped-input" type="text" placeholder="Trapped here" onkeydown="if(event.key==='Tab'){event.preventDefault();this.focus();}" />
    <button id="after-btn" type="button">After</button>
  </main>
</body>
</html>`);
  }

  if (pathname === '/sim-fixtures/broken-modal') {
    return sendHtml(`<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>Sim Fixture — Broken Modal</title></head>
<body>
  <main>
    <h1>Broken Modal Fixture</h1>
    <button id="open-broken-modal" type="button" aria-haspopup="dialog" onclick="document.getElementById('bad-dialog').setAttribute('open','true')">Open Broken Modal</button>
    <dialog id="bad-dialog" aria-label="Broken Modal">
      <p>Focus does not move here and Escape does not close this dialog.</p>
    </dialog>
  </main>
</body>
</html>`);
  }

  if (pathname === '/sim-fixtures/unannounced-form') {
    return sendHtml(`<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>Sim Fixture — Unannounced Form</title>
<style>.error { color: red; display: none; } .error.visible { display: block; }</style>
</head>
<body>
  <main>
    <h1>Unannounced Validation</h1>
    <form id="custom-form" novalidate onsubmit="event.preventDefault(); document.getElementById('err-msg').classList.add('visible');">
      <label for="user-email">Email</label>
      <input id="user-email" name="email" type="email" required />
      <div id="err-msg" class="error">Please enter a valid email.</div>
      <button type="submit">Save</button>
    </form>
  </main>
</body>
</html>`);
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

    if (serveAuditFixtures(pathname, res)) {
      return;
    }

    // --- Crawler API ---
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
            const runDir = resolveSafeRunDir(RUNS_DIR, runId);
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
      if (!isValidRunId(runId)) {
        sendJson(res, 400, { error: `Invalid run ID "${runId}"` });
        return;
      }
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
      if (!isValidRunId(runId)) {
        sendJson(res, 400, { error: `Invalid run ID "${runId}"` });
        return;
      }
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

    // --- Auditor API ---
    const auditStartMatch = pathname.match(/^\/api\/audit\/(.+?)\/events$/);
    if (req.method === 'GET' && auditStartMatch) {
      const runId = decodeURIComponent(auditStartMatch[1]);
      if (!isValidRunId(runId)) {
        sendJson(res, 400, { error: `Invalid run ID "${runId}"` });
        return;
      }
      const record = audits.get(runId);
      if (!record) {
        sendJson(res, 404, { error: `Audit "${runId}" not found` });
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

    const auditScreenshotMatch = pathname.match(/^\/api\/audit\/([^/]+)\/screenshots\/([^/]+)$/);
    if (req.method === 'GET' && auditScreenshotMatch) {
      const runId = decodeURIComponent(auditScreenshotMatch[1]);
      const filename = decodeURIComponent(auditScreenshotMatch[2]);
      if (!isValidRunId(runId)) {
        sendJson(res, 400, { error: `Invalid run ID "${runId}"` });
        return;
      }
      if (!/^[a-zA-Z0-9_-]+\.png$/.test(filename)) {
        sendJson(res, 400, { error: `Invalid screenshot filename "${filename}"` });
        return;
      }
      try {
        const runDir = resolveSafeRunDir(RUNS_DIR, runId);
        const shotPath = path.resolve(runDir, 'screenshots', filename);
        const rel = path.relative(path.join(runDir, 'screenshots'), shotPath);
        if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
          sendJson(res, 400, { error: 'Invalid screenshot path' });
          return;
        }
        const buf = await fs.readFile(shotPath);
        res.writeHead(200, { 'Content-Type': 'image/png' });
        res.end(buf);
      } catch {
        sendJson(res, 404, { error: 'Screenshot not found' });
      }
      return;
    }

    const auditMatch = pathname.match(/^\/api\/audit\/(.+)$/);
    if (req.method === 'POST' && auditMatch) {
      const runId = decodeURIComponent(auditMatch[1]);
      if (!isValidRunId(runId)) {
        sendJson(res, 400, { error: `Invalid run ID "${runId}"` });
        return;
      }

      const existing = audits.get(runId);
      if (existing && existing.status === 'running') {
        sendJson(res, 409, { error: `An audit is already running for run "${runId}".` });
        return;
      }

      // Check manifest exists on disk (or in memory for in-flight safety)
      try {
        await loadManifestForRun(RUNS_DIR, runId);
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
          sendJson(res, 404, { error: `Crawl manifest not found for run "${runId}".` });
          return;
        }
        sendJson(res, 400, { error: err instanceof Error ? err.message : 'Invalid crawl manifest' });
        return;
      }

      let bodyConfig = {};
      try {
        const rawBody = await readBody(req);
        if (rawBody.trim()) {
          bodyConfig = AuditConfigSchema.partial().parse(JSON.parse(rawBody));
        }
      } catch (err) {
        sendJson(res, 400, {
          error: err instanceof Error ? err.message : 'Invalid audit configuration',
        });
        return;
      }

      const record: AuditRecord = {
        runId,
        status: 'running',
        startedAt: new Date().toISOString(),
        events: [],
        listeners: new Set(),
        report: null,
      };
      audits.set(runId, record);

      void runAudit(runId, {
        runsDir: RUNS_DIR,
        config: bodyConfig,
        onEvent: (event) => broadcastAuditEvent(record, event),
      })
        .then((report) => {
          record.status = report.status;
          record.report = report;
          for (const listener of record.listeners) {
            listener.end();
          }
          record.listeners.clear();
        })
        .catch((err) => {
          record.status = 'failed';
          record.error = err instanceof Error ? err.message : String(err);
          const errPayload = `event: rc-error\ndata: ${JSON.stringify({ type: 'rc-error', runId, message: record.error, timestamp: new Date().toISOString() })}\n\n`;
          for (const listener of record.listeners) {
            listener.write(errPayload);
            listener.end();
          }
          record.listeners.clear();
        });

      sendJson(res, 202, { runId, status: 'running' });
      return;
    }

    if (req.method === 'GET' && auditMatch) {
      const runId = decodeURIComponent(auditMatch[1]);
      if (!isValidRunId(runId)) {
        sendJson(res, 400, { error: `Invalid run ID "${runId}"` });
        return;
      }
      const record = audits.get(runId);
      if (record) {
        sendJson(res, 200, {
          runId: record.runId,
          status: record.status,
          startedAt: record.startedAt,
          error: record.error ?? null,
          report: record.report,
        });
        return;
      }

      // Fall back to saved report on disk (e.g. CLI audit or server restart)
      try {
        const report = await loadAuditReport(RUNS_DIR, runId);
        if (!report) {
          sendJson(res, 404, { error: `Audit report not found for run "${runId}".` });
          return;
        }
        sendJson(res, 200, {
          runId,
          status: report.status,
          startedAt: report.startedAt,
          error: null,
          report,
        });
      } catch (err) {
        sendJson(res, 500, { error: err instanceof Error ? err.message : 'Failed to load audit report' });
      }
      return;
    }

    // --- Simulator API ---
    const simEventsMatch = pathname.match(/^\/api\/simulate\/(.+?)\/events$/);
    if (req.method === 'GET' && simEventsMatch) {
      const runId = decodeURIComponent(simEventsMatch[1]);
      if (!isValidRunId(runId)) {
        sendJson(res, 400, { error: `Invalid run ID "${runId}"` });
        return;
      }
      const record = simulations.get(runId);
      if (!record) {
        sendJson(res, 404, { error: `Simulation "${runId}" not found` });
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

    const simMatch = pathname.match(/^\/api\/simulate\/(.+)$/);
    if (req.method === 'POST' && simMatch) {
      const runId = decodeURIComponent(simMatch[1]);
      if (!isValidRunId(runId)) {
        sendJson(res, 400, { error: `Invalid run ID "${runId}"` });
        return;
      }
      const existing = simulations.get(runId);
      if (existing && existing.status === 'running') {
        sendJson(res, 409, { error: `A simulation is already running for run "${runId}".` });
        return;
      }
      try {
        await loadManifestForRun(RUNS_DIR, runId);
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
          sendJson(res, 404, { error: `Crawl manifest not found for run "${runId}".` });
          return;
        }
        sendJson(res, 400, { error: err instanceof Error ? err.message : 'Invalid crawl manifest' });
        return;
      }

      let bodyConfig = {};
      try {
        const rawBody = await readBody(req);
        if (rawBody.trim()) {
          bodyConfig = SimulationConfigSchema.partial().parse(JSON.parse(rawBody));
        }
      } catch (err) {
        sendJson(res, 400, {
          error: err instanceof Error ? err.message : 'Invalid simulation configuration',
        });
        return;
      }

      const record: SimRecord = {
        runId,
        status: 'running',
        startedAt: new Date().toISOString(),
        events: [],
        listeners: new Set(),
        report: null,
      };
      simulations.set(runId, record);

      void runSimulation(runId, {
        runsDir: RUNS_DIR,
        config: bodyConfig,
        onEvent: (event) => {
          record.events.push(event);
          const payload = `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`;
          for (const listener of record.listeners) {
            listener.write(payload);
          }
        },
      })
        .then((report) => {
          record.status = report.status;
          record.report = report;
          for (const listener of record.listeners) {
            listener.end();
          }
          record.listeners.clear();
        })
        .catch((err) => {
          record.status = 'failed';
          record.error = err instanceof Error ? err.message : String(err);
          const errPayload = `event: rc-error\ndata: ${JSON.stringify({ type: 'rc-error', runId, message: record.error, timestamp: new Date().toISOString() })}\n\n`;
          for (const listener of record.listeners) {
            listener.write(errPayload);
            listener.end();
          }
          record.listeners.clear();
        });

      sendJson(res, 202, { runId, status: 'running' });
      return;
    }

    if (req.method === 'GET' && simMatch) {
      const runId = decodeURIComponent(simMatch[1]);
      if (!isValidRunId(runId)) {
        sendJson(res, 400, { error: `Invalid run ID "${runId}"` });
        return;
      }
      const record = simulations.get(runId);
      if (record) {
        sendJson(res, 200, {
          runId: record.runId,
          status: record.status,
          startedAt: record.startedAt,
          error: record.error ?? null,
          report: record.report,
        });
        return;
      }
      try {
        const report = await loadSimulationReport(RUNS_DIR, runId);
        if (!report) {
          sendJson(res, 404, { error: `Simulation report not found for run "${runId}".` });
          return;
        }
        sendJson(res, 200, {
          runId,
          status: report.status,
          startedAt: report.startedAt,
          error: null,
          report,
        });
      } catch (err) {
        sendJson(res, 500, { error: err instanceof Error ? err.message : 'Failed to load simulation report' });
      }
      return;
    }

    // --- Root-Cause API ---
    const rcEventsMatch = pathname.match(/^\/api\/root-cause\/(.+?)\/events$/);
    if (req.method === 'GET' && rcEventsMatch) {
      const runId = decodeURIComponent(rcEventsMatch[1]);
      if (!isValidRunId(runId)) {
        sendJson(res, 400, { error: `Invalid run ID "${runId}"` });
        return;
      }
      const record = rootCauses.get(runId);
      if (!record) {
        sendJson(res, 404, { error: `Root-cause analysis "${runId}" not found` });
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

    const rcMatch = pathname.match(/^\/api\/root-cause\/(.+)$/);
    if (req.method === 'POST' && rcMatch) {
      const runId = decodeURIComponent(rcMatch[1]);
      if (!isValidRunId(runId)) {
        sendJson(res, 400, { error: `Invalid run ID "${runId}"` });
        return;
      }
      const existing = rootCauses.get(runId);
      if (existing && existing.status === 'running') {
        sendJson(res, 409, { error: `A root-cause analysis is already running for run "${runId}".` });
        return;
      }

      const [hasAudit, hasSim] = await Promise.all([
        loadAuditReport(RUNS_DIR, runId).catch(() => null),
        loadSimulationReport(RUNS_DIR, runId).catch(() => null),
      ]);
      if (!hasAudit && !hasSim) {
        sendJson(res, 404, {
          error: `Neither audit nor simulation report found for run "${runId}". Run an audit or simulation first.`,
        });
        return;
      }

      let bodyConfig = {};
      try {
        const rawBody = await readBody(req);
        if (rawBody.trim()) {
          bodyConfig = RootCauseConfigSchema.partial().parse(JSON.parse(rawBody));
        }
      } catch (err) {
        sendJson(res, 400, {
          error: err instanceof Error ? err.message : 'Invalid root-cause configuration',
        });
        return;
      }

      const record: RootCauseRecord = {
        runId,
        status: 'running',
        startedAt: new Date().toISOString(),
        events: [],
        listeners: new Set(),
        report: null,
      };
      rootCauses.set(runId, record);

      void runRootCauseAnalysis(runId, {
        runsDir: RUNS_DIR,
        config: bodyConfig,
        onEvent: (event) => {
          record.events.push(event);
          const payload = `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`;
          for (const listener of record.listeners) {
            listener.write(payload);
          }
        },
      })
        .then((report) => {
          record.status = report.status;
          record.report = report;
          for (const listener of record.listeners) {
            listener.end();
          }
          record.listeners.clear();
        })
        .catch((err) => {
          record.status = 'failed';
          record.error = err instanceof Error ? err.message : String(err);
          const errPayload = `event: rc-error\ndata: ${JSON.stringify({ type: 'rc-error', runId, message: record.error, timestamp: new Date().toISOString() })}\n\n`;
          for (const listener of record.listeners) {
            listener.write(errPayload);
            listener.end();
          }
          record.listeners.clear();
        });

      sendJson(res, 202, { runId, status: 'running' });
      return;
    }

    if (req.method === 'GET' && rcMatch) {
      const runId = decodeURIComponent(rcMatch[1]);
      if (!isValidRunId(runId)) {
        sendJson(res, 400, { error: `Invalid run ID "${runId}"` });
        return;
      }
      const record = rootCauses.get(runId);
      if (record) {
        sendJson(res, 200, {
          runId: record.runId,
          status: record.status,
          startedAt: record.startedAt,
          error: record.error ?? null,
          report: record.report,
        });
        return;
      }
      try {
        const report = await loadRootCauseReport(RUNS_DIR, runId);
        if (!report) {
          sendJson(res, 404, { error: `Root-cause report not found for run "${runId}".` });
          return;
        }
        sendJson(res, 200, {
          runId,
          status: report.status,
          startedAt: report.startedAt,
          error: null,
          report,
        });
      } catch (err) {
        sendJson(res, 500, { error: err instanceof Error ? err.message : 'Failed to load root-cause report' });
      }
      return;
    }

    // --- Repair Agent API ---
    const repairEventsMatch = pathname.match(/^\/api\/repair\/(.+?)\/events$/);
    if (req.method === 'GET' && repairEventsMatch) {
      const runId = decodeURIComponent(repairEventsMatch[1]);
      if (!isValidRunId(runId)) {
        sendJson(res, 400, { error: `Invalid run ID "${runId}"` });
        return;
      }
      const record = repairs.get(runId);
      if (!record) {
        sendJson(res, 404, { error: `Repair run "${runId}" not found` });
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

    const repairMatch = pathname.match(/^\/api\/repair\/(.+)$/);
    if (req.method === 'POST' && repairMatch) {
      const runId = decodeURIComponent(repairMatch[1]);
      if (!isValidRunId(runId)) {
        sendJson(res, 400, { error: `Invalid run ID "${runId}"` });
        return;
      }
      const existing = repairs.get(runId);
      if (existing && existing.status === 'running') {
        sendJson(res, 409, { error: `A repair run is already active for "${runId}".` });
        return;
      }
      const hasRc = await loadRootCauseReport(RUNS_DIR, runId).catch(() => null);
      if (!hasRc) {
        sendJson(res, 404, {
          error: `Root-cause report 04-root-causes.json not found for run "${runId}". Run root-cause analysis first.`,
        });
        return;
      }

      let bodyConfig = {};
      try {
        const rawBody = await readBody(req);
        if (rawBody.trim()) {
          bodyConfig = RepairConfigSchema.partial().parse(JSON.parse(rawBody));
        }
      } catch (err) {
        sendJson(res, 400, {
          error: err instanceof Error ? err.message : 'Invalid repair configuration',
        });
        return;
      }

      const record: RepairRecord = {
        runId,
        status: 'running',
        startedAt: new Date().toISOString(),
        events: [],
        listeners: new Set(),
        report: null,
      };
      repairs.set(runId, record);

      void runRepairAgent(runId, {
        runsDir: RUNS_DIR,
        config: bodyConfig,
        onEvent: (event) => {
          record.events.push(event);
          const payload = `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`;
          for (const listener of record.listeners) {
            listener.write(payload);
          }
        },
      })
        .then((report) => {
          record.status = report.status;
          record.report = report;
          for (const listener of record.listeners) {
            listener.end();
          }
          record.listeners.clear();
        })
        .catch((err) => {
          record.status = 'failed';
          record.error = err instanceof Error ? err.message : String(err);
          for (const listener of record.listeners) {
            listener.end();
          }
          record.listeners.clear();
        });

      sendJson(res, 202, { runId, status: 'running' });
      return;
    }

    if (req.method === 'GET' && repairMatch) {
      const runId = decodeURIComponent(repairMatch[1]);
      if (!isValidRunId(runId)) {
        sendJson(res, 400, { error: `Invalid run ID "${runId}"` });
        return;
      }
      const record = repairs.get(runId);
      if (record) {
        sendJson(res, 200, {
          runId: record.runId,
          status: record.status,
          startedAt: record.startedAt,
          error: record.error ?? null,
          report: record.report,
        });
        return;
      }
      try {
        const report = await loadRepairReport(RUNS_DIR, runId);
        if (!report) {
          sendJson(res, 404, { error: `Repair report not found for run "${runId}".` });
          return;
        }
        sendJson(res, 200, {
          runId,
          status: report.status,
          startedAt: report.startedAt,
          error: null,
          report,
        });
      } catch (err) {
        sendJson(res, 500, { error: err instanceof Error ? err.message : 'Failed to load repair report' });
      }
      return;
    }

    // --- Evaluator Agent API ---
    const evalEventsMatch = pathname.match(/^\/api\/evaluate\/(.+?)\/events$/);
    if (req.method === 'GET' && evalEventsMatch) {
      const runId = decodeURIComponent(evalEventsMatch[1]);
      if (!isValidRunId(runId)) {
        sendJson(res, 400, { error: `Invalid run ID "${runId}"` });
        return;
      }
      const record = evaluations.get(runId);
      if (!record) {
        sendJson(res, 404, { error: `Evaluation run "${runId}" not found` });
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

    const evalMatch = pathname.match(/^\/api\/evaluate\/(.+)$/);
    if (req.method === 'POST' && evalMatch) {
      const runId = decodeURIComponent(evalMatch[1]);
      if (!isValidRunId(runId)) {
        sendJson(res, 400, { error: `Invalid run ID "${runId}"` });
        return;
      }
      const existing = evaluations.get(runId);
      if (existing && existing.status === 'running') {
        sendJson(res, 409, { error: `An evaluation run is already active for "${runId}".` });
        return;
      }
      try {
        await loadManifestForRun(RUNS_DIR, runId);
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
          sendJson(res, 404, { error: `Crawl manifest not found for run "${runId}".` });
          return;
        }
        sendJson(res, 400, { error: err instanceof Error ? err.message : 'Invalid crawl manifest' });
        return;
      }

      let bodyConfig = {};
      try {
        const rawBody = await readBody(req);
        if (rawBody.trim()) {
          bodyConfig = EvaluationConfigSchema.partial().parse(JSON.parse(rawBody));
        }
      } catch (err) {
        sendJson(res, 400, {
          error: err instanceof Error ? err.message : 'Invalid evaluation configuration',
        });
        return;
      }

      const record: EvaluationRecord = {
        runId,
        status: 'running',
        startedAt: new Date().toISOString(),
        events: [],
        listeners: new Set(),
        report: null,
      };
      evaluations.set(runId, record);

      void runEvaluator(runId, {
        runsDir: RUNS_DIR,
        config: bodyConfig,
        onEvent: (event) => {
          record.events.push(event);
          const payload = `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`;
          for (const listener of record.listeners) {
            listener.write(payload);
          }
        },
      })
        .then((report) => {
          record.status = report.status;
          record.report = report;
          for (const listener of record.listeners) {
            listener.end();
          }
          record.listeners.clear();
        })
        .catch((err) => {
          record.status = 'failed';
          record.error = err instanceof Error ? err.message : String(err);
          for (const listener of record.listeners) {
            listener.end();
          }
          record.listeners.clear();
        });

      sendJson(res, 202, { runId, status: 'running' });
      return;
    }

    if (req.method === 'GET' && evalMatch) {
      const runId = decodeURIComponent(evalMatch[1]);
      if (!isValidRunId(runId)) {
        sendJson(res, 400, { error: `Invalid run ID "${runId}"` });
        return;
      }
      const record = evaluations.get(runId);
      if (record) {
        sendJson(res, 200, {
          runId: record.runId,
          status: record.status,
          startedAt: record.startedAt,
          error: record.error ?? null,
          report: record.report,
        });
        return;
      }
      try {
        const report = await loadEvaluationReport(RUNS_DIR, runId);
        if (!report) {
          sendJson(res, 404, { error: `Evaluation report not found for run "${runId}".` });
          return;
        }
        sendJson(res, 200, {
          runId,
          status: report.status,
          startedAt: report.startedAt,
          error: null,
          report,
        });
      } catch (err) {
        sendJson(res, 500, { error: err instanceof Error ? err.message : 'Failed to load evaluation report' });
      }
      return;
    }

    // --- LangGraph Full Pipeline API ---
    if (req.method === 'POST' && pathname === '/api/pipeline') {
      try {
        const rawBody = await readBody(req);
        const body = JSON.parse(rawBody || '{}') as {
          targetUrl?: string;
          maxDepth?: number;
          maxPages?: number;
          targetSrcDir?: string;
          enableAi?: boolean;
        };
        if (!body.targetUrl) {
          sendJson(res, 400, { error: 'targetUrl is required' });
          return;
        }
        const runId = `run-${Date.now()}`;
        const record: {
          runId: string;
          status: 'running' | 'complete' | 'partial' | 'failed';
          result: PipelineResult | null;
          error?: string;
        } = { runId, status: 'running', result: null };
        pipelines.set(runId, record);

        void runPipeline({
          runId,
          runsDir: RUNS_DIR,
          targetUrl: body.targetUrl,
          maxDepth: body.maxDepth ?? 2,
          maxPages: body.maxPages ?? 15,
          targetSrcDir: body.targetSrcDir,
          enableAi: Boolean(body.enableAi),
        })
          .then((result) => {
            record.status = result.status;
            record.result = result;
          })
          .catch((err) => {
            record.status = 'failed';
            record.error = err instanceof Error ? err.message : String(err);
          });

        sendJson(res, 202, { runId, status: 'running' });
      } catch (err) {
        sendJson(res, 400, {
          error: err instanceof Error ? err.message : 'Invalid pipeline request',
        });
      }
      return;
    }

    const pipelineMatch = pathname.match(/^\/api\/pipeline\/(.+)$/);
    if (req.method === 'GET' && pipelineMatch) {
      const runId = decodeURIComponent(pipelineMatch[1]);
      if (!isValidRunId(runId)) {
        sendJson(res, 400, { error: `Invalid run ID "${runId}"` });
        return;
      }
      const record = pipelines.get(runId);
      if (!record) {
        sendJson(res, 404, { error: `Pipeline run "${runId}" not found` });
        return;
      }
      sendJson(res, 200, record);
      return;
    }

    // --- Standalone Shield Cybersecurity API (isolated from Agents) ---
    if (req.method === 'POST' && pathname === '/api/shield/patch-gate') {
      try {
        const rawBody = await readBody(req);
        const body = JSON.parse(rawBody || '{}') as {
          patchesPath?: string;
          fromRunId?: string;
          patchContent?: string;
          patchName?: string;
          oversizedThreshold?: number;
        };

        const shieldRunsDir = path.join(ROOT_DIR, 'shield', 'runs');
        const ext = import.meta.url.endsWith('.ts') ? 'src' : 'dist';
        const patchGateModPath = path.join(ROOT_DIR, 'shield', ext, 'security', 'patchGate.js');
        const auditLogModPath = path.join(ROOT_DIR, 'shield', ext, 'core', 'auditLog.js');
        const { pathToFileURL } = await import('node:url');

        const patchGateMod = (await import(pathToFileURL(patchGateModPath).href)) as {
          runPatchGate: (opts: Record<string, unknown>) => Promise<{ scanId: string }>;
        };
        const auditLogMod = (await import(pathToFileURL(auditLogModPath).href)) as {
          verifyAuditLog: (logPath: string) => Promise<unknown>;
        };

        const opts: Record<string, unknown> = {
          runsDir: shieldRunsDir,
          ...(typeof body.oversizedThreshold === 'number'
            ? { oversizedThreshold: body.oversizedThreshold }
            : {}),
        };

        if (typeof body.patchContent === 'string' && body.patchContent.trim()) {
          opts.patches = [
            {
              filePath: body.patchName?.trim() || 'pasted.patch',
              content: body.patchContent,
            },
          ];
        } else if (typeof body.fromRunId === 'string' && body.fromRunId.trim()) {
          if (!isValidRunId(body.fromRunId.trim())) {
            sendJson(res, 400, { error: `Invalid run ID "${body.fromRunId}".` });
            return;
          }
          opts.fromRunId = body.fromRunId.trim();
          opts.agentRunsDir = RUNS_DIR;
        } else if (typeof body.patchesPath === 'string' && body.patchesPath.trim()) {
          opts.patchesPath = body.patchesPath.trim();
        } else {
          sendJson(res, 400, {
            error: 'Provide patchContent, patchesPath, or fromRunId.',
          });
          return;
        }

        const report = await patchGateMod.runPatchGate(opts);
        const auditLogVerification = await auditLogMod.verifyAuditLog(
          path.join(shieldRunsDir, report.scanId, 'audit.jsonl')
        );

        sendJson(res, 200, { report, auditLogVerification });
      } catch (err) {
        sendJson(res, 400, {
          error: err instanceof Error ? err.message : 'Shield patch gate failed',
        });
      }
      return;
    }

    if (req.method === 'GET' && pathname === '/api/shield/runs') {
      try {
        const shieldRunsDir = path.join(ROOT_DIR, 'shield', 'runs');
        const entries = await fs.readdir(shieldRunsDir, { withFileTypes: true }).catch(() => []);
        const scans: Array<{ scanId: string; summary?: unknown; overallDecision?: string }> = [];
        for (const entry of entries) {
          if (!entry.isDirectory()) continue;
          const gatePath = path.join(shieldRunsDir, entry.name, 's1-patch-gate.json');
          try {
            const raw = await fs.readFile(gatePath, 'utf8');
            const parsed = JSON.parse(raw) as { summary?: unknown; overallDecision?: string };
            scans.push({
              scanId: entry.name,
              summary: parsed.summary,
              overallDecision: parsed.overallDecision,
            });
          } catch {
            scans.push({ scanId: entry.name });
          }
        }
        sendJson(res, 200, { scans: scans.reverse() });
      } catch (err) {
        sendJson(res, 500, {
          error: err instanceof Error ? err.message : 'Failed to list Shield scans',
        });
      }
      return;
    }

    // --- Observatory & Telemetry API ---
    const observeMatch = pathname.match(/^\/api\/observe\/(.+)$/);
    if (observeMatch) {
      const runId = decodeURIComponent(observeMatch[1]);
      if (!isValidRunId(runId)) {
        sendJson(res, 400, { error: `Invalid run ID "${runId}"` });
        return;
      }
      if (req.method === 'POST') {
        try {
          const rawBody = await readBody(req);
          const bodyConfig = rawBody.trim()
            ? ObservatoryConfigSchema.partial().parse(JSON.parse(rawBody))
            : {};
          const report = await runObservatory(runId, { runsDir: RUNS_DIR, config: bodyConfig });
          sendJson(res, 200, { runId, report });
        } catch (err) {
          sendJson(res, 400, {
            error: err instanceof Error ? err.message : 'Failed to run observatory',
          });
        }
        return;
      }
      if (req.method === 'GET') {
        try {
          const report = await loadObservatoryReport(RUNS_DIR, runId);
          if (!report) {
            sendJson(res, 404, { error: `Observatory report not found for run "${runId}".` });
            return;
          }
          sendJson(res, 200, { runId, report });
        } catch (err) {
          sendJson(res, 500, {
            error: err instanceof Error ? err.message : 'Failed to load observatory report',
          });
        }
        return;
      }
    }

    const telemetryMatch = pathname.match(/^\/api\/telemetry\/(.+)$/);
    if (req.method === 'GET' && telemetryMatch) {
      const runId = decodeURIComponent(telemetryMatch[1]);
      if (!isValidRunId(runId)) {
        sendJson(res, 400, { error: `Invalid run ID "${runId}"` });
        return;
      }
      try {
        const [events, traces] = await Promise.all([
          TelemetryLogger.readEvents(RUNS_DIR, runId),
          TelemetryLogger.readTraces(RUNS_DIR, runId),
        ]);
        sendJson(res, 200, { runId, events, traces });
      } catch (err) {
        sendJson(res, 500, {
          error: err instanceof Error ? err.message : 'Failed to load telemetry',
        });
      }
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
    console.log(`Accessibility Agent UI & API running at http://127.0.0.1:${port}`);
    console.log(`Built-in demo target available at http://127.0.0.1:${port}/demo-target`);
    console.log(`Audit fixtures available at http://127.0.0.1:${port}/audit-fixtures`);
  });
}
