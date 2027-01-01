import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { diffEvaluationReports, renderEvaluationMarkdown, runEvaluator } from '../src/agents/evaluator.js';
import { runPipeline } from '../src/harness/orchestrator.js';
import { EvaluationReportSchema } from '../src/types/evaluator.js';
import type { AuditFindingsReport } from '../src/types/auditor.js';
import { createServer } from '../src/server.js';

let apiServer: http.Server;
let apiBaseUrl: string;
let tmpDir: string;
let tmpRunsDir: string;
let tmpSiteDir: string;
let siteServer: http.Server;
let siteUrl: string;

const SAMPLE_HTML = [
  '<!doctype html>',
  '<html lang="en">',
  '<head><meta charset="utf-8"><title>Eval Fixture</title><link rel="stylesheet" href="/styles.css"></head>',
  '<body><main>',
  '  <h1>Fixture Shop</h1>',
  '  <form><input name="coupon" type="text" placeholder="Coupon code" /><button type="submit">Apply</button></form>',
  '  <img id="hero" alt="image123.png" src="data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' width=\'40\' height=\'40\'%3E%3Crect width=\'40\' height=\'40\' fill=\'%232563eb\'/%3E%3C/svg%3E" width="40" height="40" />',
  '  <a id="guide" href="/guide">click here</a>',
  '  <button id="cta" class="cta-btn" type="button">Buy</button>',
  '</main></body></html>',
].join('\n');

const SAMPLE_CSS = [
  '.cta-btn:focus, .cta-btn:focus-visible {',
  '  outline: none;',
  '}',
].join('\n');

