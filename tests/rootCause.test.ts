import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  normalizeSelectorPattern,
  runRootCauseAnalysis,
} from '../src/agents/rootCause.js';
import { SourceIndex } from '../src/utils/sourceIndex.js';
import { writeJsonAtomic } from '../src/agents/auditor.js';
import { RootCauseReportSchema } from '../src/types/rootCause.js';
import type { AuditFindingsReport } from '../src/types/auditor.js';
import type { SimulationReport } from '../src/types/simulator.js';
import { createServer } from '../src/server.js';

let server: http.Server;
let baseUrl: string;
let tmpDir: string;
let tmpRunsDir: string;
let tmpSrcDir: string;

beforeAll(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'a11y-rc-test-'));
  tmpRunsDir = path.join(tmpDir, 'runs');
  tmpSrcDir = path.join(tmpDir, 'src');
  await fs.mkdir(tmpRunsDir, { recursive: true });
  await fs.mkdir(path.join(tmpSrcDir, 'components'), { recursive: true });

  await fs.writeFile(
    path.join(tmpSrcDir, 'components', 'PromoButton.tsx'),
    [
      'export function PromoButton() {',
      '  return (',
      '    <button id="promo-btn" data-testid="promo-trigger" className="btn-primary promo-cta">',
      '      Open Promo',
      '    </button>',
      '  );',
      '}',
    ].join('\n'),
    'utf8'
  );

  await fs.writeFile(
    path.join(tmpSrcDir, 'components', 'CheckoutForm.html'),
    [
      '<form id="checkout-form">',
      '  <input name="coupon" type="text" placeholder="Coupon code" />',
      '</form>',
    ].join('\n'),
    'utf8'
  );

  await fs.writeFile(
    path.join(tmpSrcDir, 'styles.css'),
    [
      '.promo-cta:focus {',
      '  outline: none;',
      '}',
    ].join('\n'),
    'utf8'
  );

  server = createServer();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve, reject) => server.close((e) => (e ? reject(e) : resolve())));
  await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
});

function makeAuditFixture(runId: string): AuditFindingsReport {
  return {
    schemaVersion: '1.0',
    runId,
    status: 'complete',
    startedAt: '2026-12-30T00:00:00.000Z',
    finishedAt: '2026-12-30T00:00:05.000Z',
    tools: { axeVersion: '4.14.1', playwrightVersion: '1.66.1', ollamaModel: null },
    coverage: { routesPlanned: 3, routesAudited: 3, statesPlanned: 3, statesAudited: 3, skipped: [] },
    summary: {
      byStatus: { violation: 3, 'needs-review': 1, 'best-practice': 0 },
      bySeverity: { critical: 1, serious: 2, moderate: 1, minor: 0 },
      byRule: { 'custom-focus-visible': 2, 'custom-placeholder-only-label': 1, 'color-contrast': 1 },
    },
    aiReview: { enabled: false, available: false, reviewed: 0, failed: 0, message: null },
    findings: [
      {
        id: 'a11y-focus-home',
        status: 'violation',
        routeUrl: 'http://127.0.0.1:4173/',
        stateId: 'initial',
        alsoSeenIn: [],
        ruleId: 'custom-focus-visible',
        title: 'Focus indicator missing',
        description: 'No visible focus change.',
        wcagRef: ['2.4.7'],
        severity: 'serious',
        selector: '#promo-btn',
        htmlSnippet: '<button id="promo-btn" class="promo-cta">Open Promo</button>',
        failureSummary: 'No focus change.',
        remediationHint: 'Add :focus-visible outline.',
        helpUrl: null,
        sourceTool: 'custom',
        screenshotPath: null,
        aiExplanation: null,
      },
      {
        id: 'a11y-focus-shop',
        status: 'violation',
        routeUrl: 'http://127.0.0.1:4173/shop',
        stateId: 'initial',
        alsoSeenIn: [],
        ruleId: 'custom-focus-visible',
        title: 'Focus indicator missing',
        description: 'No visible focus change.',
        wcagRef: ['2.4.7'],
        severity: 'serious',
        selector: '#promo-btn',
        htmlSnippet: '<button id="promo-btn" class="promo-cta">Open Promo</button>',
        failureSummary: 'No focus change.',
        remediationHint: 'Add :focus-visible outline.',
        helpUrl: null,
        sourceTool: 'custom',
        screenshotPath: null,
        aiExplanation: null,
      },
      {
        id: 'a11y-coupon',
        status: 'needs-review',
        routeUrl: 'http://127.0.0.1:4173/checkout',
        stateId: 'initial',
        alsoSeenIn: [],
        ruleId: 'custom-placeholder-only-label',
        title: 'Placeholder only label',
        description: 'Missing persistent label.',
        wcagRef: ['3.3.2'],
        severity: 'critical',
        selector: 'input[name="coupon"]',
        htmlSnippet: '<input name="coupon" type="text" placeholder="Coupon code" />',
        failureSummary: 'No label.',
        remediationHint: 'Add <label for="coupon">.',
        helpUrl: null,
        sourceTool: 'custom',
        screenshotPath: null,
        aiExplanation: null,
      },
    ],
  };
}

