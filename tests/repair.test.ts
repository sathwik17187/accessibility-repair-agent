import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runRepairAgent } from '../src/agents/repair.js';
import { writeJsonAtomic } from '../src/agents/auditor.js';
import { RepairReportSchema } from '../src/types/repair.js';
import type { RootCauseReport } from '../src/types/rootCause.js';
import { applyUniqueReplacement, generateUnifiedDiff, resolveInsideRoot } from '../src/utils/diff.js';
import { createServer } from '../src/server.js';

let server: http.Server;
let baseUrl: string;
let tmpDir: string;
let tmpRunsDir: string;
let tmpSrcDir: string;

const ORIG_HTML = [
  '<!doctype html>',
  '<html lang="en">',
  '<body>',
  '  <form>',
  '    <input name="coupon" type="text" placeholder="Coupon code" />',
  '  </form>',
  '  <img id="hero" alt="image123.png" src="hero.png" />',
  '  <a id="more" href="/pricing-guide">click here</a>',
  '  <dialog id="promo-modal"><p>Hi</p></dialog>',
  '</body>',
  '</html>',
].join('\n');

const ORIG_CSS = [
  '.cta-btn {',
  '  padding: 8px 16px;',
  '}',
  '.cta-btn:focus {',
  '  outline: none;',
  '}',
].join('\n');

beforeAll(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'a11y-repair-test-'));
  tmpRunsDir = path.join(tmpDir, 'runs');
  tmpSrcDir = path.join(tmpDir, 'src');
  await fs.mkdir(tmpRunsDir, { recursive: true });
  await fs.mkdir(tmpSrcDir, { recursive: true });
  await fs.writeFile(path.join(tmpSrcDir, 'index.html'), ORIG_HTML, 'utf8');
  await fs.writeFile(path.join(tmpSrcDir, 'styles.css'), ORIG_CSS, 'utf8');

  server = createServer();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve, reject) => server.close((e) => (e ? reject(e) : resolve())));
  await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
});

function makeRootCauseFixture(runId: string, sourceDir: string): RootCauseReport {
  return {
    schemaVersion: '1.0',
    runId,
    status: 'complete',
    startedAt: '2026-12-30T00:00:00.000Z',
    finishedAt: '2026-12-30T00:00:02.000Z',
    inputs: {
      auditReportPresent: true,
      simulationReportPresent: true,
      sourceDir,
      filesIndexed: 2,
    },
    summary: {
      totalGroups: 5,
      totalAuditFindingsLinked: 4,
      totalSimulationIssuesLinked: 1,
      groupsWithSourceMatch: 5,
      bySeverity: { critical: 1, serious: 2, moderate: 2, minor: 0 },
      byCategory: {
        'labels-and-forms': 1,
        'focus-management': 1,
        'images-and-alt': 1,
        'links-and-navigation': 1,
        'modal-dialog': 1,
      },
    },
    aiReview: { enabled: false, available: false, refined: 0, failed: 0, message: null },
    groups: [
      {
        id: 'rc-label',
        title: 'Missing persistent label on input[name="coupon"]',
        category: 'labels-and-forms',
        severity: 'critical',
        confidence: 'high',
        normalizedPattern: 'input[name="coupon"]',
        wcagRefs: ['3.3.2'],
        affectedRoutes: ['/checkout'],
        linkedAuditFindingIds: ['a1'],
        linkedSimulationIssueIds: [],
        suspectedFiles: [
          {
            filePath: 'index.html',
            lineStart: 5,
            lineEnd: 5,
            matchedToken: 'coupon',
            matchKind: 'name',
            snippet: '<input name="coupon" type="text" placeholder="Coupon code" />',
            score: 85,
          },
        ],
        remediationStrategy: 'Add a persistent label.',
        aiSummary: null,
      },
      {
        id: 'rc-focus',
        title: 'Focus indicator removed on .cta-btn',
        category: 'focus-management',
        severity: 'serious',
        confidence: 'high',
        normalizedPattern: '.cta-btn',
        wcagRefs: ['2.4.7'],
        affectedRoutes: ['/'],
        linkedAuditFindingIds: ['a2'],
        linkedSimulationIssueIds: ['s1'],
        suspectedFiles: [
          {
            filePath: 'styles.css',
            lineStart: 4,
            lineEnd: 5,
            matchedToken: 'cta-btn',
            matchKind: 'class',
            snippet: '.cta-btn:focus {',
            score: 45,
          },
        ],
        remediationStrategy: 'Restore visible focus outline.',
        aiSummary: null,
      },
      {
        id: 'rc-alt',
        title: 'Suspicious alt text on #hero',
        category: 'images-and-alt',
        severity: 'moderate',
        confidence: 'high',
        normalizedPattern: '#hero',
        wcagRefs: ['1.1.1'],
        affectedRoutes: ['/'],
        linkedAuditFindingIds: ['a3'],
        linkedSimulationIssueIds: [],
        suspectedFiles: [
          {
            filePath: 'index.html',
            lineStart: 7,
            lineEnd: 7,
            matchedToken: 'hero',
            matchKind: 'id',
            snippet: '<img id="hero" alt="image123.png" src="hero.png" />',
            score: 100,
          },
        ],
        remediationStrategy: 'Replace filename alt text.',
        aiSummary: null,
      },
      {
        id: 'rc-link',
        title: 'Generic link text on #more',
        category: 'links-and-navigation',
        severity: 'moderate',
        confidence: 'high',
        normalizedPattern: '#more',
        wcagRefs: ['2.4.4'],
        affectedRoutes: ['/'],
        linkedAuditFindingIds: ['a4'],
        linkedSimulationIssueIds: [],
        suspectedFiles: [
          {
            filePath: 'index.html',
            lineStart: 8,
            lineEnd: 8,
            matchedToken: 'more',
            matchKind: 'id',
            snippet: '<a id="more" href="/pricing-guide">click here</a>',
            score: 100,
          },
        ],
        remediationStrategy: 'Add descriptive link text.',
        aiSummary: null,
      },
      {
        id: 'rc-modal',
        title: 'Modal missing aria-modal on #promo-modal',
        category: 'modal-dialog',
        severity: 'serious',
        confidence: 'high',
        normalizedPattern: '#promo-modal',
        wcagRefs: ['4.1.2'],
        affectedRoutes: ['/'],
        linkedAuditFindingIds: [],
        linkedSimulationIssueIds: ['s2'],
        suspectedFiles: [
          {
            filePath: 'index.html',
            lineStart: 9,
            lineEnd: 9,
            matchedToken: 'promo-modal',
            matchKind: 'id',
            snippet: '<dialog id="promo-modal"><p>Hi</p></dialog>',
            score: 100,
          },
        ],
        remediationStrategy: 'Add aria-modal="true".',
        aiSummary: null,
      },
    ],
  };
}

