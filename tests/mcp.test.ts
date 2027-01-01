import fs from 'node:fs/promises';
import type http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createA11yMcpServer } from '../src/mcp/a11yServer.js';
import { createObservatoryMcpServer } from '../src/mcp/observatoryServer.js';
import { createServer } from '../src/server.js';
import { TelemetryLogger } from '../src/harness/telemetry.js';
import { writeJsonAtomic } from '../src/agents/auditor.js';

let webServer: http.Server;
let baseUrl: string;
let tmpRunsDir: string;

beforeAll(async () => {
  tmpRunsDir = await fs.mkdtemp(path.join(os.tmpdir(), 'a11y-mcp-test-'));
  webServer = createServer();
  await new Promise<void>((resolve) => webServer.listen(0, '127.0.0.1', () => resolve()));
  baseUrl = `http://127.0.0.1:${(webServer.address() as AddressInfo).port}`;

  // Seed a sample run with telemetry and an evaluation report
  const runId = 'mcp-sample-run';
  const telemetry = new TelemetryLogger(tmpRunsDir, runId);
  await telemetry.init();
  await telemetry.logEvent({
    stage: 'audit',
    eventType: 'stage-error',
    attempt: 1,
    status: 'timeout',
    message: 'Timeout waiting for page load',
  });
  await telemetry.finalize('failed');
  await writeJsonAtomic(path.join(tmpRunsDir, runId, '06-evaluation-report.json'), {
    schemaVersion: '1.0',
    runId,
    status: 'improved',
    startedAt: '2027-01-01T00:00:00.000Z',
    finishedAt: '2027-01-01T00:00:05.000Z',
    servedUrl: 'http://127.0.0.1:4173',
    baseline: {
      auditFindingsCount: 2,
      auditViolationsCount: 2,
      auditNeedsReviewCount: 0,
      auditBestPracticeCount: 0,
      simulationIssuesCount: 0,
    },
    after: {
      auditFindingsCount: 0,
      auditViolationsCount: 0,
      auditNeedsReviewCount: 0,
      auditBestPracticeCount: 0,
      simulationIssuesCount: 0,
    },
    metrics: {
      auditResolvedCount: 2,
      auditPersistentCount: 0,
      auditRegressedCount: 0,
      simResolvedCount: 0,
      simPersistentCount: 0,
      simRegressedCount: 0,
      netChange: -2,
      resolutionRate: 1,
    },
    diff: {
      resolvedAuditIds: ['a', 'b'],
      persistentAuditIds: [],
      regressedAuditIds: [],
      resolvedSimIds: [],
      persistentSimIds: [],
      regressedSimIds: [],
      entries: [],
    },
    disclaimer: 'Manual review required.',
  });
  await fs.writeFile(path.join(tmpRunsDir, runId, 'report.md'), '# Eval Report\n', 'utf8');
});

afterAll(async () => {
  await new Promise<void>((resolve) => webServer.close(() => resolve()));
  await fs.rm(tmpRunsDir, { recursive: true, force: true }).catch(() => {});
});

async function connectClient(server: ReturnType<typeof createA11yMcpServer>) {
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'vitest-mcp-client', version: '1.0.0' });
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  return {
    client,
    close: async () => {
      await client.close();
      await server.close();
    },
  };
}

describe('MCP Servers', () => {
  it('registers and invokes a11y-browser MCP tools against /demo-target', async () => {
    const { client, close } = await connectClient(createA11yMcpServer({ runsDir: tmpRunsDir }));
    try {
      const listed = await client.listTools();
      expect(listed.tools.map((t) => t.name).sort()).toEqual([
        'audit_page_axe',
        'crawl_site',
        'run_keyboard_sim',
        'run_pipeline',
        'test_modal_focus',
      ]);

      const auditRes = await client.callTool({
        name: 'audit_page_axe',
        arguments: { url: `${baseUrl}/demo-target/checkout`, includeCustomChecks: true },
      });
      expect(auditRes.isError).toBeFalsy();
      const auditPayload = JSON.parse((auditRes.content as Array<{ text: string }>)[0].text);
      expect(auditPayload.counts.needsReview).toBeGreaterThanOrEqual(1);

      const modalRes = await client.callTool({
        name: 'test_modal_focus',
        arguments: {
          url: `${baseUrl}/demo-target`,
          triggerSelector: 'button[data-modal-target="promo-modal"]',
        },
      });
      expect(modalRes.isError).toBeFalsy();
      const modalPayload = JSON.parse((modalRes.content as Array<{ text: string }>)[0].text);
      expect(modalPayload.dialogOpened).toBe(true);
      expect(modalPayload.dialogClosed).toBe(true);
    } finally {
      await close();
    }
  }, 45000);

  it('registers and invokes a11y-observatory MCP tools and rejects path traversal', async () => {
    const { client, close } = await connectClient(
      createObservatoryMcpServer({ runsDir: tmpRunsDir })
    );
    try {
      const listed = await client.listTools();
      expect(listed.tools.map((t) => t.name).sort()).toEqual([
        'diagnose_failure',
        'get_evaluation_report',
        'get_run_status',
        'list_runs',
        'query_events',
      ]);

      const listRes = await client.callTool({ name: 'list_runs', arguments: {} });
      const listPayload = JSON.parse((listRes.content as Array<{ text: string }>)[0].text);
      expect(listPayload.runs.some((r: { runId: string }) => r.runId === 'mcp-sample-run')).toBe(true);

      const eventsRes = await client.callTool({
        name: 'query_events',
        arguments: { runId: 'mcp-sample-run', stage: 'audit' },
      });
      const eventsPayload = JSON.parse((eventsRes.content as Array<{ text: string }>)[0].text);
      expect(eventsPayload.totalMatched).toBe(1);

      const diagRes = await client.callTool({
        name: 'diagnose_failure',
        arguments: { runId: 'mcp-sample-run' },
      });
      const diagPayload = JSON.parse((diagRes.content as Array<{ text: string }>)[0].text);
      expect(diagPayload.classification).toBe('timeout');

      const evalRes = await client.callTool({
        name: 'get_evaluation_report',
        arguments: { runId: 'mcp-sample-run' },
      });
      const evalPayload = JSON.parse((evalRes.content as Array<{ text: string }>)[0].text);
      expect(evalPayload.report.status).toBe('improved');
      expect(evalPayload.markdown).toContain('Eval Report');

      // Traversal MUST return an MCP error result
      const badRes = await client.callTool({
        name: 'get_run_status',
        arguments: { runId: '../secret' },
      });
      expect(badRes.isError).toBe(true);
    } finally {
      await close();
    }
  });
});