function makeSimFixture(runId: string): SimulationReport {
  return {
    schemaVersion: '1.0',
    runId,
    status: 'complete',
    startedAt: '2026-12-30T00:00:06.000Z',
    finishedAt: '2026-12-30T00:00:10.000Z',
    coverage: { routesPlanned: 3, routesSimulated: 3, scenariosExecuted: 3, scenariosFailed: 1, skipped: [] },
    summary: {
      totalIssues: 2,
      byCategory: { 'focus-invisible': 1, 'keyboard-trap': 1 },
      bySeverity: { critical: 1, serious: 1 },
    },
    aiReview: { enabled: false, available: false, summarized: 0, message: null },
    scenarios: [],
    issues: [
      {
        id: 'sim-focus-home',
        routeUrl: 'http://127.0.0.1:4173/',
        scenarioId: 'kb-1',
        category: 'focus-invisible',
        severity: 'serious',
        title: 'Invisible focus on promo button',
        description: 'Focus indicator not visible on Tab.',
        selector: '#promo-btn',
        stepIndex: 2,
        evidence: 'outline: none on #promo-btn',
        screenshotPath: null,
        aiObservation: null,
      },
      {
        id: 'sim-trap-modal',
        routeUrl: 'http://127.0.0.1:4173/modal',
        scenarioId: 'kb-2',
        category: 'keyboard-trap',
        severity: 'critical',
        title: 'Keyboard trap in modal',
        description: 'User cannot tab out.',
        selector: '#trap-input',
        stepIndex: 4,
        evidence: 'Stuck on #trap-input after 10 tabs',
        screenshotPath: null,
        aiObservation: null,
      },
    ],
  };
}