describe('diff & safety utilities', () => {
  it('generates standard unified diffs and rejects ambiguous or escaping operations', () => {
    const diff = generateUnifiedDiff('a.css', 'a {\n  outline: none;\n}', 'a {\n  outline: 2px solid #2563eb;\n}');
    expect(diff).toContain('--- a/a.css');
    expect(diff).toContain('+++ b/a.css');
    expect(diff).toContain('-  outline: none;');
    expect(diff).toContain('+  outline: 2px solid #2563eb;');

    expect(applyUniqueReplacement('foo bar foo', 'foo', 'baz')).toBeNull();
    expect(applyUniqueReplacement('foo bar', 'missing', 'baz')).toBeNull();
    expect(() => resolveInsideRoot(tmpSrcDir, '../../etc/passwd')).toThrow();
  });
});

describe('Repair Agent', () => {
  it('generates deterministic bounded patches in an isolated workspace without mutating original source files', async () => {
    const runId = 'repair-det-1';
    const rc = makeRootCauseFixture(runId, tmpSrcDir);
    await writeJsonAtomic(path.join(tmpRunsDir, runId, '04-root-causes.json'), rc);

    const report = await runRepairAgent(runId, {
      runsDir: tmpRunsDir,
      config: {
        targetSrcDir: tmpSrcDir,
        buildCommand: 'node -e "process.exit(0)"',
        enableAi: false,
      },
    });

    const validated = RepairReportSchema.parse(report);
    expect(validated.status).toBe('complete');
    expect(validated.summary.patchesApplied).toBe(5);
    expect(validated.buildPassed).toBe(true);
    expect(validated.patches.every((p) => p.buildVerified === true)).toBe(true);

    // Original source tree MUST remain completely untouched
    expect(await fs.readFile(path.join(tmpSrcDir, 'index.html'), 'utf8')).toBe(ORIG_HTML);
    expect(await fs.readFile(path.join(tmpSrcDir, 'styles.css'), 'utf8')).toBe(ORIG_CSS);

    // Isolated workspace receives every accessibility patch
    const patchedHtml = await fs.readFile(path.join(validated.isolatedWorkspaceDir, 'index.html'), 'utf8');
    expect(patchedHtml).toContain('<label for="coupon-field">Coupon code</label>');
    expect(patchedHtml).toContain('alt=""');
    expect(patchedHtml).toContain('<a id="more" href="/pricing-guide">View Pricing guide</a>');
    expect(patchedHtml).toContain('<dialog aria-modal="true" id="promo-modal">');

    const patchedCss = await fs.readFile(path.join(validated.isolatedWorkspaceDir, 'styles.css'), 'utf8');
    expect(patchedCss).toContain('outline: 2px solid #2563eb; outline-offset: 2px;');

    // Patch file written on disk
    const firstPatchFile = path.join(tmpRunsDir, runId, validated.patches[0].patchFilePath!);
    expect(await fs.readFile(firstPatchFile, 'utf8')).toContain('--- a/');
  });

  it('marks report failed when build verification command exits non-zero', async () => {
    const runId = 'repair-bad-build';
    const rc = makeRootCauseFixture(runId, tmpSrcDir);
    const report = await runRepairAgent(runId, {
      runsDir: tmpRunsDir,
      rootCauseReport: rc,
      config: {
        targetSrcDir: tmpSrcDir,
        buildCommand: 'node -e "console.error(\'boom\'); process.exit(1)"',
      },
    });
    expect(report.status).toBe('failed');
    expect(report.buildPassed).toBe(false);
    expect(report.buildOutput).toContain('boom');
    expect(report.patches.every((p) => p.buildVerified === false)).toBe(true);
  });

  it('uses mocked Ollama proposals when valid and falls back deterministically if hallucinated', async () => {
    const runId = 'repair-ai-1';
    const rc = makeRootCauseFixture(runId, tmpSrcDir);
    rc.groups = [rc.groups[0], rc.groups[1]];

    let call = 0;
    const mockFetch: typeof fetch = async (url) => {
      if (String(url).endsWith('/api/tags')) {
        return new Response(JSON.stringify({ models: [{ name: 'qwen2.5-coder:7b' }] }), { status: 200 });
      }
      call++;
      if (call === 1) {
        return new Response(
          JSON.stringify({
            message: {
              content: JSON.stringify({
                summary: 'Add accessible label for coupon input.',
                originalSnippet: '    <input name="coupon" type="text" placeholder="Coupon code" />',
                replacementSnippet:
                  '    <label for="coupon-ai">Coupon Code</label>\n    <input id="coupon-ai" name="coupon" type="text" placeholder="Coupon code" />',
              }),
            },
          }),
          { status: 200 }
        );
      }
      // Second call returns a hallucinated line that does not exist in styles.css
      return new Response(
        JSON.stringify({
          message: {
            content: JSON.stringify({
              summary: 'Bad hallucinated edit',
              originalSnippet: '.does-not-exist { color: red; }',
              replacementSnippet: '.does-not-exist { color: blue; }',
            }),
          },
        }),
        { status: 200 }
      );
    };

    const report = await runRepairAgent(runId, {
      runsDir: tmpRunsDir,
      rootCauseReport: rc,
      config: { targetSrcDir: tmpSrcDir, enableAi: true, ollamaModel: 'qwen2.5-coder:7b' },
      ollamaFetch: mockFetch,
    });

    expect(report.patches[0].strategy).toBe('ollama');
    expect(report.patches[1].strategy).toBe('deterministic');
    expect(report.aiReview.usedForPatches).toBe(1);
    expect(report.aiReview.failed).toBe(1);
  });

  it('rejects traversal paths in suspectedFiles and on HTTP endpoints', async () => {
    const runId = 'repair-traversal';
    const rc = makeRootCauseFixture(runId, tmpSrcDir);
    rc.groups = [
      {
        ...rc.groups[0],
        suspectedFiles: [
          {
            filePath: '../../outside-secret.txt',
            lineStart: 1,
            lineEnd: 1,
            matchedToken: 'x',
            matchKind: 'id',
            snippet: 'secret',
            score: 100,
          },
        ],
      },
    ];

    const report = await runRepairAgent(runId, {
      runsDir: tmpRunsDir,
      rootCauseReport: rc,
      config: { targetSrcDir: tmpSrcDir },
    });
    expect(report.patches[0].applied).toBe(false);
    expect(report.patches[0].reason).toBe('unsafe-path');

    const badRes = await fetch(`${baseUrl}/api/repair/..%2Fsecret`, { method: 'POST' });
    expect(badRes.status).toBe(400);

    const missingRes = await fetch(`${baseUrl}/api/repair/nonexistent-repair-run`, {
      method: 'POST',
    });
    expect(missingRes.status).toBe(404);
  });
});
