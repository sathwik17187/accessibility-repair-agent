import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import type http from 'node:http';
import { createServer } from '../src/server.js';
import { CrawlerAgent } from '../src/agents/crawler.js';
import { runSimulation } from '../src/agents/simulator.js';
import { SimulationReportSchema } from '../src/types/simulator.js';

let server: http.Server;
let baseUrl: string;
let tempRunsDir: string;

beforeAll(async () => {
  server = createServer();
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const addr = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${addr.port}`;
  tempRunsDir = await fs.mkdtemp(path.join(os.tmpdir(), 'a11y-sim-test-'));
});

afterAll(async () => {
  await new Promise<void>((resolve, reject) => {
    server.close((err) => (err ? reject(err) : resolve()));
  });
  await fs.rm(tempRunsDir, { recursive: true, force: true }).catch(() => {});
});

async function crawlAndSave(runId: string, targetUrl: string, maxDepth = 1) {
  const crawler = new CrawlerAgent();
  const manifest = await crawler.run(
    {
      targetUrl,
      maxDepth,
      maxPages: 10,
      sameOriginOnly: true,
      probeInteractiveStates: false,
      captureScreenshots: false,
    },
    { runId }
  );
  const runDir = path.join(tempRunsDir, runId);
  await fs.mkdir(runDir, { recursive: true });
  await fs.writeFile(
    path.join(runDir, '01-crawl-manifest.json'),
    JSON.stringify(manifest, null, 2),
    'utf8'
  );
}

describe('User-Simulation Agent', () => {
  it('runs keyboard, form, and modal scenarios on /demo-target', async () => {
    const runId = 'sim-demo-1';
    await crawlAndSave(runId, `${baseUrl}/demo-target`, 1);

    const report = await runSimulation(runId, {
      runsDir: tempRunsDir,
      config: { captureScreenshots: false, enableAi: false },
    });

    const parsed = SimulationReportSchema.parse(report);
    expect(parsed.status).toBe('complete');
    expect(parsed.coverage.routesSimulated).toBe(3);
    expect(parsed.scenarios.some((s) => s.type === 'keyboard-navigation')).toBe(true);
    expect(parsed.scenarios.some((s) => s.type === 'form-validation')).toBe(true);
    expect(parsed.scenarios.some((s) => s.type === 'modal-operation')).toBe(true);
  }, 45000);

  it('detects keyboard traps on /sim-fixtures/keyboard-trap', async () => {
    const runId = 'sim-trap-1';
    await crawlAndSave(runId, `${baseUrl}/sim-fixtures/keyboard-trap`, 0);

    const report = await runSimulation(runId, {
      runsDir: tempRunsDir,
      config: { captureScreenshots: false, maxTabSteps: 10 },
    });

    expect(report.issues.some((i) => i.category === 'keyboard-trap')).toBe(true);
  }, 30000);

  it('detects modal focus and Escape failures on /sim-fixtures/broken-modal', async () => {
    const runId = 'sim-modal-1';
    await crawlAndSave(runId, `${baseUrl}/sim-fixtures/broken-modal`, 0);

    const report = await runSimulation(runId, {
      runsDir: tempRunsDir,
      config: { captureScreenshots: false },
    });

    const categories = report.issues.map((i) => i.category);
    expect(categories).toContain('modal-focus-not-entered');
    expect(categories).toContain('modal-escape-failed');
  }, 30000);

  it('detects unannounced custom form validation on /sim-fixtures/unannounced-form', async () => {
    const runId = 'sim-form-1';
    await crawlAndSave(runId, `${baseUrl}/sim-fixtures/unannounced-form`, 0);

    const report = await runSimulation(runId, {
      runsDir: tempRunsDir,
      config: { captureScreenshots: false },
    });

    expect(report.issues.some((i) => i.category === 'form-validation-unannounced')).toBe(true);
  }, 30000);
});