describe('Root-Cause Agent', () => {
  it('normalizes positional selectors into component patterns', () => {
    expect(normalizeSelectorPattern('ul > li:nth-of-type(3) > button.cta')).toBe(
      'button.cta'
    );
    expect(normalizeSelectorPattern('#host >>> #promo-btn')).toBe('#promo-btn');
    expect(normalizeSelectorPattern('form > input[name="coupon"]')).toBe('input[name="coupon"]');
  });

  it('indexes source files and maps selectors to exact file paths and lines', async () => {
    const index = await SourceIndex.build(tmpSrcDir);
    expect(index.fileCount).toBe(3);

    const promoMatches = index.findMatches(
      ['#promo-btn'],
      ['<button id="promo-btn" data-testid="promo-trigger" class="promo-cta">']
    );
    expect(promoMatches.length).toBeGreaterThan(0);
    expect(promoMatches[0].filePath).toBe('components/PromoButton.tsx');
    expect(promoMatches[0].lineStart).toBe(3);
    expect(promoMatches[0].matchKind).toMatch(/id|testid/);

    const couponMatches = index.findMatches(['input[name="coupon"]'], []);
    expect(couponMatches[0].filePath).toBe('components/CheckoutForm.html');
    expect(couponMatches[0].lineStart).toBe(2);
  });

  it('clusters repeated cross-route defects and merges overlapping Auditor + Simulator focus issues', async () => {
    const runId = 'rc-merge-test';
    const runDir = path.join(tmpRunsDir, runId);
    await writeJsonAtomic(path.join(runDir, '02-audit-findings.json'), makeAuditFixture(runId));
    await writeJsonAtomic(path.join(runDir, '03-simulation-report.json'), makeSimFixture(runId));

    const report = await runRootCauseAnalysis(runId, {
      runsDir: tmpRunsDir,
      config: { targetSrcDir: tmpSrcDir, enableAi: false },
    });

    const validated = RootCauseReportSchema.parse(report);
    expect(validated.status).toBe('complete');
    expect(validated.inputs.filesIndexed).toBe(3);
    expect(validated.summary.totalGroups).toBe(3);
    expect(validated.summary.totalAuditFindingsLinked).toBe(3);
    expect(validated.summary.totalSimulationIssuesLinked).toBe(2);

    // Merged focus group: 2 cross-route audit findings + 1 sim focus-invisible issue
    const focusGroup = validated.groups.find((g) => g.normalizedPattern === '#promo-btn');
    expect(focusGroup).toBeDefined();
    expect(focusGroup!.linkedAuditFindingIds).toEqual(['a11y-focus-home', 'a11y-focus-shop']);
    expect(focusGroup!.linkedSimulationIssueIds).toEqual(['sim-focus-home']);
    expect(focusGroup!.affectedRoutes).toEqual(['/', '/shop']);
    expect(focusGroup!.confidence).toBe('high');
    expect(focusGroup!.suspectedFiles.some((sf) => sf.filePath === 'components/PromoButton.tsx')).toBe(true);

    // Critical groups are ranked ahead of serious groups
    expect(validated.groups[0].severity).toBe('critical');

    // Disk artifact matches schema
    const disk = JSON.parse(await fs.readFile(path.join(runDir, '04-root-causes.json'), 'utf8'));
    expect(() => RootCauseReportSchema.parse(disk)).not.toThrow();
  });

  it('produces partial status when only audit report exists and fails clearly when neither exists', async () => {
    const partialId = 'rc-partial-only';
    await writeJsonAtomic(
      path.join(tmpRunsDir, partialId, '02-audit-findings.json'),
      makeAuditFixture(partialId)
    );
    const partial = await runRootCauseAnalysis(partialId, { runsDir: tmpRunsDir });
    expect(partial.status).toBe('partial');
    expect(partial.inputs.auditReportPresent).toBe(true);
    expect(partial.inputs.simulationReportPresent).toBe(false);

    await expect(runRootCauseAnalysis('rc-missing-both', { runsDir: tmpRunsDir })).rejects.toThrow(
      /Neither 02-audit-findings\.json nor 03-simulation-report\.json/
    );
  });

  it('enriches aiSummary safely with mocked Ollama without altering any non-AI fields', async () => {
    const runId = 'rc-ai-test';
    const base = await runRootCauseAnalysis(runId, {
      runsDir: tmpRunsDir,
      auditReport: makeAuditFixture(runId),
      simulationReport: makeSimFixture(runId),
      config: { targetSrcDir: tmpSrcDir, enableAi: false },
    });

    const mockFetch: typeof fetch = async (url, init) => {
      if (String(url).endsWith('/api/tags')) {
        return new Response(JSON.stringify({ models: [{ name: 'qwen3.5:4b' }] }), { status: 200 });
      }
      const body = JSON.parse(String(init?.body)) as { messages: Array<{ content: string }> };
      expect(body.messages.map((m) => m.content).join('\n')).toContain('<<<UNTRUSTED_DATA>>>');
      return new Response(
        JSON.stringify({
          message: {
            content: JSON.stringify({
              summary: 'Shared component lacks a visible :focus-visible style; update its CSS rule.',
            }),
          },
        }),
        { status: 200 }
      );
    };

    const withAi = await runRootCauseAnalysis(runId, {
      runsDir: tmpRunsDir,
      auditReport: makeAuditFixture(runId),
      simulationReport: makeSimFixture(runId),
      config: { targetSrcDir: tmpSrcDir, enableAi: true, ollamaModel: 'qwen3.5:4b' },
      ollamaFetch: mockFetch,
    });

    expect(withAi.aiReview.available).toBe(true);
    expect(withAi.aiReview.refined).toBe(3);

    const stripAi = <T extends { aiSummary: string | null }>(g: T) => {
      const { aiSummary: _ignored, ...rest } = g;
      return rest;
    };
    expect(withAi.groups.map(stripAi)).toEqual(base.groups.map(stripAi));
    expect(withAi.summary).toEqual(base.summary);
  });

  it('rejects bad run IDs and missing inputs on HTTP API endpoints', async () => {
    const badRes = await fetch(`${baseUrl}/api/root-cause/..%2Fsecret`, { method: 'POST' });
    expect(badRes.status).toBe(400);

    const missingRes = await fetch(`${baseUrl}/api/root-cause/nonexistent-rc-run`, {
      method: 'POST',
    });
    expect(missingRes.status).toBe(404);

    const getMissing = await fetch(`${baseUrl}/api/root-cause/nonexistent-rc-run`);
    expect(getMissing.status).toBe(404);
  });
});
