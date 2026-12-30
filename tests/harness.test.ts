import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import type http from 'node:http';
import { z } from 'zod';
import { createServer } from '../src/server.js';
import { TelemetryLogger } from '../src/harness/telemetry.js';
import { runStageWithHarness, StageTimeoutError } from '../src/harness/runner.js';
import { runObservatory } from '../src/agents/observatory.js';
import { runPipeline } from '../src/harness/orchestrator.js';
import { ObservatoryReportSchema } from '../src/types/telemetry.js';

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
  tempRunsDir = await fs.mkdtemp(path.join(os.tmpdir(), 'a11y-harness-test-'));
});

afterAll(async () => {
  await new Promise<void>((resolve, reject) => {
    server.close((err) => (err ? reject(err) : resolve()));
  });
  await fs.rm(tempRunsDir, { recursive: true, force: true }).catch(() => {});
});

describe('Execution Harness, Telemetry & Observatory Agent', () => {
  it('retries a transient stage failure and records events.jsonl and traces.json', async () => {
    const runId = 'harness-retry-1';
    const telemetry = new TelemetryLogger(tempRunsDir, runId);
    await telemetry.init();

    let attempts = 0;
    const output = await runStageWithHarness({
      stage: 'crawl',
      telemetry,
      maxRetries: 1,
      retryDelayMs: 20,
      outputSchema: z.object({ ok: z.boolean() }),
      fn: async () => {
        attempts++;
        if (attempts === 1) throw new Error('Transient network glitch');
        return { ok: true };
      },
    });

    expect(output).toEqual({ ok: true });
    await telemetry.finalize('complete');

    const events = await TelemetryLogger.readEvents(tempRunsDir, runId);
    const traces = await TelemetryLogger.readTraces(tempRunsDir, runId);

    expect(events.some((e) => e.eventType === 'stage-error')).toBe(true);
    expect(events.some((e) => e.eventType === 'stage-retry')).toBe(true);
    expect(events.some((e) => e.eventType === 'stage-end' && e.status === 'ok')).toBe(true);
    expect(traces?.spans).toHaveLength(2);
    expect(traces?.spans[0].status).toBe('error');
    expect(traces?.spans[1].status).toBe('ok');
  });

  it('diagnoses timeout failures via Observatory Agent and writes diagnosis.md', async () => {
    const runId = 'harness-timeout-1';
    const telemetry = new TelemetryLogger(tempRunsDir, runId);
    await telemetry.init();

    await expect(
      runStageWithHarness({
        stage: 'audit',
        telemetry,
        timeoutMs: 40,
        fn: async () => {
          await new Promise((r) => setTimeout(r, 250));
          return 'never';
        },
      })
    ).rejects.toThrow(StageTimeoutError);

    await telemetry.finalize('failed');

    const report = await runObservatory(runId, { runsDir: tempRunsDir });
    const parsed = ObservatoryReportSchema.parse(report);

    expect(parsed.overallHealth).toBe('failed');
    expect(parsed.failingStage).toBe('audit');
    expect(parsed.classification).toBe('timeout');
    expect(parsed.recoverySteps.length).toBeGreaterThan(0);

    const md = await fs.readFile(path.join(tempRunsDir, runId, 'diagnosis.md'), 'utf8');
    expect(md).toContain('Observatory Diagnosis');
    expect(md).toContain('timeout');
  });

  it('diagnoses ECONNREFUSED target-unreachable failures', async () => {
    const runId = 'harness-conn-1';
    const telemetry = new TelemetryLogger(tempRunsDir, runId);
    await telemetry.init();

    await expect(
      runStageWithHarness({
        stage: 'crawl',
        telemetry,
        fn: async () => {
          throw new Error('page.goto: net::ERR_CONNECTION_REFUSED at http://127.0.0.1:59999');
        },
      })
    ).rejects.toThrow();

    await telemetry.finalize('failed');
    const report = await runObservatory(runId, { runsDir: tempRunsDir });

    expect(report.overallHealth).toBe('failed');
    expect(report.failingStage).toBe('crawl');
    expect(report.classification).toBe('target-unreachable');
  });

  it('orchestrates full crawl -> audit -> simulate -> root-cause pipeline with Observatory', async () => {
    const result = await runPipeline({
      runId: 'pipeline-e2e-1',
      runsDir: tempRunsDir,
      targetUrl: `${baseUrl}/demo-target`,
      maxDepth: 1,
      maxPages: 5,
      enableAi: false,
    });

    expect(result.status).toBe('complete');
    expect(result.observatory.overallHealth).toBe('healthy');
    expect(result.observatory.classification).toBe('healthy');
    expect(result.observatory.stageMetrics.every((m) => m.stage === 'crawl' || m.stage === 'audit' || m.stage === 'simulate' || m.stage === 'root-cause' ? m.status === 'ok' : true)).toBe(true);

    const events = await TelemetryLogger.readEvents(tempRunsDir, 'pipeline-e2e-1');
    expect(events.length).toBeGreaterThanOrEqual(8);
  }, 60000);
});
