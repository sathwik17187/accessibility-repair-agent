import fs from 'node:fs/promises';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runDeepA11yChecks } from '../src/a11y-extras/deepA11y.js';
import { DeepA11yReportSchema } from '../src/a11y-extras/deepA11y.js';

let server: http.Server;
let baseUrl: string;
let tmpRunsDir: string;

beforeAll(async () => {
  tmpRunsDir = await fs.mkdtemp(path.join(os.tmpdir(), 'shield-phase5-'));

  server = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    if (req.url === '/dark-contrast') {
      res.end(`<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>Dark Contrast</title>
<style>
  body { background: #ffffff; color: #111827; }
  @media (prefers-color-scheme: dark) {
    body { background: #0f172a; color: #1e293b; }
  }
</style></head>
<body><main><h1>Contrast Test</h1><p id="text">Readable in light, invisible in dark.</p></main></body>
</html>`);
      return;
    }

    if (req.url === '/reflow-media-motion') {
      res.end(`<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>Reflow Media Motion</title>
<style>
  .wide { width: 900px; height: 20px; background: #1d4ed8; }
  @keyframes pulse { from { opacity: 0.6; } to { opacity: 1; } }
  #spinner { width: 40px; height: 40px; background: #059669; animation: pulse 1s infinite; }
  #tiny-btn { width: 12px; height: 12px; padding: 0; border: 0; }
</style></head>
<body>
  <main>
    <h1>Deep Checks</h1>
    <div class="wide"></div>
    <button id="tiny-btn" type="button" aria-label="Tiny"></button>
    <video id="promo-vid" autoplay src="about:blank"></video>
    <div id="spinner"></div>
  </main>
</body>
</html>`);
      return;
    }

    res.end(`<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>Clean Page</title>
<style>
  body { background: #ffffff; color: #111827; margin: 0; padding: 16px; }
  @media (prefers-color-scheme: dark) {
    body { background: #0f172a; color: #f8fafc; }
  }
  button { min-width: 44px; min-height: 44px; }
</style></head>
<body><main><h1>Clean</h1><button type="button">Continue</button></main></body>
</html>`);
  });

  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise<void>((r) => server.close(() => r()));
  await fs.rm(tmpRunsDir, { recursive: true, force: true }).catch(() => {});
});

describe('Phase 5: Deeper Accessibility Checks (a11y-extras)', () => {
  it('fails dark-mode-only low contrast under dark scheme and passes under light', async () => {
    const report = await runDeepA11yChecks({
      scanId: 'p5-dark',
      runsDir: tmpRunsDir,
      urls: [`${baseUrl}/dark-contrast`],
    });
    DeepA11yReportSchema.parse(report);
    expect(report.findings.some((f) => f.ruleId === 'deep-contrast-dark')).toBe(true);
    expect(report.findings.some((f) => f.ruleId === 'deep-contrast-light')).toBe(false);
  }, 45000);

  it('detects 320px reflow overflow, small mobile tap targets, uncaptioned/autoplay video, and ignored reduced-motion', async () => {
    const report = await runDeepA11yChecks({
      scanId: 'p5-issues',
      runsDir: tmpRunsDir,
      urls: [`${baseUrl}/reflow-media-motion`],
    });
    const rules = new Set(report.findings.map((f) => f.ruleId));
    expect(rules.has('deep-reflow-overflow')).toBe(true);
    expect(rules.has('deep-mobile-target-size')).toBe(true);
    expect(rules.has('deep-video-missing-captions')).toBe(true);
    expect(rules.has('deep-media-autoplay-uncontrolled')).toBe(true);
    expect(rules.has('deep-reduced-motion-ignored')).toBe(true);
  }, 45000);

  it('reports zero findings on a clean responsive page', async () => {
    const report = await runDeepA11yChecks({
      scanId: 'p5-clean',
      runsDir: tmpRunsDir,
      urls: [`${baseUrl}/clean`],
    });
    expect(report.summary.totalFindings).toBe(0);
  }, 45000);
});