beforeAll(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'a11y-eval-test-'));
  tmpRunsDir = path.join(tmpDir, 'runs');
  tmpSiteDir = path.join(tmpDir, 'site');
  await fs.mkdir(tmpRunsDir, { recursive: true });
  await fs.mkdir(tmpSiteDir, { recursive: true });
  await fs.writeFile(path.join(tmpSiteDir, 'index.html'), SAMPLE_HTML, 'utf8');
  await fs.writeFile(path.join(tmpSiteDir, 'styles.css'), SAMPLE_CSS, 'utf8');

  siteServer = http.createServer(async (req, res) => {
    const file = req.url === '/styles.css' ? 'styles.css' : 'index.html';
    const ct = file.endsWith('.css') ? 'text/css' : 'text/html; charset=utf-8';
    res.writeHead(200, { 'Content-Type': ct });
    res.end(await fs.readFile(path.join(tmpSiteDir, file)));
  });
  await new Promise<void>((r) => siteServer.listen(0, '127.0.0.1', () => r()));
  siteUrl = `http://127.0.0.1:${(siteServer.address() as AddressInfo).port}/`;

  apiServer = createServer();
  await new Promise<void>((r) => apiServer.listen(0, '127.0.0.1', () => r()));
  apiBaseUrl = `http://127.0.0.1:${(apiServer.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await Promise.all([
    new Promise<void>((resolve) => siteServer.close(() => resolve())),
    new Promise<void>((resolve) => apiServer.close(() => resolve())),
  ]);
  await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
});

function makeAudit(findings: AuditFindingsReport['findings']): AuditFindingsReport {
  return {
    schemaVersion: '1.0',
    runId: 'diff-unit',
    status: 'complete',
    startedAt: '2027-01-01T00:00:00.000Z',
    finishedAt: '2027-01-01T00:00:01.000Z',
    tools: { axeVersion: '4.14.1', playwrightVersion: '1.66.1', ollamaModel: null },
    coverage: { routesPlanned: 1, routesAudited: 1, statesPlanned: 1, statesAudited: 1, skipped: [] },
    summary: {
      byStatus: {
        violation: findings.filter((f) => f.status === 'violation').length,
        'needs-review': findings.filter((f) => f.status === 'needs-review').length,
        'best-practice': findings.filter((f) => f.status === 'best-practice').length,
      },
      bySeverity: {},
      byRule: {},
    },
    aiReview: { enabled: false, available: false, reviewed: 0, failed: 0, message: null },
    findings,
  };
}

describe('Evaluator Agent', () => {
  it('computes resolved, persistent, and regressed issue diffs deterministically', () => {
    const baseFinding = {
      status: 'violation' as const,
      routeUrl: 'http://127.0.0.1:4173/',
      stateId: 'initial',
      alsoSeenIn: [],
      ruleId: 'label',
      title: 'Missing label',
      description: 'desc',
      wcagRef: ['4.1.2'],
      severity: 'critical' as const,
      selector: '#a',
      htmlSnippet: '<input id="a">',
      failureSummary: 'missing',
      remediationHint: 'add label',
      helpUrl: null,
      sourceTool: 'axe-core' as const,
      screenshotPath: null,
      aiExplanation: null,
    };

    const before = makeAudit([
      { ...baseFinding, id: 'f-resolved', selector: '#a' },
      { ...baseFinding, id: 'f-persistent', selector: '#b' },
    ]);
    const after = makeAudit([
      { ...baseFinding, id: 'f-persistent', selector: '#b' },
      { ...baseFinding, id: 'f-regressed', selector: '#c' },
    ]);

    const { diff, metrics } = diffEvaluationReports(before, after, null, null);
    expect(diff.resolvedAuditIds).toEqual(['f-resolved']);
    expect(diff.persistentAuditIds).toEqual(['f-persistent']);
    expect(diff.regressedAuditIds).toEqual(['f-regressed']);
    expect(metrics.resolutionRate).toBe(0.5);
    expect(metrics.netChange).toBe(0);
  });

  it('runs the full 6-agent LangGraph pipeline end-to-end and verifies defects drop to zero with no regressions', async () => {
    const result = await runPipeline({
      runId: 'eval-e2e-full',
      runsDir: tmpRunsDir,
      targetUrl: siteUrl,
      targetSrcDir: tmpSiteDir,
      maxDepth: 0,
      maxPages: 1,
      enableAi: false,
    });

    expect(result.status).toBe('complete');
    expect(result.repairReport?.summary.patchesApplied).toBe(4);
    expect(result.evaluationReport).not.toBeNull();

    const evalReport = EvaluationReportSchema.parse(result.evaluationReport);
    expect(evalReport.status).toBe('improved');
    expect(evalReport.baseline.auditFindingsCount).toBe(4);
    expect(evalReport.after.auditFindingsCount).toBe(0);
    expect(evalReport.metrics.auditResolvedCount).toBe(4);
    expect(evalReport.metrics.auditRegressedCount).toBe(0);
    expect(evalReport.metrics.resolutionRate).toBe(1);

    // Original site files must remain completely untouched
    expect(await fs.readFile(path.join(tmpSiteDir, 'index.html'), 'utf8')).toBe(SAMPLE_HTML);
    expect(await fs.readFile(path.join(tmpSiteDir, 'styles.css'), 'utf8')).toBe(SAMPLE_CSS);

    // Both JSON and markdown artifacts written cleanly
    const md = await fs.readFile(path.join(tmpRunsDir, 'eval-e2e-full', 'report.md'), 'utf8');
    expect(md).toContain('Before vs After');
    expect(md).toContain(evalReport.disclaimer);
    expect(renderEvaluationMarkdown(evalReport)).toBe(md);
  }, 60000);

  it('rejects traversal and missing runs on HTTP evaluation endpoints', async () => {
    const badRes = await fetch(`${apiBaseUrl}/api/evaluate/..%2Fsecret`, { method: 'POST' });
    expect(badRes.status).toBe(400);

    const missingRes = await fetch(`${apiBaseUrl}/api/evaluate/nonexistent-eval-run`, { method: 'POST' });
    expect(missingRes.status).toBe(404);

    await expect(runEvaluator('nonexistent-eval-run', { runsDir: tmpRunsDir })).rejects.toThrow();
  });
});
